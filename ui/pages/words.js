'use strict';
// Words as they come, the same on the Mac (saying.js) and the phone (phone/saying.js): which pieces of an answer being written are
// whole, and how they come in. The words behind More, which fade in. And the spring a conversation moves on.
const less = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const still = () => document.hidden || less();

// Something on its way to its place: y, how far it still has to go, v, its speed, dt seconds later. Critically damped, 18 a second:
// 99% there in 360 ms.
const spring = (y, v, dt) => { const a = v + 18 * y, e = Math.exp(-18 * dt); return [(y + a * dt) * e, (v - 18 * a * dt) * e]; };

// What starts in one go (the conversation's glide, a card's edge) starts at one moment, and so stays in step.
let beatAt = 0;
const beat = () => { if (!beatAt) { beatAt = performance.now(); queueMicrotask(() => { beatAt = 0; }); } return beatAt; };

// An answer being written comes in by whole pieces: a paragraph, a list's item, a table, a block of code. text: what has come; ready:
// how many of its letters are whole pieces; n: how many of those show, shown: were drawn, moved: when; whole: all of it has come.
const WORDS = { text: '', ready: 0, n: 0, shown: 0, moved: 0, whole: false };
const PIECE = 360; // a piece has come to its place before the next comes (ms); what's ready by then comes in one go
// → how long the next piece still waits: 0: there's nothing to wait for, -1: there's none. now: nobody sees it.
function piecesNow(W, now) {
  if (W.ready <= W.n) return -1;
  const left = now || W.whole || !W.n ? 0 : W.moved + PIECE - performance.now();
  if (left > 0) return left;
  W.n = W.ready;
  return 0;
}
// Up to where a text is whole pieces: a paragraph once something else begins after it, an item once the next one does, a table or a
// code block after its last line. A heading comes with what follows it.
const ITEMS = /^\s*([-*]|\d+\.)\s/;
function piecesOf(text, whole) {
  if (whole) return text.length;
  const lines = text.split('\n');
  let at = 0, end = 0, open = '', bare = false, items = 0; // open: what the line before is in; bare: the list is right under words that don't lead to it
  lines.forEach((line, i) => {
    const last = i === lines.length - 1, tick = /^\s*```/.test(line), was = at - 1;
    at += line.length + 1;
    if (open === 'code') { if (tick && !last) { open = ''; end = at - 1; } return; }
    if (last && /^\s*([-*]|\d+\.?|#+|`+)?\s*$/.test(line)) return; // (nothing says yet what it will be)
    const item = ITEMS.test(line), is = tick ? 'code' : !line.trim() ? '' : /^\s*\|/.test(line) ? 'table' : /^#{1,4}\s/.test(line) ? 'head' : item ? 'item' : 'words';
    // The rest of what's open: a paragraph's next line, a table's next row, an item's indented one. (One item under words may still
    // turn out to be no list, md.js: it comes with the second.)
    const goes = open && ((is === open && is !== 'item' && is !== 'head') || (open === 'item' && is === 'words' && /^\s{2,}/.test(line)) || (open === 'head' && is));
    if (open && open !== 'head' && !goes && !(open === 'item' && is === 'item' && bare && items < 2)) end = Math.max(end, was);
    if (is === 'item') { if (open !== 'item') { items = 0; bare = open === 'words' && !/[:*]\s*$/.test(lines[i - 1]); } items++; }
    if (is || open !== 'head') open = is;
  });
  return end;
}
// What of it is new in el, each piece whole. was: all that was in it.
const piecesIn = (el, was) => [...el.querySelectorAll('*')].filter((x) => !was.has(x) && (x.parentElement === el || was.has(x.parentElement)));
// They fade in where they stand; the conversation comes up for them. (Unless el, which they're in, comes in itself: place.js.)
function piecesCome(l, el) {
  if (still() || !l || (el && el.getAnimations().some((a) => !a.transitionProperty))) return;
  for (const x of l) if (!x.getAnimations().length) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
}

// Words fade in where they stand. Drawn as highlights over the text, so the text itself is never cut into pieces.
// Fade.on: in what, from which letter to which, and when they came. inks: a colour's own highlights, one for each step on the way
// (in a highlight, Chromium takes currentColor for black: in the dark, words came in through black).
const Fade = { on: [], raf: 0, n: 14, inks: new Map(), can: typeof Highlight === 'function' && typeof CSS === 'object' && !!CSS.highlights };
function inkOf(color) {
  let hl = Fade.inks.get(color);
  if (hl) return hl;
  hl = [];
  let css = '';
  for (let i = 0; i < Fade.n; i++) {
    const name = `word${Fade.inks.size}-${i}`, h = new Highlight();
    CSS.highlights.set(name, h); hl.push(h);
    css += `::highlight(${name}) { color: color-mix(in srgb, ${color} ${Math.round(i / Fade.n * 100)}%, transparent); }\n`;
  }
  const s = new CSSStyleSheet(); s.replaceSync(css);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
  Fade.inks.set(color, hl);
  return hl;
}
function fadeWords(el, from, to) {
  if (still() || to <= from || !Fade.can) return;
  Fade.on.push({ el, from, to, at: performance.now() });
  fadePaint();
}
function fadePaint() {
  cancelAnimationFrame(Fade.raf); Fade.raf = 0;
  const now = performance.now();
  for (const hl of Fade.inks.values()) for (const h of hl) h.clear();
  Fade.on = Fade.on.filter((w) => now - w.at < 240 && w.el.isConnected);
  if (!Fade.on.length) return;
  for (const el of new Set(Fade.on.map((w) => w.el))) fadeIn(el, Fade.on.filter((w) => w.el === el), now);
  Fade.raf = requestAnimationFrame(fadePaint);
}
function fadeIn(el, on, now) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), first = on[0].from;
  let at = el.textContent.length, node = walk.lastChild();
  while (node && walk.lastChild()) node = walk.currentNode;
  for (; node && at > first; node = walk.previousNode()) {
    const a = at - node.length;
    let hl = null;
    for (const w of on) {
      const s = Math.max(w.from, a), e = Math.min(w.to, at);
      if (s < e) { const r = new StaticRange({ startContainer: node, startOffset: s - a, endContainer: node, endOffset: e - a }); (hl = hl || inkOf(getComputedStyle(node.parentElement).color))[Math.min(Fade.n - 1, Math.floor((now - w.at) / 240 * Fade.n))].add(r); }
    }
    at = a;
  }
}
if (typeof module !== 'undefined') module.exports = { WORDS, less, still, spring, beat, piecesNow, piecesOf, piecesIn, piecesCome, fadeWords };
