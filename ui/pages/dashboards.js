'use strict';
// Dashboards, the app's own page: every dashboard as a card with a peek at its first numbers.
// Agents make the tiles (pyl dashboards); a dashboard opens in a tab of its own.
const D = { list: [], dir: '', conn: null, trig: null };
const MORE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/></svg>';
const PLUS = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
const CHART = '<svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M3 13V8M6.33 13V4M9.67 13V6.5M13 13V3"/></svg>';

function short(t) {
  const d = t.data;
  if (!d) return '—';
  if (t.as === 'number') {
    const v = d.value, a = Math.abs(v);
    const n = a >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : a >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : a >= 1e4 ? (v / 1e3).toFixed(1) + 'k' : v.toLocaleString(undefined, { maximumFractionDigits: 2 });
    return d.unit === '$' ? '$' + n : d.unit === '%' ? n + '%' : n + (d.unit ? ' ' + d.unit : '');
  }
  if (t.as === 'table') return `${d.rows.length} rows`;
  const s = d.series[0], last = s && s.values.filter((v) => v !== null).slice(-1)[0];
  return last === undefined ? '—' : (d.unit === '$' ? '$' : '') + Number(last).toLocaleString(undefined, { maximumFractionDigits: 1 });
}
function card(d) {
  const bits = [`${d.tiles} tile${d.tiles === 1 ? '' : 's'}`];
  if (d.fresh) bits.push(`<span class="new">${d.fresh} new</span>`);
  if (d.making) bits.push(`${d.making} being made`);
  if (d.broken) bits.push(`<span class="bad">${d.broken} broken</span>`);
  const peek = d.peek.length ? `<div class="peek">${d.peek.slice(0, 4).map((t) => `<div><span>${esc(t.title)}</span><b>${esc(short(t))}</b></div>`).join('')}</div>` : '<div class="none">No tiles kept yet</div>';
  return `<div class="ui-card open dcard" data-item="${esc(d.item)}" tabindex="0" role="button" aria-label="${esc(d.title)}">
    <button class="ui-button ui-icon-button sm more" data-more="${esc(d.item)}" aria-label="More" aria-haspopup="menu" aria-expanded="false">${MORE}</button>
    <div class="t">${esc(d.title)}</div>${peek}
    <div class="s">${bits.join(' · ')} · ${esc(ago(d.at))}</div></div>`;
}
function render() {
  const n = D.list.length;
  let h = `<header class="ui-page-head"><h1>Dashboards</h1>${n ? `<span class="ui-count">${n}</span>` : ''}<span class="ui-spacer"></span>
    <button class="ui-button ui-icon-button" data-act="menu" aria-label="More" aria-haspopup="menu" aria-expanded="false">${MORE}</button>
    ${n ? `<button class="ui-button primary" data-act="new">${PLUS}New dashboard</button>` : ''}</header><div class="dbody">`;
  if (!n) {
    h += `<div class="ui-empty dempty">${CHART}<h2>No dashboards yet</h2><p>Make one, then ask an agent for tiles.</p><button class="ui-button primary" data-act="new">${PLUS}New dashboard</button></div>`;
  } else h += `<div class="dgrid">${D.list.map(card).join('')}</div>`;
  h += triggersSection(D.trig) + '</div>';
  $('main').innerHTML = h;
}
// A new dashboard: its name, in a small dialog.
async function newDash() {
  const f = document.createElement('input');
  Object.assign(f, { id: 'newname', className: 'ui-field', placeholder: 'Name, like Shop overview', maxLength: 80, autocomplete: 'off' });
  f.setAttribute('aria-label', 'Dashboard name');
  let title = '';
  const r = await window.ui.dialog({ title: 'New dashboard', body: f, actions: [{ label: 'Cancel' }, { label: 'Create', primary: true, run: () => { title = f.value.trim(); if (!title) { f.focus(); return false; } } }] });
  if (r !== 'Create' || !title) return;
  await call('dash-new', { title });
  load();
}
async function load() {
  const r = await call('dashboards-list');
  Object.assign(D, { list: r.list || [], dir: r.dir || '', conn: r.conn });
  D.trig = r.conn ? await call('triggers-list', r.conn.id).catch(() => null) : null;
  render();
}
document.addEventListener('keydown', (e) => {
  const c = e.target.closest && e.target.closest('.dcard[data-item]');
  if (c && e.target === c && e.key === 'Enter') call('dash-open', c.dataset.item);
});
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-act]');
  if (a) {
    if (a.dataset.act === 'menu') popMenu(a, [{ id: 'folder', label: 'Show in Finder' }], () => call('dashboards-folder'));
    else if (a.dataset.act === 'new') newDash();
    return;
  }
  const m = e.target.closest('[data-more]');
  if (m) {
    const item = m.dataset.more, d = D.list.find((x) => x.item === item);
    popMenu(m, [{ id: 'open', label: 'Open' }, { sep: true }, { id: 'delete', label: 'Delete…', danger: true }], async (id) => {
      if (id === 'open') call('dash-open', item);
      else if (id === 'delete' && await window.ui.confirm(`Delete “${d ? d.title : item}”?`, 'It goes to the Trash.', 'Delete', { danger: true })) call('dash-delete', item);
    });
    return;
  }
  const c = e.target.closest('.dcard[data-item]');
  if (c) call('dash-open', c.dataset.item);
});
let soon = null;
const later = () => { clearTimeout(soon); soon = setTimeout(load, 200); };
api.on('dashboards', (ev) => { if (!ev || ev.what !== 'busy') later(); });
api.on('triggers', later);
load();
