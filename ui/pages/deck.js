'use strict';
// Several open cards over one message box (drawn in the design "Several open cards"; docs/DESIGN-SYSTEM.md, "Action card"):
// one is open, the edge above it says which is next. On the Mac (task.js) and the phone (phone/app.js) alike.
// A card here: { task, q, k, title, name, … at }.

// What the user did with them, for one conversation: their order, whether they're folded to one row, whose long words are open.
const deckNew = () => ({ order: [], fold: false, more: new Set() });
const deckKey = (c) => `${c.task} ${c.q}`;
// The cards in their order: those that were there keep it, a new one goes to the end. The first is the open one, which so
// never changes by itself. (A sign-in, a key or a payment asked again is another card for the same thing: it takes its place.)
function deckOrder(d, cards) {
  const now = new Map(cards.map((c) => [deckKey(c), c])), had = new Set(d.order.map((o) => o.key));
  const fresh = cards.filter((c) => !had.has(deckKey(c))), order = [];
  const put = (c) => order.push({ key: deckKey(c), task: c.task, k: c.k });
  for (const o of d.order) {
    if (now.has(o.key)) { put(now.get(o.key)); continue; }
    const i = ['signin', 'key', 'pay'].includes(o.k) ? fresh.findIndex((c) => c.task === o.task && c.k === o.k) : -1;
    if (i >= 0) put(fresh.splice(i, 1)[0]);
  }
  fresh.forEach(put);
  d.order = order;
  if (!order.length) d.fold = false; // all settled: the next one comes open
  for (const k of d.more) if (!now.has(k)) d.more.delete(k);
  return order.map((o) => now.get(o.key));
}
// The edge, tapped: the next one opens, and the one that was goes to the end.
const deckTurn = (d) => { if (d.order.length > 1) d.order.push(d.order.shift()); };
// Come for one of them (Needs you, a notification): it's the open one.
function deckFront(d, task, q) {
  d.fold = false;
  const i = d.order.findIndex((o) => o.key === `${task} ${q}`);
  if (i > 0) d.order.unshift(d.order.splice(i, 1)[0]);
}
// A long question: the sentence that asks, and what comes before it. → { ask, rest }; rest '' when it's short, or doesn't end in one.
const DECK_LONG = 140, wide = (s) => s.length + (s.match(/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uff60]/g) || []).length; // (a Chinese letter is two wide)
function deckSplit(title) {
  const t = String(title || '').trim(), all = { ask: t, rest: '' };
  if ((wide(t) <= DECK_LONG && !t.includes('\n')) || !/[?？]["”’)\]»]*$/.test(t)) return all;
  const m = /^([\s\S]*(?:[.!?…]["”’)\]»]*\s|[。！？]["”’)\]»]*|\n))\s*(["“‘(«]?(?:[\p{Lu}\p{N}]|[^\x00-\x7f])[^\n]*)$/u.exec(t);
  return m && m[1].trim() && wide(m[2]) <= DECK_LONG * 1.5 ? { ask: m[2].trim(), rest: m[1].trim() } : all;
}
/* Words cut to so many lines, with "… More" at their end: measured once they're drawn, as only the page knows its width.
   box: holds a [data-full] (its words) and maybe more before it; full: all of it is asked for. */
function deckCut(box, lines, full) {
  const el = box && box.querySelector('[data-full]');
  if (!el || !box.offsetWidth) return;
  const words = el.dataset.full, is = `${full ? 'all' : box.offsetWidth}|${words}`;
  if (el._cut === is) return;
  el._cut = is;
  el.textContent = words;
  const s = getComputedStyle(box), most = parseFloat(s.lineHeight) * lines + parseFloat(s.paddingTop) + parseFloat(s.paddingBottom) + 2;
  if (full || box.offsetHeight <= most) return;
  const b = document.createElement('button'), t = document.createTextNode('');
  b.type = 'button'; b.className = 'mo'; b.dataset.more = ''; b.textContent = 'More';
  el.replaceChildren(t, b);
  const chars = [...words];
  let lo = 0, hi = chars.length;
  while (lo < hi) { const n = Math.ceil((lo + hi) / 2); t.data = `${chars.slice(0, n).join('').trimEnd()}… `; if (box.offsetHeight <= most) lo = n; else hi = n - 1; }
  const cut = chars.slice(0, lo).join('');
  t.data = `${(/\s/.test(chars[lo] || ' ') ? cut : cut.replace(/(\s)\S{0,24}$/, '$1')).trimEnd()}… `; // (at a word)
}
/* Reading back, by hand: after so many pixels up the card folds (o.fold), if it may now (o.may: one is open, nothing is being typed
   on it). What's read stays where it is: below the end there's empty room then (room, after the conversation in its scroller),
   which goes as they scroll up; a hand going down is back at the end (o.end). */
const FOLD_PX = 40;
function deckScroll(sc, room, o) {
  let peak = sc.scrollTop, hand = -1e9, held = false, y0 = 0;
  const by = () => { hand = performance.now(); }, high = () => room.offsetHeight, set = (h) => { room.style.height = h > 0 ? `${Math.ceil(h)}px` : ''; };
  const down = () => { if (!high() || sc.scrollTop < sc.scrollHeight - sc.clientHeight - 1) return; set(0); o.end(); };
  sc.addEventListener('wheel', (e) => { by(); if (e.deltaY > 0) down(); }, { passive: true });
  sc.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  sc.addEventListener('touchmove', (e) => { by(); if (y0 - e.touches[0].clientY > 12) down(); }, { passive: true });
  sc.addEventListener('mousedown', (e) => { if (e.target === sc) held = true; }); // (the scroll bar)
  window.addEventListener('mousemove', (e) => { if (held && !e.buttons) held = false; });
  document.addEventListener('keydown', (e) => { if (/^(PageUp|PageDown|Home|End|ArrowUp|ArrowDown| )$/.test(e.key) && !/^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName || '')) by(); });
  sc.addEventListener('scroll', () => {
    const y = sc.scrollTop, mine = held || performance.now() - hand < 300;
    if (mine) by(); // (it goes on after the finger is up)
    if (!mine || y > peak) peak = y;
    else if (peak - y >= FOLD_PX && o.may()) { peak = y; o.fold(); }
    trim();
  }, { passive: true });
  // Never more room than what's read takes: it only gets less.
  const trim = () => { if (high()) set(Math.min(high(), sc.scrollTop + sc.clientHeight - (sc.scrollHeight - high()))); };
  return {
    on: () => high() > 0, trim, none: () => set(0),
    // draw(): the card gets smaller, and the conversation's window so much higher.
    // (Room enough first, so the page never moves by itself: a finger's scroll would end there.)
    stay(draw) { set(high() + window.innerHeight); draw(); set(sc.scrollTop + sc.clientHeight - (sc.scrollHeight - high())); },
  };
}
if (typeof module !== 'undefined') module.exports = { deckNew, deckKey, deckOrder, deckTurn, deckFront, deckSplit, deckCut, deckScroll };
