'use strict';
// A dashboard: tiles agents made (pyl dashboards), kept fresh by Pylon while it's open.
// New tiles wait for Keep; a tile's ··· opens its settings (refresh, time range, how it works).
// Drag a tile's title to move it, its corner to size it.
const ITEM = params.get('d') || '';
let bar = { on: false, label: 'Comment', key: 'C' }; // the Comment button, as comment.js says
const COMMENT = $('comment').querySelector('svg').outerHTML;
const S = { d: null, open: '', asking: null, busy: new Set(), seen: null, vals: new Map() };
// Chart series take the data colors, in this order.
const PAL = ['blue', 'orange', 'green', 'purple', 'teal', 'yellow', 'pink', 'gray'].map((c) => `var(--c-${c})`);
const MORE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/></svg>';
const PLUS = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
const CHART = '<svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M3 13V8M6.33 13V4M9.67 13V6.5M13 13V3"/></svg>';
// A motion token's value, in ms or as an easing.
const tok = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const msOf = (name, d) => { const v = tok(name); return v.endsWith('ms') ? parseFloat(v) : v.endsWith('s') ? parseFloat(v) * 1000 : d; };
const EVERY = [[300, 'Every 5 min'], [900, 'Every 15 min'], [3600, 'Every hour'], [86400, 'Every day']];
const everyText = (s) => { const e = EVERY.find((x) => x[0] === s); return e ? e[1].toLowerCase() : s < 3600 ? `every ${Math.round(s / 60)} min` : s < 86400 ? `every ${Math.round(s / 3600)} h` : `every ${Math.round(s / 86400)} d`; };

