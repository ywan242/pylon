'use strict';
// "The work in one line" on the phone (the Mac's page: ui/pages/fold.js). The Mac sends a line for each turn, and at work its newest
// words (src/phone.js, foldedOf); here it opens, its steps join it while it works, and the next words take the place of those before.
const { foldMover } = require('../ui/pages/foldmove.js');
const { placer } = require('../ui/pages/place.js');
const { openView } = require('../ui/pages/openview.js');
const { isFull } = require('../ui/pages/turns.js');
const { less, still, takes, FADE } = require('../ui/pages/words.js');
const AGAIN = 1000; // an open line gets what's new in it this often at most

// o: { $, S (app.js), glide(px), rise(px), tight() (openview.js), call, lost(e): says it couldn't be got, writing (saying.js), draw(fold): what changed is drawn again }
function folder({ $, S, glide, rise, tight, call, lost, writing, draw }) {
  // got: what a line stands for, by its key; kept: those opened at work, which fold once they're over; busy: being got; now: the newest
  // words that show; list: what's drawn (list).
  const F = { got: new Map(), kept: new Set(), busy: new Set(), now: null, list: [], t: 0 };
  const here = () => S.page === 'talk' && !!S.talk, at = (k) => `#items > [data-k="${CSS.escape(k)}"]`;
  const mover = foldMover({ holder: () => $('.cv'), clip: () => $('.cvc'), view: () => $('.scroll'), still, takes, fade: FADE });
  const place = placer({ line: (k) => $(`#items [data-fold="${CSS.escape(k)}"]`), words: (k) => (writing.W.k === k ? (writing.W.el && writing.W.el.isConnected ? writing.W.el : null) : $(`${at(k)} > .say`)), clip: () => $('.cvc'), again: () => { if (here()) draw(); }, grows: (k) => writing.W.k === k && !writing.W.whole, less, still, takes });
  // A line opened near the end: its list comes into view.
  const view = openView({
    view: () => $('.scroll'), holder: () => $('.cv'), atEnd: () => S.end, glide, rise, tight, line: (k) => $(`#items [data-fold="${CSS.escape(k)}"]`), on: (k) => S.talk.turn === k && !!S.talk.on,
    last: (k, end) => {
      let i = F.list.findIndex((e) => e.x.k === k && e.open), l = null;
      if (i < 0) return null;
      const el = (n) => $('#items').children[n];
      while (F.list[++i] && F.list[i].in) l = el(i).lastElementChild || l;
      while (F.list[i] && !['say', 'you', 'fold'].includes(F.list[i].x.t)) i++;
      const e = F.list[i], w = e ? e.x.t === 'say' && el(i).querySelector('.say') : $('#writing > .say');
      return l && end(l, w && w.offsetHeight ? w : null);
    },
  });
  const isOpen = (k) => S.open.has(k) && F.got.has(k), lines = () => S.talk.items.filter((x) => x.t === 'fold'), is = (x) => `${x.text} ${x.at} ${x.v}`;
  const inside = (e) => [e, e.x, ...e.in]; // a step, and what has a key in it

  // What a line stands for, got from the Mac. → whether it's there
  // (The page may be newer than that Mac's Pylon, which sends what it did one by one: each is a step itself, then.)
  async function get(x) {
    const id = S.talk.id, k = x.k, there = () => here() && S.talk.id === id;
    if (F.busy.has(k)) return false;
    F.busy.add(k);
    try { const r = await call('fold', { id, k }); if (there() && r.items) F.got.set(k, { is: is(x), at: performance.now(), items: r.items.map((e) => (e.x ? e : { k: `s${e.k}`, t: 'step', x: e, in: [] })) }); } finally { F.busy.delete(k); }
    return there() && F.got.has(k);
  }
  // It's open, and there's more in it by now.
  function more(k) {
    const x = lines().find((y) => y.k === k), g = F.got.get(k);
    if (!x || !S.open.has(k) || (g && g.is === is(x)) || F.busy.has(k)) return;
    clearTimeout(F.more);
    F.more = setTimeout(() => { if (!here()) return; const y = lines().find((z) => z.k === k); if (y) get(y).then((ok) => { if (ok) { draw(); more(k); } }, () => {}); }, g ? Math.max(0, g.at + AGAIN - performance.now()) : 0);
  }
  // The conversation came. → whether something folds with it.
  function came(t) {
    const l = t.items.filter((x) => x.t === 'fold');
    for (const x of l) {
      if (S.open.has(x.k)) { if (x.on) F.kept.add(x.k); more(x.k); } else if ((F.got.get(x.k) || {}).is !== is(x)) F.got.delete(x.k);
    }
    for (const k of F.kept) if (!S.open.has(k) || !l.some((x) => x.k === k)) F.kept.delete(k);
    return ready();
  }
  // Not while its answer is still coming in, while the user reads further up, or has something open or selected in it.
  function ready() {
    const l = lines().filter((x) => F.kept.has(x.k) && !x.on);
    if (!l.length || !S.end || writing.W.k || writing.moving()) return false;
    const s = getSelection();
    if ((!s.isCollapsed && $('.cv').contains(s.anchorNode)) || l.some((x) => ((F.got.get(x.k) || {}).items || []).some((e) => inside(e).some((y) => S.open.has(y.k))))) return false;
    for (const x of l) { F.kept.delete(x.k); S.open.delete(x.k); }
    return true;
  }
  // One waits to fold, and may now.
  function soon() { clearTimeout(F.t); F.t = setTimeout(() => { if (here() && ready()) moved(draw); }, 30); }
  function moved(fn) { const a = mover.was(); fn(true); mover.go(a); }

  /* What's drawn, in order: { x: the item, open: its line is, in: it's a step under one } */
  function list() {
    const t = S.talk, W = writing.W, l = t.items, out = [];
    let now = null, not = null; // the newest words, and the item they stand for
    place.turn(t.turn || null);
    if (t.on) {
      const x = now = l.find((y) => y.now) || null, stood = l.some((y) => y !== x && y.t === 'say' && y.k === place.k()), says = W.k && W.n > 0 && !l.some((y) => y.k === W.k && y.t === 'say'), g = isOpen(t.turn) && F.got.get(t.turn);
      // Words that are being written stand there from their first piece on. Too soon after the ones before: those, a moment longer.
      if (says && place.may(W.k)) { place.put(W.k); if (x && !x.keeps && !(g && !x.did)) { not = x; now = null; } }
      // (Those that stay, as they say as much as an answer does, are in the list already: not once more.)
      else if (x && !place.may(x.k) && (stood || (F.now && F.now.k === place.k()))) { not = x; now = stood ? null : F.now; } else if (x) place.put(x.k);
      // Opened, they're a step of the list like the others once something was done after them.
      if (now && now === x && x.did && g && g.items.some((e) => e.x.k === x.k)) { not = x; now = null; }
    } else if (t.turn && (place.k() === null || !l.some((y) => y.k === place.k()))) { // (its answer comes where they were)
      const x = l.slice(l.findIndex((y) => y.k === t.turn) + 1).filter((y) => y.t === 'say').pop();
      place.put(l.some((y) => y.k === t.turn) && x ? x.k : null);
    }
    F.now = now;
    const shown = new Set(l.filter((x) => x !== not).map((x) => x.k));
    for (const x of l) {
      if (x === not) { if (now) out.push({ x: now }); continue; }
      if (x.t !== 'fold') { out.push({ x }); continue; }
      const open = isOpen(x.k);
      out.push({ x, open });
      if (open) for (const e of F.got.get(x.k).items) if (!shown.has(e.x.k)) out.push({ x: e, in: true });
    }
    return F.list = out;
  }
  // How many of the first stand as they did; and whether one does.
  const NOT = new Set(['v', 'now', 'did', 'keeps']);
  const words = (e) => `${e.open || ''}${JSON.stringify(e.x, (k, v) => (NOT.has(k) ? undefined : v))}`;
  const alike = (a, b) => a.open === b.open && (a.x === b.x || words(a) === words(b));
  function same(a, b) { let n = 0; while (n < a.length && n < b.length && alike(a[n], b[n])) n++; return n; }
  // Words on the way are gray, till the turn is over (or they say as much as an answer does).
  function gray() {
    const t = S.talk, W = writing.W, k = t.on ? place.k() : null, x = k === null ? null : t.items.find((y) => y.k === k && y.t === 'say') || F.now;
    for (const e of app().querySelectorAll('#items > * > .say, #writing > .say')) {
      const w = e === W.el, mine = k !== null && (w ? W.k === k : e.parentElement.dataset.k === k);
      e.classList.toggle('past', mine && !(x && x.k === k && x.keeps) && !isFull(w ? W.text : x ? x.text : ''));
    }
  }
  const app = () => $('.cv');
  // Whether those words are final: not of the turn at work.
  function over(k) { const t = S.talk, at = (y) => t.items.findIndex((x) => x.k === y), i = at(k); return !t.on || (i >= 0 && i < at(t.turn)); }
  // An item by its key, also one in a line.
  function item(k) { return S.talk.items.find((x) => x.k === k) || F.list.flatMap((e) => (e.in ? inside(e.x) : [e.x])).find((x) => x.k === k); }

  /* A line opened or closed: it stays where it is, and what's under it makes way. */
  async function press(k) {
    const go = !isOpen(k), id = S.talk.id, line = () => $(`#items [data-fold="${CSS.escape(k)}"]`), x = S.talk.items.find((y) => y.k === k);
    if (go && x && (F.got.get(k) || {}).is !== is(x)) {
      try { if (!(await get(x)) || !line()) return; } catch (e) { if (S.talk && S.talk.id === id) lost(e); return; }
    }
    view.turn({ key: k, el: line(), get: line, on: go, draw: () => {
      const sc = $('.scroll'), y = line().getBoundingClientRect().top;
      if (go) S.open.add(k); else S.open.delete(k);
      if (go && x && x.on) F.kept.add(k); else F.kept.delete(k);
      S.end = false; draw();
      sc.scrollTop += line().getBoundingClientRect().top - y;
    } });
    if (go && !still()) for (const [i, e] of F.list.entries()) if (e.in) for (const c of $('#items').children[i].children) if (!c.getAnimations().length) c.animate([{ opacity: 0 }, { opacity: 1 }], FADE);
    if (!go) shut(); else more(k);
  }
  // Opened at once, for a place in it (jobs.js). with: what else is opened then, of its steps.
  async function show(k, also) {
    const x = S.talk.items.find((y) => y.k === k);
    if (!x) return;
    try { if (!isOpen(k) && !(await get(x))) return; } catch (e) { lost(e); return; }
    S.open.add(k); if (x.on) F.kept.add(k);
    also((F.got.get(k) || { items: [] }).items);
  }
  // A step in a list opened or closed. b: what was tapped; get: the same one once draw drew it.
  function step(b, get, on, fn) {
    const g = b.closest('.list-in'), i = [...$('#items').children].indexOf(g);
    let n = i;
    while (n >= 0 && F.list[n] && F.list[n].in) n--;
    if (i < 0 || n === i || !F.list[n]) { fn(); return; }
    view.turn({ key: F.list[n].x.k, step: b.dataset.open, el: b, get, on, draw: fn });
  }
  // Something was closed: at the end again, it follows again, and what waited may fold.
  function shut() { const sc = $('.scroll'); if (sc.scrollHeight - sc.clientHeight - sc.scrollTop <= 8 && !S.room.on()) S.end = true; soon(); }

  /* The words being written (saying.js): whether they stand there; or may now, and so do. */
  const stands = (k) => !S.talk.turn || !S.talk.on || place.k() === k || S.talk.items.some((x) => x.k === k && x.t === 'say' && !x.now); // (also those a turn before ended with)
  const begins = (k) => { if (place.may(k)) draw(); };
  return { over, step, show, before: view.before, follow: (fold) => { if (S.end || fold) view.after(); else view.follow(); }, came, soon, moved, list, same, alike, gray, item, press, shut, stands, begins, named: place.named, whole: place.whole, was: place.was, room: place.room, go: place.go, has: (k) => F.got.has(k), clear: () => { clearTimeout(F.t); clearTimeout(F.more); view.clear(); F.got.clear(); F.kept.clear(); F.now = null; place.clear(); F.list = []; } };
}
module.exports = { folder };
