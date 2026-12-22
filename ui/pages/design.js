'use strict';
// A design of another workspace than the one shown (beside its task): its artboards come from there.
const WSQ = params.get('ws') ? '&amp;ws=' + encodeURIComponent(params.get('ws')) : '';
// A design in its tab: its artboards on a canvas, to look at and comment on (comment.js). Agents draw
// the artboards (pyl designs write). Nothing here edits an artboard.
const ITEM = params.get('d') || '';
const S = { d: null, h: {}, zoom: 1, px: 0, py: 0, fit: true, sig: '' };
const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4];
const ZMIN = 0.1, ZMAX = 4;
const FRAME = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="1"/><path d="M5 1.5v2M15 1.5v2M5 16.5v2M15 16.5v2M1.5 5h2M1.5 15h2M16.5 5h2M16.5 15h2"/></svg>';
const CHEV = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>';
const emptyState = (title, line) => `<div class="ui-empty">${FRAME}<h2>${esc(title)}</h2>${line ? `<p>${esc(line)}</p>` : ''}</div>`;
const canvas = $('canvas'), stage = $('stage');

const boardOf = (id) => S.d && S.d.boards.find((b) => b.id === id);
const boardEl = (id) => stage.querySelector(`.board[data-b="${CSS.escape(id)}"]`);
const docOf = (id) => { const f = boardEl(id) && boardEl(id).querySelector('iframe'); try { return f && f.contentDocument; } catch (e) { return null; } };
const heightOf = (b) => b.h || S.h[b.id] || 800;
const locked = () => !!(S.d && S.d.locked);
// Where a comment sits now, on its artboard: its element if it's still there, else where it was.
function rectOf(c) {
  const a = c.anchor || {};
  if (!boardOf(c.board)) return null;
  if (a.kind === 'el') {
    const doc = docOf(c.board);
    let el = null;
    try { el = doc && a.path ? doc.querySelector(a.path) : null; } catch (e) { el = null; }
    if (el) { const r = el.getBoundingClientRect(); if (r.width || r.height) return { x: r.left, y: r.top, w: r.width, h: r.height }; }
    return { x: a.x, y: a.y, w: a.w, h: a.h };
  }
  if (a.kind === 'area') return { x: a.x, y: a.y, w: a.w, h: a.h };
  return null;
}
// Export: pictures (at twice the size, sharp on a Retina screen), a PDF with a page per artboard,
// SVG to edit in a drawing app, or the pages' HTML.
const EXPORTS = [
  { id: 'png', label: 'PNG', hint: 'Picture' }, { id: 'jpg', label: 'JPEG', hint: 'Smaller picture' }, { id: 'webp', label: 'WebP', hint: 'For the web' },
  { sep: true }, { id: 'pdf', label: 'PDF', hint: 'A page per artboard' }, { id: 'svg', label: 'SVG', hint: 'For Figma, Illustrator' }, { id: 'html', label: 'HTML', hint: 'The pages' },
];
// With an artboard selected (click it), Export is that artboard's alone.
const selBoard = () => (S.sel && boardOf(S.sel)) || null;
function exportItems() {
  const b = selBoard();
  if (!b) return EXPORTS;
  return EXPORTS.map((x) => (x.id === 'pdf' ? Object.assign({}, x, { hint: 'One page' }) : x)).concat([{ sep: true }, { id: 'all', label: 'Export all artboards' }]);
}
// … : Share, then Export (the artboard picked, else the whole design).
function moreItems() {
  const sb = selBoard(), one = sb && S.d && S.d.boards.length > 1;
  return [{ id: 'share', label: 'Share…' }, { sep: true }, ...exportItems().map((x) => (x.sep || x.id === 'all' ? x : Object.assign({}, x, { label: `Export ${one ? 'artboard ' : ''}as ${x.label}` })))];
}
function moreMenu() { popMenu($('pbMore'), moreItems(), exportPick); }
function exportPick(id) {
  if (id === 'share') { sharePop($('pbMore'), 'designs', ITEM, S.d ? S.d.title : ''); return; }
  if (id === 'all') { select(null); setTimeout(() => moreMenu(), 0); return; }
  exportAs(id);
}
function select(id) {
  S.sel = id && boardOf(id) ? id : null;
  for (const el of stage.querySelectorAll('.board[data-b]')) el.classList.toggle('sel', el.dataset.b === S.sel);
  if (S.d) header();
}
async function exportAs(as) {
  if (!S.d || !S.d.boards || !S.d.boards.length) { toast('Add an artboard first'); return; }
  const b = selBoard();
  const r = await call('design-export', { item: ITEM, as, board: b ? b.id : '' });
  if (r && r.error) toast(r.error);
  else if (r && r.saved) toast(r.files && r.files.length > 1 ? `Exported ${r.files.length} files` : 'Exported');
}

