'use strict';
// How a conversation moves (docs/DESIGN-SYSTEM.md, "Motion rules"; drawn in the design "Conversation, moving").
// Everything is laid out at once where it ends up, and only comes there by a transform: nothing is laid out again on the way.
const less = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const still = () => document.hidden || less();
const EASE = { out: 'cubic-bezier(0.2, 0.8, 0.2, 1)', move: 'cubic-bezier(0.4, 0, 0.2, 1)', spring: 'cubic-bezier(0.25, 0.2, 0.15, 0.95)' };

// At the end of the conversation, what comes in moves the rest up. y: how far it still has to go, v: its speed. More that comes
// adds to y, and the speed carries on: it never starts over. box: the same for the height of the box, as it gets smaller.
const Go = { y: 0, v: 0, box: 0, bv: 0, raf: 0, at: 0 };
function glide(by, box = 0) {
  const el = $('convo'), now = performance.now();
  if (!el || (!by && !box)) return;
  if (T.still || still()) { glideEnd(); return; }
  // No frame for a while: the page is off screen (none are drawn there). It's simply where it should be when it's back.
  if (Go.raf && now - Go.at > 200) { glideEnd(); return; }
  // More than a window's height: it glides the last window's height.
  const most = $('scroller').clientHeight;
  Go.y = Math.max(-most, Math.min(most, Go.y + by));
  Go.box = Math.max(0, Go.box + box);
  if (!Go.raf) { Go.at = now; Go.v = Go.bv = 0; Go.raf = requestAnimationFrame(glideOn); }
  glidePut();
}
function glideOn(now) {
  const dt = Math.max(0, now - Go.at) / 1000, e = Math.exp(-18 * dt);
  const on = (y, v) => { const a = v + 18 * y; return [(y + a * dt) * e, (v - 18 * a * dt) * e]; }; // critically damped, 18 a second: 99% there in 360 ms
  Go.at = now;
  [Go.y, Go.v] = on(Go.y, Go.v); [Go.box, Go.bv] = on(Go.box, Go.bv);
  if (Math.abs(Go.y) < 0.3 && Go.box < 0.3) { glideEnd(); return; }
  glidePut();
  Go.raf = requestAnimationFrame(glideOn);
}
function glidePut() {
  const el = $('convo'), bar = document.querySelector('#dbox .bar2');
  if (el) { el.style.transform = Go.y ? `translateY(${Go.y.toFixed(2)}px)` : ''; el.style.willChange = Go.y ? 'transform' : ''; }
  // (Its top edge, over the end of the conversation: the room it takes is already the smaller one.)
  if (bar) { bar.style.marginTop = Go.box ? `${-Go.box.toFixed(2)}px` : ''; bar.style.paddingTop = Go.box ? `calc(var(--s-2) + ${Go.box.toFixed(2)}px)` : ''; }
}
function glideEnd() { cancelAnimationFrame(Go.raf); Object.assign(Go, { y: 0, v: 0, box: 0, bv: 0, raf: 0 }); glidePut(); }
// A hand on the wheel, going up: it stops where it is on screen, and the scroll goes on from there.
function glideHeld(e) {
  if (!Go.raf || e.deltaY >= 0) return;
  const y = Go.y;
  glideEnd();
  $('scroller').scrollTop -= y;
}

