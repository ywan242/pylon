'use strict';
// Dashboards, the app's own page: every dashboard as a card with a peek at its first numbers.
// Agents make the tiles (pyl dashboards); a dashboard opens in a tab of its own.
const D = { list: [], dir: '', conn: null, trig: null, adding: false };
const MORE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';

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
  const peek = d.peek.length ? `<div class="peek">${d.peek.slice(0, 4).map((t) => `<div><span>${esc(t.title)}</span><b>${esc(short(t))}</b></div>`).join('')}</div>` : '<div class="faint">No tiles kept yet</div>';
  return `<div class="dcard" data-item="${esc(d.item)}" tabindex="0" role="button" aria-label="${esc(d.title)}">
    <button class="more" data-more="${esc(d.item)}" aria-label="More" aria-haspopup="menu" aria-expanded="false">${MORE}</button>
    <div class="t">${esc(d.title)}</div>${peek}
    <div class="s">${bits.join(' · ')} · ${esc(ago(d.at))}</div></div>`;
}
function render() {
  const c = D.conn;
  let h = `<header class="nhead">${c ? chipOf(c, 32) : ''}<div class="who"><div class="nm"><h1>Dashboards</h1><span class="kind">app</span><span class="stt"><span class="dot ok"></span>On this Mac</span></div>
    <div class="sub"><button class="link mono" data-act="folder" title="Show in Finder">${esc(D.dir.replace(/^\/Users\/[^/]+/, '~'))}</button></div></div>
    ${D.adding ? `<form class="newform" id="newform"><input id="newname" placeholder="Name, like Shop overview" aria-label="Dashboard name" maxlength="80" autocomplete="off"><button class="btn small primary" type="submit">Add</button><button class="btn small" type="button" data-act="cancel">Cancel</button></form>`
      : '<button class="btn small" data-act="new">New dashboard</button>'}</header>`;
  if (!D.list.length) {
    h += `<div class="dempty"><b>No dashboards yet.</b><span>Make one, then ask for tiles in your own words: “orders today”, “revenue this month”, “disk space on my server”. An agent finds the data in your connections and builds each tile; Pylon keeps them up to date.</span><button class="btn small primary" data-act="new">New dashboard</button></div>`;
  } else h += `<div class="dgrid">${D.list.map(card).join('')}</div>`;
  h += triggersSection(D.trig);
  $('main').innerHTML = h;
  if (D.adding) $('newname').focus();
}
async function load() {
  const r = await call('dashboards-list');
  Object.assign(D, { list: r.list || [], dir: r.dir || '', conn: r.conn });
  D.trig = r.conn ? await call('triggers-list', r.conn.id).catch(() => null) : null;
  if (!document.activeElement || document.activeElement.id !== 'newname') render();
}
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'newform') return;
  e.preventDefault();
  const title = $('newname').value.trim();
  if (!title) return;
  D.adding = false;
  await call('dash-new', { title });
  load();
});
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'newname' && e.key === 'Escape') { D.adding = false; render(); return; }
  const c = e.target.closest && e.target.closest('.dcard[data-item]');
  if (c && e.target === c && e.key === 'Enter') call('dash-open', c.dataset.item);
});
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-act]');
  if (a) {
    if (a.dataset.act === 'folder') call('dashboards-folder');
    else if (a.dataset.act === 'new') { D.adding = true; render(); }
    else if (a.dataset.act === 'cancel') { D.adding = false; render(); }
    return;
  }
  const m = e.target.closest('[data-more]');
  if (m) {
    const item = m.dataset.more, d = D.list.find((x) => x.item === item);
    popMenu(m, [{ id: 'open', label: 'Open' }, { sep: true }, { id: 'delete', label: 'Delete dashboard…' }], (id) => {
      if (id === 'open') call('dash-open', item);
      else if (id === 'delete' && confirm(`Move “${d ? d.title : item}” to the Trash?`)) call('dash-delete', item);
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