// The header: back to all designs, the name, who changed it last.
function header() {
  const d = S.d;
  document.title = d.title;
  $('name').textContent = d.title;
  const meta = d.by ? `Edited by ${d.by === 'You' || d.by === d.me ? 'you' : d.by} · ${ago(d.at)}` : '';
  $('meta').textContent = meta;
  Frame.set({ title: d.title, meta, actions: [...(locked() ? [] : [{ id: 'comment', icon: 'comment', label: bar.label, key: bar.key, on: bar.on }]), { id: 'more', icon: 'more', title: 'More', menu: moreItems().map((x) => (x.sep ? x : { id: 'x:' + x.id, label: x.label })) }] });
  $('list').hidden = d.boards.length < 2;
  $('list').innerHTML = `${d.boards.length} artboards${CHEV}`;
  $('lock').hidden = !locked();
  $('lock').textContent = d.locked || '';
  $('comment').hidden = locked();
}

// The artboards, each its own page in a frame with no scripts. Built again only when the design
// changes; changes are drawn over them.
function boards() {
  const d = S.d;
  // The agent wrote the design since it began drawing: the real artboard takes the draft's place.
  if (S.live && d.version > (S.liveV || 0)) S.live = null;
  const sig = d.version + '|' + d.boards.map((b) => `${b.id}:${b.w}:${b.h}:${b.title}`).join(',');
  if (sig === S.sig) return;
  S.sig = sig;
  // S.h, the heights measured, stays until each artboard is measured again: the place you're at holds.
  if (!d.boards.length) { stage.innerHTML = S.live ? '' : emptyState('No artboards yet', 'Ask an agent in a task to draw one.'); drawDraft(); layout(); return; }
  stage.innerHTML = d.boards.map((b) => `<section class="board" data-b="${esc(b.id)}" style="width:${b.w}px">
    <div class="bt"><b>${esc(b.title)}</b><span>${b.w}${b.h ? ' × ' + b.h : ''}</span></div>
    <div class="bframe" style="width:${b.w}px;height:${heightOf(b)}px"><iframe sandbox="allow-same-origin" tabindex="-1" title="${esc(b.title)}" src="board?d=${encodeURIComponent(ITEM)}&amp;b=${encodeURIComponent(b.id)}&amp;v=${d.version}${WSQ}"></iframe></div></section>`).join('');
  for (const b of d.boards) {
    const f = boardEl(b.id).querySelector('iframe');
    f.addEventListener('load', () => {
      let doc = null;
      try { doc = f.contentDocument; } catch (e) { doc = null; }
      if (doc) doc.addEventListener('wheel', (e) => wheelFrom(f, e), { passive: false });
      if (doc && !b.h) {
        // Measured in a short frame, so the page isn't stretched to fill the old height.
        f.parentElement.style.height = '1px';
        const h = Math.max(200, doc.documentElement.scrollHeight, Math.ceil(doc.documentElement.getBoundingClientRect().height)); // whole, or it would scroll by the rest
        S.h[b.id] = Math.min(h, 20000);
        f.parentElement.style.height = S.h[b.id] + 'px';
      }
      layout();
    });
  }
  if (S.sel && !boardOf(S.sel)) S.sel = null;
  if (S.sel) boardEl(S.sel).classList.add('sel');
  drawDraft();
  layout();
}

