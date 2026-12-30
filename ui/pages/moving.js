'use strict';
// How a conversation moves (docs/DESIGN-SYSTEM.md, "Motion rules"; drawn in the design "Conversation, moving").
// Everything is laid out at once where it ends up, and only comes there by a transform: nothing is laid out again on the way.
const EASE = { out: 'cubic-bezier(0.2, 0.8, 0.2, 1)', move: 'cubic-bezier(0.4, 0, 0.2, 1)', spring: 'cubic-bezier(0.25, 0.2, 0.15, 0.95)' };

// At the end of the conversation, what comes in moves the rest up (glider in words.js).
const { glide, rise, end: glideEnd, now: glideNow, held: glideHeld, keep: glideKeep, even: glideEven } = glider({
  holder: () => $('convo'), view: () => $('scroller'), moved: () => sentMoves.put(), rested: () => {},
  // (Its top edge, over the end of the conversation: the room it takes is already the smaller one.)
  box: (px) => { const bar = document.querySelector('#dbox .bar2'); if (bar) { bar.style.marginTop = px ? `${-px.toFixed(2)}px` : ''; bar.style.paddingTop = px ? `calc(var(--s-2) + ${px.toFixed(2)}px)` : ''; } },
});

// What came in: rows that weren't there. was: the rows before, and what was drawn then.
const rowsNow = () => {
  const el = $('convo');
  return { kids: new Set(el.children), tpl: el._was, saying: !!el.querySelector(':scope > [data-saying]') };
};
function rowsCome(was) {
  if (document.hidden) return;
  const come = [...$('convo').children].filter((x) => !was.kids.has(x));
  if (!come.length) return;
  // Drawn again a little differently (a message that waited and now went, a change answered): it was there.
  const said = new Set([...(was.tpl ? was.tpl.children : [])].map(textOf));
  for (const x of come) {
    if (x.dataset.saying !== undefined || x.matches('.sgroup, .srow, .act, .rowroom') || said.has(textOf(x))) continue;
    if (x.matches('.say') && was.saying) continue; // (its pieces came by themselves: saying.js)
    if (x.matches('.sum') && [...was.kids].some((y) => y.dataset.turn === x.dataset.turn)) continue; // (it says something else: place.js)
    if (x.matches('.cline.meta')) { comeIn(x, 0, 160); continue; }
    // (A message sent comes up with the rest, at its speed; what was answered on a card rises out of it.)
    const mine = x.matches('.you, .queued') || !!x.querySelector(':scope > .you'), said1 = x.matches('.needsaid');
    comeIn(x, mine ? 0 : said1 ? 12 : 4, 240, mine || said1 ? 0 : 100);
  }
}
const textOf = (x) => { const y = x.querySelector('.you'); return (y || x).textContent; };
function comeIn(el, rise, ms, wait = 0) {
  if (!el || !el.animate || document.hidden) return;
  const lo = less();
  el.animate([{ opacity: 0, transform: rise && !lo ? `translateY(${rise}px)` : 'none' }, { opacity: 1, transform: 'none' }], { duration: lo ? 100 : ms, delay: lo ? 0 : wait, easing: EASE.out, fill: 'backwards' });
}
// The panel comes over from the right and goes back there. The conversation is laid out once, at its new width, and slides to
// its place; only the box changes width along the way. Measured before (paneWas) and after: one that turns back midway goes on
// from where it is.
function paneWas() {
  const c = $('convo'), b = $('dock'), p = $('pane').getBoundingClientRect(), box = b.getBoundingClientRect(), s = getComputedStyle(b);
  return { text: c.getBoundingClientRect().left + parseFloat(getComputedStyle(c).paddingLeft), box: { x: box.left + parseFloat(s.paddingLeft), w: box.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) }, edge: p.width > 1 ? p.left : window.innerWidth, wide: p.width };
}
function paneMove(was, open, done) {
  const tp = $('main').querySelector('.tp'), pane = $('pane'), sc = $('scroller'), dock = $('dock'), row = $('rowdock');
  for (const a of T.pane.anims || []) a.cancel();
  T.pane.anims = null; tp.classList.remove('closing');
  if (still() || window.innerWidth < 720 || tp.classList.contains('expand')) { done(); return; }
  const how = Object.assign({ fill: 'both' }, open ? { duration: 360, easing: EASE.spring } : { duration: 240, easing: EASE.move }); // (it holds its end until it's taken away below)
  const now = paneWas();
  if (!open) { tp.style.setProperty('--closew', was.wide + 'px'); tp.classList.add('closing'); }
  const w = open ? now.wide : was.wide, base = window.innerWidth - w, l = [];
  l.push(pane.animate([{ transform: `translateX(${was.edge - base}px)` }, { transform: open ? 'none' : `translateX(${w}px)` }], how));
  if (Math.abs(was.text - now.text) > 1) for (const x of [sc, row]) l.push(x.animate([{ transform: `translateX(${was.text - now.text}px)` }, { transform: 'none' }], how));
  const at = (b) => ({ marginLeft: b.x + 'px', width: b.w + 'px', maxWidth: 'none', paddingLeft: 0, paddingRight: 0 });
  l.push(dock.animate([at(was.box), at(now.box)], how));
  T.pane.anims = l;
  // (By the clock: off screen no frames are drawn, and an animation wouldn't end.)
  setTimeout(() => { if (T.pane.anims !== l) return; for (const a of l) a.cancel(); T.pane.anims = null; tp.classList.remove('closing'); done(); }, how.duration + 20);
}
