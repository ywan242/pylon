'use strict';
// A dashboard: tiles agents made (pyl dashboards), kept fresh by Pylon while it's open.
// New tiles wait for Keep. What a tile shows, how often it's read again or that it goes: the user asks an agent.
// Drag a tile's title to move it, its corner to size it.
const ITEM = params.get('d') || '';
let bar = { on: false, label: 'Comment', key: 'C' }; // the Comment button, as comment.js says
const COMMENT = $('comment').querySelector('svg').outerHTML;
const S = { d: null, busy: new Set(), seen: null, vals: new Map() };
const CHART = '<svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M3 13V8M6.33 13V4M9.67 13V6.5M13 13V3"/></svg>';
// A motion token's value, in ms or as an easing.
const tok = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const EVERY = [[300, 'Every 5 min'], [900, 'Every 15 min'], [3600, 'Every hour'], [86400, 'Every day']];
const everyText = (s) => { const e = EVERY.find((x) => x[0] === s); return e ? e[1].toLowerCase() : s < 3600 ? `every ${Math.round(s / 60)} min` : s < 86400 ? `every ${Math.round(s / 3600)} h` : `every ${Math.round(s / 86400)} d`; };

const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
function srcLine(t) {
  let who = '';
  if (t.src && t.src.kind === 'sheet') who = `<span class="w">Sheets › ${esc(t.src.sheet)}${t.src.range ? ' ' + esc(t.src.range) : ''}</span>`;
  else if (t.conns && t.conns.length) who = t.conns.map((c) => chipOf(c)).join('') + `<span class="w">${t.conns.map((c) => esc(c.name)).join(', ')}</span>`;
  else who = '';
  // How often and when last: on pointing at it. The bar says it for them all.
  const when = t.busy ? '<span class="w">updating…</span>' : t.paused ? '<span class="w">paused</span>' : '';
  const tip = t.state === 'kept' && !t.paused ? `${cap(everyText(t.every || 900))}${t.okAt ? ', updated ' + ago(t.okAt) : ''}` : t.paused && t.at ? `Updated ${ago(t.okAt || t.at)}` : '';
  return `<div class="src"${tip ? ` title="${esc(tip)}"` : ''}>${who}${who && when ? ' · ' : ''}${when}</div>`;
}
function tileHtml(t) {
  const w = Math.min(4, Math.max(1, t.w || (t.as === 'number' ? 1 : 2)));
  const chart = t.as === 'line' || t.as === 'bar';
  const making = t.state === 'making', failed = t.state === 'failed', fresh = t.state === 'new';
  const work = t.change && t.change.state === 'working';
  const broken = !making && !failed && t.error;
  const cls = ['tile', 'w' + w, chart && !making && !failed ? 'chart' : '', fresh ? 'fresh' : '', making ? 'making' : '', broken && !fresh ? 'broken' : ''].filter(Boolean).join(' ');
  const rg = !making && !failed && t.src && t.src.kind !== 'sheet' && (t.range && t.range !== 'follow' && t.range !== S.d.range) ? `<span class="rg">· ${esc((S.d.ranges[t.range] || t.range).toLowerCase())}</span>` : '';
  const badge = making ? '<span class="ui-badge accent">Being made</span>' : failed ? '<span class="ui-badge bad">Not made</span>' : fresh ? `<span class="ui-badge accent">${t.changed ? 'Changed' : 'New'}</span>` : broken ? '<span class="ui-badge bad">Broken</span>' : t.paused ? '<span class="ui-badge">Paused</span>' : '';
  const rows = t.h ? `;grid-row:span ${t.h}` : '';
  let h = `<section class="ui-card ${cls}${t.h ? ' sized' : ''}" style="grid-column:span ${w}${rows}" data-tile="${esc(t.id)}" aria-label="${esc(t.title)}"><div class="th"><span class="tt">${esc(t.title)}</span>${rg}${badge}</div>`;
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
// The header, the grid, and the settings panel if one is open.
function freshText() {
  const kept = S.d.tiles.filter((t) => t.state === 'kept');
  if (!kept.length) return '';
  if (S.d.tiles.some((t) => t.busy) || S.busy.size) return 'Updating…';
  if (kept.every((t) => t.paused)) return 'Paused';
  const last = Math.max(0, ...kept.map((t) => t.okAt || 0));
  return last ? 'Updated ' + whenAt(last) : '';
}
const PIN = pinsOf(() => ({ kind: 'dashboard', item: ITEM }), () => { if (S.d) fresh(); });
// What's in …: here and in the panel's bar.
const moreItems = () => [
  ...(S.d.tiles.some((t) => t.state === 'kept') ? [{ id: 'refresh', label: 'Refresh now', run: refreshAll }] : []),
  ...PIN.items(),
  ...window.ui.finder({ id: 'finder', label: 'Show in Finder', run: () => call('dash-reveal', { item: ITEM }) }),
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
// Tiles go to their new places from where they are on screen: 720px a second, 160ms (--d-move) at most.
function slide(change) {
  const tiles = [...$('grid').querySelectorAll('.tile')];
  const before = new Map(tiles.map((el) => [el, el.getBoundingClientRect()]));
  for (const el of tiles) for (const a of el.getAnimations()) if (a.id === 'slide') a.cancel(); // (one midway goes on from there)
  change();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of tiles) {
    const a = before.get(el), b = el.getBoundingClientRect(), x = a.left - b.left, y = a.top - b.top;
    if (x || y) el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { id: 'slide', duration: Math.min(160, Math.hypot(x, y) / 0.72) });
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
  if (!d) { $('grid').innerHTML = `<div class="ui-empty dempty">${CHART}<h2>This dashboard is gone</h2><p>It was deleted or renamed.</p></div>`; $('pbMore').hidden = $('comment').hidden = true; $('meta').textContent = ''; return; }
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
  drawCharts(S.d.tiles);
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
  render();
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

async function refreshAll() {
  S.busy.add('all');
  render();
  try { await call('dash-refresh', { item: ITEM }); } catch (e) { toast(e.message); }
  S.busy.delete('all');
  load();
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('#comment')) { C.toggle(); return; }
  if (e.target.closest('#pbMore')) { window.ui.menu($('pbMore'), moreItems()); return; }
  const a = e.target.closest('[data-act]');
  if (!a) return;
  const id = a.dataset.id, t = id && S.d && S.d.tiles.find((x) => x.id === id);
  const go = (cmd, o) => call(cmd, Object.assign({ item: ITEM, id }, o || {})).catch((err) => toast(err.message)).then(load);
  switch (a.dataset.act) {
    case 'all': toList(); break;
    case 'task': call('design-task', a.dataset.task); break;
    case 'keepall': case 'discardall': {
      a.disabled = true;
      const cmd = a.dataset.act === 'keepall' ? 'dash-keep' : 'dash-discard';
      for (const x of (S.d ? S.d.tiles : []).filter((y) => y.state === 'new')) await call(cmd, { item: ITEM, id: x.id }).catch((err) => toast(err.message));
      load(); break;
    }
    case 'discard': if (!t || t.state !== 'making' || await window.ui.confirm('Discard this tile?', 'The agent stops making it.', 'Discard', { danger: true })) go('dash-discard'); break;
    case 'stop': go('dash-stop'); break;
    case 'askfocus': call('design-change-focus', { item: 'app:dash:' + ITEM, id: a.dataset.id }); break;
    case 'again': if (t) { await askTile(t.ask, () => call('dash-discard', { item: ITEM, id }).catch(() => {})).catch((err) => toast(err.message)); } break;
    case 'fix': if (t) C.begin(tileHit(tileEl(id)), `It fails with: ${t.error.split('\n')[0].slice(0, 200)}\nFix it so it shows the data again.`); break;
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
// Charts redraw when their box changes size (the window, a tile's width).
let rz = null, lastW = 0;
new ResizeObserver(() => { const w = $('grid').clientWidth; if (w === lastW) return; lastW = w; clearTimeout(rz); rz = setTimeout(() => drawCharts(S.d.tiles), 60); }).observe($('grid'));
every(30000, () => { if (S.d) { fresh(); for (const t of S.d.tiles) { const el = document.querySelector(`[data-tile="${CSS.escape(t.id)}"] .src`); if (el) el.outerHTML = srcLine(t); } } });
load();
