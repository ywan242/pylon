'use strict';
const { money, moving, still, shows, moved, WORDS: CARD_WORDS, otherTotal } = require('./cards');
const { hostOf } = require('./vault');
const { Waits } = require('./ground');
// Handed in (main.js, give):
//   ai-main: agentName
//   asks-main: approvalWait calledOff answer lateSaid prompt
//   connections-main: apiSecret dropSecret
//   ground: cmdScope isQuitting sendPages taskName sleep
//   layout-main: showTab
//   main: vault cards conns
let cmdScope, approvalWait, calledOff, isQuitting, answer, sendPages, vault, cards, conns, taskName, sleep, lateSaid, prompt,
  agentName, showTab, apiSecret, dropSecret;
function take(o) {
  ({ cmdScope = cmdScope, approvalWait = approvalWait, calledOff = calledOff, isQuitting = isQuitting, answer = answer,
    sendPages = sendPages, vault = vault, cards = cards, conns = conns, taskName = taskName, sleep = sleep, lateSaid = lateSaid,
    prompt = prompt, agentName = agentName, showTab = showTab, apiSecret = apiSecret, dropSecret = dropSecret } = o);
}

// Both outlive their command, until Pylon restarts: `leave` runs once it stops waiting (out of time, or cut off).
function whileWaited(leave) {
  const s = cmdScope.getStore(), t = setTimeout(leave, approvalWait());
  if (s && s.signal) s.signal.addEventListener('abort', leave);
  return () => { clearTimeout(t); if (s && s.signal) s.signal.removeEventListener('abort', leave); };
}
// Its card (W) stays, when it's an agent's and the user didn't stop it. → whether it does.
function leaveOpen(W, task, id) {
  const w = task && W.one(task, id);
  if (!w || calledOff(task) || isQuitting()) { answer(id, null); return false; }
  w.left = true;
  const s = cmdScope.getStore();
  if (s) s.kept = true;
  sendPages('tasks', null);
  return true;
}
const latePays = new Map(); // a payment said yes to after its command had gone → { item, cvc, at }, in memory only
const LATE_PAY_MS = 15 * 60000;
const lateMakes = new Set(); // "Create one for me", said after its command had gone: task and connection
const keyWaits = new Waits(); // task id → { id: the card's prompt id, fields, title, detail }
const payWaits = new Waits(); // task id → the pay card on show: { id, fields, title, detail, note }

