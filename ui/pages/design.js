'use strict';
// A design of another workspace than the one shown (beside its task): its artboards come from there.
const WSQ = params.get('ws') ? '&amp;ws=' + encodeURIComponent(params.get('ws')) : '';
// A design in its tab: its artboards on a canvas, to look at and ask changes of. Agents draw the
// artboards (pyl designs write). A person points at a part, or drags over an area, and says what to
// change; each change runs as its own task and is a thread with the agent working on it. Nothing
// here edits an artboard.
const ITEM = params.get('d') || '';
const S = { d: null, ch: [], h: {}, zoom: 1, px: 0, py: 0, fit: true, mode: null, draft: null, open: null, sig: '', all: false, panel: null };
const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4];
const ZMIN = 0.1, ZMAX = 4;
const MORE = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/></svg>';
const X = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
const SPIN = '<span class="ui-spinner sm" aria-hidden="true"></span>';
const FRAME = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="1"/><path d="M5 1.5v2M15 1.5v2M5 16.5v2M15 16.5v2M1.5 5h2M1.5 15h2M16.5 5h2M16.5 15h2"/></svg>';
const CHEV = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>';
const emptyState = (title, line) => `<div class="ui-empty">${FRAME}<h2>${esc(title)}</h2>${line ? `<p>${esc(line)}</p>` : ''}</div>`;
const canvas = $('canvas'), stage = $('stage');

const boardOf = (id) => S.d && S.d.boards.find((b) => b.id === id);
const boardEl = (id) => stage.querySelector(`.board[data-b="${CSS.escape(id)}"]`);
const docOf = (id) => { const f = boardEl(id) && boardEl(id).querySelector('iframe'); try { return f && f.contentDocument; } catch (e) { return null; } };
const heightOf = (b) => b.h || S.h[b.id] || 800;
const locked = () => !!(S.d && S.d.locked);
const chOf = (id) => S.ch.find((c) => c.id === id);
const live = (c) => c.state !== 'resolved';
// The order changes are listed in: what needs you first, then what's running, waiting, finished.
const RANK = { needs: 0, working: 1, queued: 2, failed: 3, stopped: 3, done: 4, resolved: 5 };