// An artboard an agent is writing right now, drawn as its HTML comes in: a new one after the
// others, or over the one it's redrawing. Each refresh loads behind the last and takes its place
// once it has loaded, so it doesn't flash.
function drawDraft() {
  const D = S.live;
  const old = stage.querySelector('[data-draft]');
  for (const b of stage.querySelectorAll('.board.redraw')) if (!D || b.dataset.b !== D.board) { b.classList.remove('redraw'); const x = b.querySelector('.dlive'); if (x) x.remove(); const n = b.querySelector('.bt .dnote'); if (n) n.remove(); }
  if (!D) { if (old) { old.remove(); layout(); } S.draftN = 0; return; }
  const note = `<span class="dnote"><span class="ui-caret" aria-hidden="true"></span>${esc(D.who)} is ${D.body ? 'drawing' : 'writing the styles'}${D.kb ? ' · ' + esc(D.kb) : ''}</span>`;
  let frame;
  const on = D.exists && boardEl(D.board);
  if (on) {
    if (old) old.remove();
    on.classList.add('redraw');
    const bt = on.querySelector('.bt');
    if (bt.querySelector('.dnote')) bt.querySelector('.dnote').outerHTML = note; else bt.insertAdjacentHTML('beforeend', note);
    frame = on.querySelector('.bframe');
  } else {
    let sec = old;
    if (!sec || sec.dataset.draft !== D.board) {
      if (sec) sec.remove();
      const miss = stage.querySelector('.ui-empty');
      if (miss) miss.remove();
      stage.insertAdjacentHTML('beforeend', `<section class="board draftb" data-draft="${esc(D.board)}" style="width:${D.w}px"><div class="bt"><b>${esc(D.title || D.board)}</b>${note}</div><div class="bframe" style="width:${D.w}px;height:600px"></div></section>`);
      sec = stage.querySelector('[data-draft]');
      S.draftN = 0;
      layout();
      // A new one is drawn after the others, far down a long design: gone to, unless you went somewhere yourself.
      if (S.fit && S.tall && !S.went) { S.py = S.top - sec.offsetTop * S.zoom; clampDown(); place(); }
    } else sec.querySelector('.bt .dnote').outerHTML = note;
    frame = sec.querySelector('.bframe');
  }
  if (S.draftLoading || S.draftN === D.n) return;
  S.draftLoading = true;
  const n = D.n;
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-same-origin');
  f.tabIndex = -1;
  f.className = 'dlive';
  f.src = `board?d=${encodeURIComponent(ITEM)}&b=__draft&n=${n}${WSQ.replace('&amp;', '&')}`;
  f.addEventListener('load', () => {
    S.draftLoading = false;
    if (!f.isConnected) { drawDraft(); return; }
    let h = 0;
    try { h = f.contentDocument.documentElement.scrollHeight; } catch (e) { h = 0; }
    for (const x of frame.querySelectorAll('iframe.dlive')) if (x !== f) x.remove();
    f.classList.add('in');
    if (!on) frame.style.height = Math.max(600, Math.min(h, 20000)) + 'px';
    S.draftN = n;
    layout();
    if (S.live && S.live.n !== n) setTimeout(drawDraft, 250);
  });
  frame.appendChild(f);
}
// The canvas: the stage is moved and scaled, not scrolled, so it pans freely in any direction.
// S.px, S.py: where the stage's top left sits in the canvas, in screen pixels.
const topPad = () => parseFloat(getComputedStyle(canvas).paddingTop) || 0;
// Fit: the artboards in as many columns as show them best. All of them in view and centered when
// they're readable so; else as many columns as stay readable, from the top, and scrolling goes down
// them (S.tall). S.fit 'all': all in view however small (a second click on the percentage).
const EDGE = 24, GAP = 64, LABEL = 30; // EDGE and LABEL (a title over its artboard) on screen, GAP on the stage
const READ = 480; // an artboard is readable this wide on screen, or at two thirds of its size
function fitPlan() {
  const els = [...stage.querySelectorAll('.board > .bframe')].map((x) => ({ w: x.offsetWidth, h: x.offsetHeight }));
  const W = canvas.clientWidth - 2 * EDGE, top = topPad() + EDGE, H = canvas.clientHeight - top - EDGE;
  const n = els.length;
  if (!n) return { cols: 1, zoom: 1, top };
  const widest = Math.max(...els.map((x) => x.w)), read = Math.min(READ, widest * 2 / 3) / widest;
  const at = (cols) => {
    const cw = Array(cols).fill(0), rh = Array(Math.ceil(n / cols)).fill(0);
    els.forEach((x, k) => { cw[k % cols] = Math.max(cw[k % cols], x.w); const r = Math.floor(k / cols); rh[r] = Math.max(rh[r], x.h); });
    const sum = (a) => a.reduce((p, x) => p + x, 0) + GAP * (a.length - 1);
    const wide = Math.min(1, W / sum(cw));
    return { cols, wide, all: Math.min(wide, Math.max(0, H - LABEL * rh.length) / sum(rh)) };
  };
  const tries = els.map((x, k) => at(k + 1));
  const best = tries.reduce((p, x) => (x.all > p.all + 0.001 ? x : p));
  if (best.all >= read || S.fit === 'all') return { cols: best.cols, zoom: best.all, top };
  const c = tries.filter((x) => x.wide >= read).pop() || tries[0];
  return { cols: c.cols, zoom: c.wide, top, tall: true };
}
function layout() {
  if (!canvas.clientWidth || !canvas.clientHeight) return; // not on screen: drawn once it is
  const z = S.zoom;
  if (S.fit) {
    const p = fitPlan(), down = S.tall && S.down ? S.down : 0;
    S.zoom = Math.max(S.fit === 'all' ? 0.02 : ZMIN, Math.floor(p.zoom * 100) / 100);
    S.tall = !!p.tall; S.top = p.top;
    const to = S.goto && boardEl(S.goto);
    stage.style.gridTemplateColumns = `repeat(${p.cols}, max-content)`;
    stage.style.setProperty('--iz', String(1 / S.zoom)); // the titles' size, before it's measured
    S.px = (canvas.clientWidth - stage.offsetWidth * S.zoom) / 2;
    S.py = p.tall ? p.top - (to ? to.offsetTop : down) * S.zoom : p.top + Math.max(0, (canvas.clientHeight - p.top - EDGE - stage.offsetHeight * S.zoom) / 2);
    if (p.tall) clampDown();
  } else if (S.vw) { // a canvas that changed size keeps what's in its middle there
    S.px += (canvas.clientWidth - S.vw) / 2;
    S.py += (canvas.clientHeight - S.vh) / 2;
  }
  S.vw = canvas.clientWidth; S.vh = canvas.clientHeight;
  place();
  $('pct').textContent = Math.round(S.zoom * 100) + '%';
}
// Down the columns: never past the first or the last. S.down: how far, on the stage.
function clampDown() {
  const last = canvas.clientHeight - EDGE - stage.offsetHeight * S.zoom;
  S.py = Math.max(Math.min(S.top, last), Math.min(S.top, S.py));
  S.down = (S.top - S.py) / S.zoom;
}
const fitNow = (how) => { S.fit = how || true; S.down = 0; S.went = false; S.goto = ''; layout(); };
// To one artboard, marked: from the list, or a link to it. It's stayed at while the ones above it
// are still being measured, until you move (S.goto).
function goBoard(id) {
  if (!boardOf(id)) return;
  S.fit = true; S.went = true; S.goto = id;
  layout();
  select(id);
}
// Keeps some of the artboards in view, so they can't be panned away and lost.
function place() {
  const w = stage.offsetWidth * S.zoom, h = stage.offsetHeight * S.zoom;
  const kx = Math.min(w, canvas.clientWidth / 3), ky = Math.min(h, canvas.clientHeight / 3);
  S.px = Math.min(canvas.clientWidth - kx, Math.max(kx - w, S.px));
  S.py = Math.min(canvas.clientHeight - ky, Math.max(ky - h, S.py));
  stage.style.transform = `translate(${S.px}px, ${S.py}px) scale(${S.zoom})`;
  stage.style.setProperty('--iz', String(1 / S.zoom));
  const g = 16 * S.zoom < 8 ? 64 : 16; // dots never crowd when zoomed far out
  canvas.style.setProperty('--gs', g * S.zoom + 'px');
  canvas.style.setProperty('--gx', S.px + 'px');
  canvas.style.setProperty('--gy', S.py + 'px');
}
function setZoom(z, at) {
  const old = S.zoom;
  z = Math.max(ZMIN, Math.min(ZMAX, z));
  S.fit = false; S.goto = '';
  const ax = at ? at.x : canvas.clientWidth / 2, ay = at ? at.y : canvas.clientHeight / 2;
  const wx = (ax - S.px) / old, wy = (ay - S.py) / old;
  S.zoom = Math.round(z * 1000) / 1000;
  S.px = ax - wx * S.zoom;
  S.py = ay - wy * S.zoom;
  layout();
}
function panBy(dx, dy, smooth) {
  S.fit = false; S.down = 0; S.goto = '';
  S.px += dx;
  S.py += dy;
  if (smooth) {
    stage.style.transition = 'transform var(--d-slow) var(--ease-move)';
    setTimeout(() => { stage.style.transition = ''; }, 260);
  }
  place();
}