// Numbers the way people read them.
const MONEY = new Set(['$', '€', '£', '¥']);
function fmt(v, unit, short) {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  const a = Math.abs(v);
  let n;
  if (short && a >= 1e9) n = (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
  else if (short && a >= 1e6) n = (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  else if (short && a >= 1e3) n = (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k';
  // Money keeps its cents; other big numbers drop their decimals.
  else n = v.toLocaleString(undefined, { maximumFractionDigits: MONEY.has(unit) || a < 100 ? 2 : 0, minimumFractionDigits: MONEY.has(unit) && !Number.isInteger(v) ? 2 : 0 });
  n = n.replace(/\.0([kMB])$/, '$1');
  if (!unit) return n;
  if (MONEY.has(unit)) return (v < 0 ? '-' : '') + unit + n.replace(/^-/, '');
  if (unit === '%') return n + '%';
  return short ? n : n + ' ' + unit;
}
function ticks(min, max, n) {
  if (min === max) { max = min + 1; min = Math.min(0, min); }
  const step0 = (max - min) / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || step0;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1e9) / 1e9);
  return out;
}

// Charts, drawn to the box they're in.
function chartSvg(t, w, h) {
  const d = t.data, unit = d.unit;
  const vals = d.series.flatMap((s) => s.values).filter((v) => v !== null);
  if (!vals.length) return '';
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (t.as === 'bar' || lo > 0 && lo < hi * 0.5) lo = Math.min(0, lo);
  const tk = ticks(lo, hi, 4);
  lo = tk[0]; hi = tk[tk.length - 1];
  const left = Math.max(...tk.map((v) => fmt(v, unit, true).length)) * 6.2 + 8, top = 6, bottom = 20, right = 4;
  const pw = Math.max(10, w - left - right), ph = Math.max(10, h - top - bottom);
  const y = (v) => top + ph - ((v - lo) / (hi - lo || 1)) * ph;
  const n = d.labels.length;
  let g = '<g class="grid">' + tk.map((v) => `<line x1="${left}" x2="${w - right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`).join('') + '</g>';
  g += tk.map((v) => `<text x="${left - 8}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${esc(fmt(v, unit, true))}</text>`).join('');
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 64))));
  let marks = '';
  if (t.as === 'line') {
    const x = (i) => left + (n === 1 ? pw / 2 : (i / (n - 1)) * pw);
    d.series.forEach((s, si) => {
      let p = '', on = false;
      s.values.forEach((v, i) => { if (v === null) { on = false; return; } p += `${on ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; on = true; });
      if (d.series.length === 1 && !s.values.includes(null)) marks += `<path d="${p}L${x(n - 1).toFixed(1)} ${y(lo).toFixed(1)}L${x(0).toFixed(1)} ${y(lo).toFixed(1)}Z" style="fill:${PAL[0]}" opacity="0.08"/>`;
      marks += `<path d="${p}" fill="none" style="stroke:${PAL[si % PAL.length]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (n <= 40) s.values.forEach((v, i) => { if (v !== null) marks += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${n <= 14 ? 2.6 : 1.6}" style="fill:${PAL[si % PAL.length]}"><title>${esc(d.labels[i])}${s.name ? ' · ' + esc(s.name) : ''}: ${esc(fmt(v, unit))}</title></circle>`; });
    });
    for (let i = 0; i < n; i += every) marks += `<text x="${x(i).toFixed(1)}" y="${h - 4}" text-anchor="${n === 1 ? 'middle' : i === 0 ? 'start' : 'middle'}">${esc(d.labels[i])}</text>`;
  } else {
    const k = d.series.length, slot = pw / n, gap = Math.min(slot * 0.28, 14), bw = Math.max(1, (slot - gap) / k);
    for (let i = 0; i < n; i++) {
      d.series.forEach((s, si) => {
        const v = s.values[i];
        if (v === null) return;
        const x0 = left + i * slot + gap / 2 + si * bw, y0 = y(Math.max(0, v)), y1 = y(Math.min(0, v));
        marks += `<rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${Math.max(1, bw - (k > 1 ? 1 : 0)).toFixed(1)}" height="${Math.max(1, y1 - y0).toFixed(1)}" rx="${bw > 6 ? 2 : 0}" style="fill:${PAL[si % PAL.length]}"><title>${esc(d.labels[i])}${s.name ? ' · ' + esc(s.name) : ''}: ${esc(fmt(v, unit))}</title></rect>`;
      });
      if (i % every === 0) marks += `<text x="${(left + i * slot + slot / 2).toFixed(1)}" y="${h - 4}" text-anchor="middle">${esc(d.labels[i])}</text>`;
    }
  }
  const first = d.series[0], label = `${t.title}: ${d.series.length} series over ${n} points` + (first ? `, ${first.name || 'value'} from ${fmt(first.values.find((v) => v !== null), unit)} to ${fmt(first.values.filter((v) => v !== null).slice(-1)[0], unit)}` : '');
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">${g}${marks}</svg>`;
}
function spark(vals, tone) {
  if (!vals || vals.length < 2) return '';
  const w = 120, h = 28, lo = Math.min(...vals), hi = Math.max(...vals);
  const p = vals.map((v, i) => `${i ? 'L' : 'M'}${((i / (vals.length - 1)) * w).toFixed(1)} ${(h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4)).toFixed(1)}`).join('');
  const c = tone === 'down' || tone === 'bad' ? 'var(--bad)' : tone === 'up' || tone === 'ok' ? 'var(--ok)' : PAL[0];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${p}" fill="none" style="stroke:${c}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
const isNum = (s) => /^[\s$€£¥+-]*[\d,.]+\s*[%kKMB]?\s*$/.test(s);
function body(t) {
  const d = t.data;
  if (!d) return t.error ? '' : `<div class="tnote gap">${t.busy ? 'Getting its data…' : 'No data yet.'}</div>`;
  if (t.as === 'number') {
    return `<div class="num" title="${esc(fmt(d.value, d.unit))}">${esc(fmt(d.value, d.unit))}</div>` +
      (d.delta ? `<div class="delta ${esc(d.tone)}">${d.tone === 'up' ? '▲ ' : d.tone === 'down' ? '▼ ' : ''}${esc(d.delta)}</div>` : '') +
      (d.note ? `<div class="tnote">${esc(d.note)}</div>` : '') + spark(d.spark, d.tone);
  }
  if (t.as === 'table') {
    const r = d.columns.map((_, i) => d.rows.length && d.rows.every((row) => !row[i] || isNum(row[i])));
    return `<div class="tbody"><table class="ui-table ttable"><thead><tr>${d.columns.map((c, i) => `<th${r[i] ? ' class="r"' : ''}>${esc(c)}</th>`).join('')}</tr></thead><tbody>` +
      (d.rows.length ? d.rows.map((row) => `<tr>${d.columns.map((_, i) => `<td${r[i] ? ' class="r"' : ''} title="${esc(row[i])}">${esc(row[i])}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${d.columns.length}" class="tnote">No rows.</td></tr>`) +
      '</tbody></table></div>';
  }
  const legend = d.series.length > 1 ? `<div class="legend">${d.series.map((s, i) => `<span><i style="background:${PAL[i % PAL.length]}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return legend + `<div class="chartbox" data-chart="${esc(t.id)}"></div>`;
}
const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
function srcLine(t) {
  let who = '';
  if (t.src && t.src.kind === 'sheet') who = `<span class="w">Sheets › ${esc(t.src.sheet)}${t.src.range ? ' ' + esc(t.src.range) : ''}</span>`;
  else if (t.conns && t.conns.length) who = t.conns.map((c) => chipOf(c)).join('') + `<span class="w">${t.conns.map((c) => esc(c.name)).join(', ')}</span>`;
  else who = '';
  // How often and when last: on pointing at it, and in the tile's settings. The bar says it for them all.
  const when = t.busy ? '<span class="w">updating…</span>' : t.paused ? '<span class="w">paused</span>' : '';
  const tip = t.state === 'kept' && !t.paused ? `${cap(everyText(t.every || 900))}${t.okAt ? ', updated ' + ago(t.okAt) : ''}` : t.paused && t.at ? `Updated ${ago(t.okAt || t.at)}` : '';
  return `<div class="src"${tip ? ` title="${esc(tip)}"` : ''}>${who}${who && when ? ' · ' : ''}${when}</div>`;
}
function tileHtml(t) {
  const w = Math.min(4, Math.max(1, t.w || (t.as === 'number' ? 1 : 2)));
  const chart = t.as === 'line' || t.as === 'bar';
  const making = t.state === 'making', failed = t.state === 'failed', fresh = t.state === 'new';
  const work = t.change && t.change.state === 'working', cfail = t.change && t.change.state === 'failed';
  const broken = !making && !failed && t.error;
  const cls = ['tile', 'w' + w, chart && !making && !failed ? 'chart' : '', S.open === t.id ? 'on' : fresh ? 'fresh' : '', making ? 'making' : '', broken && !fresh ? 'broken' : ''].filter(Boolean).join(' ');
  const rg = !making && !failed && t.src && t.src.kind !== 'sheet' && (t.range && t.range !== 'follow' && t.range !== S.d.range) ? `<span class="rg">· ${esc((S.d.ranges[t.range] || t.range).toLowerCase())}</span>` : '';
  const badge = making ? '<span class="ui-badge accent">Being made</span>' : failed ? '<span class="ui-badge bad">Not made</span>' : fresh ? `<span class="ui-badge accent">${t.changed ? 'Changed' : 'New'}</span>` : broken ? '<span class="ui-badge bad">Broken</span>' : t.paused ? '<span class="ui-badge">Paused</span>' : '';
  const more = '';
  const rows = t.h ? `;grid-row:span ${t.h}` : '';
  let h = `<section class="ui-card ${cls}${t.h ? ' sized' : ''}" style="grid-column:span ${w}${rows}" data-tile="${esc(t.id)}" aria-label="${esc(t.title)}"><div class="th"><span class="tt">${esc(t.title)}</span>${rg}${badge}${more}</div>`;
  if (making) {
    h += `<div class="tnote">You asked: “${esc(t.ask)}”</div>`;
    const steps = (t.work && t.work.steps) || [];
    h += `<div class="steps">${steps.length ? steps.map((s, i) => `<div><b>${i === steps.length - 1 ? '…' : '✓'}</b><span>${esc(s)}</span></div>`).join('') : `<div><b>…</b><span>${esc((t.work && t.work.name) || 'The agent')} is looking for the data</span></div>`}</div>`;
    h += `<div class="tbar"><span class="why"></span>${t.task ? `<button class="ui-button sm" data-act="task" data-task="${esc(t.task)}">Open conversation</button>` : ''}<button class="ui-button sm" data-act="stop" data-id="${esc(t.id)}">Stop</button></div>`;
    return h + '</section>';
  }
  if (failed) {
    h += `<div class="tnote">You asked: “${esc(t.ask)}”</div><div class="terr">${esc(t.note || 'The agent didn’t make it.')}</div>`;
    h += `<div class="tbar"><span class="why"></span>${t.task ? `<button class="ui-button sm" data-act="task" data-task="${esc(t.task)}">Open conversation</button>` : ''}<button class="ui-button sm" data-act="discard" data-id="${esc(t.id)}">Discard</button><button class="ui-button sm primary" data-act="again" data-id="${esc(t.id)}">Ask again</button></div>`;
    return h + '</section>';
  }
  h += body(t);
  if (t.error) h += `<div class="terr" title="${esc(t.error)}">${t.data ? 'Couldn’t update: ' : ''}${esc(t.error)}</div>`;
  h += srcLine(t);
  if (broken && !fresh) {
    h += `<div class="tbar"><span class="why"></span><button class="ui-button sm" data-act="fix" data-id="${esc(t.id)}">Fix</button></div>`;
  }
  // Being changed: a ring turns around the tile; its number shows the change in the task.
  if (work) h += `<svg class="ring" aria-hidden="true"><rect width="100%" height="100%" rx="8" pathLength="100"/><rect class="run" width="100%" height="100%" rx="8" pathLength="100"/></svg>` +
    (t.change.id ? `<button class="rn" data-act="askfocus" data-id="${esc(t.change.id)}" title="Change ${esc(t.change.n)}: show it in the conversation">${esc(t.change.n)}</button>` : '');
  if (!making && !failed) h += `<span class="grip" data-grip="${esc(t.id)}" title="Drag to resize · double-click for its usual size" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 10 10"><path d="M9 3L3 9M9 6.5L6.5 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></span>`;
  return h + '</section>';
}
function drawCharts() {
  for (const box of document.querySelectorAll('[data-chart]')) {
    const t = S.d.tiles.find((x) => x.id === box.dataset.chart);
    if (!t || !t.data) continue;
    const r = box.getBoundingClientRect();
    box.innerHTML = chartSvg(t, Math.max(120, Math.floor(r.width)), Math.max(140, Math.floor(r.height)));
  }
}

// The header, the grid, and the settings panel if one is open.
function freshText() {
  const kept = S.d.tiles.filter((t) => t.state === 'kept');
  if (!kept.length) return '';
  if (S.d.tiles.some((t) => t.busy) || S.busy.size) return 'Updating…';
  if (kept.every((t) => t.paused)) return 'Paused';
  const last = Math.max(0, ...kept.map((t) => t.okAt || 0));
  return last ? 'Updated ' + whenAt(last) : '';
}
// What's in …: here and in the panel's bar.
const moreItems = () => [
  ...(S.d.tiles.some((t) => t.state === 'kept') ? [{ id: 'refresh', label: 'Refresh now', run: refreshAll }] : []),
  { id: 'finder', label: 'Show in Finder', run: () => call('dash-reveal', { item: ITEM }) },
];
function fresh() {
  const n = S.d.tiles.length;
  $('meta').textContent = freshText();
  Frame.set({ title: S.d.title, meta: $('meta').textContent, actions: [
    ...(n ? [{ id: 'comment', icon: 'comment', label: bar.label, key: bar.key, on: bar.on }] : []),
    { id: 'more', icon: 'more', title: 'More', menu: moreItems().map((x) => ({ id: 'm:' + x.id, label: x.label })) },
  ] });
}
// Resizing a tile by its corner grip: the outline snaps to whole columns and to rows of ROW px.
const ROW = 132, GAP = 16; // as in dash.css (.dgrid4)
const usualW = (t) => (t.as === 'number' ? 1 : 2);
let rs = null;
document.addEventListener('mousedown', (e) => {
  const g = e.target.closest('[data-grip]');
  if (!g || e.button !== 0 || !S.d) return;
  e.preventDefault();
  e.stopPropagation();
  const tile = g.closest('.tile'), grid = $('grid'), cs = getComputedStyle(grid);
  const cols = cs.gridTemplateColumns.split(' ').length;
  const colW = (grid.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - GAP * (cols - 1)) / cols;
  const r = tile.getBoundingClientRect();
  const ghost = document.createElement('div');
  ghost.className = 'rghost';
  ghost.innerHTML = '<span></span>';
  document.body.appendChild(ghost);
  rs = { id: g.dataset.grip, cols, colW, x: r.left, y: r.top, ghost, w: Math.max(1, Math.round((r.width + GAP) / (colW + GAP))), h: Math.max(1, Math.round((r.height + GAP) / (ROW + GAP))) };
  document.body.classList.add('resizing');
  sizeGhost(e);
}, true);
function sizeGhost(e) {
  rs.w = Math.max(1, Math.min(rs.cols, Math.round((e.clientX - rs.x + GAP) / (rs.colW + GAP))));
  rs.h = Math.max(1, Math.min(4, Math.round((e.clientY - rs.y + GAP) / (ROW + GAP))));
  Object.assign(rs.ghost.style, { left: rs.x + 'px', top: rs.y + 'px', width: rs.w * rs.colW + (rs.w - 1) * GAP + 'px', height: rs.h * ROW + (rs.h - 1) * GAP + 'px' });
  rs.ghost.firstChild.textContent = `${rs.w === rs.cols ? 'Full width' : rs.w + ' wide'} · ${rs.h} tall`;
}
window.addEventListener('mousemove', (e) => { if (rs) sizeGhost(e); });
window.addEventListener('mouseup', () => {
  if (!rs) return;
  const { id, w, h, cols, ghost } = rs;
  rs = null;
  ghost.remove();
  document.body.classList.remove('resizing');
  const t = S.d && S.d.tiles.find((x) => x.id === id);
  if (!t) return;
  // All the columns there are is the full width, however many the window has room for.
  const nw = w === cols ? 4 : w;
  if (nw === (t.w || usualW(t)) && h === t.h) return;
  t.w = nw; t.h = h;
  render();
  call('dash-tile-set', { item: ITEM, id, w: nw, h }).catch((err) => toast(err.message));
});
document.addEventListener('dblclick', (e) => {
  const g = e.target.closest('[data-grip]');
  const t = g && S.d && S.d.tiles.find((x) => x.id === g.dataset.grip);
  if (!t) return;
  t.w = usualW(t); delete t.h;
  render();
  call('dash-tile-set', { item: ITEM, id: t.id, w: t.w, h: 0 }).catch((err) => toast(err.message));
});
// Moving a tile: drag it by its title bar. The others slide out of the way as it passes over them;
// letting go saves where it is. Pylon's updates wait until the drop.
let mv = null;
document.addEventListener('mousedown', (e) => {
  const th = e.target.closest('#grid .tile .th');
  if (!th || e.button !== 0 || e.target.closest('button, a, input') || !S.d) return;
  e.preventDefault(); // no text selection while dragging
  const tile = th.closest('.tile');
  mv = { tile, id: tile.dataset.tile, x: e.clientX, y: e.clientY, on: false };
});
window.addEventListener('mousemove', (e) => {
  if (!mv) return;
  if (!mv.on) {
    if (Math.abs(e.clientX - mv.x) + Math.abs(e.clientY - mv.y) < 6) return;
    mv.on = true;
    mv.tile.classList.add('moving');
    document.body.classList.add('dragging');
  }
  e.preventDefault();
  const over = document.elementFromPoint(e.clientX, e.clientY);
  const t = over && over.closest('#grid .tile');
  if (!t || t === mv.tile) return;
  const r = t.getBoundingClientRect();
  // Tiles read left to right: past the middle of the one it's over goes after it, else before.
  const ref = e.clientX > r.left + r.width / 2 ? t.nextSibling : t;
  if (ref === mv.tile || ref === mv.tile.nextSibling) return;
  slide(() => $('grid').insertBefore(mv.tile, ref));
});
window.addEventListener('mouseup', () => {
  if (!mv) return;
  const m = mv;
  mv = null;
  if (!m.on) return;
  m.tile.classList.remove('moving');
  document.body.classList.remove('dragging');
  const to = [...$('grid').querySelectorAll('.tile')].indexOf(m.tile);
  const t = S.d.tiles.find((x) => x.id === m.id);
  if (t && to >= 0 && to !== S.d.tiles.indexOf(t)) {
    S.d.tiles.splice(S.d.tiles.indexOf(t), 1);
    S.d.tiles.splice(to, 0, t);
    call('dash-tile-set', { item: ITEM, id: m.id, to }).catch((err) => toast(err.message));
  }
  if (m.later) render();
});
// Tiles glide to their new places (each starts where it was and eases into where it is now).
function slide(change) {
  const tiles = [...$('grid').querySelectorAll('.tile')];
  const before = new Map(tiles.map((el) => [el, el.getBoundingClientRect()]));
  change();
  for (const el of tiles) {
    const a = before.get(el), b = el.getBoundingClientRect();
    if (!a || (a.left === b.left && a.top === b.top)) continue;
    el.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }], { duration: msOf('--d-slow', 240), easing: tok('--ease-move') || 'ease' });
  }
}
// New or changed tiles: one bar over them, “Assistant made 3 tiles.”, with Discard and Keep for them all.
function review(d) {
  const fresh = d.tiles.filter((t) => t.state === 'new'), el = $('review');
  el.hidden = !fresh.length;
  if (!fresh.length) { el.innerHTML = ''; return; }
  const by = [...new Set(fresh.map((t) => t.by).filter(Boolean))], who = by.length === 1 ? by[0] : 'An agent';
  const made = fresh.every((t) => !t.changed), n = fresh.length, ready = fresh.every((t) => t.data);
  el.innerHTML = `<span class="rw"><b>${esc(who)} ${made ? 'made' : 'changed'} ${n === 1 ? 'a tile' : n + ' tiles'}.</b> ${made ? `${n === 1 ? 'It refreshes' : 'They refresh'} once you keep ${n === 1 ? 'it' : 'them'}.` : 'Keep the change, or go back.'}${ready ? '' : ` ${n === 1 ? 'It has' : `${fresh.filter((t) => !t.data).length} of them ${fresh.filter((t) => !t.data).length === 1 ? 'has' : 'have'}`} no data yet.`}</span>`
    + `<button class="ui-button quiet sm" data-act="discardall">${made ? 'Discard' : 'Undo'}</button><button class="ui-button sm primary" data-act="keepall"${ready ? '' : ' disabled'}>Keep</button>`;
}
function render() {
  if (mv && mv.on) { mv.later = true; return; }
  const d = S.d;
  if (!d) { $('grid').innerHTML = `<div class="ui-empty dempty">${CHART}<h2>This dashboard is gone</h2><p>It was deleted or renamed.</p></div>`; $('ask').hidden = $('pbMore').hidden = $('comment').hidden = true; $('meta').textContent = ''; return; }
  document.title = d.title;
  $('name').textContent = d.title;
  const n = d.tiles.length;
  $('comment').hidden = !n;
  $('pbMore').hidden = false;
  review(d);
  fresh();
  if (!n) {
    $('grid').innerHTML = `<div class="dempty">${emptyState(CHART, 'No tiles yet', 'Ask any agent for one in your own words, like “orders today”.')}</div>`;
  } else {
    // New tiles first, so they're seen; then as the agent and the user placed them.
    $('grid').innerHTML = d.tiles.map(tileHtml).join('');
    marks();
  }
  renderSet();
  drawCharts();
  fitRows();
}
// Tiles that weren't there before fade in; a number that changed flashes once. Nothing else moves
// when data updates.
function marks() {
  const first = !S.seen;
  if (first) S.seen = new Set();
  for (const t of S.d.tiles) {
    const el = document.querySelector(`[data-tile="${CSS.escape(t.id)}"]`);
    if (!el) continue;
    if (!first && !S.seen.has(t.id)) el.classList.add('arrive');
    S.seen.add(t.id);
    const num = el.querySelector('.num'), v = num ? num.textContent : null, was = S.vals.get(t.id);
    if (num && was !== undefined && was !== v) num.classList.add('ui-flash');
    S.vals.set(t.id, v);
  }
}
// The grid's rows are ROW px: a tile someone sized spans its rows; any other spans as many as its
// content needs. So a tall tile doesn't stretch the ones beside it: they fill in next to it.
function fitRows() {
  for (const el of document.querySelectorAll('#grid .tile:not(.sized)')) {
    el.style.gridRow = 'span 1';
    el.style.alignSelf = 'start';
    const need = Math.max(1, Math.ceil((el.offsetHeight + GAP) / (ROW + GAP) - 0.05));
    el.style.gridRow = `span ${need}`;
    el.style.alignSelf = '';
  }
  squeeze();
}
// A sized tile shorter than what it shows drops the least needed pieces first (the sparkline, then
// the note and legend, then the source line), rather than squash or overlap them.
const SQUEEZE = ['sq1', 'sq2', 'sq3'];
function squeeze() {
  for (const el of document.querySelectorAll('#grid .tile.sized')) {
    el.classList.remove(...SQUEEZE);
    for (const c of SQUEEZE) {
      if (el.scrollHeight <= el.clientHeight + 1) break;
      el.classList.add(c);
    }
    // A table shows whole rows only; the rest scroll.
    const tb = el.querySelector('.tbody');
    if (tb) {
      tb.style.maxHeight = '';
      const rows = [...tb.querySelectorAll('tr')];
      const fits = () => rows.filter((r) => r.offsetTop + r.offsetHeight <= tb.clientHeight + 1).pop();
      // Not even one row under the header: the source line makes room for it.
      if (rows.length > 1 && rows.indexOf(fits()) < 1) el.classList.add(...SQUEEZE);
      const fit = fits();
      if (fit && fit !== rows[rows.length - 1]) tb.style.maxHeight = fit.offsetTop + fit.offsetHeight + 'px';
    }
  }
}
let fitSoon = null;
window.addEventListener('resize', () => { clearTimeout(fitSoon); fitSoon = setTimeout(fitRows, 100); });
async function load() {
  try { S.d = await call('dash-get', ITEM); } catch (e) { S.d = null; }
  if (S.open && !(S.d && S.d.tiles.some((t) => t.id === S.open && t.state !== 'making' && t.state !== 'failed'))) S.open = '';
  render();
}