// What a part of an artboard is called, for the note and for the agent: “Post” button, heading, an image.
const KINDS = { a: 'link', button: 'button', img: 'image', svg: 'image', input: 'field', textarea: 'field', select: 'menu', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading', p: 'text', span: 'text', label: 'label', li: 'list item', ul: 'list', ol: 'list', nav: 'navigation', header: 'header', footer: 'footer', table: 'table', tr: 'row', td: 'cell', th: 'cell', aside: 'sidebar', section: 'section', form: 'form' };
function describe(el) {
  const tag = el.tagName.toLowerCase();
  const kind = KINDS[tag] || (el.closest('svg') ? 'image' : 'box');
  let name = el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('placeholder') || '';
  if (!name && kind !== 'box' && kind !== 'section' && kind !== 'list') name = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!name && kind === 'box') { const t = (el.textContent || '').replace(/\s+/g, ' ').trim(); if (t && t.length <= 40) name = t; }
  if (name.length > 40) name = name.slice(0, 38).trim() + '…';
  return name ? `“${name}” ${kind}` : kind === 'box' ? 'a box' : kind;
}
// A CSS path from the artboard's body, so the agent (and this page) can find the element again.
function pathOf(el) {
  const out = [];
  for (let e = el; e && e.tagName && e.tagName !== 'BODY' && e.tagName !== 'HTML'; e = e.parentElement) {
    if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { out.unshift('#' + e.id); return out.join(' > '); }
    const tag = e.tagName.toLowerCase();
    let i = 1;
    for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
    out.unshift(`${tag}:nth-of-type(${i})`);
  }
  return ['body'].concat(out).join(' > ');
}
// Where a change sits now: its element if it's still there, else where it was.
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
function whereOf(c) {
  const a = c.anchor || {}, b = boardOf(c.board);
  const on = a.kind === 'el' ? (a.label || a.tag) : a.kind === 'area' ? 'An area' : 'The whole artboard';
  const cap = on.charAt(0).toUpperCase() + on.slice(1);
  return S.d.boards.length > 1 && b ? `${cap} · ${b.title}` : cap;
}
// A change's status, as words.
function chip(c) {
  if (c.state === 'working') return `<span class="cst working">${SPIN}Working</span>`;
  if (c.state === 'needs') return '<span class="cst needs"><span class="ui-dot needs"></span>Needs you</span>';
  if (c.state === 'queued') {
    const ahead = S.ch.find((x) => x.board === c.board && x.state === 'working' && x.id !== c.id);
    return `<span class="cst">${ahead ? `Waits for ${ahead.n}` : 'Starting…'}</span>`;
  }
  if (c.state === 'done' || c.state === 'resolved') return '<span class="cst done">Done</span>';
  if (c.state === 'failed') return '<span class="cst bad">Failed</span>';
  return '<span class="cst">Stopped</span>';
}
const pinIn = (c) => c.n;
function lastLine(c) {
  const m = [...c.msgs].reverse().find((x) => !x.note) || c.msgs[0];
  if (c.state === 'working') return `<b>${esc(S.d.agent)}</b> is working on it…`;
  return m.agent ? `<b>${esc(m.by)}:</b> ${esc(m.text)}` : esc(m.text);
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
function exportPick(id) {
  if (id === 'all') { select(null); setTimeout(() => popMenu($('export').offsetParent ? $('export') : $('chg'), exportItems(), exportPick), 0); return; }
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
  const sb = selBoard(), xl = sb && d.boards.length > 1 ? 'Export artboard' : 'Export';
  $('export').textContent = xl;
  $('export').title = sb && d.boards.length > 1 ? `Export “${sb.title}”` : 'Export the design';
  Frame.set({ title: d.title, meta, actions: [{ id: 'export', label: xl, menu: exportItems().map((x) => (x.sep ? x : { id: 'x:' + x.id, label: x.label })) }, { id: 'share', label: 'Share' }] });
  $('list').hidden = d.boards.length < 2;
  $('list').innerHTML = `${d.boards.length} artboards${CHEV}`;
  $('lock').hidden = !locked();
  $('lock').textContent = d.locked || '';
  $('tools').hidden = locked();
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
    <div class="bframe" style="width:${b.w}px;height:${heightOf(b)}px"><iframe sandbox="allow-same-origin" tabindex="-1" title="${esc(b.title)}" src="board?d=${encodeURIComponent(ITEM)}&amp;b=${encodeURIComponent(b.id)}&amp;v=${d.version}${WSQ}"></iframe>
    <div class="ov"><div class="mk"></div></div></div></section>`).join('');
  for (const b of d.boards) {
    const f = boardEl(b.id).querySelector('iframe');
    f.addEventListener('load', () => {
      let doc = null;
      try { doc = f.contentDocument; } catch (e) { doc = null; }
      if (doc && !b.h) {
        // Measured in a short frame, so the page isn't stretched to fill the old height.
        f.parentElement.style.height = '1px';
        const h = Math.max(200, doc.documentElement.scrollHeight);
        S.h[b.id] = Math.min(h, 20000);
        f.parentElement.style.height = S.h[b.id] + 'px';
      }
      layout();
      marks();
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
  S.vw = canvas.clientWidth; S.vh = canvas.clientHeight; // (S.ch is the changes)
  place();
  $('pct').textContent = Math.round(S.zoom * 100) + '%';
  if (z !== S.zoom) placeComposer();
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
  placeThread();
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

// Pins and marked areas over each artboard, coloured by how each change is going.
function marks() {
  if (!S.d) return;
  for (const b of S.d.boards) {
    const t = boardEl(b.id);
    if (!t) continue;
    const W = b.w;
    let h = '';
    for (const c of S.ch.filter((x) => x.board === b.id)) {
      // A finished change leaves no mark; it shows while its thread is open, or its card in the
      // task is hovered or replied to.
      const shown = S.open === c.id || S.point === c.id;
      const quiet = c.state === 'done' || c.state === 'resolved' || c.state === 'stopped';
      if (quiet && !shown) continue;
      const r0 = rectOf(c);
      const r = r0 || { x: 0, y: 0, w: W, h: heightOf(b) };
      // Being changed: a ring that turns around the part.
      if (c.state === 'working') h += `<svg class="ring" style="left:${r.x - 5}px;top:${r.y - 5}px;width:${r.w + 10}px;height:${r.h + 10}px" aria-hidden="true"><rect x="0" y="0" width="100%" height="100%" rx="8" pathLength="100"/><rect class="run" x="0" y="0" width="100%" height="100%" rx="8" pathLength="100"/></svg>`;
      else if (r0 && c.anchor.kind === 'area' && !quiet) h += `<div class="area ${c.state}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></div>`;
      if (shown && c.state !== 'working') h += `<div class="hl on" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></div>`;
      const x = r0 ? Math.min(r.x + r.w, W - 14) : W - 16, y = r0 ? Math.max(r.y, 14) : 16;
      h += `<button class="pin ${c.state}${S.open === c.id ? ' hot' : ''}" data-pin="${esc(c.id)}" style="left:${x}px;top:${y}px" aria-label="Change ${c.n}">${pinIn(c)}</button>`;
    }
    t.querySelector('.mk').innerHTML = h;
  }
}

