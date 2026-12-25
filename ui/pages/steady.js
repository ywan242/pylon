'use strict';
// A card that has just come, or was moved by one that did, takes no click for a moment: the click was
// meant for what was there before. (A scroll moves cards too, but by the user's own hand.)
// sel: the cards; key(el): which one it is, also after it's drawn again. → held(el)
const STEADY_MS = 700;
function steady(sel, key) {
  const at = new Map();
  const look = (moved) => {
    const l = document.querySelectorAll(sel), seen = new Set();
    if (!l.length && !at.size) return;
    for (const el of l) {
      const k = key(el), y = el.getBoundingClientRect().top, was = at.get(k);
      seen.add(k);
      if (!was || (moved && Math.abs(was.y - y) > 3)) at.set(k, { y, since: performance.now() }); else was.y = y;
    }
    for (const k of at.keys()) if (!seen.has(k)) at.delete(k);
  };
  new MutationObserver(() => look(true)).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  for (const ev of ['scroll', 'resize']) window.addEventListener(ev, () => look(false), { capture: true, passive: true });
  return (el) => { const a = at.get(key(el)); return !!a && performance.now() - a.since < STEADY_MS; };
}
if (typeof module !== 'undefined') module.exports = { steady };