// What came in: rows that weren't there. was: the rows before, and what was drawn then.
const rowsNow = () => {
  const el = $('convo'), row = el.querySelector('.act.live'), on = row && row.offsetParent;
  return { kids: new Set(el.children), tpl: el._was, saying: !!el.querySelector(':scope > [data-saying]'), row: on ? row : null, box: on ? row.getBoundingClientRect() : null };
};
function rowsCome(was) {
  if (document.hidden) return;
  const come = [...$('convo').children].filter((x) => !was.kids.has(x));
  if (!come.length) return;
  // Drawn again a little differently (a message that waited and now went, a change answered): it was there.
  const said = new Set([...(was.tpl ? was.tpl.children : [])].map(textOf));
  for (const x of come) {
    if (x.dataset.saying !== undefined || x.matches('.sgroup, .srow, .act') || said.has(textOf(x))) continue;
    if (x.matches('.say') && was.saying) continue; // (its words came one by one)
    if (x.matches('.cline.meta')) { comeIn(x, 0, 160); continue; }
    const mine = x.matches('.you, .queued') || !!x.querySelector(':scope > .you');
    comeIn(x, mine ? 12 : 4, 240, mine ? 0 : 100);
  }
}
const textOf = (x) => { const y = x.querySelector('.you'); return (y || x).textContent; };
function comeIn(el, rise, ms, wait = 0) {
  if (!el || !el.animate || document.hidden) return;
  const lo = less();
  el.animate([{ opacity: 0, transform: rise && !lo ? `translateY(${rise}px)` : 'none' }, { opacity: 1, transform: 'none' }], { duration: lo ? 100 : ms, delay: lo ? 0 : wait, easing: EASE.out, fill: 'backwards' });
}
// The row at work: one for the whole turn, always last. It comes, and gives its place to words being written or to "Done"; when
// the steps so far fold into a row of their own, that one comes in in its place and it stays the same.
function rowMoves(was) {
  const row = $('convo').querySelector('.act.live'), on = !!(row && row.offsetParent);
  if (on && row !== was.row) for (const a of row.getAnimations({ subtree: true })) a.startTime = 0; // (its light goes on where it was)
  if (on && !was.row) comeIn(row, 4, 160);
  if (!on && was.row) goAway(ghost(was.row), was.box);
}
// What leaves fades out where it was, over what's there now. c: a copy of it (ghost), as it may be drawn as something else by
// then; box: where it was; at: what holds it there.
function goAway(c, box, at = $('convo').parentElement) {
  if (!c || !box.width || document.hidden) return;
  const r = at.getBoundingClientRect();
  Object.assign(c.style, { position: 'absolute', top: box.top - r.top + 'px', left: box.left - r.left + 'px', boxSizing: 'border-box', width: box.width + 'px', height: box.height + 'px', minWidth: 0, maxWidth: 'none', margin: 0, animation: 'none' });
  at.append(c);
  const a = c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
  a.onfinish = a.oncancel = () => c.remove();
}
// (Its fields keep what's typed in them; of a password only how long it is.)
function ghost(el) {
  const c = el.cloneNode(true), typed = [...c.querySelectorAll('input, textarea, select')];
  el.querySelectorAll('input, textarea, select').forEach((x, i) => { typed[i].value = x.type === 'password' ? '•'.repeat(x.value.length) : x.value; });
  for (const x of [c, ...c.querySelectorAll('*')]) for (const a of [...x.attributes]) if (a.name === 'id' || a.name.startsWith('data-')) x.removeAttribute(a.name);
  c.inert = true;
  c.setAttribute('aria-hidden', 'true');
  return c;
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

// The panel comes over from the right and goes back there. The conversation is laid out once, at its new width, and slides to
// its place; only the box changes width along the way. Measured before (paneWas) and after: one that turns back midway goes on
// from where it is.
function paneWas() {
  const c = $('convo'), b = $('dock'), p = $('pane').getBoundingClientRect(), box = b.getBoundingClientRect(), s = getComputedStyle(b);
  return { text: c.getBoundingClientRect().left + parseFloat(getComputedStyle(c).paddingLeft), box: { x: box.left + parseFloat(s.paddingLeft), w: box.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) }, edge: p.width > 1 ? p.left : window.innerWidth, wide: p.width };
}
function paneMove(was, open, done) {
  const tp = $('main').querySelector('.tp'), pane = $('pane'), sc = $('scroller'), dock = $('dock');
  for (const a of T.pane.anims || []) a.cancel();
  T.pane.anims = null; tp.classList.remove('closing');
  if (still() || window.innerWidth < 720 || tp.classList.contains('expand')) { done(); return; }
  const how = Object.assign({ fill: 'both' }, open ? { duration: 360, easing: EASE.spring } : { duration: 240, easing: EASE.move }); // (it holds its end until it's taken away below)
  const now = paneWas();
  if (!open) { tp.style.setProperty('--closew', was.wide + 'px'); tp.classList.add('closing'); }
  const w = open ? now.wide : was.wide, base = window.innerWidth - w, l = [];
  l.push(pane.animate([{ transform: `translateX(${was.edge - base}px)` }, { transform: open ? 'none' : `translateX(${w}px)` }], how));
  if (Math.abs(was.text - now.text) > 1) l.push(sc.animate([{ transform: `translateX(${was.text - now.text}px)` }, { transform: 'none' }], how));
  const at = (b) => ({ marginLeft: b.x + 'px', width: b.w + 'px', maxWidth: 'none', paddingLeft: 0, paddingRight: 0 });
  l.push(dock.animate([at(was.box), at(now.box)], how));
  T.pane.anims = l;
  // (By the clock: off screen no frames are drawn, and an animation wouldn't end.)
  setTimeout(() => { if (T.pane.anims !== l) return; for (const a of l) a.cancel(); T.pane.anims = null; tp.classList.remove('closing'); done(); }, how.duration + 20);
}