// Settings for one tile.
function renderSet() {
  let p = document.querySelector('.tset');
  const t = S.open && S.d && S.d.tiles.find((x) => x.id === S.open);
  if (!t) { if (p) p.remove(); return; }
  if (!p) { p = document.createElement('aside'); p.className = 'tset'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-labelledby', 'setT'); document.body.appendChild(p); }
  const script = t.src && t.src.kind === 'script', range = t.range || 'follow';
  const next = t.state === 'kept' && !t.paused && t.okAt ? Math.max(0, (t.every || 900) * 1000 - (Date.now() - (t.at || t.okAt))) : 0;
  const hint = t.state !== 'kept' ? 'It refreshes once you keep it.' : t.paused ? 'Paused: it keeps its last data.' :
    `${t.okAt ? `Updated ${ago(t.okAt)}` : 'Not updated yet'}${next ? `, next in ${Math.max(1, Math.round(next / 60000))} min` : ''}.`;
  const ranges = Object.entries(S.d.ranges);
  let how = '<dl>';
  if (script) how += `<dt>Reads</dt><dd>${t.conns && t.conns.length ? t.conns.map((c) => `${chipOf(c)} ${esc(c.name)}`).join('<br>') : 'Nothing outside the script'}</dd>`;
  else how += `<dt>Reads</dt><dd>Sheets › ${esc(t.src.sheet)}${t.src.tab ? ' › ' + esc(t.src.tab) : ''}${t.src.range ? ` <span class="mono">${esc(t.src.range)}</span>` : ''}</dd>`;
  if (t.about) how += `<dt>What</dt><dd>${esc(t.about)}</dd>`;
  how += `<dt>Shows as</dt><dd>${esc({ number: 'A number', line: 'A line chart', bar: 'A bar chart', table: 'A table' }[t.as] || t.as)}</dd>`;
  how += `<dt>Access</dt><dd>Read only: it can't change anything</dd>`;
  if (t.at) how += `<dt>Last run</dt><dd>${esc(ago(t.at))}${t.ms ? '' : ''}${t.error ? ' · failed' : ''}</dd>`;
  how += `<dt>Made by</dt><dd>${esc(t.by || 'An agent')}${t.at ? '' : ''}${t.task ? ` · <button class="link" data-act="task" data-task="${esc(t.task)}">Open conversation</button>` : ''}</dd>`;
  how += '</dl>';
  if (script && t.code) how += `<span class="ui-label">Its script (${esc((t.src.ext || '.js').slice(1))})</span><pre>${esc(t.code)}</pre>`;
  if (t.error) how += `<span class="ui-label">Last error</span><pre>${esc(t.error)}</pre>`;
  const openDetails = p.querySelector('details') ? p.querySelector('details').open : false;
  // The title being typed stays as typed, and where the caret was.
  const f = p.dataset.id === t.id && document.activeElement && document.activeElement.id === 'tTitle' ? { v: document.activeElement.value, a: document.activeElement.selectionStart, b: document.activeElement.selectionEnd } : null;
  const top = p.scrollTop;
  p.innerHTML = `<div class="hd"><h2 id="setT">Tile settings</h2><span class="ui-spacer"></span><button class="ui-button ui-icon-button sm" data-act="close" aria-label="Close"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button></div>
    <label class="ui-label" for="tTitle">Title</label><input id="tTitle" class="ui-field" value="${esc(t.title)}" maxlength="80" autocomplete="off">
    <label class="ui-label" for="tEvery">Refresh</label>
    <div class="every"><select id="tEvery" class="ui-field">${EVERY.map(([s, l]) => `<option value="${s}"${!t.paused && t.every === s ? ' selected' : ''}>${l}</option>`).join('')}${EVERY.some((e) => e[0] === t.every) ? '' : `<option value="${t.every}"${t.paused ? '' : ' selected'}>${esc(everyText(t.every || 900).replace(/^e/, 'E'))}</option>`}<option value="paused"${t.paused ? ' selected' : ''}>Paused</option></select>
    <button class="ui-button" data-act="now" data-id="${esc(t.id)}"${t.state === 'kept' || t.state === 'new' ? '' : ' disabled'}>Refresh now</button></div>
    <p class="hint">${esc(hint)}</p>
    ${script ? `<label class="ui-label" for="tRange">Time range</label><select id="tRange" class="ui-field">${ranges.map(([k, v]) => `<option value="${k}"${(range === 'follow' ? S.d.range : range) === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>` : ''}
    <details${openDetails ? ' open' : ''}><summary>How this tile works</summary>${how}</details>
    <div class="foot"><button class="ui-button sm danger" data-act="remove" data-id="${esc(t.id)}">Remove tile</button></div>`;
  p.scrollTop = p.dataset.id === t.id ? top : 0;
  p.dataset.id = t.id;
  if (f) { const i = $('tTitle'); i.value = f.v; i.focus(); i.setSelectionRange(f.a, f.b); }
}
function setTile(o) { return call('dash-tile-set', Object.assign({ item: ITEM, id: S.open }, o)).catch((e) => toast(e.message)); }
document.addEventListener('change', (e) => {
  const el = e.target;
  if (!el.closest('.tset')) return;
  if (el.id === 'tTitle') { const v = el.value.trim(); if (v) setTile({ title: v }); }
  else if (el.id === 'tEvery') setTile(el.value === 'paused' ? { paused: true } : { every: Number(el.value), paused: false });
  else if (el.id === 'tRange') setTile({ range: el.value });
});
let titleSoon = null;
document.addEventListener('input', (e) => {
  if (e.target.id !== 'tTitle') return;
  clearTimeout(titleSoon);
  const id = S.open, v = e.target.value.trim();
  titleSoon = setTimeout(() => { if (v) call('dash-tile-set', { item: ITEM, id, title: v }).catch((err) => toast(err.message)); }, 500);
});
// A click outside the tile settings closes them (not one on a tile's settings button, which
// opens or switches them itself, nor one in the ask box over them).
document.addEventListener('mousedown', (e) => {
  if (!S.open || e.button !== 0 || e.target.closest('.tset, [data-set], .askpop')) return;
  S.open = '';
  render();
}, true);
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'tTitle' && e.key === 'Enter') e.target.blur();
  if (e.key !== 'Escape') return;
  if (S.asking) closeAsk();
  else if (S.open) { const id = S.open; S.open = ''; render(); const b = document.querySelector(`[data-set="${CSS.escape(id)}"]`); if (b) b.focus(); }
});

// A new tile.
const IDEAS = ['Orders today', 'Revenue by day', 'Open issues by label', 'Disk space on my server'];
function openAsk(anchor) {
  closeAsk();
  const p = document.createElement('div');
  p.className = 'ui-popover askpop';
  p.setAttribute('role', 'dialog');
  p.setAttribute('aria-labelledby', 'askT');
  p.innerHTML = `<label id="askT" for="askText">New tile</label>
    <p>Say what you want to see. An agent finds the data in your connections or sheets and makes the tile.</p>
    <textarea id="askText" class="ui-field" rows="3" placeholder="Like: revenue by day, from Stripe"></textarea>
    <div class="chips">${IDEAS.map((x) => `<button type="button" class="ui-button sm" data-idea="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <div class="row"><span>It can only read.</span><button class="ui-button sm quiet" data-act="askcancel">Cancel</button><button class="ui-button sm primary" data-act="asksend">Make it</button></div>`;
  document.body.appendChild(p);
  S.asking = { el: p, anchor };
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: innerWidth / 2 - 200, right: innerWidth / 2 + 200, bottom: 80 };
  p.style.top = Math.min(innerHeight - p.offsetHeight - 12, r.bottom + 8) + 'px';
  p.style.left = Math.max(12, Math.min(innerWidth - p.offsetWidth - 12, r.right - p.offsetWidth)) + 'px';
  if (anchor && anchor.setAttribute) anchor.setAttribute('aria-expanded', 'true');
  const ta = $('askText');
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}
function closeAsk() {
  if (!S.asking) return;
  const a = S.asking.anchor;
  const el = S.asking.el;
  el.classList.add('leaving');
  setTimeout(() => el.remove(), msOf('--d-fast', 100));
  S.asking = null;
  if (a && a.setAttribute) { a.setAttribute('aria-expanded', 'false'); if (a.focus && document.contains(a)) a.focus(); }
}
async function sendAsk() {
  const text = $('askText').value.trim();
  if (!text) { $('askText').focus(); return; }
  closeAsk();
  askTile(text).catch((e) => toast(e.message));
}
// then: once it's sent. Nobody made this dashboard: the person chooses who gets it, in Comment's box.
async function askTile(text, then) {
  const r = await call('dash-ask', { item: ITEM, text });
  if (r && r.pick) {
    const top = document.querySelector('.dtop').getBoundingClientRect().bottom;
    return C.ask({ anchor: { kind: 'board' }, rect: { x: Math.max(8, innerWidth / 2 - 160), y: top + 8, w: 320, h: 0 } }, text, async (words) => {
      const x = await api.invoke('dash-ask', { item: ITEM, text: words });
      if (x && x.pick) throw new Error('Choose an agent first.');
      if (then) await then();
      load();
    });
  }
  if (then) await then();
  load();
}
document.addEventListener('keydown', (e) => { if (e.target.id === 'askText' && e.key === 'Enter' && (e.metaKey || !e.shiftKey)) { e.preventDefault(); sendAsk(); } });
document.addEventListener('mousedown', (e) => { if (S.asking && !S.asking.el.contains(e.target) && !(S.asking.anchor && S.asking.anchor.contains && S.asking.anchor.contains(e.target))) closeAsk(); });

async function refreshAll() {
  S.busy.add('all');
  render();
  try { await call('dash-refresh', { item: ITEM }); } catch (e) { toast(e.message); }
  S.busy.delete('all');
  load();
}
document.addEventListener('click', async (e) => {
  const idea = e.target.closest('[data-idea]');
  if (idea) { $('askText').value = idea.dataset.idea; $('askText').focus(); return; }
  const st = e.target.closest('[data-set]');
  if (st) { S.open = S.open === st.dataset.set ? '' : st.dataset.set; render(); if (S.open) { const f = $('tTitle'); if (f) f.focus(); } return; }
  if (e.target.closest('#comment')) { C.toggle(); return; }
  if (e.target.closest('#ask')) { openAsk($('ask')); return; }
  if (e.target.closest('#pbMore')) { window.ui.menu($('pbMore'), moreItems()); return; }
  const a = e.target.closest('[data-act]');
  if (!a) return;
  const id = a.dataset.id, t = id && S.d && S.d.tiles.find((x) => x.id === id);
  const go = (cmd, o) => call(cmd, Object.assign({ item: ITEM, id }, o || {})).catch((err) => toast(err.message)).then(load);
  switch (a.dataset.act) {
    case 'all': toList(); break;
    case 'ask': openAsk(a); break;
    case 'asksend': sendAsk(); break;
    case 'askcancel': closeAsk(); break;
    case 'close': S.open = ''; render(); break;
    case 'task': call('design-task', a.dataset.task); break;
    case 'keep': go('dash-keep'); break;
    case 'keepall': case 'discardall': {
      a.disabled = true;
      const cmd = a.dataset.act === 'keepall' ? 'dash-keep' : 'dash-discard';
      for (const x of (S.d ? S.d.tiles : []).filter((y) => y.state === 'new')) await call(cmd, { item: ITEM, id: x.id }).catch((err) => toast(err.message));
      load(); break;
    }
    case 'discard': if (!t || t.state !== 'making' || await window.ui.confirm('Discard this tile?', 'The agent stops making it.', 'Discard', { danger: true })) go('dash-discard'); break;
    case 'stop': go('dash-stop'); break;
    case 'askfocus': call('design-change-focus', { item: 'app:dash:' + ITEM, id: a.dataset.id }); break;
    case 'comment': if (t) C.begin(tileHit(tileEl(id)), ''); break;
    case 'again': if (t) { await askTile(t.ask, () => call('dash-discard', { item: ITEM, id }).catch(() => {})).catch((err) => toast(err.message)); } break;
    case 'fix': if (t) C.begin(tileHit(tileEl(id)), `It fails with: ${t.error.split('\n')[0].slice(0, 200)}\nFix it so it shows the data again.`); break;
    case 'now': S.busy.add(id); render(); await call('dash-refresh', { item: ITEM, id }).catch((err) => toast(err.message)); S.busy.delete(id); load(); break;
    case 'remove': if (t && await window.ui.confirm(`Remove “${t.title}”?`, 'It comes off this dashboard.', 'Remove', { danger: true })) { S.open = ''; go('dash-tile-remove'); } break;
  }
});
// Back: the list of dashboards, in this same tab (the app's tab shows one or the list).
function toList() { call('open-list', 'dashboards'); }
Frame.on((id) => {
  if (id === 'back') toList();
  else if (id === 'comment') C.toggle();
  else if (id.startsWith('m:') && S.d) { const x = moreItems().find((y) => y.id === id.slice(2)); if (x) x.run(); }
});

let soon = null;
const later = () => { clearTimeout(soon); soon = setTimeout(load, 150); };
// Comments (comment.js): the parts are tiles.
const tileEl = (id) => document.querySelector(`[data-tile="${CSS.escape(id)}"]`);
const boxOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
function tileHit(el) {
  const t = el && S.d && S.d.tiles.find((x) => x.id === el.dataset.tile);
  return t ? { anchor: Object.assign({ kind: 'el', path: `[data-tile="${t.id}"]` }, boxOf(el)), rect: boxOf(el), label: t.title } : null;
}
const C = pylonComments({
  mount: () => document.body,
  area: () => { const h = document.querySelector('.dtop').getBoundingClientRect(), top = Math.max(0, h.bottom); return { left: 0, top, width: document.documentElement.clientWidth, height: innerHeight - top }; },
  hit: (x, y) => { const el = C.under(x, y); return tileHit(el && el.closest('[data-tile]')); },
  rect: (it) => { let el = null; try { el = document.querySelector(it.anchor.path); } catch (e) { /* not there */ } return el ? boxOf(el) : null; },
  call: (op, args) => api.invoke('comments', Object.assign({ op }, args)),
  say: (e) => toast(String((e && e.message) || e)),
  bar: (b) => {
    if (JSON.stringify(b) === JSON.stringify(bar)) return;
    bar = b;
    $('comment').innerHTML = `${COMMENT}${esc(b.label)} <span class="ui-kbd">${esc(b.key)}</span>`;
    $('comment').setAttribute('aria-pressed', String(b.on));
    if (S.d) render();
  },
});
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'c' && e.key !== 'C') || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea, select, [contenteditable]') || !S.d || !S.d.tiles.length) return;
  e.preventDefault();
  C.toggle();
});
api.on('comments', (m) => { if (!m || m.key !== 'dash:' + ITEM) return; if ('point' in m) C.point(m.point); else C.get(); });
api.on('dashboards', (ev) => { if (!ev || !ev.item || ev.item === ITEM) later(); });
api.on('tasks', () => { if (S.d && S.d.tiles.some((t) => t.state === 'making' || (t.change && t.change.state === 'working'))) later(); });
// Charts redraw when their box changes size (the window, a tile's width, the settings panel).
let rz = null, lastW = 0;
new ResizeObserver(() => { const w = $('grid').clientWidth; if (w === lastW) return; lastW = w; clearTimeout(rz); rz = setTimeout(drawCharts, 60); }).observe($('grid'));
setInterval(() => { if (S.d && !document.hidden) { fresh(); for (const t of S.d.tiles) { const el = document.querySelector(`[data-tile="${CSS.escape(t.id)}"] .src`); if (el) el.outerHTML = srcLine(t); } } }, 30000);
load();

// The tile whose settings are open, for an agent that asks (pyl screen).
window.pylonSelected = () => { const t = S.d && S.open && S.d.tiles.find((x) => x.id === S.open); return t ? { what: `the tile “${t.title}” (its settings are open)` } : null; };