// Comments: where a point is on an artboard, and where a comment's part is on the screen.
const frameRect = (id) => { const b = boardEl(id), f = b && b.querySelector('.bframe'); return f ? f.getBoundingClientRect() : null; };
function boardAt(x, y) {
  for (const b of S.d ? S.d.boards : []) { const r = frameRect(b.id); if (r && x >= r.left && x < r.right && y >= r.top && y < r.bottom) return { b, r }; }
  return null;
}
const onScreen = (f, r) => ({ x: f.left + r.x * S.zoom, y: f.top + r.y * S.zoom, w: r.w * S.zoom, h: r.h * S.zoom });
const round = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
let bar = { on: false, label: 'Comment', key: 'C' };
const ICON = $('comment').querySelector('svg').outerHTML;
const C = pylonComments({
  mount: () => canvas, pans: true,
  area: () => { const r = canvas.getBoundingClientRect(), t = topPad(); return { left: r.left, top: r.top + t, width: r.width, height: r.height - t }; },
  hit: (x, y) => {
    const at = boardAt(x, y);
    if (!at) return null;
    const { b, r: f } = at, doc = docOf(b.id), on = { board: b.id, boardTitle: b.title };
    const el = doc && doc.elementFromPoint((x - f.left) / S.zoom, (y - f.top) / S.zoom);
    if (!el || el === doc.body || el === doc.documentElement) return Object.assign(on, { anchor: { kind: 'board' }, rect: { x: f.left, y: f.top, w: f.width, h: f.height }, label: 'The whole artboard' });
    const e = el.getBoundingClientRect(), r = { x: e.left, y: e.top, w: e.width, h: e.height };
    return Object.assign(on, { anchor: Object.assign({ kind: 'el', path: partPath(el) }, round(r)), rect: onScreen(f, r), label: partName(el) });
  },
  drag: (x0, y0, x1, y1) => {
    const at = boardAt(x0, y0);
    if (!at) return null;
    const { b, r: f } = at, X = Math.max(f.left, Math.min(f.right, x1)), Y = Math.max(f.top, Math.min(f.bottom, y1));
    const rect = { x: Math.min(x0, X), y: Math.min(y0, Y), w: Math.abs(X - x0), h: Math.abs(Y - y0) };
    return { board: b.id, boardTitle: b.title, anchor: Object.assign({ kind: 'area' }, round({ x: (rect.x - f.left) / S.zoom, y: (rect.y - f.top) / S.zoom, w: rect.w / S.zoom, h: rect.h / S.zoom })), rect, label: 'An area' };
  },
  rect: (it) => {
    const f = frameRect(it.board);
    if (!f) return null;
    const r = rectOf(it);
    return r ? onScreen(f, r) : { x: f.left, y: f.top, w: f.width, h: f.height };
  },
  call: (op, args) => api.invoke('comments', Object.assign({ op }, args)),
  say: (e) => toast(String((e && e.message) || e)),
  bar: (b) => {
    if (JSON.stringify(b) === JSON.stringify(bar)) return;
    bar = b;
    $('comment').innerHTML = `${ICON}${esc(b.label)} <span class="ui-kbd">${esc(b.key)}</span>`;
    $('comment').setAttribute('aria-pressed', String(b.on));
    if (S.d) header();
  },
});
// Scroll pans; ⌘ or ctrl with scroll (and a trackpad pinch) zooms at the pointer.
canvas.addEventListener('wheel', (e) => wheelAt(e, e.clientX, e.clientY), { passive: false });
let wheeled = 0; // when it last panned: a gesture goes on panning, whatever comes under the pointer
// x, y: where the pointer is on this page (over an artboard, the event has the artboard's own).
function wheelAt(e, x, y) {
  e.preventDefault();
  wheeled = Date.now();
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
  let dx = e.deltaX * k, dy = e.deltaY * k;
  if (e.ctrlKey || e.metaKey) {
    const r = canvas.getBoundingClientRect();
    setZoom(S.zoom * Math.exp(-Math.max(-50, Math.min(50, dy)) * 0.01), { x: x - r.left, y: y - r.top });
    return;
  }
  if (e.shiftKey && !dx) { dx = dy; dy = 0; }
  // Down the columns: straight, and still fitted, so it follows the window's size.
  if (S.fit && S.tall && Math.abs(dy) >= Math.abs(dx)) { S.py -= dy; S.went = true; S.goto = ''; clampDown(); place(); return; }
  panBy(-dx, -dy);
}
// Over an artboard: its frame gets the scroll, so it's passed on. A part of it that scrolls itself
// does so first, unless the canvas is already moving.
function wheelFrom(f, e) {
  if (!e.ctrlKey && !e.metaKey && Date.now() - wheeled > 250) {
    const canGo = (pos, size, all, d) => (d < 0 ? pos > 0 : d > 0 && pos + size < all - 1);
    for (let el = e.target && e.target.nodeType === 1 ? e.target : null; el; el = el.parentElement) {
      const st = f.contentWindow.getComputedStyle(el), root = el === f.contentDocument.scrollingElement;
      const may = (o) => (root ? o !== 'hidden' && o !== 'clip' : /auto|scroll/.test(o));
      if ((may(st.overflowY) && canGo(el.scrollTop, el.clientHeight, el.scrollHeight, e.deltaY)) || (may(st.overflowX) && canGo(el.scrollLeft, el.clientWidth, el.scrollWidth, e.deltaX))) return;
    }
  }
  const r = f.getBoundingClientRect(), k = r.width / (f.clientWidth || 1);
  wheelAt(e, r.left + e.clientX * k, r.top + e.clientY * k);
}

