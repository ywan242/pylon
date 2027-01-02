'use strict';
// Dashboards, the app's own page: every dashboard as a row, with its tiles' names.
// Agents make the tiles (pyl dashboards); a dashboard opens in a tab of its own.
const D = { list: [], dir: '', conn: null };
const CHART = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M3 13V8M6.33 13V4M9.67 13V6.5M13 13V3"/></svg>';

// A dashboard: its name, its tiles' names, and what's broken or new, else when it last changed.
function row(d) {
  const end = d.broken ? `<span class="bad">${d.broken} broken</span>` : d.fresh ? `<span class="new">${d.fresh} new</span>` : d.making ? `${d.making} being made` : esc(whenAt(d.at));
  return appRow({ cls: 'dcard', attrs: `data-item="${esc(d.item)}" data-part="${esc(d.item)}" data-label="${esc(`Dashboard “${d.title}”`)}"`, name: d.title, line: d.peek.map((t) => t.title).join(', ') || 'No tiles kept yet', end });
}
function render() {
  const n = D.list.length;
  putList(pageBar({ title: 'Dashboards', count: n || '', comment: !!n, more: !!n && !window.ui.server }),
    n ? `<div class="icol"><div class="irows">${D.list.map(row).join('')}</div></div>` : emptyState(CHART, 'No dashboards yet', 'Ask any agent for one, like “my shop’s orders today”.'));
  if (CM) CM.get();
}
async function load() {
  const r = await call('dashboards-list');
  Object.assign(D, { list: r.list || [], dir: r.dir || '', conn: r.conn });
  render();
}
document.addEventListener('keydown', (e) => {
  const c = e.target.closest && e.target.closest('.dcard[data-item]');
  if (c && e.target === c && e.key === 'Enter') call('dash-open', c.dataset.item);
});
document.addEventListener('click', (e) => {
  const m = e.target.closest('#pbMore');
  if (m) { window.ui.menu(m, [{ label: 'Show in Finder', run: () => call('dash-reveal', {}) }]); return; }
  if (CM && CM.mode && !e.target.closest('.pgbar, .fbar2')) return;
  const c = e.target.closest('.dcard[data-item]');
  if (c) call('dash-open', c.dataset.item);
});
let soon = null;
const later = () => { clearTimeout(soon); soon = setTimeout(load, 200); };
api.on('dashboards', (ev) => { if (!ev || ev.what !== 'busy') later(); });
load();
// Comment: on a dashboard's row; it goes to Assistant (ownPage in comments-main.js).
const CM = typeof pylonPageComments === 'function' ? pylonPageComments({ key: () => 'dashboards:' }) : null;
