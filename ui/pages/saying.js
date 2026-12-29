'use strict';
// An answer as it's being written: its words come in at an even pace, however they arrive (Claude Code sends them in
// bursts; Codex says it all at once), each fading in where it stays (moving.js). It stands where its step will, so nothing
// moves when that comes: the conversation draws an empty .say with data-saying there (stepHtml), and only what's in it is drawn here.
// at: which step it is; text: what has come; stops: where it may be cut (stopsOf); n: how many of those show, and a part of the
// next; pace: words a second; whole: its step is there; until: when all of it must be there (the turn has ended).
const NOTHING = { at: -1, text: '', stops: [], n: 0, pace: 14, whole: false, until: 0, shown: -1, last: 0, moved: 0 };
const Say = Object.assign({ raf: 0, t: null }, NOTHING);
const sayOn = (i) => Say.at === i;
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
// What has come of the answer that would be step `at`.
function sayMore(at, text, whole) {
  if (Say.at !== at) Object.assign(Say, NOTHING, { at, moved: performance.now() });
  if (!Say.whole && (text !== Say.text || whole)) { Say.text = text; Say.whole = !!whole; Say.stops = stopsOf(text, whole); }
  if (!Say.raf) sayNext();
}
// Its step is there: the rest of it comes in.
function sayWhole(at, text) { if (!sayOn(at) && Say.at >= 0 && !Say.whole) Say.at = at; sayMore(at, text, true); }
function sayEnd() { cancelAnimationFrame(Say.raf); clearTimeout(Say.t); const had = Say.at >= 0; Object.assign(Say, NOTHING, { raf: 0 }); sayRow(false); return had; }
// At the next frame; where no frames are drawn (the page is off screen), a moment later, all of it.
function sayNext() {
  cancelAnimationFrame(Say.raf); clearTimeout(Say.t);
  Say.raf = requestAnimationFrame(() => sayTick(false));
  Say.t = setTimeout(() => sayTick(true), 400);
}
// What's done to the conversation while it's followed at its end: the rest glides.
function followed(fn) {
  const sc = $('scroller'), top = sc.scrollTop;
  fn();
  if (T.atEnd) { sc.scrollTop = sc.scrollHeight; if (sc.scrollTop !== top) glide(sc.scrollTop - top); }
}
// The row at work: away while words come in (pyl.css). Back when none come for a while (it's writing a table, say).
function sayRow(on) {
  const c = $('convo');
  if (!c || c.classList.contains('saying') === on) return;
  const was = rowsNow();
  c.classList.toggle('saying', on);
  rowMoves(was);
  if (!on) comeIn(c.querySelector(':scope > .cline.meta'), 0, 160);
}
function sayTick(all) {
  Say.raf = 0; clearTimeout(Say.t);
  if (Say.at < 0 || !T.task) return;
  const now = performance.now(), dt = Math.min(0.1, Say.last ? (now - Say.last) / 1000 : 0.016), left = Say.stops.length - Say.n;
  Say.last = now;
  // What waits is out in 0.6 s, but never slower than 14 words a second nor faster than 90; the pace itself changes slowly.
  Say.pace += (Math.max(14, Math.min(90, left / 0.6)) - Say.pace) * (1 - Math.pow(0.95, dt * 60));
  if (Say.whole && !Say.until && T.task.status !== 'running') Say.until = now + 400; // the turn has ended: no waiting for words
  const rate = Say.until ? Math.max(Say.pace, left / Math.max(0.016, (Say.until - now) / 1000)) : Say.pace;
  Say.n = all || document.hidden ? Say.stops.length : Math.min(Say.stops.length, Say.n + dt * rate);
  const el = document.querySelector('#convo > [data-saying]'), k = Math.floor(Say.n);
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
    });
  } else if (el && !Say.whole && now - Say.moved > 700) followed(() => sayRow(false));
  if (Say.whole && Say.n >= Say.stops.length && !Fade.on.length) { sayEnd(); renderTask(); return; }
  if (Say.n < Say.stops.length || Say.whole || (el && $('convo').classList.contains('saying'))) sayNext();
}
api.on('tasksay', (m) => {
  if (!T.task || !m || m.id !== T.task.id || T.task.status !== 'running' || T.member || FLOAT) return;
  const at = T.task.steps.length;
  if (Say.whole) { if (at > Say.at) sayEnd(); else return; }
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
  else if (Say.at >= had && !Say.whole) { if (t.status !== 'running') sayEnd(); else Say.at = t.steps.length; }
}