// Drag to pan: hold space and drag, drag with the middle button, or drag when not pointing.
let pan = null, panned = false, space = false;
function setSpace(on) { space = on; document.body.classList.toggle('pan-ready', on); }
canvas.addEventListener('mousedown', (e) => {
  panned = false;
  const ours = e.target === C.host; // a comment's pin or box, or pointing
  const free = !ours && e.button === 0;
  if (!(space && e.button === 0) && e.button !== 1 && !free) return;
  e.preventDefault();
  e.stopPropagation();
  pan = { x: e.clientX, y: e.clientY, moved: false };
  if (space || e.button === 1) document.body.classList.add('panning');
}, true);
window.addEventListener('mousemove', (e) => {
  if (!pan) return;
  const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
  if (!pan.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
  if (!pan.moved) { pan.moved = true; document.body.classList.add('panning'); }
  pan.x = e.clientX; pan.y = e.clientY;
  panBy(dx, dy);
});
window.addEventListener('mouseup', () => {
  if (!pan) return;
  panned = pan.moved;
  pan = null;
  document.body.classList.remove('panning');
});
canvas.addEventListener('click', (e) => { if (panned) { e.stopPropagation(); panned = false; } }, true);
// A click on an artboard (not while pointing) selects it; on the empty canvas, nothing.
canvas.addEventListener('click', (e) => {
  if (C.mode || e.target === C.host || e.target.closest('.draftb')) return;
  const b = e.target.closest('.board[data-b]');
  select(b ? b.dataset.b : null);
});
canvas.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
window.addEventListener('keyup', (e) => { if (e.code === 'Space') setSpace(false); });
window.addEventListener('blur', () => setSpace(false));
new ResizeObserver(() => layout()).observe(canvas); // the window, or a panel beside it


document.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.closest('#pbMore')) { moreMenu(); return; }
  const z = t.closest('[data-zoom]');
  if (z) {
    const i = ZOOMS.findIndex((x) => x >= S.zoom - 0.001);
    if (z.dataset.zoom === 'fit') fitNow(S.fit === true && S.tall ? 'all' : true);
    else if (z.dataset.zoom === 'in') setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS[i] > S.zoom + 0.001 ? i : i + 1)] || 2);
    else setZoom(ZOOMS[Math.max(0, i - 1)] || 0.25);
    return;
  }
  if (t.closest('#comment')) { C.toggle(); return; }
  const a = t.closest('[data-act]');
  if (!a) return;
  const act = a.dataset.act;
  if (act === 'all') { if (S.d && S.d.conn) call('open-conn', S.d.conn); }
  else if (act === 'list') window.ui.menu(a, S.d.boards.map((b) => ({ label: b.title, run: () => goBoard(b.id) })), { className: 'dlist' });
});
document.addEventListener('keydown', (e) => {
  const t = e.target;
  const typing = t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable;
  if (!typing && (e.metaKey || e.ctrlKey) && !e.altKey) {
    if (e.key === '=' || e.key === '+') { e.preventDefault(); document.querySelector('[data-zoom="in"]').click(); }
    else if (e.key === '-') { e.preventDefault(); document.querySelector('[data-zoom="out"]').click(); }
    else if (e.key === '0') { e.preventDefault(); setZoom(1); }
    return;
  }
  if (typing || e.altKey) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) setSpace(true); return; }
  if (e.shiftKey && e.code === 'Digit1') { e.preventDefault(); fitNow(); return; }
  if (e.shiftKey && e.code === 'Digit0') { e.preventDefault(); setZoom(1); return; }
  if (e.key === 'Escape') { if (S.sel) select(null); }
  else if ((e.key === 'c' || e.key === 'C') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); C.toggle(); }
});

