'use strict';
// The card in an agent's conversation while its pyl cloud command waits for the user: to sign in to their Pylon account, or for
// a card on it or a higher limit (docs/ACCOUNT.md). All three are done on a page in the browser on this Mac. The card stays until
// it's done, for hours too, and opens the page anew: nobody sees a page that opened while they were away. It's a sign-in's card
// (signWaits), so it's in Needs you and on the phone, and outlives its command, as the email's does (mail-main.js, emailCard).
const AT_IT = 5 * 60000; // this Mac touched this recently: the page opens by itself as well

// o: { signWaits, prompt, answer, approvalWait, lateSaid, calledOff, sendPages, idle(): ms since this Mac was touched, mac(): its name when it's seen from another }
function makeCards(o) {
  const cards = new Map(); // task and what → its card
  // x: { task, signal, what, view(): { title, detail, rows: what it's for, [[what, how much]], label: of the button that opens, mac: for a phone }, open(): the page,
  //   ready(): is it done, every: how often that's looked at (ms), still: don't open it by itself, stopped(): Not now,
  //   lasts: how long it stays (ms), when that's not as an approval does, gone(): nobody's to answer any more, it goes without a word,
  //   said: the user's words once it's done without its command, done: the card's line then, next: what the agent does then, when it isn't its command again }
  // → 'done', 'no' (Not now), 'later' (no answer in time), 'gone'
  function wait(x) {
    const k = `${x.task} ${x.what}`, had = cards.get(k);
    if (had) { had.join(x.signal); return had.wait; }
    const key = { name: 'your Pylon account' };
    let id = '', over, waiting = 0, drawn = '', looking = false, next = null;
    const done = new Promise((r) => { over = r; });
    const end = (how) => {
      if (cards.get(k) !== me) return;
      clearTimeout(timer); clearTimeout(next); cards.delete(k); o.signWaits.drop(x.task, key);
      const old = id; id = '';
      o.answer(old, { done: 'done', gone: 'refresh' }[how] || 'stop');
      if (how === 'no' && x.stopped && ![...cards.keys()].some((y) => y.endsWith(` ${x.what}`))) x.stopped();
      over(how);
      if (!waiting && how === 'done') o.lateSaid(x.task, x.said, `[${x.said}: the user did, from the card you left open.]\n\n[From Pylon: ${x.next || 'run your pyl cloud command again, and carry on.'}]`);
    };
    const open = async () => { try { await x.open(); } catch (e) { key.fault = e.message; } show(); look(); }; // (looked at from now on as often as an open page is)
    const show = () => {
      if (cards.get(k) !== me) return;
      const v = x.view(), detail = [key.fault, v.detail].filter(Boolean).join(' '), now = JSON.stringify([v, detail]);
      if (now === drawn) return;
      drawn = now;
      const old = id, card = { task: x.task, type: 'signin', tone: 'needs', from: '', state: '', title: v.title, detail, plain: true, ...(v.rows && { rows: v.rows }), mac: v.mac, said: { done: x.done, stop: 'You chose Not now' },
        buttons: [...(v.label ? [{ id: 'go', label: v.label, primary: true }] : []), { id: 'stop', label: 'Not now' }] };
      id = o.prompt(card, (c) => {
        if (c === 'refresh' || !id) return;
        if (c !== 'go') { end('no'); return; }
        key.fault = ''; drawn = ''; show(); open(); // (the card stays)
      });
      o.signWaits.set(x.task, { id, card, key });
      if (old) o.answer(old, 'refresh');
      o.sendPages('tasks', null);
    };
    const look = async () => {
      clearTimeout(next);
      if (cards.get(k) === me && x.gone && x.gone()) { end('gone'); return; }
      if (looking || cards.get(k) !== me) return;
      looking = true;
      let ok = false; try { ok = await x.ready(); } catch (e) { /* no answer now: looked at again */ }
      looking = false;
      if (x.gone && x.gone()) { end('gone'); return; }
      if (ok) { end('done'); return; }
      show();
      if (x.every && cards.get(k) === me) { next = setTimeout(look, x.every()); next.unref(); }
    };
    const timer = setTimeout(() => end('later'), Math.min(x.lasts || o.approvalWait(), 2 ** 31 - 1));
    const join = (s) => { waiting++; if (s) s.addEventListener('abort', () => { waiting--; if (o.calledOff(x.task)) end('no'); }, { once: true }); };
    const me = { wait: done, join, look };
    cards.set(k, me);
    join(x.signal);
    show(); look();
    if (!x.still && o.idle() < AT_IT) open();
    return done;
  }
  const where = () => { const m = o.mac(); return m ? ` on ${m}` : ''; };
  return { wait, where, look: () => { for (const c of [...cards.values()]) c.look(); } };
}

module.exports = { makeCards };
