'use strict';
// Where an agent's newest words stand while it works (docs/DESIGN-SYSTEM.md, "What an agent did"; drawn in "A conversation at work",
// "1. In one place, moving"): the next ones take the place of those before, right under the line that says it's working. For the
// Mac's page (fold.js) and the phone (phone/fold.js) alike. Which words are there, how long at least, and how they change places.
const PLACE = {
  hold: 800, // words stay this long at least, from when all of them are there; then the newest, those in between never show
  ms: 360, up: 24, // (as far as they go, or as they're high)
  most: 240, // the room kept for words that are still being written, as high as those before them
  spring: 'cubic-bezier(0.25, 0.2, 0.15, 0.95)', out: 'cubic-bezier(0.2, 0.8, 0.2, 1)', in: 'cubic-bezier(0.4, 0, 1, 1)',
};
// o: { line(turn): its element, words(k): theirs, null when they aren't drawn, clip(): what a line that goes is left in, again(): draws anew, grows(k): more of these is still being written, less, still (words.js) }
// turn: which turn it is; k: which words, null for none.
function placer(o) {
  const P = { turn: null, k: null, since: 0, t: 0, came: false };
  const picked = () => { const s = getSelection(), el = P.k !== null && o.words(P.k); return !!el && !s.isCollapsed && el.contains(s.anchorNode); };
  // Another turn: nothing of the one before is waited for.
  function turn(x) { if (P.turn === x) return; clearTimeout(P.t); Object.assign(P, { turn: x, k: null, since: 0, came: P.turn !== null && x !== null }); }
  // Whether these may stand there now. Not yet: it's drawn again when they may.
  function may(k) {
    if (P.k === null || P.k === k) return true;
    const left = P.since + PLACE.hold - performance.now(), sel = picked();
    if (left <= 0 && !sel) return true;
    clearTimeout(P.t); P.t = setTimeout(o.again, Math.max(left, sel ? 400 : 0) + 5);
    return false;
  }
  function put(k) { if (P.k === k) return; P.k = k; P.since = performance.now(); }
  // The same words, by another name.
  function named(k, now) { if (P.k === k) P.k = now; }
  // All of them are there.
  function whole(k) { if (P.k !== k || k === null) return; P.since = performance.now(); const el = o.words(k); if (el) el.style.minHeight = ''; }

  const box = (el) => { const r = el && el.getBoundingClientRect(); return r && r.height ? r : null; };
  // Before it's drawn.
  function was() {
    const line = P.turn !== null && o.line(P.turn), l = box(line), el = P.k !== null && o.words(P.k), w = box(el);
    return { turn: P.turn, k: P.k, l, text: l && line.querySelector('span').textContent, line: l && line.cloneNode(true), mark: l && line.querySelector('svg') && line.querySelector('svg').getBoundingClientRect().left - l.left,
      w, el: w && el, copy: w && el.textContent ? el.cloneNode(true) : null, look: w && (({ font, color, letterSpacing, whiteSpace }) => ({ font, color, letterSpacing, whiteSpace }))(getComputedStyle(el)) };
  }
  // It's drawn, and not scrolled yet: words still being written have at least the room of those before them, so nothing goes up and down.
  function room(a) {
    const el = a && a.w && a.turn === P.turn && a.k !== P.k && P.k !== null && !o.words(a.k) && o.words(P.k);
    if (el && o.grows(P.k)) el.style.minHeight = `${Math.min(a.w.height, PLACE.most)}px`;
  }
  // It's where it will be.
  function go(a) {
    const came = P.came;
    P.came = false;
    if (!a || document.hidden) return;
    // (Under a message that's on its way up to its place: once that's there.)
    if (a.turn !== P.turn) { const l = came && !o.less() && o.line(P.turn); if (l) l.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: PLACE.ms }); return; }
    const line = o.line(P.turn), el = P.k !== null ? o.words(P.k) : null, lo = o.less(), anim = (x, f, how) => x.animate(f, { fill: 'backwards', easing: PLACE.spring, ...how });
    if (a.l && !line) { // (nothing had to be done for it: no line)
      const c = o.clip(), r = c.getBoundingClientRect(), x = a.line;
      x.removeAttribute('data-turn'); x.removeAttribute('data-fold'); x.setAttribute('aria-hidden', 'true');
      x.style.cssText = `position:absolute;margin:0;pointer-events:none;left:${a.l.left - r.left}px;top:${a.l.top - r.top}px`;
      c.append(x); leave(x, anim(x, [{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: PLACE.in, fill: 'forwards' }));
      const d = el && a.w && a.k === P.k ? a.w.top - el.getBoundingClientRect().top : 0;
      if (Math.abs(d) > 0.5 && !lo) anim(el, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: PLACE.ms });
      return;
    }
    if (a.l && line && !lo) {
      const s = line.querySelector('span'), m = line.querySelector('svg');
      if (s.textContent !== a.text) {
        const old = s.cloneNode(); old.textContent = a.text; old.setAttribute('aria-hidden', 'true');
        old.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
        line.append(old); leave(old, anim(old, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }], { duration: 100, easing: PLACE.in, fill: 'forwards' }));
        anim(s, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, delay: 60, easing: PLACE.out });
        const d = m && a.mark ? a.mark - (m.getBoundingClientRect().left - line.getBoundingClientRect().left) : 0;
        if (Math.abs(d) > 0.5) m.animate([{ translate: `${d}px 0` }, { translate: 'none' }], { duration: PLACE.ms, easing: PLACE.spring });
      }
    }
    if (a.k === P.k || !a.copy || lo || o.words(a.k) || (el && el === a.el) || (line && line.getAttribute('aria-expanded') === 'true')) return;
    // Up and out, in their own place, which goes with the line; the new ones come from below into theirs.
    if (line && a.l) {
      const w = document.createElement('div'), up = Math.min(PLACE.up, a.w.height);
      w.setAttribute('aria-hidden', 'true'); a.copy.removeAttribute('data-saying'); a.copy.removeAttribute('data-i');
      w.style.cssText = `position:absolute;overflow:hidden;pointer-events:none;left:${a.w.left - a.l.left}px;top:${a.w.top - a.l.top}px;width:${a.w.width}px;height:${a.w.height}px`;
      Object.assign(w.style, a.look); a.copy.style.cssText = 'margin:0;max-width:none;transition:none;color:inherit;min-height:0';
      w.append(a.copy); line.append(w);
      leave(w, anim(a.copy, [{ opacity: 1, transform: 'none' }, { opacity: 0, offset: 0.4 }, { opacity: 0, transform: `translateY(${-up}px)` }], { duration: PLACE.ms, fill: 'forwards' }));
    }
    if (el && el.textContent) {
      const d = Math.min(PLACE.up, el.offsetHeight);
      anim(el, [{ opacity: 0, transform: `translateY(${d}px)`, clipPath: `inset(-4px -12px ${d}px)` }, { opacity: 0, offset: 0.12 }, { opacity: 1, transform: 'none', clipPath: 'inset(-4px -12px -4px)' }], { duration: PLACE.ms });
    }
  }
  // (By the clock: off screen no frames are drawn, and an animation wouldn't end.)
  function leave(x, a) { const t = setTimeout(() => x.remove(), a.effect.getTiming().duration + 40); a.onfinish = a.oncancel = () => { clearTimeout(t); x.remove(); }; }
  return { turn, may, put, named, whole, was, room, go, k: () => P.k, clear: () => turn(null) };
}
if (typeof module !== 'undefined') module.exports = { placer };
