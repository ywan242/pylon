'use strict';
// A turn's line, or a step in it, opened near the end of a conversation (docs/DESIGN-SYSTEM.md, "What an agent did"): what opened would
// lie under the row and the box, so the conversation goes up as far as that needs, never so far that what was clicked leaves the top.
// Closed, it goes back, unless the user scrolled meanwhile, and never past what was clicked. For the Mac's page (fold.js) and the phone (phone/fold.js) alike.
// o: { view(): what scrolls, holder(): what the rows are in, atEnd(), glide(px), rise(px): as something clicked moves it, and as what the agent adds does (words.js), tight(): no room is kept at its end (sentmove.js), line(key), last(key, end): end(the list's last element, the words after it or null), null when nothing is open, on(key): it's at work }
function openView(o) {
  // What's open, lines and steps: its key → { by: how far it went up for it, end: it was at the end then, hand: how often the user had
  // scrolled then }; of a line also { at: where it stands, tail: at the end, seen: the end of its list is in view }.
  const L = new Map(), S = new Map(), TOP = 8;
  let hands = 0, busy = false;
  // Where it stands in the view, whatever is still on its way there.
  const down = (el) => { let n = 0; for (let x = el; x; x = x.offsetParent) n += x.offsetTop; return n; };
  const y = (el) => down(el) - down(o.view()) - o.view().scrollTop, bottom = (el) => y(el) + el.offsetHeight;
  const left = () => { const v = o.view(); return v.scrollHeight - v.clientHeight - v.scrollTop; };
  // Where the row over the box begins, and 20px: as far down as the conversation's own end stands.
  function low() {
    const h = o.holder(), s = getComputedStyle(h), r = h.querySelector('.rowroom'), n = r ? r.offsetHeight : 0;
    return o.view().clientHeight - parseFloat(s.paddingBottom) - (n ? n + (parseFloat(s.rowGap) || 0) : 0);
  }
  // How far down a line's list must show: the newest words under it whole, of an answer its first line.
  const last = (k) => o.last(k, (l, say) => (!say ? bottom(l) : say.matches('.past') ? bottom(say) : Math.min(bottom(say), y(say) + (parseFloat(getComputedStyle(say).lineHeight) || 24))));
  // → how far it went
  function show(el, to) {
    const v = o.view(), was = v.scrollTop, n = Math.min(to - low(), y(el) - TOP);
    if (n > 0.5) v.scrollTop += n;
    return v.scrollTop - was;
  }
  // Before anything is drawn anew: whether the user scrolled since the last time.
  function before() { if (!busy && [...L].some(([k, r]) => { const el = o.line(k); return el && Math.abs(y(el) - r.at) >= 3 && !(r.tail && o.atEnd()); })) hands++; }
  // Drawn, and scrolled as it is now.
  function after() {
    if (busy) return;
    for (const [k, r] of L) {
      const el = o.line(k);
      if (!el || el.getAttribute('aria-expanded') !== 'true') { L.delete(k); continue; }
      const end = last(k);
      r.at = y(el); r.tail = left() < 40; r.seen = end !== null && end <= low() + 2;
    }
  }
  // New steps in a list that's open at work: its end stays in view.
  function follow() {
    if (busy) return;
    let n = 0;
    for (const [k, r] of L) {
      const el = o.line(k), end = el && r.hand === hands && r.seen && o.on(k) && el.getAttribute('aria-expanded') === 'true' ? last(k) : null, by = end === null ? 0 : show(el, end);
      r.by += by; n += by;
    }
    if (n) o.rise(n);
    after();
  }
  // Something is opened or closed. key: the line it is, or is in; step: the key of a step in it; el, get(): what was clicked, before and
  // after; on: it opens; draw(): it's drawn, and what was clicked put back where it was.
  function turn({ key, step, el, get, on, draw }) {
    before();
    const all = step === undefined ? L : S, k = step === undefined ? key : step, from = y(el), was = all.get(k), now1 = { by: 0, end: o.atEnd(), hand: hands };
    if (step === undefined) S.clear(); else if (!L.has(key)) L.set(key, { ...now1 });
    busy = true;
    try { draw(); } finally { busy = false; }
    const now = get(), v = o.view(), top = v.scrollTop;
    all.delete(k);
    if (!now) return;
    if (on) {
      const end = step === undefined ? last(key) : bottom(insideOf(now));
      all.set(k, now1);
      if (end !== null) now1.by = show(now, end);
    } else if (was && was.hand === hands) {
      if (was.end) { o.tight(); v.scrollTop = v.scrollHeight; } else v.scrollTop -= was.by;
      const up = y(now) - TOP;
      if (up < 0) v.scrollTop += up; // (a long answer came in below meanwhile: the end is too far, what was clicked stays in view)
    }
    if (step !== undefined && L.has(key)) L.get(key).by += v.scrollTop - top;
    if (Math.abs(from - y(now)) > 1) o.glide(from - y(now));
    after();
  }
  return { turn, before, follow, after, clear: () => { L.clear(); S.clear(); } };
}
// What a step shows once it's opened.
function insideOf(b) { const n = b.nextElementSibling; return n && n.matches('.wlin, .dl') ? n : b.closest('.fm-msg') || b.closest('.wst'); }
if (typeof module !== 'undefined') module.exports = { openView };
