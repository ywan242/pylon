'use strict';
// How a conversation moves (docs/DESIGN-SYSTEM.md, "Motion rules"; drawn in the design "Conversation, moving").
// Everything is laid out at once where it ends up, and only comes there by a transform: nothing is laid out again on the way.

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
    comeIn(x);
  }
}
const textOf = (x) => { const y = x.querySelector('.you'); return (y || x).textContent; };
// It fades in where it stands; the conversation brings it up.
function comeIn(el) { if (el && el.animate && !document.hidden) el.animate([{ opacity: 0 }, { opacity: 1 }], FADE); }
