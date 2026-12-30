'use strict';
// "The work in one line" on the phone (the Mac's page: ui/pages/fold.js). The Mac sends a line for each turn that's over (src/phone.js,
// foldedOf); here it opens, and a turn that was at work on this screen folds into it once its answer is all there.
const { foldMover } = require('../ui/pages/foldmove.js');
const { still } = require('../ui/pages/words.js');

// o: { $, S (app.js), call, lost(e): says it couldn't be got, writing (saying.js), draw(): what changed is drawn again }
function folder({ $, S, call, lost, writing, draw }) {
  // got: what a line stands for, by its key; flat: turns that show all of it because they were at work while shown; busy: one being got.
  const F = { got: new Map(), flat: new Set(), busy: '', list: [], t: 0 };
  const num = (k) => { const n = parseInt(String(k).replace(/^w/, ''), 10); return Number.isNaN(n) ? -1 : n; };
  const mover = foldMover({ holder: () => $('.cv'), clip: () => $('.cvc'), view: () => $('.scroll'), still });
  const isOpen = (k) => S.open.has(k) && F.got.has(k), on = () => S.talk.on || [];
  const held = () => S.talk.items.filter((x) => x.t === 'fold' && F.flat.has(x.k) && !on().includes(x.k));

  // The conversation came. → whether something folds with it.
  function came(t) {
    for (const x of t.items) {
      if (x.t !== 'fold') continue;
      const g = F.got.get(x.k), is = `${x.text} ${x.at}`;
      if (x.in) F.got.set(x.k, { is, items: x.in }); else if (g && g.is !== is) F.got.delete(x.k); // (it went on, and is over again)
    }
    const l = on(), here = new Set(t.items.map((x) => x.k));
    for (const k of F.flat) if (!l.includes(k) && !(here.has(k) && F.got.has(k))) F.flat.delete(k);
    for (const k of l) F.flat.add(k);
    return ready();
  }
  // Not while its answer is still coming in, while the user reads further up, or has something open or selected in it.
  function ready() {
    const l = held();
    if (!l.length || !S.end || writing.W.k || writing.moving()) return false;
    const s = getSelection(), opened = (y) => S.open.has(y.k) || (y.list || []).some((z) => z.k && S.open.has(z.k));
    if ((!s.isCollapsed && $('.cv').contains(s.anchorNode)) || l.some((x) => F.got.get(x.k).items.some(opened))) return false;
    for (const x of l) F.flat.delete(x.k);
    return true;
  }
  // One waits to fold, and may now.
  function soon() { clearTimeout(F.t); F.t = setTimeout(() => { if (S.page === 'talk' && S.talk && ready()) moved(draw); }, 30); }
  function moved(fn) { const a = mover.was(); fn(true); mover.go(a); }

  /* What's drawn, in order: { x: the item, at: '' | 'on' (at work, or it waits to fold) | 'in' (under its opened line), open } */
  function list() {
    const out = [], flat = held().map((x) => x.k), from = Math.min(...on().map(num), Infinity);
    let turn = null; // the one that's shown flat, and what's of it
    const end = () => { if (turn) out.push(...turn.sort((a, b) => num(a.x.k) - num(b.x.k))); turn = null; };
    for (const x of S.talk.items) {
      // (What the user said while it worked, an answer to a card, stands among it.)
      if (x.t === 'fold' || (x.t === 'you' && !(turn && turn.some((y) => num(y.x.k) > num(x.k))))) end();
      if (x.t !== 'fold') { (turn || out).push({ x, at: turn || num(x.k) >= from ? 'on' : '' }); continue; }
      if (flat.includes(x.k)) { turn = F.got.get(x.k).items.map((y) => ({ x: y, at: 'on' })); continue; }
      const open = isOpen(x.k);
      out.push({ x, at: '', open });
      if (open) for (const y of F.got.get(x.k).items) out.push({ x: y, at: 'in' });
    }
    end();
    return F.list = out;
  }
  // How many of the first stand as they did.
  const words = (e) => `${e.open || ''}${JSON.stringify(e.x, (k, v) => (k === 'in' ? undefined : v))}`;
  function same(a, b) { let n = 0; while (n < a.length && n < b.length && (a[n].x === b[n].x && a[n].open === b[n].open || words(a[n]) === words(b[n]))) n++; return n; }
  // A sentence stands gray once something was done after it.
  function gray() {
    const l = F.list, rows = $('#items').children;
    let after = false;
    for (let i = l.length - 1; i >= 0; i--) {
      const { x, at } = l[i];
      if (x.t === 'you') after = false;
      if (x.t === 'say') { const e = rows[i] && rows[i].querySelector(':scope > .say'); if (e) e.classList.toggle('past', at === 'in' || (at === 'on' && after)); }
      if (x.t !== 'you' && x.t !== 'need' && !(x.t === 'say' && x.k === writing.W.k)) after = true;
    }
  }
  // An item by its key, also one in a line, or among what it did in a row.
  function item(k) {
    for (const x of [...S.talk.items, ...F.list.map((e) => e.x)]) { if (x.k === k) return x; const y = Array.isArray(x.list) && x.list.find((z) => z.k === k); if (y) return y; }
    return undefined;
  }

  /* A line opened or closed: it stays where it is, and what's under it makes way. */
  async function press(k) {
    const go = !isOpen(k), id = S.talk.id, line = () => $(`#items [data-fold="${CSS.escape(k)}"]`);
    if (go && !F.got.has(k)) {
      if (F.busy === k) return;
      F.busy = k;
      try {
        const x = S.talk.items.find((y) => y.k === k), r = await call('fold', { id, k });
        if (x && r.items) F.got.set(k, { is: `${x.text} ${x.at}`, items: r.items });
      } catch (e) { if (S.talk && S.talk.id === id) lost(e); }
      F.busy = '';
      if (!S.talk || S.talk.id !== id || S.page !== 'talk' || !F.got.has(k) || !line()) return;
    }
    const sc = $('.scroll'), y = line().getBoundingClientRect().top;
    if (go) S.open.add(k); else S.open.delete(k);
    S.end = false; draw();
    sc.scrollTop += line().getBoundingClientRect().top - y;
    if (go && !still()) for (const [i, e] of F.list.entries()) if (e.at === 'in') for (const c of $('#items').children[i].children) if (!c.getAnimations().length) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    if (!go) shut();
  }
  // Something was closed: at the end again, it follows again, and what waited may fold.
  function shut() { const sc = $('.scroll'); if (sc.scrollHeight - sc.clientHeight - sc.scrollTop <= 8 && !S.room.on()) S.end = true; soon(); }

  return { came, soon, moved, list, same, gray, item, press, shut, has: (k) => F.got.has(k), all: () => !held().length, clear: () => { clearTimeout(F.t); F.got.clear(); F.flat.clear(); F.list = []; } };
}
module.exports = { folder };