Frame.on((id) => { if (id === 'comment') { C.toggle(); return; } if (id.startsWith('x:')) exportPick(id.slice(2)); });

async function load() {
  const d = await call('design-get', ITEM).catch(() => null);
  if (!d) {
    S.d = null;
    document.title = 'Design';
    $('name').textContent = 'Not found';
    $('comment').hidden = true;
    stage.innerHTML = emptyState('Design not found', 'It was deleted or moved.');
    S.sig = '';
    return;
  }
  S.d = d;
  header();
  boards();
  C.get();
  if (d.go) goBoard(d.go);
}
let soon = null;
const later = () => { clearTimeout(soon); soon = setTimeout(load, 120); };
api.on('designlive', (m) => {
  if (!m || m.item !== ITEM) return;
  if (m.draft && (!S.live || S.live.n > m.draft.n || S.live.board !== m.draft.board)) S.liveV = S.d ? S.d.version : 0;
  S.live = m.draft;
  drawDraft();
});
// A comment in the conversation pointed at: its part outlined here.
api.on('comments', (m) => {
  if (!m || m.key !== 'design:' + ITEM) return;
  if ('point' in m) C.point(m.point); else C.get();
});
api.on('designs', (ev) => { if (!ev || !ev.item || ev.item === ITEM) later(); });
api.on('share', later);
// Agents at work change little here (whose it is, what they were asked): looked at once in a while.
let looked = 0;
api.on('tasks', () => { if (!looked) looked = setTimeout(() => { looked = 0; later(); }, 5000); });
setInterval(() => { if (document.visibilityState === 'visible' && S.d) header(); }, 60000);
load();
