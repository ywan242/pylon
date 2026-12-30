'use strict';
// The sheet editor: Sheets' page, and the viewer beside a task or in Files, for any spreadsheet.
// The sheet itself lives in the main process (src/sheets.js), which works formulas out and saves;
// this draws it and sends each change there. An agent's changes arrive the same way, and flash.
//
// Drawing: only the cells in view are in the page. A sticky layer the size of the view sits in a
// scroller as big as the sheet, so scrolling is the browser's own; the layer draws the frozen
// rows/columns and the rest in four parts. Typing goes to one textarea that is also the editor.
/* global call, esc, toast, whoColor, api */
const SE_RH = 28, SE_HH = 24, SE_W = 100;
const SE_KEY = 16384;
const seCol = (c) => { let s = ''; c++; while (c) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
const seColIdx = (s) => { let n = 0; for (const ch of String(s).toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const seAddr = (r, c) => seCol(c) + (r + 1);
const seRange = (g) => (g.r1 === g.r2 && g.c1 === g.c2 ? seAddr(g.r1, g.c1) : `${seAddr(g.r1, g.c1)}:${seAddr(g.r2, g.c2)}`);
const seIcons = {
  undo: '<path d="M5 6.5H10a3 3 0 010 6H7"/><path d="M7.5 4L5 6.5 7.5 9"/>',
  redo: '<path d="M11 6.5H6a3 3 0 000 6h3"/><path d="M8.5 4L11 6.5 8.5 9"/>',
  left: '<path d="M3 4.5h10M3 8h6M3 11.5h8"/>', center: '<path d="M3 4.5h10M5 8h6M4 11.5h8"/>', right: '<path d="M3 4.5h10M7 8h6M5 11.5h8"/>',
  wrap: '<path d="M3 4.5h10M3 8h8.5a2 2 0 010 4H8"/><path d="M9.5 10.3L8 12l1.5 1.7"/><path d="M3 11.5h2.5"/>',
  sum: '<path d="M11.5 3.5h-7l4 4.5-4 4.5h7"/>',
  az: '<path d="M4 3.5v9M2.3 10.8L4 12.5l1.7-1.7"/><path d="M8.5 7.5l1.6-4 1.6 4M9 6.3h2.2M8.7 9h3l-3 3.5h3"/>',
  za: '<path d="M4 3.5v9M2.3 10.8L4 12.5l1.7-1.7"/><path d="M8.7 3.5h3l-3 3.5h3M8.5 12.5l1.6-4 1.6 4M9 11.3h2.2"/>',
  freeze: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6h11M6 2.5v11"/>',
  b: '<path d="M5 3.5h4a2.25 2.25 0 010 4.5H5zM5 8h4.5a2.25 2.25 0 010 4.5H5z"/>',
  i: '<path d="M9.5 3.5L6.5 12.5M7 3.5h5M4 12.5h5"/>',
  x: '<path d="M3 8h10M10.5 4.5c-.5-1-1.5-1.25-2.5-1.25-1.5 0-2.5.75-2.5 2M5.5 11c.5 1 1.5 1.5 2.75 1.5 1.5 0 2.5-.75 2.5-2"/>',
  fill: '<path d="M3.5 9.5L8 5l4.5 4.5L8 14z"/><path d="M5.5 3l2.5 2"/>',
  down: '<path d="M4.5 6.5L8 10l3.5-3.5"/>',
  plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  up: '<path d="M4.5 9.5L8 6l3.5 3.5"/>',
  close: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
};
const seSvg = (k) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${seIcons[k]}</svg>`;
// A toolbar button: quiet, icon-only, its name as the tooltip.
const seBtn = (a, label, inner, cls) => `<button class="ui-button ui-icon-button${cls ? ' ' + cls : ''}" data-a="${a}" aria-label="${label}">${inner || seSvg(a)}</button>`;
// Colors people give cells: stored in the file, so plain hex. Text in the data colors (system.css's
// --c-*), fills their light tints.
const SE_SWATCH = ['', '#16171A', '#6B6E75', '#D1453B', '#D9692B', '#C69214', '#3A8C5C', '#2E8A94', '#3F6FD9', '#8457C7',
  '#FFFFFF', '#F6F6F4', '#F9E3E1', '#FAE8DF', '#F8EED6', '#E1EEE6', '#E0EEF0', '#E2E9F9', '#ECE5F6', '#F7E3EC'];
const SE_NUMS = [['', 'Automatic', ''], ['#,##0.00', 'Number', '1,234.56'], ['#,##0', 'Whole number', '1,235'], ['$#,##0.00', 'Money', '$1,234.56'], ['0.0%', 'Percent', '12.3%'],
  ['yyyy-mm-dd', 'Date', '2026-03-14'], ['mmm d, yyyy', 'Date, long', 'Mar 14, 2026'], ['yyyy-mm-dd hh:mm', 'Date and time', '2026-03-14 09:30'], ['@', 'Text', 'as typed']];
const SE_FUNCS = ('SUM AVERAGE COUNT COUNTA COUNTIF COUNTIFS SUMIF SUMIFS AVERAGEIF AVERAGEIFS MAX MIN MAXIFS MINIFS MEDIAN ROUND ROUNDUP ROUNDDOWN ABS INT MOD IF IFS IFERROR AND OR NOT ' +
  'XLOOKUP VLOOKUP HLOOKUP INDEX MATCH XMATCH FILTER SORT SORTBY UNIQUE SEQUENCE TEXT TEXTJOIN CONCAT LEFT RIGHT MID LEN TRIM UPPER LOWER PROPER SUBSTITUTE FIND SEARCH VALUE ' +
  'TODAY NOW DATE YEAR MONTH DAY EOMONTH EDATE NETWORKDAYS WEEKDAY PMT FV PV NPV IRR RATE SUMPRODUCT STDEV.S PERCENTILE.INC RANK.EQ LARGE SMALL CHOOSE SWITCH').split(' ');

// Export a spreadsheet: the book as Excel, the sheet on show as CSV, TSV or PDF (Sheets' page and the
// file viewer both offer it).
const SHEET_EXPORT = [{ id: 'xlsx', label: 'Excel', hint: '.xlsx' }, { id: 'csv', label: 'CSV', hint: '.csv' }, { id: 'tsv', label: 'TSV', hint: '.tsv' }, { id: 'pdf', label: 'PDF', hint: '.pdf' }];
async function exportSheet(file, sheet, as) {
  const r = await call('sheet-export', { file, sheet, as });
  if (r && r.saved) toast('Exported');
}
function mountSheet(root, opt) {
  const E = { file: opt.file, info: null, sheet: opt.sheet || '', cells: new Map(), colW: {}, freeze: { r: 0, c: 0 }, maxR: 0, maxC: 0,
    sel: { r1: 0, c1: 0, r2: 0, c2: 0 }, act: { r: 0, c: 0 }, anchor: { r: 0, c: 0 }, edit: null, rows: 200, cols: 30, cx: [0], flash: new Map(), marks: new Map(),
    drag: null, ro: false, clip: null, ref: null, findHits: [], findAt: -1, version: 0 };
  // Plain (the Sheets app, Apps redesign): the grid to look at and type in, no toolbar, formula box or
  // "+ sheet"; the picked cell's formula in a line at the foot; the grid ends a row and a column past
  // the data and grows as you type there. What's bigger goes by Comment, to an agent.
  const PLAIN = opt.plain !== false;
  const pins = new Map(); // Comment's parts (partAt, at the end): part → { el, sheet, r, c }
  if (PLAIN) { E.rows = 0; E.cols = 0; }
  root.classList.add('se');
  if (PLAIN) root.classList.add('plain');
  root.innerHTML = `
    <div class="se-ro" hidden></div>
    <div class="se-tool">
      ${seBtn('undo', 'Undo (⌘Z)')}${seBtn('redo', 'Redo (⇧⌘Z)')}
      <span class="se-sep"></span>
      <button class="ui-button sm se-numb" data-a="num" aria-haspopup="menu" aria-expanded="false" aria-label="Number format"><span class="se-numl">Automatic</span>${seSvg('down')}</button>
      ${seBtn('dec-', 'Fewer decimals', '.0←', 'se-dec')}${seBtn('dec+', 'More decimals', '.00→', 'se-dec')}
      <span class="se-sep"></span>
      ${seBtn('b', 'Bold (⌘B)')}${seBtn('i', 'Italic (⌘I)')}${seBtn('x', 'Strikethrough')}
      ${seBtn('color', 'Text color', '<span>A</span><i class="se-bar"></i>', 'se-col')}${seBtn('fill', 'Fill color', seSvg('fill') + '<i class="se-bar"></i>', 'se-col')}
      <span class="se-sep"></span>
      ${seBtn('left', 'Align left')}${seBtn('center', 'Align center')}${seBtn('right', 'Align right')}${seBtn('wrap', 'Wrap text')}
      <span class="se-sep"></span>
      ${seBtn('az', 'Sort A to Z')}${seBtn('za', 'Sort Z to A')}${seBtn('sum', 'Sum')}${seBtn('freeze', 'Freeze')}
      <span class="grow"></span>
      <span class="se-who" aria-live="polite"></span>
    </div>
    <div class="se-fx"><input class="se-name" spellcheck="false" aria-label="Cell"><span class="se-fxl">fx</span><input class="se-bar-in" spellcheck="false" autocomplete="off" aria-label="Contents"></div>
    <div class="se-find" hidden><input class="se-find-in" placeholder="Find" spellcheck="false" aria-label="Find"><span class="se-find-n"></span><button class="ui-button ui-icon-button sm" data-f="prev" aria-label="Previous">${seSvg('up')}</button><button class="ui-button ui-icon-button sm" data-f="next" aria-label="Next">${seSvg('down')}</button><button class="ui-button ui-icon-button sm" data-f="close" aria-label="Close">${seSvg('close')}</button></div>
    <div class="se-wrap">
      <div class="se-scroll"><div class="se-space"><div class="se-view">
        <div class="se-q q11"></div><div class="se-q q12"></div><div class="se-q q21"></div><div class="se-q q22"></div>
        <div class="se-ch"></div><div class="se-rh"></div><div class="se-corner"></div>
        <div class="se-selL"></div>
        <textarea class="se-ed" spellcheck="false" autocomplete="off" aria-label="Edit cell"></textarea>
        <div class="se-ac" hidden></div>
      </div></div></div>
    </div>
    <div class="se-foot"><span class="se-fline"><b class="se-fref"></b><span class="se-fval"></span></span><div class="se-tabs ui-tabs" role="tablist"></div><button class="ui-button ui-icon-button se-add" aria-label="Add a sheet">${seSvg('plus')}</button><span class="grow"></span><span class="se-stat"></span></div>`;
  const $q = (s) => root.querySelector(s);
  const scroll = $q('.se-scroll'), space = $q('.se-space'), view = $q('.se-view'), ed = $q('.se-ed'), selL = $q('.se-selL');
  const Q = { 11: $q('.q11'), 12: $q('.q12'), 21: $q('.q21'), 22: $q('.q22') };
  const chEl = $q('.se-ch'), rhEl = $q('.se-rh'), corner = $q('.se-corner'), nameIn = $q('.se-name'), barIn = $q('.se-bar-in'), ac = $q('.se-ac');
  let RW = 46;

  /* ---------- Geometry ---------- */
  const wOf = (c) => E.colW[c] || SE_W;
  function buildCx() { E.cx = [0]; for (let c = 0; c < E.cols; c++) E.cx.push(E.cx[c] + wOf(c)); }
  // (Plain: the grid ends where it ends; measuring past it doesn't make it longer.)
  const X = (c) => { if (PLAIN) { while (c >= E.cx.length) E.cx.push(E.cx[E.cx.length - 1] + wOf(E.cx.length - 1)); return E.cx[c]; } while (c >= E.cx.length - 1) { E.cols += 20; buildCx(); } return E.cx[c]; };
  const colAt = (x) => { let lo = 0, hi = E.cols - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (E.cx[m] <= x) lo = m; else hi = m - 1; } return lo; };
  const fw = () => X(E.freeze.c), fh = () => E.freeze.r * SE_RH;
  // A cell's box in the view's own coordinates (from the grid's corner, after the headers).
  function box(r, c) {
    const sx = c < E.freeze.c ? 0 : scroll.scrollLeft, sy = r < E.freeze.r ? 0 : scroll.scrollTop;
    return { x: RW + X(c) - sx, y: SE_HH + r * SE_RH - sy, w: wOf(c), h: SE_RH };
  }
  // The cell under a point in the view.
  function hit(px, py) {
    const gx = px - RW, gy = py - SE_HH;
    const c = gx < fw() ? colAt(Math.max(0, gx)) : colAt(gx + scroll.scrollLeft);
    const r = gy < fh() ? Math.max(0, Math.floor(gy / SE_RH)) : Math.floor((gy + scroll.scrollTop) / SE_RH);
    // Past the grid's end (plain: it stops a row and a column after what's in it): its last cell.
    const out = PLAIN && (r > E.rows - 1 || gx + (gx < fw() ? 0 : scroll.scrollLeft) > E.cx[E.cols]);
    return { r: Math.max(0, PLAIN ? Math.min(r, E.rows - 1) : r), c: Math.max(0, c), inCh: py < SE_HH, inRh: px < RW, out };
  }
  function sizeSpace() {
    const need = PLAIN ? Math.max(E.maxR + 2, E.act.r + 1, 2) : Math.max(E.maxR + 60, Math.ceil((scroll.scrollTop + scroll.clientHeight) / SE_RH) + 40, 100);
    if (need > E.rows || PLAIN) E.rows = need;
    const needC = PLAIN ? Math.max(E.maxC + 2, E.act.c + 1, 2) : Math.max(E.maxC + 8, 26);
    if (PLAIN) E.cols = needC;
    while (E.cols < needC) { E.cols += 10; }
    buildCx();
    while (!PLAIN && E.cx[E.cols] < scroll.scrollLeft + scroll.clientWidth + 200) { E.cols += 10; buildCx(); }
    RW = Math.max(46, 18 + String(E.rows).length * 8);
    space.style.width = RW + E.cx[E.cols] + 'px';
    space.style.height = SE_HH + E.rows * SE_RH + 'px';
    view.style.width = scroll.clientWidth + 'px';
    view.style.height = scroll.clientHeight + 'px';
  }

  /* ---------- Drawing ---------- */
  const cellOf = (r, c) => E.cells.get(r * SE_KEY + c);
  function cellHtml(r, c, x, y, w, cell, spanW) {
    const s = cell.s || {};
    const cls = ['c'];
    let align = s.align || (cell.e || cell.bool ? 'center' : cell.n ? 'right' : 'left');
    cls.push('a-' + align);
    if (s.b) cls.push('b'); if (s.i) cls.push('i'); if (s.u) cls.push('u'); if (s.x) cls.push('x'); if (s.wrap) cls.push('wrap');
    if (cell.e) cls.push('err');
    const fl = E.flash.get(r * SE_KEY + c);
    if (fl && fl > Date.now()) cls.push('flash');
    const st = `left:${x}px;top:${y}px;width:${spanW || w}px;${s.color ? 'color:' + s.color + ';' : ''}${s.fill ? 'background:' + s.fill + ';' : ''}`;
    return `<div class="${cls.join(' ')}" style="${st}">${esc(cell.t)}</div>`;
  }
  // One part of the grid: rows r0..r1, columns c0..c1, drawn from (ox, oy).
  function part(el, r0, r1, c0, c1, ox, oy) {
    // Lines: one per column (they differ in width); rows are a repeating background.
    let h = '';
    for (let c = c0; c <= c1; c++) h += `<i class="vl" style="left:${X(c + 1) - ox - 1}px"></i>`;
    el.style.backgroundPositionY = `${-(oy % SE_RH)}px`;
    for (let r = r0; r <= r1; r++) {
      const y = r * SE_RH - oy;
      for (let c = c0; c <= c1; c++) {
        const cell = cellOf(r, c);
        if (!cell) continue;
        const fillOnly = cell.t === '' && cell.s && cell.s.fill;
        if (cell.t === '' && !fillOnly) continue;
        let span = 0;
        // Text runs on over empty cells to its right, as in Excel.
        if (cell.t && !cell.n && !(cell.s && (cell.s.wrap || cell.s.align === 'center' || cell.s.align === 'right')) && !cell.e) {
          let cc = c + 1, wsum = wOf(c);
          while (cc <= c1 + 6 && !cellOf(r, cc) && wsum < cell.t.length * 8 + 12) { wsum += wOf(cc); cc++; }
          if (wsum > wOf(c)) span = wsum;
        }
        h += cellHtml(r, c, X(c) - ox, y, wOf(c), cell, span);
      }
    }
    el.innerHTML = h;
  }
  let raf = 0;
  const draw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };
  function render() {
    sizeSpace();
    const W = scroll.clientWidth, H = scroll.clientHeight;
    const sl = scroll.scrollLeft, st = scroll.scrollTop;
    const FW = fw(), FH = fh();
    // Where the grid ends when it's smaller than the view: no lines after it.
    const pyl = Math.min(W - RW, E.cx[E.cols] - sl), gh = Math.min(H - SE_HH, E.rows * SE_RH - st);
    const place = (el, x, y, w, h) => { el.style.cssText = `left:${x}px;top:${y}px;width:${Math.max(0, w)}px;height:${Math.max(0, h)}px`; };
    place(Q[11], RW, SE_HH, FW, FH); place(Q[12], RW + FW, SE_HH, pyl - FW, FH);
    place(Q[21], RW, SE_HH + FH, FW, gh - FH); place(Q[22], RW + FW, SE_HH + FH, pyl - FW, gh - FH);
    const rFirst = Math.max(E.freeze.r, Math.floor((st + FH) / SE_RH)), rLast = Math.min(E.rows - 1, Math.ceil((st + gh) / SE_RH));
    const cFirst = Math.max(E.freeze.c, colAt(sl + FW)), cLast = Math.min(E.cols - 1, colAt(sl + pyl) + 1);
    if (E.freeze.r && E.freeze.c) part(Q[11], 0, E.freeze.r - 1, 0, E.freeze.c - 1, 0, 0); else Q[11].innerHTML = '';
    if (E.freeze.r) part(Q[12], 0, E.freeze.r - 1, cFirst, cLast, sl + FW, 0); else Q[12].innerHTML = '';
    if (E.freeze.c) part(Q[21], rFirst, rLast, 0, E.freeze.c - 1, 0, st + FH); else Q[21].innerHTML = '';
    part(Q[22], rFirst, rLast, cFirst, cLast, sl + FW, st + FH);
    // Headers: letters and numbers, the selected ones marked.
    const s = E.sel;
    let ch = '';
    const colH = (c, x) => `<div class="h${c >= s.c1 && c <= s.c2 ? ' on' : ''}${s.r1 === 0 && s.r2 >= E.rows - 1 && c >= s.c1 && c <= s.c2 ? ' all' : ''}" style="left:${x}px;width:${wOf(c)}px">${seCol(c)}<span class="rz" data-c="${c}"></span></div>`;
    for (let c = 0; c < E.freeze.c; c++) ch += colH(c, RW + X(c));
    for (let c = cFirst; c <= cLast; c++) ch += colH(c, RW + X(c) - sl);
    chEl.innerHTML = ch;
    chEl.style.width = RW + pyl + 'px';
    let rh = '';
    const rowH = (r, y) => `<div class="h${r >= s.r1 && r <= s.r2 ? ' on' : ''}${s.c1 === 0 && s.c2 >= E.cols - 1 && r >= s.r1 && r <= s.r2 ? ' all' : ''}" style="top:${y}px;width:${RW}px">${r + 1}</div>`;
    for (let r = 0; r < E.freeze.r; r++) rh += rowH(r, SE_HH + r * SE_RH);
    for (let r = rFirst; r <= rLast; r++) rh += rowH(r, SE_HH + r * SE_RH - st);
    rhEl.innerHTML = rh;
    rhEl.style.height = SE_HH + gh + 'px';
    rhEl.style.width = RW + 'px';
    corner.style.width = RW + 'px';
    // Lines under frozen rows / beside frozen columns.
    view.style.setProperty('--gw', RW + pyl + 'px'); view.style.setProperty('--gh', SE_HH + gh + 'px');
    view.style.setProperty('--fx', E.freeze.c ? RW + FW + 'px' : '-10px');
    view.style.setProperty('--fy', E.freeze.r ? SE_HH + FH + 'px' : '-10px');
    drawSel();
    placeEditor();
  }
  function drawSel() {
    const s = E.sel;
    const a = box(s.r1, s.c1), b = box(s.r2, s.c2), act = box(E.act.r, E.act.c);
    const x1 = Math.min(a.x, b.x), y1 = Math.min(a.y, b.y), x2 = Math.max(a.x + a.w, b.x + b.w), y2 = Math.max(a.y + a.h, b.y + b.h);
    const multi = s.r1 !== s.r2 || s.c1 !== s.c2;
    let h = '';
    if (multi) h += `<div class="se-range" style="left:${x1}px;top:${y1}px;width:${x2 - x1}px;height:${y2 - y1}px"></div>`;
    h += `<div class="se-act" style="left:${act.x}px;top:${act.y}px;width:${act.w}px;height:${act.h}px"></div>`;
    if (!E.ro && !E.edit) h += `<div class="se-fh" style="left:${x2 - 4}px;top:${y2 - 4}px"></div>`;
    if (E.drag && E.drag.kind === 'fill' && E.drag.to) {
      const t = E.drag.to, p = box(t.r1, t.c1), q = box(t.r2, t.c2);
      h += `<div class="se-fillto" style="left:${p.x}px;top:${p.y}px;width:${q.x + q.w - p.x}px;height:${q.y + q.h - p.y}px"></div>`;
    }
    if (E.ref) { const p = box(E.ref.r1, E.ref.c1), q = box(E.ref.r2, E.ref.c2); h += `<div class="se-refbox" style="left:${p.x}px;top:${p.y}px;width:${q.x + q.w - p.x}px;height:${q.y + q.h - p.y}px"></div>`; }
    for (const hk of E.findHits.length ? [E.findHits[E.findAt]].filter(Boolean) : []) { const p = box(Math.floor(hk / SE_KEY), hk % SE_KEY); h += `<div class="se-findbox" style="left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px"></div>`; }
    // Who just changed what: a box in their color with their name, for a few seconds.
    for (const [who, m] of E.marks) {
      if (m.sheet !== E.sheet) continue;
      const p = box(m.r1, m.c1), q = box(m.r2, m.c2);
      h += `<div class="se-mark" style="left:${p.x}px;top:${p.y}px;width:${q.x + q.w - p.x}px;height:${q.y + q.h - p.y}px;--m:${whoColor(who)}"><span>${esc(who)}</span></div>`;
    }
    selL.innerHTML = h;
  }

  /* ---------- Data ---------- */
  async function open() {
    const v = await call('sheet-open', { file: E.file });
    E.info = v;
    E.ro = !!v.readOnly;
    const roEl = $q('.se-ro');
    roEl.hidden = !v.readOnly;
    if (v.readOnly) roEl.innerHTML = `<span>${esc(v.readOnly)}</span><span class="grow"></span><button class="ui-button sm" data-ro="copy">Make an editable copy</button>`;
    root.classList.toggle('readonly', E.ro);
    if (!E.sheet || !v.sheets.some((x) => x.name === E.sheet)) E.sheet = v.sheets[0].name;
    tabs();
    await load();
    if (opt.onInfo) opt.onInfo(v);
  }
  // flashBy: who changed it (an agent, someone it's shared with): what changed flashes, and gets a
  // box with their name.
  async function load(flashBy) {
    const d = await call('sheet-data', { file: E.file, sheet: E.sheet });
    if (!d) return;
    const old = E.cells;
    E.cells = new Map(d.cells.map((x) => [x.k, x]));
    E.colW = d.colW || {}; E.freeze = d.freeze || { r: 0, c: 0 };
    E.maxR = 0; E.maxC = 0;
    for (const k of E.cells.keys()) { const r = Math.floor(k / SE_KEY), c = k % SE_KEY; if (r > E.maxR) E.maxR = r; if (c > E.maxC) E.maxC = c; }
    // What someone else (an agent) changed, flashed for a moment.
    if (flashBy) {
      const until = Date.now() + 600;
      for (const [k, x] of E.cells) { const o = old.get(k); if (!o || o.t !== x.t || o.f !== x.f) E.flash.set(k, until); }
      for (const k of old.keys()) if (!E.cells.has(k)) E.flash.set(k, until);
      setTimeout(draw, 700);
      // The box: what they changed themselves, not totals that followed (a formula that didn't change).
      let r1 = Infinity, c1 = Infinity, r2 = -1, c2 = -1;
      for (const [k, t] of E.flash) { if (t !== until) continue; const x = E.cells.get(k), o = old.get(k); if (x && x.f && o && o.f === x.f) continue; const r = Math.floor(k / SE_KEY), c = k % SE_KEY; r1 = Math.min(r1, r); c1 = Math.min(c1, c); r2 = Math.max(r2, r); c2 = Math.max(c2, c); }
      if (typeof flashBy === 'string' && r2 >= 0) {
        const m = { sheet: E.sheet, r1, c1, r2, c2, until: Date.now() + 4500 };
        E.marks.delete(flashBy); E.marks.set(flashBy, m);
        setTimeout(() => { if (E.marks.get(flashBy) === m) { E.marks.delete(flashBy); drawSel(); } }, 4600);
      }
    }
    E.cols = Math.max(E.cols, E.maxC + (PLAIN ? 2 : 8));
    buildCx();
    draw();
    placePins();
    showBar();
    status();
  }
  function tabs() {
    const v = E.info;
    $q('.se-tabs').innerHTML = v.sheets.map((x) => `<button class="se-tab${x.name === E.sheet ? ' on' : ''}" role="tab" aria-selected="${x.name === E.sheet}" data-tab="${esc(x.name)}">${esc(x.name)}</button>`).join('');
    $q('.se-add').hidden = E.ro;
  }
  async function op(o) {
    if (E.ro) return null;
    try {
      const r = await call('sheet-op', Object.assign({ file: E.file, sheet: E.sheet }, o));
      if (opt.onSaved) opt.onSaved(); // the page's bar says Saved
      return r;
    } catch (e) {
      // Said in a toast by call(). What was shown ahead of it goes back to what the sheet has.
      load(false).catch(() => {});
      return null;
    }
  }
  // Text being typed in a cell: Pylon is told, so closing, Back and quitting keep it.
  let typing = false;
  const unsaved = (on) => { if (typing === on) return; typing = on; call('unsaved', on).catch(() => {}); };
  const leave = async () => { if (E.edit) await commit(); };
  window.pylonEdit = leave; // closing the page waits for it (common.js)
  let toastT = 0;

  /* ---------- Selection ---------- */
  function select(r, c, extend) {
    r = Math.max(0, r); c = Math.max(0, c);
    if (extend) { E.sel = { r1: Math.min(E.anchor.r, r), r2: Math.max(E.anchor.r, r), c1: Math.min(E.anchor.c, c), c2: Math.max(E.anchor.c, c) }; E.act = { r: E.anchor.r, c: E.anchor.c }; E.cursor = { r, c }; } else { E.anchor = { r, c }; E.act = { r, c }; E.cursor = { r, c }; E.sel = { r1: r, r2: r, c1: c, c2: c }; }
    reveal(extend ? E.cursor : E.act);
    draw(); showBar(); status();
  }
  function reveal(p) {
    const b = box(p.r, p.c);
    const W = scroll.clientWidth, H = scroll.clientHeight;
    if (p.c >= E.freeze.c) { if (b.x < RW + fw()) scroll.scrollLeft -= RW + fw() - b.x; else if (b.x + b.w > W - 2) scroll.scrollLeft += b.x + b.w - W + 2; }
    if (p.r >= E.freeze.r) { if (b.y < SE_HH + fh()) scroll.scrollTop -= SE_HH + fh() - b.y; else if (b.y + b.h > H - 2) scroll.scrollTop += b.y + b.h - H + 2; }
  }
  function showBar() {
    nameIn.value = seRange(E.sel);
    if (E.edit && E.edit.fromBar) return;
    const cell = cellOf(E.act.r, E.act.c);
    let t = '';
    if (cell) t = cell.f ? '=' + cell.f : cell.in !== undefined ? cell.in : '';
    if (!cell || (!cell.f && cell.in === undefined && cell.sp !== undefined)) {
      const a = cell && cell.sp !== undefined ? E.cells.get(cell.sp) : null;
      barIn.placeholder = a && a.f ? `=${a.f}  (spilled from ${seAddr(Math.floor(cell.sp / SE_KEY), cell.sp % SE_KEY)})` : '';
    } else barIn.placeholder = '';
    barIn.value = t;
    barIn.readOnly = E.ro;
    $q('.se-fref').textContent = nameIn.value;
    $q('.se-fval').textContent = t || barIn.placeholder;
    // The toolbar shows the active cell's look.
    const s = (cell && cell.s) || {};
    for (const k of ['b', 'i', 'x', 'wrap']) root.querySelector(`[data-a="${k}"]`).classList.toggle('on', !!s[k]);
    for (const k of ['left', 'center', 'right']) root.querySelector(`[data-a="${k}"]`).classList.toggle('on', s.align === k);
    const nf = SE_NUMS.find((x) => x[0] === (s.z || ''));
    $q('.se-numl').textContent = nf ? nf[1] : 'Custom';
    $q('[data-a="color"] .se-bar').style.background = s.color || 'currentColor';
    $q('[data-a="fill"] .se-bar').style.background = s.fill || 'transparent';
  }
  function status() {
    const s = E.sel;
    if (s.r1 === s.r2 && s.c1 === s.c2) { $q('.se-stat').textContent = ''; return; }
    let sum = 0, n = 0, cnt = 0;
    for (const [k, x] of E.cells) {
      const r = Math.floor(k / SE_KEY), c = k % SE_KEY;
      if (r < s.r1 || r > s.r2 || c < s.c1 || c > s.c2 || x.t === '') continue;
      cnt++;
      if (x.n && typeof x.v === 'number') { sum += x.v; n++; }
    }
    const f = (v) => (Math.abs(v) >= 1e15 ? v.toExponential(4) : Number(v.toFixed(10)).toLocaleString(undefined, { maximumFractionDigits: 6 }));
    $q('.se-stat').textContent = n ? `Sum ${f(sum)} · Average ${f(sum / n)} · Count ${cnt}` : cnt ? `Count ${cnt}` : '';
  }

  /* ---------- Editing ---------- */
  function placeEditor() {
    if (!E.edit) {
      // Kept at the active cell, out of sight, so typing starts an edit there (and IME works).
      const b = box(E.act.r, E.act.c);
      ed.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
      ed.classList.remove('on');
      return;
    }
    const b = box(E.edit.r, E.edit.c);
    const W = scroll.clientWidth;
    ed.classList.add('on');
    // Wider as the text grows, up to the view's edge.
    const meas = measure(ed.value || ' ') + 18;
    const w = Math.min(Math.max(b.w + 1, meas), W - b.x - 4);
    const lines = Math.min(8, Math.max(1, (ed.value.match(/\n/g) || []).length + 1, Math.ceil(meas / Math.max(40, w))));
    ed.style.cssText = `left:${b.x - 1}px;top:${b.y - 1}px;width:${w}px;height:${Math.max(b.h + 1, lines * 18 + 6)}px`;
  }
  let mctx = null;
  function measure(t) {
    if (!mctx) { mctx = document.createElement('canvas').getContext('2d'); }
    mctx.font = getComputedStyle(ed).font;
    return Math.max(...String(t).split('\n').map((l) => mctx.measureText(l).width));
  }
  function startEdit(text, keep) {
    if (E.ro) return;
    const cell = cellOf(E.act.r, E.act.c);
    const was = cell ? (cell.f ? '=' + cell.f : cell.in !== undefined ? cell.in : '') : '';
    E.edit = { r: E.act.r, c: E.act.c, was };
    ed.value = keep ? was : text;
    placeEditor();
    ed.focus();
    const n = ed.value.length;
    ed.setSelectionRange(n, n);
    barIn.value = ed.value;
    draw();
  }
  async function commit(move) {
    if (!E.edit) return;
    let kept = null;
    const e = E.edit;
    let text = E.edit.fromBar ? barIn.value : ed.value;
    E.edit = null; E.ref = null; ac.hidden = true;
    ed.value = '';
    ed.classList.remove('on');
    // A formula missing its closing brackets gets them, as in Excel.
    if (/^=/.test(text)) { const open = (text.match(/\(/g) || []).length - (text.match(/\)/g) || []).length; if (open > 0 && open < 6) text += ')'.repeat(open); }
    if (text !== e.was) {
      // Shown at once; the worked-out value follows from the main process.
      const k = e.r * SE_KEY + e.c;
      const old = E.cells.get(k) || {};
      E.cells.set(k, Object.assign({}, old, { t: /^=/.test(text) ? '…' : text, k }));
      draw();
      const ms = E.sel.r1 !== E.sel.r2 || E.sel.c1 !== E.sel.c2;
      // ⌥Enter… no: ⌘Enter fills the whole selection with it.
      if (move === 'all' && ms) {
        const cells = [];
        for (let r = E.sel.r1; r <= E.sel.r2; r++) for (let c = E.sel.c1; c <= E.sel.c2; c++) cells.push([r, c, text]);
        kept = op({ op: 'set', cells });
      } else kept = op({ op: 'set', cells: [[e.r, e.c, text]] });
    }
    if (move === 'down') select(e.r + 1, e.c);
    else if (move === 'up') select(Math.max(0, e.r - 1), e.c);
    else if (move === 'right') select(e.r, e.c + 1);
    else if (move === 'left') select(e.r, Math.max(0, e.c - 1));
    else { draw(); showBar(); }
    focusGrid();
    if (kept) await kept;
    if (!E.edit) unsaved(false);
  }
  function cancel() {
    unsaved(false);
    E.edit = null; E.ref = null; ac.hidden = true;
    ed.value = ''; ed.classList.remove('on');
    showBar(); draw(); focusGrid();
  }
  const focusGrid = () => { if (document.activeElement !== ed) ed.focus({ preventScroll: true }); };
  // While typing a formula, after an operator or "(", a click (or drag) puts a cell's address in.
  const pointing = () => {
    if (!E.edit) return false;
    const el = E.edit.fromBar ? barIn : ed;
    const t = el.value.slice(0, el.selectionStart);
    return /^=/.test(el.value) && /[=(,+\-*/^&<>:;]\s*$|^=$/.test(t);
  };
  function putRef(g) {
    const el = E.edit.fromBar ? barIn : ed;
    const ref = seRange(g);
    if (!E.refAt) E.refAt = { start: el.selectionStart, len: 0 };
    const v = el.value;
    el.value = v.slice(0, E.refAt.start) + ref + v.slice(E.refAt.start + E.refAt.len);
    E.refAt.len = ref.length;
    const p = E.refAt.start + ref.length;
    el.setSelectionRange(p, p);
    if (el === ed) barIn.value = ed.value; else ed.value = barIn.value;
    E.ref = g;
    placeEditor(); draw();
  }
  // Function names as you type them.
  function suggest() {
    const el = E.edit && (E.edit.fromBar ? barIn : ed);
    if (!el || !/^=/.test(el.value)) { ac.hidden = true; return; }
    const m = /([A-Za-z][A-Za-z0-9.]*)$/.exec(el.value.slice(0, el.selectionStart));
    if (!m || m[1].length < 1 || /\d/.test(m[1][0])) { ac.hidden = true; return; }
    const w = m[1].toUpperCase();
    const list = SE_FUNCS.filter((f) => f.startsWith(w) && f !== w).slice(0, 7);
    if (!list.length) { ac.hidden = true; return; }
    E.acList = list; E.acAt = 0; E.acWord = m[1];
    ac.innerHTML = list.map((f, i) => `<div class="${i === 0 ? 'on' : ''}" data-fn="${f}">${f}</div>`).join('');
    const b = box(E.edit.r, E.edit.c);
    ac.style.left = (E.edit.fromBar ? RW : b.x) + 'px';
    ac.style.top = (E.edit.fromBar ? SE_HH : b.y + parseFloat(ed.style.height || SE_RH)) + 'px';
    ac.hidden = false;
  }
  function takeSuggestion(fn) {
    const el = E.edit.fromBar ? barIn : ed;
    const p = el.selectionStart;
    const before = el.value.slice(0, p - E.acWord.length), after = el.value.slice(p);
    el.value = before + fn + '(' + after;
    const q = before.length + fn.length + 1;
    el.setSelectionRange(q, q);
    if (el === ed) barIn.value = ed.value; else ed.value = barIn.value;
    ac.hidden = true;
    placeEditor();
  }

  /* ---------- Toolbar ---------- */
  async function fmt(d) {
    await op({ op: 'format', range: E.sel, d });
  }
  function toggle(k) { const cell = cellOf(E.act.r, E.act.c); const on = !(cell && cell.s && cell.s[k]); fmt({ [k]: on || null }); }
  function decimals(more) {
    const cell = cellOf(E.act.r, E.act.c);
    let z = (cell && cell.s && cell.s.z) || '';
    if (!z || z === 'General') { const t = cell ? String(cell.t) : ''; const d = (t.split('.')[1] || '').replace(/\D/g, '').length; z = d ? '0.' + '0'.repeat(d) : '0'; }
    const m = /0(\.0+)?/.exec(z);
    if (!m) return;
    const d = m[1] ? m[1].length - 1 : 0;
    const nd = Math.max(0, Math.min(10, d + (more ? 1 : -1)));
    fmt({ z: z.replace(/0(\.0+)?/, nd ? '0.' + '0'.repeat(nd) : '0') });
  }
  // A menu (ui.menu): items are [value, label, detail] or '-'; pick(value), then back to the grid.
  function menu(at, items, pick) {
    window.ui.menu(at, items.map((x) => (x === '-' ? 'sep' : { label: x[1], detail: x[2], danger: x[3], run: () => { pick(x[0]); focusGrid(); } })));
  }
  // Colors: swatches in a popover under the button.
  function swatches(anchor, pick) {
    const g = document.createElement('div');
    g.className = 'se-sw';
    g.innerHTML = SE_SWATCH.map((c) => `<button type="button" data-v="${c}" aria-label="${c || 'None'}" data-tip="${c || 'None'}" class="${c ? '' : 'none'}"${c ? ` style="background:${c}"` : ''}></button>`).join('');
    const p = window.ui.popover(anchor, g);
    g.onclick = (e) => { const t = e.target.closest('[data-v]'); if (!t) return; p.close(); pick(t.dataset.v); focusGrid(); };
  }
  // The block of filled cells around the active one (a table), for sorting.
  function region() {
    const s = E.sel;
    if (s.c1 !== s.c2) return Object.assign({}, s);
    const alone = s.r1 === s.r2;
    let r1 = E.act.r, r2 = E.act.r, c1 = E.act.c, c2 = E.act.c;
    const filled = (r, c) => { const x = cellOf(r, c); return !!(x && x.t !== ''); };
    // A whole column picked: its table, from the first cell filled.
    if (!alone && s.r1 === 0 && s.r2 >= E.rows - 1) { r1 = 0; while (r1 < 5000 && !filled(r1, c1)) r1++; r2 = r1; }
    let grew = true;
    while (grew) {
      grew = false;
      if (r1 > 0) for (let c = c1; c <= c2; c++) if (filled(r1 - 1, c)) { r1--; grew = true; break; }
      for (let c = c1; c <= c2; c++) if (filled(r2 + 1, c)) { r2++; grew = true; break; }
      if (c1 > 0) for (let r = r1; r <= r2; r++) if (filled(r, c1 - 1)) { c1--; grew = true; break; }
      for (let r = r1; r <= r2; r++) if (filled(r, c2 + 1)) { c2++; grew = true; break; }
    }
    // Part of a column picked: those rows, across the table, so a row stays together.
    if (!alone && s.r2 < E.rows - 1) return { r1: s.r1, r2: s.r2, c1, c2 };
    return { r1, r2, c1, c2 };
  }
  const looksHeader = (g) => {
    if (g.r1 < E.freeze.r) return true; // a row kept in view is one
    const top = [], next = [];
    for (let c = g.c1; c <= g.c2; c++) { top.push(cellOf(g.r1, c)); next.push(cellOf(g.r1 + 1, c)); }
    // A table of only text: its first row, when every column has a name there that isn't in it again.
    if (g.r1 === 0 && g.c2 > g.c1 && g.r2 > 1 && top.every((x) => x && !x.n && x.t !== '') && new Set(top.map((x) => x.t)).size === top.length) {
      let again = false;
      for (let r = 1; r <= Math.min(g.r2, 2000) && !again; r++) for (let c = g.c1; c <= g.c2; c++) { const x = cellOf(r, c); if (x && x.t === top[c - g.c1].t) { again = true; break; } }
      if (!again) return true;
    }
    return top.every((x) => !x || (!x.n && x.t !== '')) && next.some((x) => x && x.n) || (top.some((x) => x && x.s && x.s.b) && !next.some((x) => x && x.s && x.s.b));
  };
  async function sortBy(desc) {
    const g = region();
    const header = looksHeader(g) && g.r2 > g.r1;
    await op({ op: 'sort', range: g, keys: [{ c: E.act.c, desc }], header });
  }
  async function autosum() {
    const s = E.sel;
    // Under a column of numbers (or beside a row of them): a total.
    if (s.r1 === s.r2 && s.c1 === s.c2) {
      let r = E.act.r - 1;
      while (r >= 0 && cellOf(r, E.act.c) && cellOf(r, E.act.c).n) r--;
      if (r < E.act.r - 1) { startEdit(`=SUM(${seAddr(r + 1, E.act.c)}:${seAddr(E.act.r - 1, E.act.c)})`); return; }
      let c = E.act.c - 1;
      while (c >= 0 && cellOf(E.act.r, c) && cellOf(E.act.r, c).n) c--;
      if (c < E.act.c - 1) { startEdit(`=SUM(${seAddr(E.act.r, c + 1)}:${seAddr(E.act.r, E.act.c - 1)})`); return; }
      startEdit('=SUM()');
      ed.setSelectionRange(5, 5);
      return;
    }
    const cells = [];
    if (s.r2 > s.r1) for (let c = s.c1; c <= s.c2; c++) cells.push([s.r2 + 1, c, `=SUM(${seAddr(s.r1, c)}:${seAddr(s.r2, c)})`]);
    else for (let r = s.r1; r <= s.r2; r++) cells.push([r, s.c2 + 1, `=SUM(${seAddr(r, s.c1)}:${seAddr(r, s.c2)})`]);
    await op({ op: 'set', cells });
  }
  root.querySelector('.se-tool').addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'undo' || a === 'redo') { undo(a === 'redo'); return; }
    if (E.ro) return;
    if (['b', 'i', 'x', 'wrap'].includes(a)) toggle(a);
    else if (['left', 'center', 'right'].includes(a)) { const cell = cellOf(E.act.r, E.act.c); fmt({ align: cell && cell.s && cell.s.align === a ? null : a }); } else if (a === 'dec-' || a === 'dec+') decimals(a === 'dec+');
    else if (a === 'num') menu(b, SE_NUMS, (z) => fmt({ z: z || null }));
    else if (a === 'color' || a === 'fill') swatches(b, (c) => fmt({ [a]: c || null }));
    else if (a === 'az' || a === 'za') sortBy(a === 'za');
    else if (a === 'sum') autosum();
    else if (a === 'freeze') menu(b, [['0,0', 'Unfreeze'], ['1,0', 'Freeze top row'], ['2,0', 'Freeze 2 rows'], ['0,1', 'Freeze first column'], [`${E.act.r},${E.act.c}`, `Freeze up to ${seAddr(E.act.r, E.act.c)}`]], (v) => { const [r, c] = v.split(',').map(Number); op({ op: 'freeze', r, c }); });
  });
  async function undo(redo) {
    try { await call('sheet-undo', { file: E.file, redo }); if (opt.onSaved) opt.onSaved(); } catch (e) { toast(e.message); }
  }
  $q('.se-ro').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ro]');
    if (!b) return;
    { const r = await call('sheet-copy', { file: E.file }); if (r && r.file && opt.onCopy) opt.onCopy(r.file); }
  });

  /* ---------- Mouse ---------- */
  const pt = (e) => { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  view.addEventListener('mousedown', (e) => {
    if (e.target === ed && E.edit) return;
    if (e.target.closest('.se-ac')) return;
    const p = pt(e);
    if (e.button === 2) { // a right-click inside the selection keeps it
      const h = hit(p.x, p.y);
      const s = E.sel;
      if (!(h.r >= s.r1 && h.r <= s.r2 && h.c >= s.c1 && h.c <= s.c2) && !h.inCh && !h.inRh) select(h.r, h.c);
      return;
    }
    // A column's edge: resize it.
    const rz = e.target.closest('.rz');
    if (rz) { E.drag = { kind: 'size', c: Number(rz.dataset.c), x0: e.clientX, w0: wOf(Number(rz.dataset.c)) }; e.preventDefault(); return; }
    if (e.target.classList.contains('se-fh')) { E.drag = { kind: 'fill', from: Object.assign({}, E.sel) }; e.preventDefault(); return; }
    if (p.x < RW && p.y < SE_HH) { E.sel = { r1: 0, c1: 0, r2: E.rows - 1, c2: E.cols - 1 }; draw(); status(); e.preventDefault(); return; }
    const h = hit(p.x, p.y);
    if (E.edit && pointing() && !h.inCh && !h.inRh) {
      E.drag = { kind: 'ref', r: h.r, c: h.c };
      putRef({ r1: h.r, c1: h.c, r2: h.r, c2: h.c });
      e.preventDefault();
      return;
    }
    if (E.edit) commit();
    if (h.inCh) {
      if (e.shiftKey) { E.sel = { r1: 0, r2: E.rows - 1, c1: Math.min(E.anchor.c, h.c), c2: Math.max(E.anchor.c, h.c) }; } else { E.anchor = { r: 0, c: h.c }; E.act = { r: Math.max(0, Math.floor(scroll.scrollTop / SE_RH)), c: h.c }; E.act.r = 0; E.sel = { r1: 0, r2: E.rows - 1, c1: h.c, c2: h.c }; }
      E.drag = { kind: 'cols' }; draw(); showBar(); status(); e.preventDefault(); focusGrid(); return;
    }
    if (h.inRh) {
      if (e.shiftKey) { E.sel = { c1: 0, c2: E.cols - 1, r1: Math.min(E.anchor.r, h.r), r2: Math.max(E.anchor.r, h.r) }; } else { E.anchor = { r: h.r, c: 0 }; E.act = { r: h.r, c: 0 }; E.sel = { c1: 0, c2: E.cols - 1, r1: h.r, r2: h.r }; }
      E.drag = { kind: 'rows' }; draw(); showBar(); status(); e.preventDefault(); focusGrid(); return;
    }
    select(h.r, h.c, e.shiftKey);
    E.drag = { kind: 'cells' };
    e.preventDefault();
    focusGrid();
  });
  view.addEventListener('dblclick', (e) => {
    const p = pt(e);
    if (e.target.closest('.rz')) { autofit(Number(e.target.closest('.rz').dataset.c)); return; }
    if (p.x < RW || p.y < SE_HH || E.ro) return;
    const h = hit(p.x, p.y);
    select(h.r, h.c);
    startEdit('', true);
  });
  window.addEventListener('mousemove', (e) => {
    if (!E.drag) return;
    const p = pt(e);
    const h = hit(Math.max(RW + 1, p.x), Math.max(SE_HH + 1, p.y));
    if (E.drag.kind === 'size') { E.colW[E.drag.c] = Math.max(24, Math.round(E.drag.w0 + e.clientX - E.drag.x0)); buildCx(); draw(); return; }
    if (E.drag.kind === 'cells') { select(h.r, h.c, true); }
    if (E.drag.kind === 'cols') { E.sel = { r1: 0, r2: E.rows - 1, c1: Math.min(E.anchor.c, h.c), c2: Math.max(E.anchor.c, h.c) }; draw(); status(); }
    if (E.drag.kind === 'rows') { E.sel = { c1: 0, c2: E.cols - 1, r1: Math.min(E.anchor.r, h.r), r2: Math.max(E.anchor.r, h.r) }; draw(); status(); }
    if (E.drag.kind === 'ref') putRef({ r1: Math.min(E.drag.r, h.r), c1: Math.min(E.drag.c, h.c), r2: Math.max(E.drag.r, h.r), c2: Math.max(E.drag.c, h.c) });
    if (E.drag.kind === 'fill') {
      const f = E.drag.from;
      // Down or right (whichever the pointer went further), from the selection's edge.
      const dr = h.r - f.r2, dc = h.c - f.c2;
      E.drag.to = dr >= dc && dr > 0 ? { r1: f.r1, c1: f.c1, r2: h.r, c2: f.c2 } : dc > 0 ? { r1: f.r1, c1: f.c1, r2: f.r2, c2: h.c } : null;
      draw();
    }
    // Near an edge: scroll.
    const W = scroll.clientWidth, H = scroll.clientHeight;
    if (['cells', 'fill', 'ref'].includes(E.drag.kind)) {
      if (p.y > H - 10) scroll.scrollTop += 20; else if (p.y < SE_HH + 4 && scroll.scrollTop > 0) scroll.scrollTop -= 20;
      if (p.x > W - 10) scroll.scrollLeft += 30; else if (p.x < RW + 4 && scroll.scrollLeft > 0) scroll.scrollLeft -= 30;
    }
  });
  window.addEventListener('mouseup', () => {
    const d = E.drag;
    E.drag = null;
    if (!d) return;
    if (d.kind === 'size') op({ op: 'width', cols: E.sel.c1 <= d.c && d.c <= E.sel.c2 && E.sel.r1 === 0 && E.sel.r2 >= E.rows - 1 ? range(E.sel.c1, E.sel.c2) : [d.c], px: wOf(d.c) });
    if (d.kind === 'fill' && d.to) { E.sel = d.to; draw(); op({ op: 'fill', src: d.from, dst: d.to }); }
    if (d.kind === 'ref') { E.refAt = null; (E.edit && E.edit.fromBar ? barIn : ed).focus(); }
    draw();
  });
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  function autofit(c) {
    if (!mctx) mctx = document.createElement('canvas').getContext('2d');
    mctx.font = getComputedStyle(Q[22]).font;
    let w = 40;
    for (const [k, x] of E.cells) if (k % SE_KEY === c && x.t) w = Math.max(w, mctx.measureText(x.t).width * (x.s && x.s.b ? 1.07 : 1) + 16);
    op({ op: 'width', cols: [c], px: Math.min(600, Math.ceil(w)) });
  }
  // Right-click: a menu for rows, columns, sorting and clearing.
  view.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (E.ro) return;
    const s = E.sel;
    const nr = s.r2 - s.r1 + 1, nc = s.c2 - s.c1 + 1;
    const wholeRows = s.c1 === 0 && s.c2 >= E.cols - 1, wholeCols = s.r1 === 0 && s.r2 >= E.rows - 1;
    const items = [
      ['cut', 'Cut', '⌘X'], ['copy', 'Copy', '⌘C'], ['paste', 'Paste', '⌘V'], ['-'],
      ...(!wholeCols ? [['row-above', `Insert ${nr > 1 ? nr + ' rows' : 'a row'} above`], ['row-below', `Insert ${nr > 1 ? nr + ' rows' : 'a row'} below`], ['row-del', `Delete ${nr > 1 ? nr + ' rows' : 'row ' + (s.r1 + 1)}`, '', true]] : []),
      ...(!wholeRows ? [['col-left', `Insert ${nc > 1 ? nc + ' columns' : 'a column'} left`], ['col-right', `Insert ${nc > 1 ? nc + ' columns' : 'a column'} right`], ['col-del', `Delete ${nc > 1 ? nc + ' columns' : 'column ' + seCol(s.c1)}`, '', true]] : []),
      ['-'], ['az', 'Sort A → Z'], ['za', 'Sort Z → A'], ['-'], ['clear', 'Clear contents', '⌫'], ['clearf', 'Clear formatting'],
    ];
    menu({ x: e.clientX, y: e.clientY }, items.map((x) => (x[0] === '-' ? '-' : x)), (v) => {
      if (v === 'copy' || v === 'cut') { document.execCommand(v); return; }
      if (v === 'paste') { navigator.clipboard.readText().then((text) => pasteText(text)).catch(() => toast('Press ⌘V to paste.')); return; }
      if (v === 'row-above') op({ op: 'insert', axis: 'r', at: s.r1, n: nr });
      if (v === 'row-below') op({ op: 'insert', axis: 'r', at: s.r2 + 1, n: nr });
      if (v === 'row-del') op({ op: 'delete', axis: 'r', at: s.r1, n: nr });
      if (v === 'col-left') op({ op: 'insert', axis: 'c', at: s.c1, n: nc });
      if (v === 'col-right') op({ op: 'insert', axis: 'c', at: s.c2 + 1, n: nc });
      if (v === 'col-del') op({ op: 'delete', axis: 'c', at: s.c1, n: nc });
      if (v === 'az' || v === 'za') sortBy(v === 'za');
      if (v === 'clear') op({ op: 'clear', range: s, what: 'values' });
      if (v === 'clearf') op({ op: 'clear', range: s, what: 'formats' });
    });
  });
  scroll.addEventListener('scroll', () => { if (scroll.scrollTop + scroll.clientHeight > space.offsetHeight - 200) E.rows += 100; draw(); }, { passive: true });
  new ResizeObserver(() => draw()).observe(scroll);

  /* ---------- Keys ---------- */
  const move = (dr, dc, extend, jump) => {
    const from = extend ? E.cursor || E.act : E.act;
    let r = from.r, c = from.c;
    if (jump) {
      // ⌘ + arrow: to the edge of the filled block, or the next filled cell.
      const filled = (rr, cc) => { const x = cellOf(rr, cc); return !!(x && x.t !== ''); };
      const step = () => { r += dr; c += dc; };
      if (r + dr < 0 || c + dc < 0) { /* stay */ } else if (filled(r, c) && filled(r + dr, c + dc)) { while (r + dr >= 0 && c + dc >= 0 && filled(r + dr, c + dc)) step(); } else {
        step();
        const lim = dr ? Math.max(E.maxR + 1, r) : Math.max(E.maxC + 1, c);
        while (!filled(r, c) && (dr ? r < lim : c < lim) && r + dr >= 0 && c + dc >= 0) step();
        if (!filled(r, c) && (dr < 0 || dc < 0)) { r = Math.max(0, r); c = Math.max(0, c); }
      }
    } else { r += dr; c += dc; }
    r = Math.max(0, r); c = Math.max(0, c);
    select(r, c, extend);
  };
  ed.addEventListener('keydown', (e) => {
    const meta = e.metaKey || e.ctrlKey;
    if (E.edit) {
      if (!ac.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { E.acAt = (E.acAt + (e.key === 'ArrowDown' ? 1 : -1) + E.acList.length) % E.acList.length; [...ac.children].forEach((x, i) => x.classList.toggle('on', i === E.acAt)); e.preventDefault(); return; }
      if (!ac.hidden && (e.key === 'Tab' || (e.key === 'Enter' && !meta))) { takeSuggestion(E.acList[E.acAt]); e.preventDefault(); return; }
      if (e.key === 'Enter' && e.altKey) { const p = ed.selectionStart; ed.value = ed.value.slice(0, p) + '\n' + ed.value.slice(ed.selectionEnd); ed.setSelectionRange(p + 1, p + 1); placeEditor(); e.preventDefault(); return; }
      if (e.key === 'Enter') { commit(meta ? 'all' : e.shiftKey ? 'up' : 'down'); e.preventDefault(); return; }
      if (e.key === 'Tab') { commit(e.shiftKey ? 'left' : 'right'); e.preventDefault(); return; }
      if (e.key === 'Escape') { cancel(); e.preventDefault(); return; }
      // Arrow keys while typing a value (not after F2) end the edit and move, as in Excel.
      if (/^Arrow/.test(e.key) && !E.edit.keep && !/^=/.test(ed.value)) { commit({ ArrowDown: 'down', ArrowUp: 'up', ArrowRight: 'right', ArrowLeft: 'left' }[e.key]); e.preventDefault(); }
      return;
    }
    if (meta && e.key.toLowerCase() === 'z') { undo(e.shiftKey); e.preventDefault(); return; }
    if (meta && e.key.toLowerCase() === 'y') { undo(true); e.preventDefault(); return; }
    if (meta && e.key.toLowerCase() === 'a') { E.sel = { r1: 0, c1: 0, r2: Math.max(E.maxR, 0), c2: Math.max(E.maxC, 0) }; draw(); status(); e.preventDefault(); return; }
    if (meta && e.key.toLowerCase() === 'f') { findOpen(); e.preventDefault(); return; }
    if (meta && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { if (!E.ro) toggle(e.key.toLowerCase() === 'u' ? 'u' : e.key.toLowerCase()); e.preventDefault(); return; }
    if (meta && (e.key.toLowerCase() === 'd' || e.key.toLowerCase() === 'r')) {
      // Fill down / right from the selection's first row or column.
      const s = E.sel;
      if (e.key.toLowerCase() === 'd' && s.r2 > s.r1) op({ op: 'fill', src: { r1: s.r1, c1: s.c1, r2: s.r1, c2: s.c2 }, dst: s });
      if (e.key.toLowerCase() === 'r' && s.c2 > s.c1) op({ op: 'fill', src: { r1: s.r1, c1: s.c1, r2: s.r2, c2: s.c1 }, dst: s });
      e.preventDefault(); return;
    }
    const arrows = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };
    if (arrows[e.key]) { move(arrows[e.key][0], arrows[e.key][1], e.shiftKey, meta); e.preventDefault(); return; }
    if (e.key === 'Enter') { if (e.shiftKey) move(-1, 0); else if (E.ro) move(1, 0); else startEdit('', true); e.preventDefault(); return; }
    if (e.key === 'Tab') { move(0, e.shiftKey ? -1 : 1); e.preventDefault(); return; }
    if (e.key === 'F2') { startEdit('', true); E.edit && (E.edit.keep = true); e.preventDefault(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete') { op({ op: 'clear', range: E.sel, what: 'values' }); e.preventDefault(); return; }
    if (e.key === 'PageDown' || e.key === 'PageUp') { const n = Math.floor((scroll.clientHeight - SE_HH) / SE_RH) - 1; move(e.key === 'PageDown' ? n : -n, 0, e.shiftKey); scroll.scrollTop += (e.key === 'PageDown' ? 1 : -1) * n * SE_RH; e.preventDefault(); return; }
    if (e.key === 'Home') { select(meta ? 0 : E.act.r, 0, e.shiftKey); e.preventDefault(); return; }
    if (e.key === 'End' && meta) { select(E.maxR, E.maxC, e.shiftKey); e.preventDefault(); return; }
    if (e.key === 'Escape') { if (!$q('.se-find').hidden) findClose(); return; }
  });
  // A printable key (or IME text) while not editing: starts an edit with it.
  ed.addEventListener('input', () => {
    if (!E.edit) {
      if (E.ro) { ed.value = ''; return; }
      const v = ed.value;
      const cell = cellOf(E.act.r, E.act.c);
      E.edit = { r: E.act.r, c: E.act.c, was: cell ? (cell.f ? '=' + cell.f : cell.in !== undefined ? cell.in : '') : '' };
      ed.value = v;
      draw();
    }
    unsaved(true);
    barIn.value = ed.value;
    E.refAt = null; E.ref = null;
    placeEditor();
    suggest();
  });
  ac.addEventListener('mousedown', (e) => { const t = e.target.closest('[data-fn]'); if (t) { e.preventDefault(); takeSuggestion(t.dataset.fn); } });
  // The formula bar: the same edit, typed there.
  barIn.addEventListener('focus', () => {
    if (E.ro) return;
    if (!E.edit) { const cell = cellOf(E.act.r, E.act.c); E.edit = { r: E.act.r, c: E.act.c, was: cell ? (cell.f ? '=' + cell.f : cell.in !== undefined ? cell.in : '') : '', fromBar: true, keep: true }; } else E.edit.fromBar = true;
  });
  barIn.addEventListener('input', () => { if (E.edit) { unsaved(true); ed.value = barIn.value; E.refAt = null; suggest(); } });
  barIn.addEventListener('keydown', (e) => {
    if (!ac.hidden && (e.key === 'Tab' || e.key === 'Enter')) { takeSuggestion(E.acList[E.acAt]); e.preventDefault(); return; }
    if (e.key === 'Enter') { commit('down'); e.preventDefault(); }
    if (e.key === 'Escape') { cancel(); e.preventDefault(); }
    if (e.key === 'Tab') { commit('right'); e.preventDefault(); }
  });
  barIn.addEventListener('blur', () => { setTimeout(() => { if (E.edit && E.edit.fromBar && document.activeElement !== barIn && !E.drag) commit(); }, 120); });
  nameIn.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const m = /^\s*\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?\s*$/.exec(nameIn.value);
    if (m) { const r1 = Number(m[2]) - 1, c1 = seColIdx(m[1]); select(r1, c1); if (m[3]) { E.anchor = { r: r1, c: c1 }; select(Number(m[4]) - 1, seColIdx(m[3]), true); } }
    e.preventDefault();
    focusGrid();
  });

  /* ---------- Copy and paste ---------- */
  function selectionText(s) {
    const rows = [];
    for (let r = s.r1; r <= Math.min(s.r2, E.maxR); r++) { const row = []; for (let c = s.c1; c <= Math.min(s.c2, E.maxC); c++) { const x = cellOf(r, c); row.push(x ? String(x.t).replace(/\t/g, ' ').replace(/\n/g, ' ') : ''); } rows.push(row); }
    return rows;
  }
  ed.addEventListener('copy', (e) => { if (E.edit) return; copySel(e, false); });
  ed.addEventListener('cut', (e) => { if (E.edit) return; copySel(e, true); });
  function copySel(e, cut) {
    const s = E.sel;
    const rows = selectionText(s);
    const text = rows.map((r) => r.join('\t')).join('\n');
    const html = `<table>${rows.map((r) => `<tr>${r.map((t) => `<td>${esc(t)}</td>`).join('')}</tr>`).join('')}</table>`;
    e.clipboardData.setData('text/plain', text);
    e.clipboardData.setData('text/html', html);
    e.preventDefault();
    // Kept with formulas and looks, for a paste in a Pylon sheet.
    const cells = [];
    for (let r = s.r1; r <= Math.min(s.r2, E.maxR); r++) { const row = []; for (let c = s.c1; c <= Math.min(s.c2, E.maxC); c++) { const x = cellOf(r, c); row.push(x && (x.f || x.in !== undefined || x.s) ? { f: x.f, in: x.in, s: x.s } : null); } cells.push(row); }
    E.clip = { text, r: s.r1, c: s.c1, cells, cut: !!cut && { file: E.file, sheet: E.sheet } };
    window.__seClip = E.clip;
    if (cut) op({ op: 'clear', range: s, what: 'all' });
  }
  ed.addEventListener('paste', (e) => {
    if (E.edit) return;
    e.preventDefault();
    pasteText(e.clipboardData.getData('text/plain'));
  });
  async function pasteText(text) {
    if (E.ro) return;
    const clip = window.__seClip;
    const s = E.sel;
    if (clip && clip.text === text) { const cut = !!clip.cut && clip.cut.file === E.file && clip.cut.sheet === E.sheet; await op({ op: 'paste', r: s.r1, c: s.c1, clip: { r: clip.r, c: clip.c, cells: clip.cells, cut } }); clip.cut = null; return; }
    if (!text) return;
    const rows = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    // One value into a bigger selection: every cell gets it.
    if (rows.length === 1 && rows[0].length === 1 && (s.r2 > s.r1 || s.c2 > s.c1)) {
      const cells = [];
      for (let r = s.r1; r <= s.r2 && r <= s.r1 + 5000; r++) for (let c = s.c1; c <= s.c2; c++) cells.push([r, c, rows[0][0]]);
      await op({ op: 'set', cells });
      return;
    }
    await op({ op: 'rows', r: s.r1, c: s.c1, rows });
    E.anchor = { r: s.r1, c: s.c1 };
    E.sel = { r1: s.r1, c1: s.c1, r2: s.r1 + rows.length - 1, c2: s.c1 + Math.max(...rows.map((r) => r.length)) - 1 };
    draw();
  }

  /* ---------- Find ---------- */
  const findEl = $q('.se-find'), findIn = $q('.se-find-in');
  function findOpen() { findEl.hidden = false; findIn.focus(); findIn.select(); }
  function findClose() { findEl.hidden = true; E.findHits = []; draw(); focusGrid(); }
  function findRun() {
    const q = findIn.value.trim().toLowerCase();
    E.findHits = q ? [...E.cells.values()].filter((x) => String(x.t).toLowerCase().includes(q) || (x.f && x.f.toLowerCase().includes(q))).map((x) => x.k).sort((a, b) => a - b) : [];
    E.findAt = E.findHits.length ? 0 : -1;
    findGo(0);
  }
  function findGo(d) {
    if (!E.findHits.length) { $q('.se-find-n').textContent = findIn.value ? 'None' : ''; draw(); return; }
    E.findAt = (E.findAt + d + E.findHits.length) % E.findHits.length;
    const k = E.findHits[E.findAt];
    $q('.se-find-n').textContent = `${E.findAt + 1} of ${E.findHits.length}`;
    const r = Math.floor(k / SE_KEY), c = k % SE_KEY;
    E.anchor = { r, c }; E.act = { r, c }; E.sel = { r1: r, r2: r, c1: c, c2: c };
    reveal({ r, c }); draw(); showBar();
  }
  findIn.addEventListener('input', findRun);
  findIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { findGo(e.shiftKey ? -1 : 1); e.preventDefault(); } if (e.key === 'Escape') { findClose(); e.preventDefault(); } });
  findEl.addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; if (b.dataset.f === 'close') findClose(); else findGo(b.dataset.f === 'next' ? 1 : -1); });

  /* ---------- Tabs ---------- */
  $q('.se-foot').addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t && t.dataset.tab !== E.sheet) { if (E.edit) await commit(); E.sheet = t.dataset.tab; tabs(); E.sel = { r1: 0, c1: 0, r2: 0, c2: 0 }; E.act = { r: 0, c: 0 }; E.anchor = { r: 0, c: 0 }; scroll.scrollTop = 0; scroll.scrollLeft = 0; await load(); return; }
    if (e.target.closest('.se-add')) {
      let n = E.info.sheets.length + 1;
      while (E.info.sheets.some((x) => x.name.toLowerCase() === `sheet${n}`)) n++;
      const r = await op({ op: 'tab-add', name: `Sheet${n}` });
      if (r) { E.sheet = `Sheet${n}`; }
    }
  });
  $q('.se-foot').addEventListener('dblclick', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t || E.ro) return;
    const inp = document.createElement('input');
    inp.className = 'ui-field se-tabin'; inp.value = t.dataset.tab; inp.setAttribute('aria-label', 'Sheet name');
    t.replaceWith(inp); inp.focus(); inp.select();
    let over = false; // taking the box away blurs it: only the first Enter, Escape or click away counts
    const done = async (save) => {
      if (over) return;
      over = true;
      const to = inp.value.trim().slice(0, 31);
      if (save && to && to !== t.dataset.tab) { const r = await op({ op: 'tab-rename', sheet: t.dataset.tab, to }); if (r && E.sheet === t.dataset.tab) E.sheet = to; }
      tabs();
    };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
  });
  $q('.se-foot').addEventListener('contextmenu', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t || E.ro) return;
    e.preventDefault();
    window.ui.menu({ x: e.clientX, y: e.clientY }, [
      { label: 'Rename', run: () => t.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) },
      E.info.sheets.length > 1 && { label: 'Delete sheet', danger: true, run: async () => {
        if (!(await window.ui.confirm(`Delete “${t.dataset.tab}”?`, 'Everything on this sheet goes. Undo brings it back.', 'Delete', { danger: true }))) return;
        await op({ op: 'tab-delete', sheet: t.dataset.tab }); if (E.sheet === t.dataset.tab) E.sheet = '';
      } },
    ]);
  });

  /* ---------- Live ---------- */
  let liveT = 0;
  api.on('sheet', (ev) => {
    if (!ev || ev.file !== E.file) return;
    clearTimeout(liveT);
    liveT = setTimeout(async () => {
      if (ev.error) { toast('Couldn’t save: ' + ev.error); return; }
      const v = await call('sheet-open', { file: E.file });
      E.info = v;
      if (!v.sheets.some((x) => x.name === E.sheet)) E.sheet = v.sheets[0].name;
      tabs();
      const other = ev.by && ev.by !== 'You';
      await load(other ? ev.by : false);
      const w = $q('.se-who');
      if (other) { w.innerHTML = `<span class="ui-dot agent"></span>${esc(ev.by)} edited`; clearTimeout(toastT); toastT = setTimeout(() => { w.textContent = ''; }, 6000); }
      if (opt.onInfo) opt.onInfo(v);
    }, 40);
  });

  // Shared, or not any more: whether it can be changed here may have changed.
  api.on('share', async (x) => { if (!x || !x.list || x.app !== 'sheets' || !String(E.file).endsWith('/' + x.item)) return; const v = await call('sheet-open', { file: E.file }).catch(() => null); if (v && !!v.readOnly !== E.ro) open(); });
  open().then(() => focusGrid()).catch((e) => { // A file that isn't what its name says: in words, not the reader's own.
    const why = String(e.message || e).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '');
    root.innerHTML = `<div class="ui-empty"><h2>Can’t open this sheet</h2><p>${esc(/zip|central dir|unsupported|corrupt|password|encrypt|CFB|ECMA/i.test(why) ? (/password|encrypt/i.test(why) ? 'It has a password. Take it off in Excel or Numbers first.' : 'The file is damaged, or isn’t really a spreadsheet.') : why)}</p></div>`;
  });
  // Comment's parts: a cell has an element only while it shows something, so the one pointed at gets
  // a clear box of its own over it ([data-part="C5"], or "Sheet2!C5" on another sheet), kept in place
  // as the grid scrolls, for its outline and pin.
  function placePins() {
    for (const p of pins.values()) {
      if (p.sheet !== E.sheet) { p.el.hidden = true; continue; }
      const b = box(p.r, p.c);
      p.el.hidden = false;
      p.el.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
    }
  }
  function partAt(x, y) {
    const v = view.getBoundingClientRect();
    if (x < v.left || y < v.top || x > v.right || y > v.bottom) return null;
    const h = hit(x - v.left, y - v.top);
    if (h.inCh || h.inRh || h.out) return null;
    const first = E.info && E.info.sheets && E.info.sheets[0] && E.info.sheets[0].name;
    const id = (E.sheet && E.sheet !== first ? E.sheet + '!' : '') + seAddr(h.r, h.c);
    let p = pins.get(id);
    if (!p) {
      const el = document.createElement('div');
      el.className = 'se-pin';
      el.dataset.part = id;
      p = { el, sheet: E.sheet, r: h.r, c: h.c };
      pins.set(id, p);
      view.appendChild(el);
    }
    const cell = cellOf(h.r, h.c);
    p.el.dataset.label = `Cell ${id}${cell && cell.t !== undefined && cell.t !== '' ? ` “${String(cell.t).slice(0, 30)}”` : ''}`;
    placePins();
    return p.el;
  }
  scroll.addEventListener('scroll', placePins, { passive: true });
  // What's selected, for an agent that asks (pyl screen): the range, and what its cells show.
  function selected() {
    if (!E.info) return null;
    const s = { r1: E.sel.r1, c1: E.sel.c1, r2: Math.min(E.sel.r2, Math.max(E.maxR, E.sel.r1)), c2: Math.min(E.sel.c2, Math.max(E.maxC, E.sel.c1)) };
    const n = (s.r2 - s.r1 + 1) * (s.c2 - s.c1 + 1), rows = selectionText(s);
    let fx = 0;
    for (const [k, c] of E.cells) { const r = Math.floor(k / SE_KEY), i = k % SE_KEY; if (c.f && r >= s.r1 && r <= s.r2 && i >= s.c1 && i <= s.c2) fx++; }
    const at = seAddr(s.r1, s.c1) + (n > 1 ? ':' + seAddr(s.r2, s.c2) : '');
    return { table: true, what: `${n === 1 ? 'the cell' : 'cells'} ${at}${n > 1 ? ` (${(s.r2 - s.r1 + 1).toLocaleString('en-US')} row${s.r2 > s.r1 ? 's' : ''} by ${s.c2 - s.c1 + 1} column${s.c2 > s.c1 ? 's' : ''})` : ''}`,
      where: `sheet “${E.sheet}”${fx ? `, ${fx} of them formulas (these are their results)` : ''}`, text: rows.map((r) => r.join('\t')).join('\n') };
  }
  return { focus: focusGrid, leave, reload: () => open(), partAt, selected, get file() { return E.file; }, get sheet() { return E.sheet; } };
}
