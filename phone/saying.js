'use strict';
// An answer as it's being written, on the phone: as on the Mac (ui/pages/saying.js), a paragraph shows once it's whole, in one fade,
// and the conversation comes up once for it. It's drawn in one element, which stands after what's there (#writing) and, once the
// answer itself has come, in its place (place); when all of it shows, the item is drawn as ever.
const { WORDS, glider, piecesNow, piecesOf, piecesIn, piecesCome } = require('../ui/pages/words.js');

// o: { $, S (app.js), rested(): the conversation has come to its place, html(text) → as HTML, now() (the Mac's clock), drawn(k): that item is all there, sent: () => how a message under it stays (ui/pages/sentmove.js), box(px): its message box that much higher, folds: () => where they may stand (fold.js) }
function writer({ $, S, folds, sent, box, html, now, drawn, rested }) {
  const W = Object.assign({ k: '', el: null, raf: 0, t: null }, WORDS); // k: the item it is, '': none
  const goes = (t) => t.status === 'running' || t.status === 'needs'; // (a card waits for the user: the turn goes on after it)
  /* ---------- What comes ---------- */
  function set(text, whole) {
    if (!W.whole && (text !== W.text || whole)) { W.text = text; W.whole = whole; W.ready = piecesOf(text, whole); }
    if (!W.el) W.el = Object.assign(document.createElement('div'), { className: 'say' });
    piecesNow(W, document.hidden);
    if (!W.raf) next();
  }
  // keep: what stands is the item's own now.
  function stop(keep) {
    cancelAnimationFrame(W.raf); clearTimeout(W.t);
    const { k, el } = W;
    Object.assign(W, WORDS, { k: '', el: null, raf: 0 });
    if (el && !keep) el.remove();
    return k;
  }
  const finish = () => { if (!W.k) return; folds().whole(W.k); const at = W.el && W.el.parentElement; drawn(stop(true)); if (at && at.id === 'writing') at.replaceChildren(); };
  // More of what's being written. from: how many letters of it came before.
  function more({ k, from, text }) {
    if (typeof text !== 'string' || !S.talk || !goes(S.talk)) return; // (its turn is over: the answer is there)
    const going = W.k && !W.whole;
    if (from ? !going || from !== W.text.length : false) return; // (some are missing: the answer itself comes)
    const all = from ? W.text + text : text;
    if (!going || !all.startsWith(W.text)) finish();
    name(k);
    set(all, false);
  }
  // The same words, now another item.
  function name(k) { k = String(k); if (W.k && W.k !== k) folds().named(W.k, k); W.k = k; }
  // The conversation came, was: its items before. The answer among the new ones, or it's still being written after them.
  function came(t, was) {
    if (!was.length) { stop(); return; }
    if (document.hidden) { finish(); return; }
    const had = new Set(was.map((x) => x.k)), last = t.items.filter((x) => x.t === 'say' && !had.has(x.k)).pop();
    if (W.k && !W.whole) {
      const x = t.items.find((y) => y.t === 'say' && y.k === W.k) || last;
      if (x) { name(x.k); set(x.text, true); } else if (!goes(t)) stop();
    } else if (last && now() - (last.at || 0) < 4000) { finish(); W.k = last.k; set(last.text, true); } // (all at once: an older Mac, or Codex)
  }
  // k is only where the answer was going to be: a message that came meanwhile may have that place, and keeps it.
  function place() {
    if (!W.k || !$('#writing')) return;
    if (!folds().stands(W.k)) { W.el.remove(); return; } // (at work: from its first piece on, once those before it have stood long enough)
    const x = S.talk && S.talk.items.find((y) => y.k === W.k), at = (x && x.t === 'say' && $(`#items > [data-k="${CSS.escape(W.k)}"]`)) || $('#writing');
    if (W.el.parentElement !== at || at.childNodes.length > 1) at.replaceChildren(W.el);
    come = fill();
  }
  // It's drawn, and where it will be: what's new in it fades in.
  let come = null;
  function came1() { piecesCome(come, W.el); come = null; }
  // Words selected in it stay so, though it's put elsewhere. → puts them back
  function picked() {
    const s = getSelection(), el = W.el;
    if (!el || s.isCollapsed || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) return () => {};
    const l = [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset];
    return () => { if (el.isConnected && l[0].isConnected && l[2].isConnected) s.setBaseAndExtent(...l); };
  }
  /* ---------- As it's drawn ---------- */
  // At the next frame (where none are drawn, a moment later), or once the piece before has come to its place.
  function next() {
    cancelAnimationFrame(W.raf); clearTimeout(W.t); W.raf = 0;
    const left = W.whole || W.n !== W.shown ? 0 : piecesNow(W, document.hidden);
    if (!W.k || left < 0) return;
    if (!left) W.raf = requestAnimationFrame(tick);
    W.t = setTimeout(tick, left || 400);
  }
  // Only what changed is drawn again, and text that grew only grows: words selected in it stay so.
  function put(el, now) {
    const was = [...el.childNodes], is = [...now.childNodes];
    for (let i = 0; i < Math.max(was.length, is.length); i++) {
      const a = was[i], b = is[i];
      if (!b) a.remove();
      else if (!a) el.append(b);
      else if (a.isEqualNode(b)) continue;
      else if (a.nodeType === 3 && b.nodeType === 3 && b.data.startsWith(a.data)) a.appendData(b.data.slice(a.data.length));
      else if (a.nodeType === 1 && b.nodeType === 1 && a.cloneNode(false).isEqualNode(b.cloneNode(false))) put(a, b);
      else a.replaceWith(b);
    }
  }
  // What there is to see of it. → what's new in it, null: nothing.
  function fill() {
    const el = W.el;
    if (W.shown === W.n) return null;
    const had = new Set(el.querySelectorAll('*')), t = document.createElement('template');
    t.innerHTML = html(W.text.slice(0, W.n));
    put(el, t.content);
    W.shown = W.n; W.moved = performance.now();
    if (!W.raf) next();
    return piecesIn(el, had);
  }
  function tick() {
    W.raf = 0; clearTimeout(W.t);
    if (!W.k) return;
    if (!S.talk || !$('#writing')) { stop(); return; }
    piecesNow(W, document.hidden);
    const { el } = W;
    if (!el.isConnected) { if (W.n) folds().begins(W.k); } else if (W.n !== W.shown) { followed(() => { come = fill(); folds().gray(); }); came1(); }
    if (W.whole) { followed(finish); return; }
    if (el.isConnected) next();
  }

  /* ---------- Following at the end ---------- */
  const { glide, rise, end: rest, now: onNow, held, pull, drop, keep, even, high, moving } = glider({ holder: () => $('.cv'), view: () => $('.scroll'), box, moved: () => sent().put(), rested });
  function followed(fn) {
    const sc = $('.scroll'), was = S.end ? sent().was() : null, top = sc.scrollTop;
    fn();
    if (!S.end) return;
    if (was) sent().keep(was, goesOn());
    sc.scrollTop = sc.scrollHeight;
    const closer = rise(sc.scrollTop - top);
    if (was) sent().go(was, closer);
  }
  const goesOn = () => !!S.talk && (goes(S.talk) || !!S.talk.queue.length || S.out.some((m) => m.id === S.talk.id)); // (more is to come)
  return { high, pull, drop, keep, even, more, came, came1, place, picked, stop: () => { stop(); rest(); }, glide, rise, held, onNow, goesOn, followed, W, moving };
}
module.exports = { writer };
