'use strict';
// Words as they come, the same on the Mac (saying.js) and the phone (phone/saying.js): which pieces of an answer being written are
// whole, and how they come in. The words behind More, which fade in. And how the conversation moves.
const less = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const still = () => document.hidden || less();

// How everything in a conversation moves (docs/DESIGN-SYSTEM.md, "Motion rules"): what changes place goes there at one even speed, 720 px a
// second, in 160 ms at most (what has further to go goes faster); what comes fades in where it stands.
const FADE = 100, MOVE = 160;
// → how many ms so many pixels take
const takes = (px) => Math.min(MOVE, Math.abs(px) / 0.72);
// So many pixels to go, n nearer.
const nearer = (y, n) => (y > 0 ? Math.max(0, y - n) : Math.min(0, y + n));

// What starts in one go (the conversation, a card's edge) starts at one moment, and so stays in step: the last frame's, unless that was a while ago.
let beatAt = 0;
const beat = () => { if (!beatAt) { const n = performance.now(), f = Number(document.timeline.currentTime); beatAt = f && n - f < 20 ? Math.min(n, f) : n; queueMicrotask(() => { beatAt = 0; }); } return beatAt; };

// How a conversation comes to its place at its end, on the Mac (moving.js) and the phone (phone/saying.js). It's laid out and scrolled at
// once; a transform brings it there. What an agent adds and what the user sends (rise) goes up at one even speed and then stops; more that
// comes meanwhile goes on at that speed, or a higher one. A card, or something folded (glide), goes in step with the card's edge.
// The first: → the speed for so far, px a second (720 is 12 a frame at 60 a second, 6 at 120: whole pixels), and how far that is in so many
// ms. A frame's time may be a millisecond off (Safari's are whole ones): the same step for each all the same.
const evenPace = (px) => Math.max(720, Math.ceil(Math.abs(px) / MOVE * 1000 / 120) * 120);
function evenStep(ms, pace) { const f = ms * 0.12, n = Math.round(f); return (n && Math.abs(f - n) < 0.15 ? n / 0.12 : ms) * pace / 1000; }
// o: { holder(): what moves, view(): what scrolls, box(px): the message box is drawn that much higher, moved(): it's put elsewhere, rested(): it's over }
function glider(o) {
  // How far there's still to go: y with a card, v its speed (px a ms); e at the even speed, pace: how fast; box: the same for the box's height,
  // as it gets smaller. at: y's time, f: the last frame's (0: it was a while ago); wait: until when it stays,
  // with something gone at its end (the box, empty again): what comes next takes that room, and it needn't go down first; keeps: it's a layer of its own though nothing moves.
  const G = { y: 0, v: 0, e: 0, pace: 0, box: 0, raf: 0, at: 0, f: 0, wait: 0, keeps: false };
  const even = () => { const n = window.devicePixelRatio || 1; return Math.round(G.e * n) / n; };
  // → whether it may move. (No frames for a while: the page is off screen, and it's simply where it should be.)
  function may() { if (!still() && !(G.raf && beat() - G.at > 200)) return true; end(); return false; }
  function start() { if (!G.raf) { const f = Number(document.timeline.currentTime); G.at = beat(); G.f = G.at - f < 20 ? f : 0; G.raf = requestAnimationFrame(on); } put(); }
  function glide(by) {
    if (!by || !may()) return;
    if (G.raf) go(beat()); // (what's on its way gets to now first, then this is added)
    const most = o.view().clientHeight; // (more than that: it moves the last of it)
    G.y = Math.max(-most, Math.min(most, G.y + by)); pace();
    start();
  }
  const pace = () => { G.v = G.y ? Math.abs(G.y) / takes(G.y) : 0; };
  // → how much closer it started than where it was (higher than the view). More that comes meanwhile may make it faster, never slower.
  function rise(by, less = 0) {
    if ((!by && less <= 0) || !may()) return 0;
    const to = G.e + by, most = o.view().clientHeight, was = G.e || G.box ? G.pace : 0;
    G.e = Math.max(-most, Math.min(most, to)); G.box = Math.min(most, G.box + Math.max(0, less));
    G.pace = Math.max(was, evenPace(Math.max(Math.abs(G.e), G.box)));
    if (by < 0) G.wait = beat() + 250;
    start();
    return Math.max(0, to - most);
  }
  function go(at) { G.y = nearer(G.y, G.v * Math.max(0, at - G.at)); G.at = Math.max(G.at, at); }
  function on(at) {
    go(at);
    if (G.f) { const n = evenStep(Math.max(0, at - G.f), G.pace); if (G.e > 0) G.e = Math.max(0, G.e - n); else if (at > G.wait) G.e = Math.min(0, G.e + n); G.box = Math.max(0, G.box - n); }
    G.f = at;
    if (!G.y && !G.e && !G.box) { end(); return; }
    put();
    G.raf = requestAnimationFrame(on);
  }
  function put() {
    const c = o.holder(), y = G.y + even();
    if (c) { c.style.transform = y ? `translateY(${y.toFixed(2)}px)` : ''; c.style.willChange = y || G.keeps ? 'transform' : ''; }
    o.box(G.box); o.moved();
  }
  function end() { const was = !!G.raf; cancelAnimationFrame(G.raf); Object.assign(G, { y: 0, v: 0, e: 0, box: 0, raf: 0 }); put(); if (was) o.rested(); }
  // What moves with a card gets to now.
  function now() { if (G.raf && may()) { go(beat()); put(); } }
  // A hand on it: it stops where it is on screen, and the scroll goes on from there.
  function held() { if (!G.raf) return; const y = G.y + even(); end(); o.view().scrollTop -= y; }
  // Under a finger (a card pulled down): so many pixels lower; let go, it runs on from there.
  function pull(y) { cancelAnimationFrame(G.raf); Object.assign(G, { y, v: 0, e: 0, raf: 0 }); put(); }
  function drop() { if (!G.y || G.raf) return; pace(); start(); }
  // While a turn goes on it stays a layer: its words aren't drawn anew as each move begins and ends.
  function keep(yes) { if (G.keeps !== yes) { G.keeps = yes; put(); } }
  return { glide, rise, end, now, held, pull, drop, keep, even, high: () => G.box, moving: () => !!G.raf || !!G.y };
}

