'use strict';
// An answer as it's being written, on the phone: as on the Mac (ui/pages/saying.js), its words come in at an even pace, each
// fading in where it stays, and the conversation glides along at its end. It's drawn in one element, which stands after what's
// there (#writing) and, once the answer itself has come, in its place (place); when all of it shows, the item is drawn as ever.
const { WORDS, still, spring, beat, paced, stopsOf, soFar, Fade, fadeWords } = require('../ui/pages/words.js');

// o: { $, S (app.js), rested(): the glide is over, html(text) → as HTML, now() (the Mac's clock), drawn(k): that item is all there, row(): draws the row at work, sent: () => how a message under it stays (ui/pages/sentmove.js), box(px): its message box that much higher, folds: () => where they may stand (fold.js) }
function writer({ $, S, folds, sent, box, html, now, drawn, rested, row: rowAt }) {
  const W = Object.assign({ k: '', el: null, raf: 0, t: null }, WORDS); // k: the item it is, '': none
  const goes = (t) => t.status === 'running' || t.status === 'needs'; // (a card waits for the user: the turn goes on after it)
  /* ---------- What comes ---------- */
  function set(text, whole) {
    if (!W.whole && (text !== W.text || whole)) { W.text = text; W.whole = whole; W.stops = stopsOf(text, whole); }
    if (!W.el) W.el = Object.assign(document.createElement('div'), { className: 'say' });
    if (!W.raf) next();
  }
  // keep: what stands is the item's own now.
  function stop(keep) {
    cancelAnimationFrame(W.raf); clearTimeout(W.t);
    const { k, el } = W;
    Object.assign(W, WORDS, { k: '', el: null, raf: 0 });
    if (el && !keep) el.remove();
    row(false);
    return k;
  }
  const finish = () => { if (!W.k) return; folds().whole(W.k); const at = W.el && W.el.parentElement; drawn(stop(true)); if (at && at.id === 'writing') at.replaceChildren(); };
  // A few more words of what's being written. from: how many letters of it came before.
  function more({ k, from, text }) {
    if (typeof text !== 'string' || !S.talk || !goes(S.talk)) return; // (its turn is over: the answer is there)
    const going = W.k && !W.whole;
    if (from ? !going || from !== W.text.length : false) return; // (some are missing: the answer itself comes)
    const all = from ? W.text + text : text;
    if (!going || !all.startsWith(W.text)) { finish(); W.moved = performance.now(); }
    name(k);
    set(all, false);
    place();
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
    } else if (last && now() - (last.at || 0) < 4000) { finish(); W.moved = performance.now(); W.k = last.k; set(last.text, true); } // (all at once: an older Mac, or Codex)
  }
  // k is only where the answer was going to be: a message that came meanwhile may have that place, and keeps it.
  function place() {
    if (!W.k || !$('#writing')) return;
    if (!folds().stands(W.k)) { W.el.remove(); return; } // (at work: from its first word on, once those before it have stood long enough)
    const x = S.talk && S.talk.items.find((y) => y.k === W.k), at = (x && x.t === 'say' && $(`#items > [data-k="${CSS.escape(W.k)}"]`)) || $('#writing');
    if (W.el.parentElement !== at || at.childNodes.length > 1) at.replaceChildren(W.el);
    if (!W.raf && Math.floor(W.n) !== W.shown) next();
  }
  // Words selected in it stay so, though it's put elsewhere. → puts them back
  function picked() {
    const s = getSelection(), el = W.el;
    if (!el || s.isCollapsed || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) return () => {};
    const l = [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset];
    return () => { if (el.isConnected && l[0].isConnected && l[2].isConnected) s.setBaseAndExtent(...l); };
  }
  /* ---------- As it's drawn ---------- */
  // At the next frame; where none are drawn, a moment later, all of it.
  function next() {
    cancelAnimationFrame(W.raf); clearTimeout(W.t);
    W.raf = requestAnimationFrame(() => tick(false));
    W.t = setTimeout(() => tick(true), 400);
  }
  // The row at work: away while words come in (app.css). Back when none come for a while.
  function row(on) { const c = $('.cv'); if (!c || c.classList.contains('saying') === on) return; c.classList.toggle('saying', on); rowAt(); }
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
  function tick(all) {
    W.raf = 0; clearTimeout(W.t);
    if (!W.k) return;
    if (!S.talk || !$('#writing')) { stop(); return; }
    const at = performance.now(), el = W.el;
    paced(W, at, !goes(S.talk), all || document.hidden);
    const k = Math.floor(W.n);
    if (k > 0 && !el.isConnected) folds().begins(W.k);
    if (el.isConnected && k !== W.shown) {
      const more_ = k - Math.max(0, W.shown);
      W.shown = k; W.moved = at;
      followed(() => {
        row(k > 0);
        const was = el.textContent.length, n = el.children.length;
        const t = document.createElement('template');
        t.innerHTML = html(soFar(W.text, k ? W.stops[k - 1] : 0));
        put(el, t.content);
        // A table or a code block comes in whole; words one by one.
        const block = [...el.children].slice(n).filter((x) => x.matches('.mdtable, .mdpre'));
        for (const x of block) if (!document.hidden) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
        if (!block.length && more_ > 0) fadeWords(el, was, el.textContent.length);
        folds().gray();
      });
    } else if (!W.whole && at - W.moved > 700) followed(() => row(false));
    if (W.whole && W.n >= W.stops.length && !Fade.on.length) { followed(finish); return; }
    if (W.n < W.stops.length || W.whole || $('.cv').classList.contains('saying')) next();
  }

  /* ---------- Following at the end ---------- */
  const G = { y: 0, v: 0, raf: 0, at: 0, box: 0, bv: 0 }; // how far it still has to go, and its speed; box: the same for the box's height, as it gets smaller
  function followed(fn) {
    const sc = $('.scroll'), was = S.end ? sent().was() : null, top = sc.scrollTop;
    fn();
    if (!S.end) return;
    if (was) sent().keep(was, goesOn());
    sc.scrollTop = sc.scrollHeight;
    glide(sc.scrollTop - top);
    if (was) sent().go(was);
  }
  const goesOn = () => !!S.talk && (goes(S.talk) || !!S.talk.queue.length || S.out.some((m) => m.id === S.talk.id)); // (more is to come)
  function glide(by, less = 0) {
    const at = beat();
    if (!by && !less) return;
    if (still() || (G.raf && at - G.at > 200)) { rest(); return; } // (no frames for a while: it's simply there)
    if (G.raf) go(at);
    const most = $('.scroll').clientHeight;
    G.y = Math.max(-most, Math.min(most, G.y + by));
    G.box = Math.max(0, G.box + less);
    if (!G.raf) { G.at = at; G.v = G.bv = 0; G.raf = requestAnimationFrame(on); }
    move();
  }
  function go(at) { const dt = Math.max(0, at - G.at) / 1000; [G.y, G.v] = spring(G.y, G.v, dt); [G.box, G.bv] = spring(G.box, G.bv, dt); G.at = Math.max(G.at, at); }
  function on(at) {
    go(at);
    if (Math.abs(G.y) < 0.3 && G.box < 0.3) { rest(); return; }
    move();
    G.raf = requestAnimationFrame(on);
  }
  function move() { const c = $('.cv'); if (c) c.style.transform = G.y ? `translateY(${G.y.toFixed(2)}px)` : ''; box(G.box); }
  // What's on its way gets to now.
  function onNow() { if (!G.raf) return; if (beat() - G.at > 200) { rest(); return; } go(beat()); move(); }
  function rest() { const on1 = !!G.raf; cancelAnimationFrame(G.raf); Object.assign(G, { y: 0, v: 0, raf: 0, box: 0, bv: 0 }); move(); if (on1) rested(); }
  // A finger on it: it stops where it is on screen, and the scroll goes on from there.
  function held() { if (!G.raf) return; const y = G.y; rest(); $('.scroll').scrollTop -= y; }

  // Under a finger (a card pulled down): so many pixels lower; let go, it runs on from there.
  function pull(y) { cancelAnimationFrame(G.raf); Object.assign(G, { y, v: 0, raf: 0 }); move(); }
  function drop(v) { if (!G.y || G.raf) return; G.v = v; G.at = beat(); G.raf = requestAnimationFrame(on); }

  return { high: () => G.box, pull, drop, more, came, place, picked, stop: () => { stop(); rest(); }, glide, held, onNow, goesOn, followed, W, moving: () => !!G.raf || !!G.y };
}
module.exports = { writer };
