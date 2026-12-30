'use strict';
// An answer as it's being written: a paragraph (an item, a table) shows once it's whole, in one fade, and the conversation comes up once
// for it (words.js). It stands where its step will, so nothing moves when that comes: the conversation draws a .say with data-saying
// there (stepHtml), and what's in it is drawn here.
// at: which step it is; the rest: WORDS (words.js).
const NOTHING = Object.assign({ at: -1 }, WORDS);
const Say = Object.assign({ raf: 0, t: null }, NOTHING);
const sayOn = (i) => Say.at === i;
const sayEl = () => document.querySelector('#convo > [data-saying]');
// Its turn goes on, also while a card waits for the user.
const sayGoes = (t) => t.status === 'running' || t.status === 'needs';
// More is to come: it's at work, or what waits begins its next turn.
const goesOn = (t) => !!t && (sayGoes(t) || !!(t.queue || []).length);
// What has come of the answer that would be step `at`.
function sayMore(at, text, whole) {
  if (Say.at !== at && Say.at >= 0) place.whole(Say.at); // (the ones before show all at once)
  if (Say.at !== at) Object.assign(Say, NOTHING, { at });
  if (!Say.whole && (text !== Say.text || whole)) { Say.text = text; Say.whole = !!whole; Say.ready = piecesOf(text, whole); }
  piecesNow(Say, document.hidden);
  if (!Say.raf) sayNext();
}
// Its step is there: the rest of it comes with it.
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
function sayEnd() { if (Say.at >= 0) place.whole(Say.at); if (Say.whole) sayStays(); cancelAnimationFrame(Say.raf); clearTimeout(Say.t); const had = Say.at >= 0; Object.assign(Say, NOTHING, { raf: 0 }); return had; }
// At the next frame (where none are drawn, the page is off screen, a moment later), or once the piece before has come to its place.
function sayNext() {
  cancelAnimationFrame(Say.raf); clearTimeout(Say.t); Say.raf = 0;
  if (Say.at < 0) return;
  const left = Say.whole || Say.n !== Say.shown ? 0 : piecesNow(Say, document.hidden);
  if (left < 0) return;
  if (!left) Say.raf = requestAnimationFrame(sayTick);
  Say.t = setTimeout(sayTick, left || 400);
}
// What there is to see of it, in its place. → what's new in it, null: nothing.
function sayFill() {
  const el = sayEl();
  if (!el || !Say.n || (el.firstChild && Say.shown === Say.n)) return null;
  const had = new Set(el.querySelectorAll('*')), again = !had.size && Say.shown > 0, s = Say.whole && T.task.steps[Say.at];
  patch(el, s && s.text === Say.text ? sayHtml(s.text, T.task, s.at) : md(Say.text.slice(0, Say.n)));
  if (Say.shown === Say.n) return null; // (the conversation was drawn anew around it)
  Say.shown = Say.n; Say.moved = performance.now();
  if (!Say.raf) sayNext();
  return again ? [] : piecesIn(el, had);
}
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
function sayTick() {
  Say.raf = 0; clearTimeout(Say.t);
  if (Say.at < 0 || !T.task) return;
  piecesNow(Say, document.hidden);
  const el = sayEl();
  // (The first piece, in the place of the words before: once those have stood long enough, fold.js.)
  if (!el) { if (Say.n && turnGoes(T.task) && place.may(Say.at)) renderTask(); } else if (Say.n !== Say.shown) { let l; followed(() => { l = sayFill(); foldPast(); }); piecesCome(l, el); }
  if (Say.whole) { followed(sayEnd); renderTask(); return; }
  if (sayEl()) sayNext();
}
api.on('tasksay', (m) => {
  if (!T.task || !m || m.id !== T.task.id || !sayGoes(T.task) || T.member || FLOAT) return;
  const at = T.task.steps.length;
  if (Say.whole) { if (at > Say.at) followed(sayEnd); else return; }
  sayMore(at, m.text);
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
