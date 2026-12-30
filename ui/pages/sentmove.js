'use strict';
// A message sent while the agent writes (docs/DESIGN-SYSTEM.md, "Motion rules"): the Mac's page and the phone's. The words over it get
// longer line by line; it stays where it is, at the end, and they come up from behind it. And the conversation at its end never goes
// back down: the line under a message that waited ("Queued") leaves its room until what comes next takes it.
// o: { holder: what glides (its lower border is that room), rows(): what may stay so, now(): what glides gets to this moment, spring, beat, still }
const SENT_ROOM = 64; // (more than a few lines gone is something else: a message taken back)
const SENT_FAR = 200; // (more than a window's height came at once: it glides with the rest)
function sentMover(o) {
  const M = { on: new Map(), raf: 0, at: 0, room: 0 }; // on: element → { y, v }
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
  const put = () => { for (const [el, m] of M.on) el.style.translate = m.y ? `0 ${m.y.toFixed(2)}px` : ''; };
  function step(now) {
    const dt = Math.max(0, now - M.at) / 1000;
    M.at = Math.max(M.at, now);
    for (const m of M.on.values()) [m.y, m.v] = o.spring(m.y, m.v, dt);
  }
  function tick(now) {
    M.raf = 0; step(now);
    for (const [el, m] of M.on) if (!el.isConnected || Math.abs(m.y) < 0.3) { el.style.translate = ''; M.on.delete(el); }
    put();
    if (M.on.size) M.raf = requestAnimationFrame(tick);
  }
  function end() { cancelAnimationFrame(M.raf); for (const el of M.on.keys()) el.style.translate = ''; M.on.clear(); M.raf = 0; }
  const tall = () => o.holder().offsetHeight;
  function room(px) { M.room = px; o.holder().style.borderBottom = px ? `${px}px solid transparent` : ''; }
  // Before something changes.
  function was() {
    const now = o.beat();
    o.now();
    if (M.raf && now - M.at > 200) end(); // (no frames for a while)
    if (M.raf) { step(now); put(); }
    return { tall: tall(), now, l: new Map(keyed().map(([k, el]) => [k, { y: top(el), m: M.on.get(el) }])) };
  }
  // It changed, and isn't scrolled yet. goes: more is to come.
  function keep(w, goes) {
    const less = w.tall - tall();
    if (!goes) { if (M.room) room(0); } else if (less > 0 && less <= SENT_ROOM) room(M.room + less); else if (less && M.room) room(Math.max(0, less > 0 ? 0 : M.room + less));
  }
  // It's scrolled, and what's left to glide is set.
  function go(w) {
    if (o.still()) { end(); return; }
    const had = new Map(M.on);
    M.on.clear();
    for (const [k, el] of keyed()) {
      const a = w.l.get(k), b = had.get(el);
      if (!a) continue;
      const y = a.y - top(el) + (b ? b.y : 0);
      if (Math.abs(y) >= 0.3 && Math.abs(y) < SENT_FAR) M.on.set(el, { y, v: a.m ? a.m.v : 0 });
    }
    for (const el of had.keys()) if (!M.on.has(el)) el.style.translate = '';
    put();
    if (M.on.size && !M.raf) { M.at = w.now; M.raf = requestAnimationFrame(tick); }
  }
  return { was, keep, go, end, room };
}
if (typeof module !== 'undefined') module.exports = { sentMover };
