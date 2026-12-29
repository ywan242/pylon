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
// A card in the place of one just answered takes no click or key for its first half second: the second click of a double click
// on the one before, or its key pressed twice or held down, would answer this one too, unread. One that comes by itself can be
// answered at once. card(): the one on show, or null; key(el): which one it is. → fresh(): as if it had just come (a folded one, opened)
const NEXT_MS = 500, LATELY_MS = 1000; // (the next one may come a moment after the last has gone)
function nextCard(card, key) {
  let was = '', left = -1e9, since = -1e9;
  new MutationObserver(() => {
    const c = card(), k = c ? String(key(c)) : '';
    if (k === was) return;
    const now = performance.now();
    if (was) left = now;
    if (k && now - left < LATELY_MS) since = now;
    was = k;
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  const hold = (e) => {
    const c = card(), its = !!c && c.contains(e.target);
    if (!c) return;
    if (e.type === 'keydown') {
      const field = /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName || '');
      if (field ? !its || !/^(Enter|Escape)$/.test(e.key) : !/^(Enter|Escape|[1-9])$/.test(e.key)) return; // (typing goes on)
      if (!e.repeat && performance.now() - since >= NEXT_MS) return;
    } else if (!its || performance.now() - since >= NEXT_MS) return;
    e.preventDefault(); e.stopImmediatePropagation();
  };
  for (const ev of ['click', 'submit', 'keydown']) document.addEventListener(ev, hold, true);
  return () => { since = performance.now(); };
}
if (typeof module !== 'undefined') module.exports = { steady, nextCard };
