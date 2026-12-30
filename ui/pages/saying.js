'use strict';
// An answer as it's being written: its words come in at an even pace, however they arrive (Claude Code sends them in
// bursts; Codex says it all at once), each fading in where it stays (words.js). It stands where its step will, so nothing
// moves when that comes: the conversation draws an empty .say with data-saying there (stepHtml), and only what's in it is drawn here.
// at: which step it is; the rest: WORDS (words.js).
const NOTHING = Object.assign({ at: -1 }, WORDS);
const Say = Object.assign({ raf: 0, t: null }, NOTHING);
const sayOn = (i) => Say.at === i;
// Its turn goes on, also while a card waits for the user.
const sayGoes = (t) => t.status === 'running' || t.status === 'needs';
// More is to come: it's at work, or what waits begins its next turn.
const goesOn = (t) => !!t && (sayGoes(t) || !!(t.queue || []).length);
// What has come of the answer that would be step `at`.
function sayMore(at, text, whole) {
  if (Say.at !== at && Say.at >= 0) place.whole(Say.at); // (the ones before show all at once)
  if (Say.at !== at) Object.assign(Say, NOTHING, { at, moved: performance.now() });
  if (!Say.whole && (text !== Say.text || whole)) { Say.text = text; Say.whole = !!whole; Say.stops = stopsOf(text, whole); }
  if (!Say.raf) sayNext();
}
// Its step is there: the rest of it comes in.
function sayWhole(at, text) { if (!sayOn(at) && Say.at >= 0 && !Say.whole) sayNow(at); sayMore(at, text, true); }
// The same words, now another step.
function sayNow(at) { place.named(Say.at, at); Say.at = at; }
// All of it is there: what stands is the step's own now, and the conversation goes on from it. Not drawn anew: words
// selected in it stay so.
function sayStays() {
  const c = $('convo'), el = c && c.querySelector(':scope > [data-saying]'), was = c && c._was;
  if (!el || !el._was || !was || was.childNodes.length !== c.childNodes.length) return;
  const w = was.childNodes[[...c.childNodes].indexOf(el)];
  if (!w.matches || !w.matches('[data-saying]')) return;
  for (const x of [el, w]) { x.removeAttribute('data-saying'); x.dataset.i = Say.at; }
  w.replaceChildren(el._was.cloneNode(true));
  c._html = null;
}
function sayEnd() { if (Say.at >= 0) place.whole(Say.at); if (Say.whole) sayStays(); cancelAnimationFrame(Say.raf); clearTimeout(Say.t); const had = Say.at >= 0; Object.assign(Say, NOTHING, { raf: 0 }); sayRow(false); return had; }
// At the next frame; where no frames are drawn (the page is off screen), a moment later, all of it.
function sayNext() {
  cancelAnimationFrame(Say.raf); clearTimeout(Say.t);
  Say.raf = requestAnimationFrame(() => sayTick(false));
  Say.t = setTimeout(() => sayTick(true), 400);
}
// The conversation was drawn anew around it: what showed of it is there at once.
function sayFill() { const el = document.querySelector('#convo > [data-saying]'); if (el && !el.firstChild && Say.shown > 0) patch(el, md(soFar(Say.text, Say.stops[Say.shown - 1] || 0))); }
// What's done to the conversation while it's followed at its end: the rest glides.
function followed(fn) {
  const sc = $('scroller'), sent = T.atEnd ? sentMoves.was() : null, top = sc.scrollTop;
  fn();
  if (!T.atEnd) return;
  if (sent) sentMoves.keep(sent, goesOn(T.task));
  sc.scrollTop = sc.scrollHeight;
  if (sc.scrollTop !== top) glide(sc.scrollTop - top);
  if (sent) sentMoves.go(sent);
}
// The row at work: away while words come in (pyl.css). Back when none come for a while (it's writing a table, say).
function sayRow(on) {
  const c = $('convo');
  if (!c || c.classList.contains('saying') === on) return;
  c.classList.toggle('saying', on);
  rowNow();
  if (!on) comeIn(c.querySelector(':scope > .cline.meta'), 0, 160);
}
function sayTick(all) {
  Say.raf = 0; clearTimeout(Say.t);
  if (Say.at < 0 || !T.task) return;
  const now = performance.now();
  paced(Say, now, !sayGoes(T.task), all || document.hidden);
  const k = Math.floor(Say.n);
  let el = document.querySelector('#convo > [data-saying]');
  // (From their first word on, in the place of the ones before: once those have stood long enough, fold.js.)
  if (!el && k > 0 && turnGoes(T.task) && place.may(Say.at)) { renderTask(); el = document.querySelector('#convo > [data-saying]'); }
  if (el && (k !== Say.shown || !el.firstChild)) {
    const tail = k - Math.max(0, Say.shown);
    if (k !== Say.shown) { Say.shown = k; Say.moved = now; }
    followed(() => {
      sayRow(k > 0);
      const was = el.textContent.length, n = el.children.length;
      patch(el, md(soFar(Say.text, k ? Say.stops[k - 1] : 0)));
      // A table or a code block comes in whole, as a row does; words one by one.
      const block = [...el.children].slice(n).filter((x) => x.matches('.mdtable, .mdpre, img') || x.querySelector('img'));
      for (const x of block) comeIn(x, 4, 240);
      if (!block.length && tail > 0) fadeWords(el, was, el.textContent.length);
      foldPast();
    });
  } else if (el && !Say.whole && now - Say.moved > 700) followed(() => sayRow(false));
  if (Say.whole && Say.n >= Say.stops.length && !Fade.on.length) { followed(sayEnd); renderTask(); return; }
  if (Say.n < Say.stops.length || Say.whole || (el && $('convo').classList.contains('saying'))) sayNext();
}
api.on('tasksay', (m) => {
  if (!T.task || !m || m.id !== T.task.id || !sayGoes(T.task) || T.member || FLOAT) return;
  const at = T.task.steps.length;
  if (Say.whole) { if (at > Say.at) followed(sayEnd); else return; }
  const first = Say.at !== at;
  sayMore(at, m.text);
  if (first) renderTask();
});
// Steps came (t: the conversation now, had: how many there were): the answer among them, or it's still being written after them.
function saySteps(t, had) {
  if (T.member || FLOAT) { sayEnd(); return; }
  let i = t.steps.length - 1;
  while (i >= had && (t.steps[i].kind !== 'text' || t.steps[i].sub)) i--;
  // One that was there before the page was looked at again just stands.
  if (i >= had && !document.hidden && Date.now() - (t.steps[i].at || 0) < 4000) sayWhole(i, t.steps[i].text);
  else if (i >= had) sayEnd();
  else if (Say.at >= had && !Say.whole) { if (!sayGoes(t)) sayEnd(); else sayNow(t.steps.length); }
}