// Of how far the conversation went, what's the card's over the box (it takes `less` of the view, or gives it back): that goes with its edge.
const cardPart = (by, less) => (less > 0 ? Math.max(0, Math.min(less, by)) : Math.min(0, Math.max(less, by)));

// An answer being written comes in by whole pieces: a paragraph, a list's item, a table, a block of code. text: what has come; ready:
// how many of its letters are whole pieces; n: how many of those show, shown: were drawn, moved: when; whole: all of it has come.
const WORDS = { text: '', ready: 0, n: 0, shown: 0, moved: 0, whole: false };
const PIECE = 160; // the next piece comes as the longest move ends (ms), so a stream of them is one move; what's ready by then comes in one go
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
  for (const x of l) if (!x.getAnimations().length) x.animate([{ opacity: 0 }, { opacity: 1 }], FADE);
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
  Fade.on = Fade.on.filter((w) => now - w.at < FADE && w.el.isConnected);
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
      if (s < e) { const r = new StaticRange({ startContainer: node, startOffset: s - a, endContainer: node, endOffset: e - a }); (hl = hl || inkOf(getComputedStyle(node.parentElement).color))[Math.min(Fade.n - 1, Math.floor((now - w.at) / FADE * Fade.n))].add(r); }
    }
    at = a;
  }
}
if (typeof module !== 'undefined') module.exports = { WORDS, less, still, FADE, MOVE, takes, nearer, beat, evenPace, evenStep, glider, cardPart, piecesNow, piecesOf, piecesIn, piecesCome, fadeWords };