// A card's billing address from the Cards page: a saved one ({ id }), a new one ({ fields }: saved
// to the vault, so the next card can pick it), or none (null).
function billingFrom(cardId, a) {
  if (a === undefined) return;
  let id = a && a.id ? String(a.id) : '';
  if (!id && a && a.fields) {
    const f = a.fields;
    if (!String(f.line1 || '').trim() || !String(f.postal || '').trim()) throw new Error('A new address needs at least the street and the ZIP.');
    id = vault.add('address', f).id;
  }
  cards.setBilling(cardId, id);
}
// An agent at a checkout (pyl web <conn> pay): the user says yes on a card naming who is paid and
// how much, and picks the card; Pylon fills it into the page (into the payment company's frames
// too) and presses the page's pay button. The agent only hears which card paid. The user's rules
// in the Cards app come first: a card agents may not use, or a payment over its limits, is
// turned down without asking.
async function payOnPage({ conn, tab, amount, currency, to, what, who, ctx, press, button }) {
  const c = ctx || {};
  const cur = String(currency || 'USD').toUpperCase().slice(0, 3);
  const sum = money(amount, cur);
  const host = hostOf(tab.wc.getURL());
  const fields = await cards.fieldsOn(tab.wc);
  if (!fields.some((f) => f.g === 'cc-number')) return { out: `No card number box on this page (Pylon looked in every frame). Open the step of the checkout that asks for the card, then pay again.`, code: 1 };
  const all = cards.cards();
  if (!all.length) return { out: 'The user has no card saved. Ask them to add one in the Cards app, then try again. Don’t ask for the number in the chat.', code: 3 };
  const ok = all.filter((i) => !cards.over(i, amount));
  const task = c.task ? conns.task(c.task) : null;
  const base = { to: String(to).slice(0, 80), what: String(what || '').slice(0, 120), amount, currency: cur, host, task: task ? taskName(task) : '', taskId: c.task || '', who };
  if (!ok.length) {
    const why = all.map((i) => `${cards.short(i)}: ${cards.over(i, amount)}`).join('; ');
    cards.record(Object.assign({ card: all[0].id, cardLabel: cards.short(all[0]), status: 'over-limit' }, base));
    return { out: `${sum} is over what the user lets agents pay (${why}). Don't pay another way: tell the user, and they can change the limits in the Cards app.`, code: 3 };
  }
  const options = ok.map((i) => { const r = cards.rules(i.id); return { value: i.id, label: `${cards.label(i)}${r.perPay ? ' · up to ' + money(r.perPay) : ''}` }; });
  const needCvc = fields.some((f) => f.g === 'cc-csc') && ok.some((i) => cards.rules(i.id).askCvc || !i.fields.cvc);
  const pf = [{ name: 'card', label: 'Card', options, value: ok[0].id }].concat(needCvc ? [{ name: 'cvc', label: 'Security code', secret: true }] : []);
  const title = `Pay ${sum} to ${base.to}?`;
  const about = [base.what, host].filter(Boolean).join(' · ');
  const note = press ? `Pylon fills the card in and presses “${String(button).slice(0, 60)}”. The agent never sees the number.` : 'Pylon fills the card in. The agent never sees the number.';
  // What the yes is for: this payment, on this page as it stands (its whole address, every amount on it and
  // what's filled in), and what Pylon does there. Looked at again after any yes, right before the card goes in.
  const first = await cards.pageSays(tab.wc);
  await sleep(1500);
  const then = await cards.pageSays(tab.wc), ticks = moving(first, then, amount), read = async () => still(await cards.pageSays(tab.wc), ticks, then.numbers.length);
  const pageNow = async () => JSON.stringify([tab.wc.getURL(), await read()]);
  const seen = await pageNow(), says = JSON.parse(seen)[1];
  // The card says so when that amount isn't on the page: the user looks before they pay.
  const shown = says.amounts.map((x) => x.replace(/(?<=\d) (?!\d{3}(?:\D|$)).*$/, '')).filter((x, i, l) => /[1-9]/.test(x) && l.indexOf(x) === i), odd = !shows(says, amount);
  const same = JSON.stringify([c.task || '', conn.id, amount, cur, base.to, base.what, press ? String(button) : '', seen]);
  const had = latePays.get(same), hadItem = had && Date.now() - had.at < LATE_PAY_MS && ok.find((i) => i.id === had.item);
  latePays.delete(same);
  const detail = odd ? `${about}\nThe page doesn’t show ${sum}${shown.length ? `. It shows ${shown.slice(0, 3).join(', ')}${shown.length > 3 ? '…' : ''}` : ''}.` : about;
  if (c.task) for (const w of payWaits.line(c.task)) if (w.left && (w.same === same || (w.conn === conn.id && w.title === title && w.on === about))) answer(w.id, null); // asked again (or on a page that has changed since)
  if (!hadItem && c.onWait) c.onWait('pay');
  const ans = hadItem ? { choice: 'pay', item: hadItem, cvc: had.cvc } : await new Promise((done) => {
    let id = '', gone = false;
    const off = whileWaited(() => { if (!gone && leaveOpen(payWaits, c.task, id)) { gone = true; off(); done({ choice: 'none' }); } });
    const resolve = (r) => {
      if (!gone) { off(); done(r); return; }
      if (r.choice === 'none') return;
      if (r.choice === 'pay') { latePays.set(same, { task: c.task || '', title, item: r.item.id, cvc: r.cvc, at: Date.now() }); setTimeout(() => { const x = latePays.get(same); if (x && Date.now() - x.at >= LATE_PAY_MS) latePays.delete(same); }, LATE_PAY_MS + 1000).unref(); }
      lateSaid(c.task, r.choice === 'pay' ? `Pay ${sum}` : 'Not now', r.choice === 'pay'
        ? `[The user said yes to the card you left open: ${title}]\n\n[From Pylon: make sure the checkout still shows ${sum} and its card step, then run the same pay command again within 15 minutes: it goes through without asking, once.]`
        : `[The user chose Not now for the card you left open: ${title}]\n\n[From Pylon: don't pay another way. Say so in a line.]`);
    };
    const show = (err) => {
      id = prompt({ lasts: true, task: c.task || '', type: 'pay', tone: 'needs', from: task ? taskName(task) : agentName(who), state: '', title, detail: err || detail, fields: pf, why: note,
        buttons: [{ id: 'pay', label: `Pay ${sum}`, primary: true }, { id: 'stop', label: 'Not now' }] }, (choice, values) => {
        if (c.task && payWaits.drop(c.task, id)) sendPages('tasks', null);
        if (choice !== 'pay') { resolve({ choice: choice === null || choice === undefined ? 'none' : 'stop' }); return; }
        const v = values || {};
        // Never another card than the one picked; asked again, that one stays picked, on every screen.
        const item = ok.find((i) => i.id === v.card);
        if (!item) { show('Pick a card first.'); return; }
        pf[0].value = item.id;
        const cvc = String(v.cvc || '').replace(/\D/g, '');
        if (needCvc && (cards.rules(item.id).askCvc || !item.fields.cvc) && !/^\d{3,4}$/.test(cvc)) { show('Type the card’s security code first.'); return; }
        resolve({ choice: 'pay', item, cvc });
      });
      if (c.task) { payWaits.set(c.task, { id, same, conn: conn.id, on: about, left: gone, fields: pf, title, detail: err || detail, note }); sendPages('tasks', null); }
    };
    show();
  });
  if (!hadItem && c.onResume) c.onResume();
  if (ans.choice === 'none') return { out: `No answer from the user about paying ${sum} to ${base.to} (the card ran out of time). That isn't a no: ask them, then try again.`, code: 6 };
  if (ans.choice !== 'pay') return { out: `The user said not now to paying ${sum} to ${base.to}. Don't pay another way: ask them how they'd like to go on.`, code: 2 };
  const item = ans.item;
  // The page may have moved on while the card was up.
  const now = await cards.fieldsOn(tab.wc);
  if (!now.some((f) => f.g === 'cc-number')) return { out: 'The card boxes went from the page before Pylon could fill them in. Read the page, open the card step again, then pay again.', code: 4 };
  const last = await pageNow();
  if (last !== seen) return { out: `The page changed after the user was asked: its address, a number or something filled in is different${moved(says, JSON.parse(last)[1])}. Nothing was paid. Read the page, make sure of what it asks for, then pay again: the user is asked again.`, code: 4 };
  showTab(tab, c.task || '');
  const addr = cards.billingOf(item.id);
  // Before the first box is filled: from here no picture of the page is taken, for an agent or a phone, until it moves on.
  tab.vaultFilled = true;
  const r = await cards.fill(now, item, ans.cvc, tab.manual ? null : (text) => tab.cdp('Input.insertText', { text }), addr);
  vault.touch(item.id);
  const filled = r.done.map((g) => CARD_WORDS[g]).join(', ');
  if (!r.done.includes('cc-number') || r.failed.length) {
    return { out: `Pylon filled ${cards.short(item)} into the page${filled ? ` (${filled})` : ''}, but ${r.failed.map((g) => CARD_WORDS[g]).join(', ') || 'the number'} wouldn't take it. Nothing was paid. Read the page, and if a box is still empty, ask the user to finish it there (pyl web ${conn.id} guide).`, code: 1 };
  }
  // A billing address the page asks for and Pylon couldn't give: don't press Pay on a form that will refuse.
  if (r.noAddr.length) {
    cards.record(Object.assign({ card: item.id, cardLabel: cards.short(item), status: 'filled' }, base));
    return { out: `Filled ${cards.short(item)} into the card boxes (${filled}), but the billing ${r.noAddr.map((g) => CARD_WORDS[g]).join(', ')} is still empty: ${addr ? 'the page wouldn\'t take it' : 'this card has no billing address saved'}. Nothing was paid. Tell the user ${addr ? 'to type it on the page' : 'to add a billing address to the card in the Cards app, then pay again'}. Don't type an address yourself.`, code: 1 };
  }
  if (!press) {
    cards.record(Object.assign({ card: item.id, cardLabel: cards.short(item), status: 'filled' }, base));
    return { out: `Filled ${cards.short(item)} into the card boxes (${filled}). You don't see the values. Press the page's pay button once, then read the page to check it went through.`, code: 0 };
  }
  await sleep(300);
  // (The address went in too, and may have changed the total: tax, shipping.)
  if (otherTotal(says, await read())) {
    cards.record(Object.assign({ card: item.id, cardLabel: cards.short(item), status: 'filled' }, base));
    return { out: `Filled ${cards.short(item)} into the card boxes (${filled}), and then the amounts on the page changed, so Pylon didn't press “${button}”. Nothing was paid. Don't press it yourself. Read the page for the new total, then pay again with that amount: the user is asked again.`, code: 4 };
  }
  const pressed = await press();
  cards.record(Object.assign({ card: item.id, cardLabel: cards.short(item), status: pressed ? 'paid' : 'filled' }, base));
  if (!pressed) return { out: `Filled ${cards.short(item)} into the card boxes (${filled}), but the pay button couldn't be pressed. Read the page and press it once yourself.`, code: 1 };
  return { out: `Paid with ${cards.short(item)}: Pylon filled the card in (${filled}) and pressed the pay button. Read the page to check it went through (a bank may ask the user to confirm), and don't press it again.`, code: 0 };
}
function keyFields(c) {
  const t = (c.auth || {}).type;
  if (t === 'aws') return [{ name: 'username', label: 'Access key ID' }, { name: 'password', label: 'Secret access key', secret: true }];
  if (t === 'basic') return [{ name: 'username', label: 'Username' }, { name: 'password', label: 'Password', secret: true }];
  if (t === 'client') return [{ name: 'username', label: 'Client ID' }, { name: 'password', label: 'Client secret', secret: true }];
  return [{ name: 'token', label: 'API key', secret: true }];
}
// rests: a watch waits for it, no command (src/watch-wait.js): left open from the start, until signal.
// An API connection's key (a token, a username and password, an AWS access key), asked for in a
// card when an agent needs it: right after adding the connection, on a call without one, or when
// the service refused the one saved. Typed or pasted into the card, it goes straight into the
// vault; the agent only hears that it's there. In the task's page too, while that's on show.
// Resolves 'saved', 'stop' (Not now) or 'none' (no answer in time).
function keyCard({ conn, who, task, taskId, refused, rests, signal }) {
  if (!rests && lateMakes.delete(`${taskId} ${conn.id}`)) return Promise.resolve('create');
  if (rests && keyWaits.line(taskId).some((w) => !w.left && w.conn === conn.id)) return Promise.resolve('none'); // (its agent has that card already)
  if (taskId) for (const w of keyWaits.line(taskId)) if (w.left && w.conn === conn.id) answer(w.id, null); // asked again
  return new Promise((done) => {
    let gone = false;
    const off = rests ? () => {} : whileWaited(() => { if (!gone && leaveOpen(keyWaits, taskId, id)) { gone = true; off(); done('none'); } });
    if (rests) signal.addEventListener('abort', () => answer(id, null));
    const resolve = (r) => {
      if (!gone) { off(); done(r); }
      if (!gone && !(rests && r === 'create')) return;
      if (r === 'none') return;
      if (r === 'create') lateMakes.add(`${taskId} ${conn.id}`);
      lateSaid(taskId, r === 'saved' ? 'Key saved' : r === 'create' ? 'Create one for me' : 'Not now', r === 'saved' ? `[The user saved the key for ${conn.name}, from the card you left open.]\n\n[From Pylon: run your call again, and carry on.]`
        : r === 'create' ? `[The user wants you to make the key for ${conn.name} yourself.]\n\n[From Pylon: ${rests ? `call it (pyl api ${conn.id} …)` : 'run your call again'}: it says how.]` : `[The user chose Not now for ${conn.name}'s key.]\n\n[From Pylon: don't ask them to add it somewhere else. Say so in a line, and carry on with what doesn't need it.]`);
    };
    const fields = keyFields(conn);
    const t = (conn.auth || {}).type;
    const what = t === 'aws' ? 'AWS access key' : t === 'basic' ? 'username and password' : t === 'client' ? 'client ID and secret' : 'API key';
    const host = hostOf(conn.baseUrl) || '';
    const site = /^[\d.]+$|^\[|^localhost$|^[^.]+$/.test(host) ? '' : host.split('.').slice(-2).join('.');
    let id = '';
    const show = (err) => {
      // Two ways: paste one you have, or the agent makes a new one on the site, signed in as you
      // (not for a username and password, which can't be made).
      const canCreate = t !== 'basic' && !!site;
      const title = refused ? `${conn.name} refused its ${what}` : `${conn.name} needs ${t === 'basic' || t === 'client' ? 'a' : 'an'} ${what}`;
      const detail = err || (canCreate ? `Paste yours, or let the agent make one on ${site}.` : '');
      id = prompt({ lasts: true, task: taskId || '', type: 'key', tone: 'needs', from: task ? (task.length > 40 ? task.slice(0, 39) + '…' : task) : agentName(who), state: '',
        title, detail, fields, why: 'Kept in your vault. Agents never see it.',
        buttons: [{ id: 'save', label: 'Save', primary: true }].concat(canCreate ? [{ id: 'create', label: 'Create one for me' }] : [], [{ id: 'stop', label: 'Not now' }]),
      }, (choice, values) => {
        if (taskId) keyWaits.drop(taskId, id);
        if (choice === 'create') { resolve('create'); return; }
        if (choice === 'save') {
          const v = values || {};
          const sid = vault.available() ? apiSecret(Object.assign({ baseUrl: conn.baseUrl, authType: t || 'bearer' }, { token: String(v.token || '').trim(), username: String(v.username || '').trim(), password: String(v.password || '') }), conn.name) : '';
          if (!sid) { show(vault.available() ? 'Paste it in first.' : 'The macOS Keychain isn’t available.'); return; }
          const old = (conns.get(conn.id) || {}).secretId;
          conns.update(conn.id, { secretId: sid });
          dropSecret(old);
          conns.setState(conn.id, { state: 'ok', note: 'Token saved' });
          sendPages('vault', vault.forUser());
          resolve('saved');
          return;
        }
        resolve(choice === null || choice === undefined ? 'none' : 'stop');
      });
      if (taskId) { keyWaits.set(taskId, { id, conn: conn.id, left: gone || !!rests, rests, name: conn.name, refused: !!refused, fields, title, detail, create: canCreate }); sendPages('tasks', null); }
    };
    show();
  });
}

module.exports = { take,
  latePays, lateMakes, keyWaits, payWaits, billingFrom, payOnPage, keyCard };
