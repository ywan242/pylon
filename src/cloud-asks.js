'use strict';
// What pyl cloud needs the user for: signing in to their Pylon account, a card on it, a higher limit (docs/ACCOUNT.md). Each is
// done on a page in their browser. A card in the agent's conversation (account-card.js) opens it and waits.
const { Refused, place } = require('./account');
const { money } = require('./cloud-words');

// o: { account, cloud, open(url): in the user's browser, polls: how often a page is looked at (tests), cards: account-card.js's }
function makeAsks(o) {
  const { account, cloud } = o;
  const can = (ctx) => !!o.cards && !!ctx.task; // (a command outside a conversation has no card: the page only opens)
  const bills = (more) => cloud.get('payment', 'bills', {}, more);

  // Signed in, or the user is asked to, on Identity's page in their browser; the command waits for it. Several wait for the same one.
  async function signedIn(ctx) {
    if (account.in()) return;
    let ok = false;
    if (can(ctx)) {
      const way = () => { const s = account.state(); return s.step && s.address ? 'typed' : s.step ? 'browser' : ''; };
      const how = await stands(ctx, { what: 'sign-in', said: 'Signed in to my Pylon account', done: 'You signed in',
        view: () => ({ browser: { title: `Finish signing in to Pylon in your browser${o.cards.where()}`, detail: 'The agent goes on once you’re in.', label: 'Open again' }, typed: { title: 'Finish signing in to your Pylon account', detail: 'You began with your email address.' } }[way()]
          || { title: 'Sign in to your Pylon account', detail: `${account.state().fault ? `${account.state().fault} ` : ''}Agents rent websites, servers and storage with it.`, label: 'Sign in' }),
        open: () => (way() === 'typed' ? null : account.begin({ agent: true })), ready: () => !!account.in(), stopped: () => account.cancel({ agent: true }) });
      if (how === 'later') throw new Refused('not_yet', 'The user hasn’t signed in to their Pylon account yet. Try again later.');
      if (account.in()) return;
      throw new Refused('not_in', 'The user doesn’t want to sign in to their Pylon account now. Don’t ask again: go on without it, or say what you can’t do.');
    }
    if (ctx.onWait) ctx.onWait('sign-in');
    try { if (!account.state().step) await account.begin(); ok = await account.over(ctx.signal); } finally { if (ctx.onResume) ctx.onResume(ok); }
    if (!ok) throw new Refused('not_in', `The user isn’t signed in to their Pylon account, which this needs. ${account.state().fault || 'They stopped.'} Don’t ask again unless they want it.`);
  }
  // Waits at a card in the agent's conversation until the user has done it, or won't. here: the click itself does it, no page opens on this Mac.
  async function stands(ctx, x) {
    if (ctx.onWait) ctx.onWait('sign-in');
    try { return await o.cards.wait(Object.assign({ task: ctx.task, signal: ctx.signal, ...x }, { view: () => { const v = x.view(); return Object.assign(v, { mac: x.here ? `${v.title} ${v.detail}` : `${v.title.replace(o.cards.where(), '').replace(/\?$/, '')}, on {mac}. ${v.detail}` }); } })); } finally {
      if (ctx.onResume) ctx.onResume();
      // (Its command ran out of time: the agent hears it and runs it again, so this one may not go on and do it too.)
      if (ctx.signal && ctx.signal.aborted) throw new Refused('not_yet', 'The command was over before the user had done it.');
    }
  }
  // What can't be taken back is only done on the user's own click. act(): does it, and it counts as theirs; no: what an agent hears when it isn't.
  // detail and no may be functions: what they say can change while it stands.
  // → act's answer, or null when a card that was there from an earlier command did it
  async function sure(ctx, { act, title, detail, label, no, ...x }) {
    const now = (t) => (typeof t === 'function' ? t() : t);
    if (!can(ctx)) throw new Refused('not_yet', `Only the user can say that, on a card in a conversation. ${now(no)}`);
    let r = null, busy = false, lost = null;
    const how = await stands(ctx, { ...x, still: true, here: true, view: () => ({ title, detail: now(detail), label }), ready: () => !!r, gone: () => !!lost,
      open: async () => { if (busy || r) return; busy = true; try { r = await act(); } catch (e) { if (e.word === 'not_found') lost = e; throw e; } finally { busy = false; } } });
    if (how === 'done') return r;
    throw how === 'no' ? new Refused('not_in', `The user doesn’t want that. ${now(no)} Don’t ask again.`) : lost || new Refused('not_yet', `The user hasn’t answered yet. ${now(no)}`);
  }
  // Is what a card is about settled? e: { id, name }; well(x): it is, as the thing stands now. → ready() for the card, and lost(): it's gone, so
  // nobody settled anything.
  function about(e, well) {
    let lost = false;
    return { lost: () => lost, ready: async () => {
      let x; try { x = await cloud.get('cloud', 'show', { name: e.name }); } catch (y) { if (y.word !== 'not_found') throw y; }
      lost = !x || x.id !== e.id || x.state === 'copy';
      return !lost && x.state !== 'removing' && well(x); // (on its way out: not settled, and not gone yet)
    } };
  }
  // A page of Payment's only for a person. Its address isn't told: who has it can use it.
  async function open(r) {
    if (!place(String(r.page || '').split(/[?#]/)[0])) throw new Refused('wrong_answer', 'The service gave no page to open.');
    await o.open(r.page);
  }
  // A card for such a page. page(): makes one; title, doing (the title once it's open), detail, label: the card's; ready(): is it done.
  async function onPage(ctx, { page, title, doing = title, detail, label, ...x }) {
    let opened = 0;
    return stands(ctx, { ...x, view: () => (opened ? { title: `${doing} in your browser${o.cards.where()}`, detail: x.after || 'The agent goes on once it’s done.', label: 'Open again' } : { title, detail, label }),
      open: async () => { await open(await page()); opened = Date.now(); },
      every: () => (opened && Date.now() - opened < 30 * 60000 ? o.polls || 3000 : 60000) }); // (its page is good for half an hour)
  }
  const cardPage = (more) => cloud.change('payment', 'pages', { for: 'card' }, more);
  // A card on the account, or another when the bill isn't paid (unpaid). Payment charges that bill as soon as it's in.
  const card = (ctx, { unpaid, still, ...x }) => onPage(ctx, { what: 'card', said: unpaid ? 'Paid the bill of my Pylon account' : 'Put a card on my Pylon account', done: unpaid ? 'The bill is paid' : 'You put in a card', label: unpaid ? 'Change the card' : 'Add a card', still,
    title: unpaid ? 'Your last Pylon bill isn’t paid' : 'Put a card on your Pylon account', doing: unpaid ? 'Change the card' : 'Put in your card',
    detail: unpaid ? 'The card was refused. What the agent orders has to wait for it.' : 'What the agent orders has a monthly fee.', page: cardPage,
    ready: async () => { const b = await bills(); return !!b.card && (!unpaid || b.state === 'fine'); }, ...x });

  const limits = async (more) => (await cloud.get('payment', 'limits', {}, more)).limits || [];
  const setLimit = (agent, to, more) => cloud.change('payment', 'limits', { jkt: account.key().jkt, ...(agent && { agent }), limit_micros: to }, more);
  const isAt = async (agent, to) => { const jkt = account.key().jkt, l = (await limits()).find((x) => x.jkt === jkt && (x.agent || '') === (agent || '')); return !l || l.limit_micros === null || l.limit_micros >= to; };
  // A higher limit of this Pylon, or of one of its agents. first: the page that was made already.
  const limit = (ctx, { agent, to, first, ...x }) => onPage(ctx, { what: `limit ${agent || ''} ${to}`, said: 'Raised the limit', done: 'You raised the limit', label: 'Raise the limit',
    title: `Let ${agent || 'this Pylon'} cost up to ${money(to)} a month`, doing: `Confirm ${money(to)} a month`, detail: '',
    page: async () => { const p = first || await setLimit(agent, to); first = null; return p; }, ready: () => isAt(agent, to), ...x });

  // What a refusal needs of the user: → a function that asks for it at a card, or null. e: { word or why, needs }
  function helps(e) {
    const n = e.needs || {}, l = n.limit, missing = n.missing_micros ?? (l || {}).missing_micros;
    if (e.word === 'no_card' || e.word === 'card_failed') return (ctx, x) => card(ctx, { unpaid: e.word === 'card_failed', ...x });
    if (e.word !== 'limit_reached' || !l || !(missing > 0) || (l.jkt && l.jkt !== account.key().jkt)) return null;
    return (ctx, x) => limit(ctx, { agent: l.agent || '', to: l.limit_micros + missing, detail: `What the agent orders costs ${money(missing)} a month more than the limit of ${money(l.limit_micros)} leaves.`, ...x });
  }
  // A change that may cost something: what stands in its way is put to the user, and it goes again.
  async function buy(path, content, ctx) {
    for (let n = 0, was = ''; ; n++) {
      try { return await cloud.buy(path, content, { signal: ctx.signal }); } catch (e) {
        const help = can(ctx) && n < 5 && helps(e);
        if (!help) throw e;
        const how = await help(ctx, { still: was === e.word }); // (they were just on that page)
        was = e.word;
        const not = path === 'new' ? 'Nothing was ordered.' : 'Nothing was changed.';
        if (how !== 'done') throw how === 'no' ? new Refused('not_in', `${e.message} The user doesn’t want to do that now. ${not} Don’t ask again: say what it needs, and go on with the rest.`) : new Refused('not_yet', `${e.message} The user hasn’t done it yet. ${not} Try again later.`);
      }
    }
  }
  // A thing that needs a tier it may not have (Cloud's event move_stopped): a card until that's settled. Cloud tries again by itself.
  // ready(): has it moved, or does it need it no longer; gone(): they signed out. → what account-card.js's wait gives, or null: nothing the user could do here.
  function move(task, e, ready, gone) {
    const help = helps({ word: e.why, needs: e.needs }), t = e.next_tier || {}, on = (s) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
    if (!help) return null;
    const why = { no_card: 'there’s no card on your account', card_failed: 'your last bill isn’t paid', limit_reached: `it needs a limit of ${money(((e.needs || {}).limit || {}).limit_micros + (e.needs || {}).missing_micros)} a month` }[e.why];
    return help({ task }, { what: `move ${e.id} ${t.tier}`, still: true, lasts: Infinity, title: `${e.name} needs ${t.tier}, ${Number(t.month_micros) ? `${money(t.month_micros)} a month` : 'free'}`, after: 'It moves by itself once it’s done.',
      detail: `It has outgrown ${e.tier}, and ${why}. ${e.then === 'nothing_new' ? 'It takes nothing new' : 'It pauses'} from ${on(e.until)}.`, said: 'Done', done: `${e.name} goes on`, ready, gone });
  }
  // The bank wants them to confirm what a new thing costs: a card that opens that page. It runs by itself once that's done.
  // e: { id, name, say, until }; gone(): as above. still: no command waits for it, so it isn't opened by itself.
  const bank = (ctx, e, ready, gone, still) => onPage(ctx, { what: `bank ${e.id}`, title: `Confirm the payment for ${e.name}`, doing: `Confirm the payment for ${e.name}`, after: 'It runs by itself once it’s done.', detail: `${String(e.say || 'Your bank asks you to.').slice(0, 200)} Otherwise it’s removed after an hour, and costs nothing.`,
    label: 'Confirm', page: cardPage, said: `Confirmed the payment for ${e.name}`, done: 'You confirmed the payment', next: `${e.name} runs by itself now, so don’t order it again. pyl cloud show ${e.name} says how it is.`, lasts: Math.max(1000, Date.parse(e.until) - Date.now() || 3600000), ready, gone, still });
  return { can, bank, sure, about, stands, bills, allowed: isAt, signedIn, open, cardPage, card, limits, setLimit, limit, buy, move };
}

module.exports = { makeAsks };