// The Changes panel: a floating list of every change and how it's going. Closed, a small summary
// takes its place.
function panelOpen() {
  if (S.panel === null && S.ch.length) S.panel = S.ch.some(live) && localStorage.getItem('designs.panel') !== '0' && innerWidth > 760; // not over the artboards when there's nothing in it
  return !!S.panel;
}
function setPanel(on) { S.panel = on; try { localStorage.setItem('designs.panel', on ? '1' : '0'); } catch (e) { /* none */ } panel(); }
function counts() {
  const n = (st) => S.ch.filter((c) => c.state === st).length;
  return { working: n('working'), needs: n('needs'), queued: n('queued') };
}
function panel() {
  const on = panelOpen();
  const k = counts();
  $('chg').setAttribute('aria-pressed', String(on));
  $('cdots').innerHTML = (k.working ? `<span><span class="ui-caret" aria-hidden="true"></span>${k.working}</span>` : '') + (k.needs ? `<span><span class="ui-dot needs"></span>${k.needs}</span>` : '');
  const p = $('panel');
  p.hidden = !on;
  const bits = [];
  if (k.working) bits.push(`<span class="w">${SPIN}${k.working} working</span>`);
  if (k.needs) bits.push(`<span class="n"><span class="ui-dot needs"></span>${k.needs} need${k.needs === 1 ? 's' : ''} you</span>`);
  if (k.queued) bits.push(`<span>${k.queued} waiting</span>`);
  $('sum').hidden = on || !bits.length;
  $('sum').innerHTML = bits.join('');
  if (!on) return;
  const list = S.ch.filter((c) => S.all || live(c)).sort((a, b) => (RANK[a.state] - RANK[b.state]) || (b.n - a.n));
  const rows = list.map((c) => `<button class="crow${S.open === c.id ? ' hot' : ''}" data-open="${esc(c.id)}"><span class="cpin ${c.state}">${pinIn(c)}</span><span class="cb">
    <span class="ct"><span class="cw">${esc(whereOf(c))}</span>${chip(c)}</span><span class="cl">${lastLine(c)}</span></span></button>`).join('');
  const hidden = S.ch.length - S.ch.filter(live).length;
  p.innerHTML = `<div class="ph"><h2>Changes</h2>${hidden || S.all ? `<button class="ui-button quiet sm" data-act="all-toggle">${S.all ? 'All' : 'Open'}${CHEV}</button>` : ''}<button class="ui-button ui-icon-button sm" data-act="panel" aria-label="Close">${X}</button></div>
    <div class="plist">${rows || `<div class="pempty">${locked() ? 'No changes.' : 'No changes yet.'}</div>`}</div>
    ${locked() ? '' : '<div class="pfoot">Press <span class="ui-kbd">C</span>, then click a part or drag over an area.</div>'}`;
}

