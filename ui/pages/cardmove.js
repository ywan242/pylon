'use strict';
// How a card over the message box moves (docs/DESIGN-SYSTEM.md, "A card"; drawn in the design "Cards, moving"), on the Mac
// (task.js) and the phone (phone/app.js) alike. A card is one sheet: its bottom stays put and only its top edge travels, on the
// conversation's own spring, as it comes, folds, opens, is answered, and makes room for the next.
// The new card is laid out at once, where it ends up, and takes clicks there. On the way its paper is drawn behind it, in pieces
// that only slide (the top edge in a part fixed at the bottom), its words come in, and those of the one before go out.

// Something fading from a to b, once `wait` ms have gone by.
const fader = (a, b, ms = 0, wait = 0, how = (x) => x) => ({ a, b, ms, wait, how, t0: 0 });
const faded = (f, now) => { const x = f.ms ? Math.max(0, Math.min(1, (now - f.t0 - f.wait) / f.ms)) : 1; return f.a + (f.b - f.a) * f.how(x); };
const fadeDone = (f, now) => now - f.t0 >= f.wait + f.ms;
const goingIn = (x) => 1 - (1 - x) ** 4, goingOut = (x) => x * x; // (as --ease-out and --ease-in)

const SEAM = 24, ROOM = 40; // where a sheet's two parts meet, above its bottom; the room for its shadow around it

