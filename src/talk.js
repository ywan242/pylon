'use strict';
// Can the user talk to Pylon? Known before a call, so none is begun that ChatGPT refuses: no microphone, no Codex. Looked
// at when Pylon starts and whenever Codex's sign-in changes; asking costs nothing. Pure: talk-main.js hands in what it asks.
//   none       Codex isn't on this Mac
//   signedout  it isn't signed in
//   apikey     it's signed in with something else than ChatGPT: voice isn't in that
//   noplus     its ChatGPT plan has no voice (docs/VOICE.md), or a call was refused for that
const LINES = { none: 'Voice needs Codex, signed in with ChatGPT.', signedout: 'Voice needs Codex, signed in with ChatGPT.', apikey: 'Voice needs Codex signed in with ChatGPT.', noplus: 'Voice needs ChatGPT Plus or more on your Codex sign-in.' };
const NO_VOICE = new Set(['free', 'go']);
// A call refused for its plan, while Codex says the plan is right: believed so long, then a call may try again.
const REFUSED_MS = 3600000;

// find() → Codex; auth(c) → { signedIn, method, detail } (codexAuth); account(c, fresh) → { type, plan, who } (codex-account.js).
// changed(): the answer is another one; other(): another account than before, so a Codex that runs has the old one.
function setUp({ find, auth, account, changed, other, trace }) {
  let is = null, no = null, doing = null, next = null, lookedAt = 0, freshAt = 0, was = '', timer = null;
  const why = () => (!is ? '' : is.why || (no && Date.now() - no.at < REFUSED_MS ? no.why : ''));
  // ready: null while Pylon hasn't looked yet.
  const view = () => { const w = why(); return { ready: is ? !w : null, why: w, line: LINES[w] || '' }; };
  // Not when it's only let through, for want of an answer.
  const sure = () => !!is && !is.unsure;
  const tell = () => { const s = JSON.stringify([view(), sure()]); if (s === was) return; was = s; trace(is && !why() ? 'ready' : `not ready: ${why()}`); changed(); };
  async function read(fresh) {
    const c = await find();
    if (!c || !c.ok) return { why: 'none' };
    const a = await auth(c);
    // (No answer isn't a no: what it said last holds, and when it said nothing yet, the call itself will.)
    if (!a.signedIn) return /not logged in/i.test(a.detail || '') ? { why: 'signedout' } : { why: '', unsure: true };
    if (a.method === 'API key') return { why: 'apikey' };
    let x = await account(c, fresh).catch(() => null);
    // Its plan as it was at the sign-in: asked of ChatGPT before it's held against them.
    if (x && !fresh && NO_VOICE.has(x.plan) && Date.now() - freshAt > 5 * 60000) { fresh = true; x = await account(c, true).catch(() => x); }
    if (fresh) freshAt = Date.now();
    if (!x) return { why: '', unsure: !!is && is.why === 'noplus' }; // (signed in with ChatGPT, that much is sure)
    return { why: x.type && x.type !== 'chatgpt' ? 'apikey' : NO_VOICE.has(x.plan) ? 'noplus' : '', who: x.who };
  }
  async function once(o) {
    let r;
    try { r = await read(o.fresh); } catch (e) { trace('couldn’t look:', e.message); r = is || { why: '' }; }
    lookedAt = Date.now();
    if (r.unsure) r = is && !o.signed && !o.anew ? is : { why: '', unsure: true };
    // (An account that couldn't be told is taken for the one before.)
    const moved = is && ((is.why === '') !== (r.why === '') || is.why !== r.why || (is.who && r.who && is.who !== r.who));
    if (r.who === undefined && is && !moved) r.who = is.who;
    is = r;
    if (moved || o.signed) { no = null; other(); }
    tell();
    return view();
  }
  // One at a time; asked while it looks, it looks once more after (what it reads may be from before).
  function look(o) {
    o = o || {};
    if (!doing) { doing = once(o).finally(() => { doing = null; }); return doing; }
    if (!next) { const x = next = { o: {} }; x.p = doing.then(() => { next = null; return look(x.o); }); }
    Object.assign(next.o, o);
    return next.p;
  }
  return { look, view, sure,
    // For a start: as it's known, or as soon as it is.
    ask: async () => (is ? view() : look()),
    // The user looks at Pylon again, maybe back from ChatGPT's page: what stands in the way may be gone.
    seen: () => { if (why() && !doing && Date.now() - lookedAt > 60000) look({ fresh: is.why === 'noplus' && Date.now() - freshAt > 5 * 60000 }).catch(() => {}); },
    // They say it's in order now: a refusal counts no more, and the plan is asked for again.
    again: () => { no = null; return look({ anew: true, fresh: !!is && !['none', 'signedout'].includes(is.why) }); },
    refused: (w) => { if (w === 'noplus') { no = { why: w, at: Date.now() }; clearTimeout(timer); timer = setTimeout(tell, REFUSED_MS + 1000); if (timer.unref) timer.unref(); tell(); } else look().catch(() => {}); } };
}

module.exports = { setUp, LINES };