// A change's thread, opened beside its pin.
function thread() {
  const el = $('thread');
  const c = S.open && chOf(S.open);
  if (!c) { el.hidden = true; el.innerHTML = ''; return; }
  const keep = el.querySelector('textarea');
  const draft = keep ? keep.value : '';
  const had = keep && document.activeElement === keep;
  const busyBoard = (e) => S.ch.some((x) => x.state === 'working' && x.board === e.board);
  const msgs = c.msgs.map((m, i) => m.note ? `<div class="tnote">${esc(m.text)}</div>`
    : `<div class="tmsg${m.agent ? ' agent' : ''}"><span class="av">${esc((m.by || '?').charAt(0).toUpperCase())}</span><div class="tb2"><div class="tw"><b>${esc(m.by === S.d.me ? 'You' : m.by)}</b> · ${esc(ago(m.at))}${m.edits && !m.undone && !locked() ? ` · <button class="link" data-undo="${i}"${m.edits.some(busyBoard) ? ' disabled title="Wait until the change on that artboard is done"' : ''}>Undo</button>` : ''}${m.undone ? ' · undone' : ''}</div><div class="tx">${esc(m.text)}</div></div></div>`).join('');
  let state = '';
  if (c.state === 'working') state = `<div class="tstate w">${SPIN}<span>Changing ${esc((boardOf(c.board) || {}).title || 'the artboard')}…</span>${c.mine && !locked() ? '<button class="link" data-act="stop">Stop</button>' : ''}</div>`;
  else if (c.state === 'queued') state = `<div class="tstate">${chip(c)}${!locked() ? '<button class="link" data-act="stop">Cancel</button>' : ''}</div>`;
  const foot = locked() ? '' : `<div class="tfoot"><textarea class="ui-field" rows="1" placeholder="${c.state === 'needs' ? 'Answer' : 'Reply'}" aria-label="Reply"></textarea></div>`;
  el.innerHTML = `<div class="thd"><span class="cpin ${c.state}">${pinIn(c)}</span><span class="tt">${esc(whereOf(c))}</span>${chip(c)}<button class="ui-button ui-icon-button sm" data-tmenu data-align="end" aria-label="More" aria-haspopup="menu" aria-expanded="false">${MORE}</button><button class="ui-button ui-icon-button sm" data-act="close" aria-label="Close">${X}</button></div>
    <div class="tbody">${msgs}${state}</div>${foot}`;
  el.hidden = false;
  const ta = el.querySelector('textarea');
  if (ta) { ta.value = draft; grow(ta); if (had) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }
  const body = el.querySelector('.tbody');
  body.scrollTop = body.scrollHeight;
  placeThread();
}
function grow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; }
// Beside the pin, kept inside the canvas, moving with it as it pans and zooms.
function placeThread() {
  const el = $('thread');
  if (el.hidden || !S.open) return;
  const pin = stage.querySelector(`.pin[data-pin="${CSS.escape(S.open)}"]`), mid = $('mid').getBoundingClientRect();
  const W = el.offsetWidth, H = el.offsetHeight;
  const p = $('panel'), right = p.hidden ? mid.width - 8 : p.getBoundingClientRect().left - mid.left - 8; // clear of the panel
  let x = 16, y = 16;
  if (pin) {
    const r = pin.getBoundingClientRect();
    x = r.right - mid.left + 10; y = r.top - mid.top - 8;
    if (x + W > right) x = r.left - mid.left - W - 10;
  }
  el.style.left = Math.round(Math.max(8, Math.min(x, mid.width - W - 8))) + 'px';
  el.style.top = Math.round(Math.max(8, Math.min(y, mid.height - H - 8))) + 'px';
}
function openChange(id, pan) {
  S.open = id;
  if (S.panel && $('mid').clientWidth < 760) S.panel = false; // no room for both: the thread wins, for now
  if (S.draft) cancelDraft();
  marks(); panel(); thread();
  if (pan) {
    const pin = stage.querySelector(`.pin[data-pin="${CSS.escape(id)}"]`);
    if (pin) {
      const p = pin.getBoundingClientRect(), c = canvas.getBoundingClientRect();
      const inView = p.left > c.left + 40 && p.right < c.right - 360 && p.top > c.top + 40 && p.bottom < c.bottom - 120;
      if (!inView) panBy(c.left + c.width * 0.35 - (p.left + p.width / 2), c.top + c.height * 0.35 - (p.top + p.height / 2), true);
      setTimeout(placeThread, 270);
    }
  }
}
function closeChange() { S.open = null; marks(); panel(); thread(); }