// o: { card(): what holds the card (.stk with .nx and .ask, or .fd), at(): an empty element right under it, dock(): what holds
//   both, scroller(), clip(): the conversation's own holder in it, over(): what stands between the conversation and the card,
//   spring, beat, less (words.js) }
function cardMover(o) {
  let S = null; // while something moves: { floor, main, edge, outs, … }; each has y, how much higher its top edge is than where it ends up, and its speed v
  const looks = {}; // the paper of a card, a folded one and an edge: { bg, shadow, r }
  const px = (n) => `${n.toFixed(2)}px`;

  /* ---------- What's there ---------- */
  function read() {
    const c = o.card(), root = c.querySelector('.ask, .fd');
    if (!root) return { key: '', edge: '', h: 0, tot: 0 };
    const nx = c.querySelector('.nx'), look = root.matches('.fd') ? 'f' : 'c', r = root.getBoundingClientRect();
    const sc = root.querySelector('.in');
    return { key: (root.closest('[data-k]') || root).dataset.k || '', look, root, h: r.height, w: r.width, nx, edge: nx ? nx.dataset.k : '', eh: nx ? r.height + nx.offsetHeight + parseFloat(getComputedStyle(nx).marginBottom) : 0,
      tot: o.at().getBoundingClientRect().top - c.getBoundingClientRect().top, scroll: sc ? sc.scrollTop : 0, rows: look === 'c' ? rowsOf(root) : null };
  }
  // The card's parts, one under the other, and how high each stands over the card's bottom.
  const rowsOf = (root) => {
    const under = o.at().getBoundingClientRect().top, l = [], n = {};
    for (const x of [...root.children].flatMap((y) => (y.matches('.in') ? [...y.children] : [y]))) { const id = x.classList[0] || x.tagName; n[id] = (n[id] || 0) + 1; l.push({ id: `${id} ${n[id]}`, el: x, up: under - x.getBoundingClientRect().top }); }
    return l;
  };
  const paper = (el) => { const s = getComputedStyle(el); return { bg: s.backgroundColor, shadow: s.boxShadow, r: parseFloat(s.borderTopLeftRadius) || 0 }; };

  /* ---------- Before and after it's drawn ---------- */
  // Before: what's there. null: it isn't seen, and nothing will move.
  function was() {
    if (document.hidden || !o.card() || !o.at()) return null;
    if (S && !S.held) { step(o.beat()); put(performance.now()); }
    const a = read();
    if (!S && a.root) learn(a);
    return a;
  }
  const learn = (x) => { looks[x.look] = paper(x.root); if (x.nx) looks.e = paper(x.nx); };
  // After: from what was there (was()) to what is.
  function go(a) {
    if (!a || document.hidden || !o.card() || !o.at()) { end(); return; }
    bare();
    const b = read();
    if ((b.root && !b.w) || (a.root && !a.w)) { end(); return; } // (not on show)
    const same = a.key === b.key && a.look === b.look && a.edge === b.edge && Math.abs(a.h - b.h) < 0.5 && Math.abs(a.tot - b.tot) < 0.5;
    if (same && !S) return;
    const now = performance.now();
    if (same) {
      S.b = b;
      if (S.main) S.main.root = b.root;
      if (S.rows) S.rows = b.rows.map((x) => { const y = S.rows.find((z) => z.id === x.id); return Object.assign(x, y ? { d: y.d, fade: y.fade } : { d: 0 }); });
      if (S.edge && S.edge.nx !== b.nx) { S.edge.nx = b.nx; build(); }
      put(now);
      return;
    }
    o.dock().classList.remove('cmv'); // (its own paper again, for a moment: to see what it is)
    if (b.root) learn(b);
    const old = S || { floor: { y: 0, v: 0 }, outs: [], main: null, edge: null }, less = o.less();
    const mover = (x, h0, h1) => ({ y: less ? 0 : h0 + (x ? x.y : 0) - h1, v: x && !less ? x.v : 0 }), start = (f) => { f.t0 = now; return f; };
    const N = { at: 0, raf: S ? S.raf : 0, b, less, outs: old.outs, floor: mover(old.floor, a.tot, b.tot), main: null, edge: null, rows: null };
    N.at = S && !S.held ? S.at : o.beat();
    const words = old.main ? faded(old.main.words, now) * faded(old.main.come, now) : 1; // how much of the old one's words is there now
    const olds = a.root ? { h: a.h, w: a.w, el: a.root, scroll: a.scroll, at: words } : null;
    const up = b.key && b.key === a.edge && a.key !== b.key; // the next one comes up
    if (b.root) {
      const from = up ? old.edge : old.main, h0 = up ? a.eh : a.h, fresh = !a.root;
      const M = N.main = Object.assign(fresh ? { y: 0, v: 0 } : mover(from, h0, b.h), { key: b.key, look: b.look, h: b.h, w: b.w, x: fresh || less ? 0 : a.w - b.w, xv: 0, root: b.root,
        come: start(fresh ? fader(0, 1, 240, 100, goingIn) : fader(from && from.come ? faded(from.come, now) : 1, 1, 240, 0, goingIn)), rise: fresh && !less ? 4 : 0,
        tone: start(fader(up ? (from ? faded(from.tone, now) : 0) : 1, 1, 240, 80, goingIn)), words: start(fader(1, 1)), ghosts: up || !old.main ? [] : old.main.ghosts });
      if (!fresh && a.key === b.key && a.look === b.look) {
        // The same card: its parts go along, each from where it was; one that's new fades in.
        M.words = old.main ? old.main.words : M.words;
        const dist = M.y || 1;
        N.rows = b.rows.map((x) => { const y = a.rows.find((z) => z.id === x.id); return Object.assign(x, y ? { d: less ? 0 : (y.up - x.up) / dist } : { d: 0, fade: start(fader(0, 1, 240, 0, goingIn)) }); });
        if (!M.y) for (const x of N.rows) x.d = 0;
      } else if (!fresh) {
        // Turned back midway: the words that were still going out come in again from there.
        const back = M.ghosts.findIndex((g) => g.key === b.key && g.look === b.look), k0 = back >= 0 ? faded(M.ghosts.splice(back, 1)[0].fade, now) : 0;
        M.words = start(b.look === 'f' ? fader(k0, 1, 240, 80, goingIn) : a.look === 'f' && a.key === b.key ? fader(k0, 1, 240, 0, goingIn) : fader(k0, 1, 240, 80, goingIn));
        if (up) { if (a.nx) M.ghosts.push({ key: b.key, look: 'e', el: a.nx, w: a.w, fade: start(fader(from ? faded(from.words, now) : 1, 0, 100, 0, goingOut)) }); }
        else M.ghosts.push({ key: a.key, look: a.look, el: a.root, w: a.w, h: a.h, scroll: a.scroll, fade: start(a.look === 'c' && b.look === 'f' ? fader(words, 0, 220) : fader(words, 0, 100, 0, goingOut)) });
      }
    }
    // The one that's done with, or gone: it goes where it is.
    if (olds && (up || !b.root)) {
      const y = old.main ? old.main.y : 0, sheet = { look: a.look, h: a.h + y, w: a.w, x: 0, y: 0, v: 0, tone: fader(1, 1), ghosts: [...(old.main ? old.main.ghosts : []), { key: a.key, look: a.look, el: a.root, w: a.w, h: a.h, scroll: a.scroll, fade: fader(old.main ? faded(old.main.words, now) : 1, old.main ? faded(old.main.words, now) : 1) }] };
      N.outs = [...N.outs, Object.assign(sheet, { gone: start(fader(old.main ? faded(old.main.come, now) : 1, 0, 100, 0, goingOut)), sink: less ? 0 : 8 })];
    }
    const top0 = a.root ? a.h + (old.main ? old.main.y : 0) : b.h; // where the open card's top edge was
    if (b.nx) {
      const stay = a.edge && !up, same1 = a.edge === b.edge;
      N.edge = Object.assign(stay ? mover(old.edge, a.eh, b.eh) : { y: less ? 0 : (a.root ? top0 : b.h) - b.eh, v: 0 }, { look: 'e', h: b.eh, w: b.w, x: 0, nx: b.nx, tone: fader(0, 0),
        come: stay && old.edge ? old.edge.come : start(stay ? fader(1, 1) : fader(0, 1, 240, a.root ? 0 : 100, goingIn)),
        words: stay && !same1 ? start(fader(0, 1, 240, 80, goingIn)) : stay && old.edge ? old.edge.words : fader(1, 1), ghosts: stay && old.edge ? old.edge.ghosts : [] });
      if (stay && !same1) N.edge.ghosts = [...N.edge.ghosts, { look: 'e', el: a.nx, w: a.w, fade: start(fader(1, 0, 100, 0, goingOut)) }];
    } else if (a.nx && !up) {
      // Nothing waits behind it any more, or it's folded away: down behind the card, and out once it's there.
      const go1 = old.edge ? faded(old.edge.come, now) : 1, h1 = b.root ? b.h : a.eh;
      N.outs = [Object.assign(mover(old.edge, a.eh, h1), { look: 'e', h: h1, w: a.w, x: 0, tone: fader(0, 0), under: true, sink: 0, moves: true, ghosts: [{ look: 'e', el: a.nx, w: a.w, fade: fader(1, 1) }], gone: start(b.root ? fader(go1, 0, 100, 200, goingOut) : fader(go1, 0, 100, 0, goingOut)) }), ...N.outs];
    }
    S = N;
    for (const x of o.over()) { x.style.willChange = 'transform'; x.style.zIndex = 2; if (getComputedStyle(x).position === 'static') x.style.position = 'relative'; }
    build(); room(Math.max(0, -S.floor.y)); put(now); run();
  }
  // The live card as it is by itself.
  function bare() {
    const c = o.card();
    if (c && S) for (const x of c.querySelectorAll('.stk, .ask, .fd, .ask > *, .in > *')) { x.style.transform = ''; x.style.opacity = ''; x.style.clipPath = ''; }
  }

  /* ---------- Drawn ---------- */
  const el = (cls, css) => { const d = document.createElement('div'); d.className = cls; Object.assign(d.style, css); return d; };
  // A sheet: its paper in two parts (four when its width changes too), and in it, from its top edge, the words that go out.
  function sheet(s, high) {
    const d = el('cm-s'), wide = Math.max(s.w, s.w + s.x) + 80, two = Math.abs(s.x) > 0.5, X = Math.min(s.w, s.w + s.x) / 2;
    s.slide = []; s.tones = [];
    const part = (top, right) => {
      const H = high + 2 * ROOM, clip = el('cm-c', Object.assign({ height: `${top ? H : SEAM + ROOM}px`, bottom: `${top ? SEAM : -ROOM}px` },
        two && right ? { left: px(X), right: 'auto', width: px(wide - X + ROOM) } : { left: `${-ROOM}px`, width: px(two ? X + ROOM : s.w + 2 * ROOM) }));
      for (const look of ['e', s.look === 'e' ? 'c' : s.look]) {
        if (look === 'e' ? faded(s.tone, performance.now()) >= 1 : s.look === 'e') continue;
        const p = looks[look] || looks.c || looks.f; if (!p) continue;
        const x = el('cm-p', { background: p.bg, boxShadow: p.shadow, borderRadius: `${p.r}px`, height: `${high + 3 * ROOM}px`, width: px(two ? wide : s.w), left: px(!two ? ROOM : right ? s.w - wide - X : ROOM) });
        if (top) x.style.top = px(H + SEAM - s.h); else x.style.bottom = `${ROOM}px`;
        clip.append(x); s.slide.push({ el: x, top, right: two && right }); if (look !== 'e' && s.tone.a < 1) s.tones.push(x);
      }
      d.append(clip);
    };
    for (const top of [true, false]) { part(top, false); if (two) part(top, true); }
    s.wide = Math.max(s.w, s.w + s.x);
    const r = (looks[s.look] || looks.c || { r: 0 }).r, cc = el('cm-w', { height: `${high}px`, width: px(s.wide), borderRadius: `0 0 ${r}px ${r}px` });
    s.hold = cc; s.in = el('cm-i', { top: px(high - s.h) });
    for (const g of s.ghosts) {
      if (!g.made) { g.made = g.el.isConnected && !g.el.closest('.cm-s') ? g.el.cloneNode(true) : g.el; strip(g.made); Object.assign(g.made.style, { transform: '', opacity: '', width: px(g.w), maxWidth: 'none', minWidth: 0, margin: 0 }, g.h ? { height: px(g.h), maxHeight: 'none' } : {}); g.box = el('cm-g'); g.box.append(g.made); }
      s.in.append(g.box);
    }
    if (s.nx) { const c = s.nx.cloneNode(true); strip(c); Object.assign(c.style, { width: px(s.w), minWidth: 0, margin: 0 }); s.now = el('cm-g'); s.now.append(c); s.in.append(s.now); }
    cc.append(s.in); d.append(cc); s.box = d;
    return d;
  }
  // (Nothing in it can be found, clicked or read out: it's only on its way out.)
  function strip(x) {
    for (const y of [x, ...x.querySelectorAll('*')]) for (const a of [...y.attributes]) if (a.name === 'id' || a.name.startsWith('data-')) y.removeAttribute(a.name);
    for (const y of x.querySelectorAll('.ask > *, .in > *')) { y.style.transform = ''; y.style.opacity = ''; y.style.clipPath = ''; }
    if (x.matches('.ask')) for (const y of x.children) { y.style.transform = ''; y.style.opacity = ''; y.style.clipPath = ''; }
    x.inert = true; x.setAttribute('aria-hidden', 'true');
  }
  function build() {
    const at = o.at(), all = [...S.outs.filter((x) => x.under), S.edge, S.main, ...S.outs.filter((x) => !x.under)].filter(Boolean);
    const high = Math.ceil(Math.max(...all.map((x) => x.h + Math.max(0, x.y)), 0)) + 8, tot = S.b.tot, above = o.over().reduce((n, x) => n + (getComputedStyle(x).position === 'absolute' ? 0 : x.offsetHeight), 0);
    // (Under them all, the ground of the box: it covers the conversation up to where the card is.)
    const g = Math.ceil(tot + above + Math.max(0, S.floor.y)), held = el('cm-h', { height: `${g}px` });
    S.ground = el('cm-f', { height: `${g}px`, top: px(g - tot - above) }); held.append(S.ground);
    at.replaceChildren(held, ...all.map((x) => sheet(x, high)));
    o.dock().classList.add('cmv');
    for (const s of all) for (const g of s.ghosts) { const sc = g.scroll && g.made.querySelector('.in'); if (sc) sc.scrollTop = g.scroll; }
    const inn = S.main && S.main.root.querySelector('.in');
    o.dock().classList.toggle('cmv-free', !!inn && !!S.rows && inn.scrollHeight <= inn.clientHeight + 1);
  }
  function put(now) {
    const shift = S.floor.y ? `translateY(${px(-S.floor.y)})` : '';
    S.ground.style.transform = shift;
    for (const x of o.over()) x.style.transform = shift;
    for (const s of [S.main, S.edge, ...S.outs]) {
      if (!s) continue;
      const here = s.gone ? faded(s.gone, now) : faded(s.come, now), dy = s.gone ? s.sink * (1 - here) : (s.rise || 0) * (1 - here);
      // (One that's done with never stands over the top edge of the one that came up.)
      const y = s.gone && !s.under && S.main && !S.less ? Math.min(s.y, S.main.h + S.main.y - s.h) : s.y;
      s.box.style.opacity = here; s.box.style.transform = dy ? `translateY(${px(dy)})` : '';
      for (const p of s.slide) p.el.style.transform = `translate(${px(p.right ? s.x : 0)}, ${px(p.top ? -y : 0)})`;
      for (const p of s.tones) p.style.opacity = faded(s.tone, now);
      s.in.style.transform = `translateY(${px(-y)})`;
      s.hold.style.clipPath = s.x ? `inset(0 ${px(s.wide - s.w - s.x)} 0 0)` : ''; // (its width changes too: never past its edge)
      for (const g of s.ghosts) g.box.style.opacity = faded(g.fade, now);
      if (s.now) s.now.style.opacity = faded(s.words, now);
    }
    const M = S.main;
    if (!M) return;
    const here = faded(M.come, now), rise = M.rise * (1 - here);
    M.root.style.opacity = here * faded(M.words, now);
    M.root.parentElement.style.clipPath = M.x && M.root.closest('.stk') ? `inset(-100vh ${px(Math.max(0, -M.x))} 0 0)` : '';
    if (S.rows) S.rows.forEach((x, i) => {
      const at = x.d * -M.y, over = S.rows[i + 1] ? at - S.rows[i + 1].d * -M.y : 0;
      x.el.style.transform = at ? `translateY(${px(at)})` : ''; x.el.style.opacity = x.fade ? faded(x.fade, now) : '';
      x.el.style.clipPath = over > 0.5 ? `inset(-20px -20px ${px(over)})` : ''; // (its new words wait for their room: never over the part under it)
    });
    M.root.style.transform = S.rows ? '' : M.y || rise ? `translateY(${px(rise - M.y)})` : '';
  }
  // More room for the conversation, under the box: what's above a card that gets higher is still seen until it's there.
  function room(h) {
    const sc = o.scroller(), c = o.clip(), n = h ? `${Math.ceil(h)}px` : '';
    if (!sc || !c || (S && S.room === n)) return;
    if (S) S.room = n;
    sc.style.marginBottom = n && `-${n}`; c.style.paddingBottom = n;
  }

  /* ---------- On its way ---------- */
  function run() { clearTimeout(S.t); if (!S.raf && !S.held) S.raf = requestAnimationFrame(on); S.t = setTimeout(end, 1000); } // (where no frames are drawn it's simply there)
  function step(now) {
    const dt = Math.max(0, now - S.at) / 1000, all = [S.floor, S.main, S.edge, ...S.outs].filter(Boolean);
    S.at = Math.max(S.at, now); // (a frame's own time may be a little before what was drawn since)
    for (const s of all) { [s.y, s.v] = o.spring(s.y, s.v, dt); if (Math.abs(s.y) < 0.2 && Math.abs(s.v) < 5) s.y = s.v = 0; if (s.x) { [s.x, s.xv] = o.spring(s.x, s.xv, dt); if (Math.abs(s.x) < 0.2) s.x = 0; } }
    return all;
  }
  // The card itself got higher or lower meanwhile (more is written on it, the keyboard is up): its top edge goes there from where it is.
  function grown() {
    const h = S.main ? S.main.root.offsetHeight : 0;
    if (!S.main || Math.abs(h - S.main.h) <= 1) return;
    const d = S.main.h - h;
    for (const s of [S.main, S.edge]) if (s) { s.h -= d; s.y += d; }
    S.floor.y += d; S.b.tot -= d; bare(); S.rows = null; build(); room(S.held ? h : Math.max(0, -S.floor.y));
  }
  function on(now) {
    S.raf = 0;
    if (!o.at() || !o.at().firstChild) { end(); return; }
    const all = step(now);
    grown();
    S.outs = S.outs.filter((s) => { if (!fadeDone(s.gone, now)) return true; s.box.remove(); return false; });
    const busy = all.some((s) => s.y || s.x) || S.outs.length || [S.main, S.edge].some((s) => s && [s.come, s.tone, s.words, ...s.ghosts.map((g) => g.fade)].some((f) => !fadeDone(f, now))) || (S.rows || []).some((x) => x.fade && !fadeDone(x.fade, now));
    if (!busy) { end(); return; }
    put(now);
    S.raf = requestAnimationFrame(on);
  }
  // All of it is where it ends up: the plain card again.
  function end() {
    if (!S) return;
    cancelAnimationFrame(S.raf); clearTimeout(S.t);
    bare(); room(0);
    S = null;
    if (o.at()) o.at().replaceChildren();
    if (o.dock()) o.dock().classList.remove('cmv', 'cmv-free');
    for (const x of o.over()) for (const k of ['transform', 'willChange', 'zIndex', 'position']) x.style[k] = '';
  }

  /* ---------- Under a finger ---------- */
  // The open card's top edge, so many pixels lower than it stands. → how many it went.
  function pull(y) {
    if (o.less() || !o.card() || !o.at()) return 0;
    if (!S || !S.held) {
      if (S) end();
      const b = read();
      if (!b.root || b.look !== 'c') return 0;
      learn(b);
      const one = () => fader(1, 1);
      S = { at: 0, raf: 0, b, outs: [], held: true, rows: null, floor: { y: 0, v: 0 },
        main: { key: b.key, look: 'c', h: b.h, w: b.w, x: 0, y: 0, v: 0, root: b.root, come: one(), rise: 0, tone: one(), words: one(), ghosts: [] },
        edge: b.nx ? { look: 'e', h: b.eh, w: b.w, x: 0, y: 0, v: 0, nx: b.nx, tone: fader(0, 0), come: one(), words: one(), ghosts: [] } : null };
      build(); room(b.h);
    } else grown();
    const far = Math.max(0, Math.min(y, S.main.h - 48));
    for (const s of [S.main, S.edge, S.floor]) if (s) s.y = -far;
    put(performance.now());
    return far;
  }
  // Let go, at so many pixels a second: it runs on from there, back up unless it's drawn folded now.
  function drop(v) {
    if (!S || !S.held) return;
    S.held = false; S.at = o.beat();
    for (const s of [S.main, S.edge, S.floor]) if (s) s.v = -v;
    run();
  }
  return { was, go, end, pull, drop, moving: () => !!S, held: () => !!S && !!S.held };
}
if (typeof module !== 'undefined') module.exports = { cardMover };
