'use strict';
// Words as they're written, the same on the Mac (saying.js) and the phone (phone/saying.js): where an answer may be cut, how
// fast its words come in, and how each fades in. And the spring a conversation moves on.
const less = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const still = () => document.hidden || less();

// Something on its way to its place: y, how far it still has to go, v, its speed, dt seconds later. Critically damped, 18 a second:
// 99% there in 360 ms.
const spring = (y, v, dt) => { const a = v + 18 * y, e = Math.exp(-18 * dt); return [(y + a * dt) * e, (v - 18 * a * dt) * e]; };

// An answer being written. text: what has come; stops: where it may be cut (stopsOf); n: how many of those show, and a part of the
// next; shown: how many were drawn, moved: when; pace: words a second; whole: all of it has come; until: when all of it must show
// (the turn has ended).
const WORDS = { text: '', stops: [], n: 0, pace: 14, whole: false, until: 0, shown: -1, last: 0, moved: 0 };
// How much of W shows by now. over: the turn has ended; all: no waiting (nobody sees it).
function paced(W, now, over, all) {
  const dt = Math.min(0.1, W.last ? (now - W.last) / 1000 : 0.016), left = W.stops.length - W.n;
  W.last = now;
  // What waits is out in 0.6 s, but never slower than 14 words a second nor faster than 90; the pace itself changes slowly.
  W.pace += (Math.max(14, Math.min(90, left / 0.6)) - W.pace) * (1 - Math.pow(0.95, dt * 60));
  if (W.whole && !W.until && over) W.until = now + 400; // the turn has ended: no waiting for words
  const rate = W.until ? Math.max(W.pace, left / Math.max(0.016, (W.until - now) / 1000)) : W.pace;
  W.n = all ? W.stops.length : Math.min(W.stops.length, W.n + dt * rate);
}
// Where it can be cut: after each whole word; a table or a code block only after all of it. A last word or block that may still
// go on has no stop yet.
function stopsOf(text, whole) {
  const out = [], lines = text.split('\n');
  let at = 0, fence = false, table = false;
  lines.forEach((line, i) => {
    const end = at + line.length, last = i === lines.length - 1, tick = /^\s*```/.test(line);
    const row = !fence && !tick && /^\s*\|/.test(line);
    if (table && !row && (!last || line || whole)) { out.push(at); table = false; }
    if (fence) { if (tick && (!last || whole)) { fence = false; out.push(end); } }
    else if (tick) fence = true;
    else if (row) table = true;
    else for (const m of line.matchAll(/\S+/g)) if (!last || whole || m.index + m[0].length < line.length) out.push(at + m.index + m[0].length);
    at = end + 1;
  });
  if (whole && out[out.length - 1] !== text.length) out.push(text.length);
  return out;
}
// What's drawn up to there: what's still open on its last line is closed, so a mark never shows as one and nothing changes its look.
function soFar(text, n) {
  if (n >= text.length) return text;
  const s = text.slice(0, n), cut = s.lastIndexOf('\n') + 1;
  let line = s.slice(cut);
  if (/^\s*(\||```)/.test(line)) return s; // a table's or a code block's end
  if (/^\s*([-*]|\d+\.|#+|>)?\s*$/.test(line)) return s.slice(0, cut); // an item: once it says something
  line = line.replace(/!?\[[^\]]*(\]\([^)]*)?$/, ''); // a link: once it's whole
  if ((line.match(/`/g) || []).length % 2) line = /`$/.test(line) ? line.slice(0, -1) : line.trimEnd() + '`';
  else if ((line.replace(/`[^`]*`/g, '').match(/\*\*/g) || []).length % 2) line = /\*\*\s*$/.test(line) ? line.replace(/\*\*\s*$/, '') : line.trimEnd() + '**';
  return s.slice(0, cut) + line;
}

// Words fade in where they stand. Drawn as highlights over the text, so the text itself is never cut into pieces.
// Fade.on: from which letter to which, and when they came.
const Fade = { on: [], raf: 0, el: null, n: 14, hl: null };
function fadeMade() {
  if (Fade.hl !== null) return Fade.hl;
  Fade.hl = [];
  if (typeof Highlight !== 'function' || !CSS.highlights) return Fade.hl;
  let css = '';
  for (let i = 0; i < Fade.n; i++) {
    const h = new Highlight();
    CSS.highlights.set('word' + i, h); Fade.hl.push(h);
    css += `::highlight(word${i}) { color: color-mix(in srgb, currentColor ${Math.round(i / Fade.n * 100)}%, transparent); }\n`;
  }
  const s = new CSSStyleSheet(); s.replaceSync(css);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
  return Fade.hl;
}
function fadeWords(el, from, to) {
  if (still() || to <= from || !fadeMade().length) return;
  Fade.el = el; Fade.on.push({ from, to, at: performance.now() });
  fadePaint();
}
function fadePaint() {
  cancelAnimationFrame(Fade.raf); Fade.raf = 0;
  const now = performance.now();
  for (const h of Fade.hl) h.clear();
  Fade.on = Fade.on.filter((w) => now - w.at < 240);
  if (!Fade.on.length || !Fade.el || !Fade.el.isConnected) { Fade.on = []; Fade.el = null; return; }
  const walk = document.createTreeWalker(Fade.el, NodeFilter.SHOW_TEXT), first = Fade.on[0].from;
  let at = Fade.el.textContent.length, node = walk.lastChild();
  while (node && walk.lastChild()) node = walk.currentNode;
  for (; node && at > first; node = walk.previousNode()) {
    const a = at - node.length;
    for (const w of Fade.on) {
      const s = Math.max(w.from, a), e = Math.min(w.to, at);
      if (s < e) { const r = new StaticRange({ startContainer: node, startOffset: s - a, endContainer: node, endOffset: e - a }); Fade.hl[Math.min(Fade.n - 1, Math.floor((now - w.at) / 240 * Fade.n))].add(r); }
    }
    at = a;
  }
  Fade.raf = requestAnimationFrame(fadePaint);
}
if (typeof module !== 'undefined') module.exports = { WORDS, less, still, spring, paced, stopsOf, soFar, Fade, fadeWords };