// Asking for a change: C, then click a part of an artboard or drag over an area.
function setMode(m) {
  if (locked()) m = null;
  S.mode = S.mode === m ? null : m;
  document.body.classList.toggle('mode-ask', S.mode === 'ask');
  for (const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === S.mode);
  const hint = $('hint');
  hint.hidden = !S.mode;
  hint.textContent = S.mode ? 'Click a part, or drag over an area · Esc to stop' : '';
  if (!S.mode) clearHover();
}
function clearHover() { for (const e of stage.querySelectorAll('.ov .hl:not(.draft):not(.on), .ov .tag, .ov .drag')) e.remove(); }
function pointIn(ov, e) { const r = ov.getBoundingClientRect(); return { x: (e.clientX - r.left) / S.zoom, y: (e.clientY - r.top) / S.zoom }; }
function hitAt(bid, p) {
  const doc = docOf(bid);
  if (!doc) return null;
  const el = doc.elementFromPoint(p.x, p.y);
  if (!el || el === doc.body || el === doc.documentElement) return null;
  return el;
}
function hover(ov, bid, e) {
  clearHover();
  const el = hitAt(bid, pointIn(ov, e));
  if (!el) return;
  const r = el.getBoundingClientRect();
  ov.insertAdjacentHTML('beforeend', `<div class="hl" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"></div><div class="tag" style="left:${r.left}px;top:${r.top - 3}px">${esc(describe(el))}</div>`);
}
function startDraft(bid, anchor) {
  if (S.open) { S.open = null; thread(); marks(); panel(); }
  S.draft = { board: bid, anchor, text: '' };
  placeComposer(true);
}
function placeComposer(focus) {
  const old = stage.querySelector('.composer');
  const dr = S.draft;
  if (!dr) { if (old) old.remove(); stage.querySelectorAll('.ov .draft').forEach((e) => e.remove()); return; }
  const t = boardEl(dr.board), b = boardOf(dr.board);
  if (!t || !b) { S.draft = null; if (old) old.remove(); return; }
  const ov = t.querySelector('.ov');
  const a = dr.anchor;
  const num = S.ch.reduce((m, x) => Math.max(m, x.n || 0), 0) + 1;
  let c = old;
  if (!c || c.parentElement !== ov) {
    if (old) old.remove();
    c = document.createElement('div');
    c.className = 'composer';
    c.innerHTML = `<div class="on"><span class="cpin">${num}</span><span>On ${esc(a.kind === 'el' ? a.label : a.kind === 'area' ? 'this area' : 'this artboard')}</span></div>
      <textarea class="ui-field" aria-label="What to change" placeholder="What should change?"></textarea>
      <div class="row"><span class="who">${esc(S.d.agent)} starts on it</span><button class="ui-button primary sm" data-act="ask">Ask <span class="ui-kbd">↵</span></button></div>`;
    ov.appendChild(c);
    c.querySelector('textarea').value = dr.text;
  }
  stage.querySelectorAll('.ov .draft').forEach((e) => e.remove());
  if (a.kind === 'el') ov.insertAdjacentHTML('afterbegin', `<div class="hl draft" style="left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px"></div>`);
  if (a.kind === 'area') ov.insertAdjacentHTML('afterbegin', `<div class="area draft" style="left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px"></div>`);
  const cw = 280 / S.zoom;
  const x = Math.max(0, Math.min(a.kind === 'board' ? 16 : a.x, b.w - cw));
  const y = a.kind === 'board' ? 16 : a.y + a.h + 8 / S.zoom;
  c.style.left = x + 'px';
  c.style.top = y + 'px';
  if (focus) c.querySelector('textarea').focus();
}
function cancelDraft() { S.draft = null; placeComposer(); }
async function ask() {
  const dr = S.draft;
  if (!dr) return;
  const ta = stage.querySelector('.composer textarea');
  const text = (ta || {}).value || '';
  if (!text.trim()) { if (ta) ta.focus(); return; }
  const btn = stage.querySelector('.composer [data-act="ask"]');
  if (btn) btn.disabled = true;
  // Where the part is on this page, for its picture in the task (Pylon takes it once the note has gone).
  const ov = boardEl(dr.board) && boardEl(dr.board).querySelector('.ov'), a = dr.anchor;
  let shot = null;
  if (ov) {
    const o = ov.getBoundingClientRect(), bb = boardOf(dr.board);
    const r = a.kind === 'board' ? { x: 0, y: 0, w: bb.w, h: Math.min(heightOf(bb), bb.w) } : a;
    shot = { x: o.left + r.x * S.zoom, y: o.top + r.y * S.zoom, w: r.w * S.zoom, h: r.h * S.zoom };
  }
  // Its own marks out of the picture.
  document.body.classList.add('shooting');
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  try {
    await call('design-change-add', { item: ITEM, board: dr.board, anchor: dr.anchor, text, shot });
    document.body.classList.remove('shooting');
    // The note goes; only the part's ring stays, so the design can be seen changing.
    S.draft = null;
    placeComposer();
    setMode(null);
    await load();
    if (S.d && S.d.beside) toast('Asked. Follow it in the task.');
  } catch (e) { document.body.classList.remove('shooting'); if (btn) btn.disabled = false; }
}
async function reply(ta) {
  const text = ta.value.trim();
  if (!text || !S.open) return;
  ta.disabled = true;
  try { await call('design-change-reply', { item: ITEM, id: S.open, text }); ta.value = ''; await load(); }
  finally { ta.disabled = false; ta.focus(); }
}

