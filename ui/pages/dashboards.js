'use strict';
// Dashboards, the app's own page: every dashboard as a row, with its tiles' names.
// Agents make the tiles (pyl dashboards); a dashboard opens in a tab of its own.
const D = { list: [], dir: '', conn: null };
const CHART = '<svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M3 13V8M6.33 13V4M9.67 13V6.5M13 13V3"/></svg>';

// A dashboard: its name, its tiles' names, and what's new or broken, else when it last changed.
function row(d) {
  const tiles = d.peek.map((t) => t.title).join(', ') || 'No tiles kept yet';
  const st = d.broken ? `<span class="bad">${d.broken} broken</span>` : d.fresh ? `<span class="new">${d.fresh} new</span>` : d.making ? `${d.making} being made` : esc(ago(d.at));
  return `<div class="irow dcard" data-item="${esc(d.item)}" data-part="${esc(d.item)}" data-label="${esc(`Dashboard “${d.title}”`)}" tabindex="0" role="button">${CHART}<span class="nm"><b>${esc(d.title)}</b><small>${esc(tiles)}</small></span><span class="st">${st}</span></div>`;
}
function render() {
  const n = D.list.length;
  $('main').innerHTML = pageBar({ title: 'Dashboards', count: n || '', more: false })
    + `<div class="icol">${n ? `<div class="irows">${D.list.map(row).join('')}</div>` : '<p class="iempty">No dashboards yet. Ask any agent for one, like “my shop’s orders today”.</p>'}</div>`;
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
  if (CM && CM.mode) return;
  const c = e.target.closest('.dcard[data-item]');
  if (c) call('dash-open', c.dataset.item);
});
let soon = null;
const later = () => { clearTimeout(soon); soon = setTimeout(load, 200); };
api.on('dashboards', (ev) => { if (!ev || ev.what !== 'busy') later(); });
load();
// Comment: on a dashboard's row; it goes to Assistant (ownPage in main.js).
const CM = typeof pylonPageComments === 'function' ? pylonPageComments({ key: () => 'dashboards:' }) : null;
