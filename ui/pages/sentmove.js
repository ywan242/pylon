'use strict';
// A message sent while the agent writes (docs/DESIGN-SYSTEM.md, "Motion rules"): the Mac's page and the phone's. The words over it get
// longer line by line; it stays where it is, at the end, and they come up from behind it. And the conversation at its end never goes
// back down: the line under a message that waited ("Queued") leaves its room until what comes next takes it.
// o: { holder: what moves (its lower border is that room), rows(): what may stay so, now(): what moves gets to this moment, even(): how far it still has to go at the even speed (glider, words.js), pace(px): that speed for so far, still }
const SENT_ROOM = 64; // (more than a few lines gone is something else: a message taken back)
function sentMover(o) {
  const M = { on: new Map(), room: 0 }; // on: element → how much of what's still to go it doesn't go along with
  // What each is known by from one drawing to the next: its words (the second that says the same: 2), and a line under a message by that message.
  function keyed() {
    const n = {}, l = [];
    let last = '';
    for (const el of o.rows()) {
      const k = el.matches('.meta') ? `under ${n[last]} ${last}` : (last = (el.querySelector('.you') || el).textContent);
      n[k] = (n[k] || 0) + 1; l.push([`${n[k]} ${k}`, el]);
    }
    return l;
  }
  const top = (el) => (el.querySelector('.you') || el).getBoundingClientRect().top;
  const up = (el) => Math.max(0, Math.min(M.on.get(el) || 0, o.even()));
  // It moved: these don't.
  function put() { for (const el of M.on.keys()) { const n = up(el); el.style.translate = n ? `0 ${-n}px` : ''; if (!n) M.on.delete(el); } }
  function end() { for (const el of M.on.keys()) el.style.translate = ''; M.on.clear(); }
  const tall = () => o.holder().offsetHeight;
  function room(px) { M.room = px; o.holder().style.borderBottom = px ? `${px}px solid transparent` : ''; }
  // Before something changes.
  function was() {
    o.now();
    return { tall: tall(), l: new Map(keyed().map(([k, el]) => [k, top(el)])) };
  }
  // It changed, and isn't scrolled yet. goes: more is to come.
  function keep(w, goes) {
    const less = w.tall - tall();
    if (!goes) { if (M.room) room(0); } else if (less > 0 && less <= SENT_ROOM) room(M.room + less); else if (less && M.room) room(Math.max(0, less > 0 ? 0 : M.room + less));
  }
  // It's scrolled, and what's left to go is set: one that was there stays where it was, as far as that's what moves it. Put elsewhere in
  // the conversation (taken up, or a line came over it), it goes there by itself, evenly too. closer: how much closer the rest started.
  function go(w, closer = 0) {
    if (o.still()) { end(); return; }
    const had = new Map([...M.on.keys()].map((el) => [el, up(el)])), on = new Map();
    for (const [k, el] of keyed()) {
      if (!w.l.has(k)) continue;
      const off = w.l.get(k) - top(el) - (had.get(el) || 0), n = Math.max(0, Math.min(o.even(), -off)), own = off > 0 ? Math.max(0, off - closer) : off + n;
      if (n > 0.3) on.set(el, n);
      if (Math.abs(own) > 1) { const y = Math.max(-innerHeight, Math.min(innerHeight, own)); el.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], Math.abs(y) / o.pace(y) * 1000); }
    }
    for (const el of had.keys()) if (!on.has(el)) el.style.translate = '';
    M.on = on; put();
  }
  return { was, keep, go, put, end, room };
}
if (typeof module !== 'undefined') module.exports = { sentMover };