// Mouse on an artboard while asking: a click picks the part under it, a drag marks an area.
let drag = null;
stage.addEventListener('mousemove', (e) => {
  if (S.mode !== 'ask' || drag || S.draft) return;
  const ov = e.target.closest('.ov');
  if (!ov || e.target.closest('.composer, .pin')) { clearHover(); return; }
  hover(ov, ov.closest('.board').dataset.b, e);
});
stage.addEventListener('mouseleave', () => { if (!drag) clearHover(); });
stage.addEventListener('mousedown', (e) => {
  const ov = e.target.closest('.ov');
  if (!ov || e.target.closest('.composer') || e.target.closest('.pin') || e.button !== 0) return;
  if (S.mode !== 'ask') return;
  const bid = ov.closest('.board').dataset.b;
  e.preventDefault();
  if (S.draft) { const ta = stage.querySelector('.composer textarea'); if (ta && ta.value.trim()) { ta.focus(); return; } cancelDraft(); }
  const p = pointIn(ov, e);
  drag = { ov, bid, x0: p.x, y0: p.y, p, el: null };
});
window.addEventListener('mousemove', (e) => {
  if (!drag) return;
  const p = pointIn(drag.ov, e);
  const w = Math.abs(p.x - drag.x0), h = Math.abs(p.y - drag.y0);
  if (!drag.el) {
    if (w * S.zoom < 5 && h * S.zoom < 5) return;
    clearHover();
    drag.el = document.createElement('div');
    drag.el.className = 'area drag';
    drag.ov.appendChild(drag.el);
  }
  const x = Math.min(p.x, drag.x0), y = Math.min(p.y, drag.y0);
  Object.assign(drag.el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  drag.r = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
});
window.addEventListener('mouseup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.el) {
    d.el.remove();
    if (d.r && d.r.w >= 8 && d.r.h >= 8) startDraft(d.bid, Object.assign({ kind: 'area' }, d.r));
    return;
  }
  const el = hitAt(d.bid, d.p);
  clearHover();
  if (!el) { startDraft(d.bid, { kind: 'board' }); return; }
  const r = el.getBoundingClientRect();
  startDraft(d.bid, { kind: 'el', path: pathOf(el), tag: el.tagName.toLowerCase(), label: describe(el), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
});
// Scroll pans; ⌘ or ctrl with scroll (and a trackpad pinch) zooms at the pointer.
canvas.addEventListener('wheel', (e) => {
  if (e.target.closest('.composer textarea')) return;
  e.preventDefault();
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
  let dx = e.deltaX * k, dy = e.deltaY * k;
  if (e.ctrlKey || e.metaKey) {
    const r = canvas.getBoundingClientRect();
    setZoom(S.zoom * Math.exp(-Math.max(-50, Math.min(50, dy)) * 0.01), { x: e.clientX - r.left, y: e.clientY - r.top });
    return;
  }
  if (e.shiftKey && !dx) { dx = dy; dy = 0; }
  // Down the columns: straight, and still fitted, so it follows the window's size.
  if (S.fit && S.tall && Math.abs(dy) >= Math.abs(dx)) { S.py -= dy; S.went = true; S.goto = ''; clampDown(); place(); return; }
  panBy(-dx, -dy);
}, { passive: false });

// Drag to pan: hold space and drag, drag with the middle button, or drag when not leaving a note.
let pan = null, panned = false, space = false;
function setSpace(on) { space = on; document.body.classList.toggle('pan-ready', on); }
canvas.addEventListener('mousedown', (e) => {
  panned = false;
  if (e.target.closest('.composer, .pin')) return;
  const free = !S.mode && e.button === 0;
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
// A click on an artboard (not leaving a note) selects it; on the empty canvas, nothing.
canvas.addEventListener('click', (e) => {
  if (S.mode || e.target.closest('.composer, .pin, .draftb')) return;
  const b = e.target.closest('.board[data-b]');
  select(b ? b.dataset.b : null);
});
canvas.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
window.addEventListener('keyup', (e) => { if (e.code === 'Space') setSpace(false); });
window.addEventListener('blur', () => setSpace(false));
new ResizeObserver(() => layout()).observe(canvas); // the window, or a panel beside it


document.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.closest('#export')) { popMenu($('export'), exportItems(), exportPick); return; }
  if (t.closest('#share')) { sharePop($('share'), 'designs', ITEM, S.d ? S.d.title : ''); return; }
  const z = t.closest('[data-zoom]');
  if (z) {
    const i = ZOOMS.findIndex((x) => x >= S.zoom - 0.001);
    if (z.dataset.zoom === 'fit') fitNow(S.fit === true && S.tall ? 'all' : true);
    else if (z.dataset.zoom === 'in') setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS[i] > S.zoom + 0.001 ? i : i + 1)] || 2);
    else setZoom(ZOOMS[Math.max(0, i - 1)] || 0.25);
    return;
  }
  const md = t.closest('[data-mode]');
  if (md) { setMode(md.dataset.mode); return; }
  const pin = t.closest('[data-pin]');
  if (pin) { if (S.d.beside) { call('design-change-focus', { item: ITEM, id: pin.dataset.pin }); return; } if (S.open === pin.dataset.pin) closeChange(); else openChange(pin.dataset.pin, false); return; }
  const row = t.closest('[data-open]');
  if (row) { if (S.d.beside) { call('design-change-focus', { item: ITEM, id: row.dataset.open }); return; } openChange(row.dataset.open, true); return; }
  const u = t.closest('[data-undo]');
  if (u) { u.disabled = true; try { await call('design-change-undo', { item: ITEM, id: S.open, msg: Number(u.dataset.undo) }); toast('Undone'); } catch (err) { /* said */ } load(); return; }
  const tm = t.closest('[data-tmenu]');
  if (tm) {
    const c = chOf(S.open);
    if (!c) return;
    const items = [];
    if (c.task && c.mine) items.push({ id: 'task', label: 'Open its task' });
    if (!locked()) items.push({ id: 'del', label: 'Delete', danger: true });
    if (!items.length) return;
    popMenu(tm, items, async (k) => {
      if (k === 'task') call('design-task', c.task);
      else if (k === 'del') { await call('design-change-delete', { item: ITEM, id: c.id }); S.open = null; load(); }
    });
    return;
  }
  const a = t.closest('[data-act]');
  if (!a) return;
  const act = a.dataset.act;
  if (act === 'all') { if (S.d && S.d.conn) call('open-conn', S.d.conn); }
  else if (act === 'list') window.ui.menu(a, S.d.boards.map((b) => ({ label: b.title, run: () => goBoard(b.id) })), { className: 'dlist' });
  else if (act === 'panel') setPanel(!panelOpen());
  else if (act === 'all-toggle') { S.all = !S.all; panel(); marks(); }
  else if (act === 'ask') ask();
  else if (act === 'close') closeChange();
  else if (act === 'stop') { await call('design-change-stop', { item: ITEM, id: S.open }); load(); }
  else if (act === 'resolve' || act === 'reopen') { await call('design-change-resolve', { item: ITEM, id: S.open, open: act === 'reopen' }); if (act === 'resolve' && !S.all) S.open = null; load(); }
});
document.addEventListener('input', (e) => {
  if (e.target.closest('.composer') && S.draft) S.draft.text = e.target.value;
  if (e.target.closest('#thread')) grow(e.target);
});
document.addEventListener('keydown', (e) => {
  const t = e.target;
  const typing = t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable;
  if (t.closest && t.closest('.composer') && t.tagName === 'TEXTAREA') {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); }
    else if (e.key === 'Escape') { e.preventDefault(); cancelDraft(); }
    return;
  }
  if (t.closest && t.closest('#thread') && t.tagName === 'TEXTAREA') {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); reply(t); }
    else if (e.key === 'Escape') { e.preventDefault(); t.blur(); closeChange(); }
    return;
  }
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
  if (e.key === 'Escape') { if (S.draft) cancelDraft(); else if (S.mode) setMode(null); else if (S.open) closeChange(); else if (S.sel) select(null); }
  else if ((e.key === 'c' || e.key === 'C') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setMode('ask'); }
});

Frame.on((id) => { if (id.startsWith('x:')) { exportPick(id.slice(2)); return; } if (id === 'share') sharePop($('share'), 'designs', ITEM, S.d ? S.d.title : ''); });

async function load() {
  const d = await call('design-get', ITEM).catch(() => null);
  if (!d) {
    S.d = null;
    document.title = 'Design';
    $('name').textContent = 'Not found';
    $('tools').hidden = true;
    stage.innerHTML = emptyState('Design not found', 'It was deleted or moved.');
    $('panel').hidden = true; $('sum').hidden = true; $('thread').hidden = true;
    S.sig = '';
    return;
  }
  S.d = d;
  S.ch = d.changes || [];
  if (S.open && !chOf(S.open)) S.open = null;
  if (S.draft && !boardOf(S.draft.board)) S.draft = null;
  if (locked() && S.mode) setMode(null);
  header();
  boards();
  marks();
  panel();
  thread();
  placeComposer();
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
// A change's card in the task hovered or replied to: its part lit up here.
api.on('changepoint', (m) => {
  const id = m && m.item === ITEM ? m.id : '';
  if ((S.point || '') === id) return;
  S.point = id;
  marks();
});
api.on('designs', (ev) => { if (!ev || !ev.item || ev.item === ITEM) later(); });
api.on('share', later);
api.on('tasks', later);
setInterval(() => { if (document.visibilityState === 'visible' && S.d) { header(); if (S.open) thread(); } }, 60000);
load();
