'use strict';
// App Builder, the app's own page: every app you've started, saved or built here, with its
// version, where it stands and the latest words in its conversation. Each opens in a window of its
// own (its conversation, design, draft and files); New app starts one.
const L = { list: [], conn: null };
const COLORS = ['#3F7D3A', '#7A5AF8', '#B7791F', '#2563EB', '#C11574', '#0E7490', '#8E44AD', '#B42318'];
const colorOf = (s) => { let h = 0; for (const ch of String(s || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const MORE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';
const STATUS_WORDS = { building: 'Building', needs: 'Needs you', live: 'Live', changed: 'Live, draft changed', draft: 'Draft', stopped: 'Stopped' };
function status(b) {
  const w = STATUS_WORDS[b.status] || b.status;
  const sh = b.shared && b.shared.role === 'owner' ? `<span class="sub">Shared${b.shared.people ? ' · ' + b.shared.people : ''}</span>` : '';
  return `<span class="stc"><span class="st ${esc(b.status)}">${b.status === 'building' ? '<span class="spin"></span>' : '<i></i>'}${esc(w)}</span>${sh}</span>`;
}
function version(b) {
  const sub = b.status === 'changed' ? 'Draft has changes' : !b.live ? (b.cmd ? 'Not published' : 'Not built yet') : '';
  return `<div class="ver"><b>${b.live ? 'v' + b.live : '—'}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
}
function row(b) {
  const l = b.latest;
  return `<tr data-open="${esc(b.id)}" tabindex="0" aria-label="Open ${esc(b.name)}">
    <td><span class="app"><span class="letter" style="background:${colorOf(b.cmd || b.id)}">${esc((b.name || '?').trim()[0].toUpperCase())}</span>${esc(b.name)}${b.cmd ? `<span class="cmd">${esc(b.cmd)}</span>` : ''}</span></td>
    <td>${version(b)}</td>
    <td>${status(b)}</td>
    <td>${l ? `<div class="latest"><span class="tx">${esc(l.asks ? 'Asks: ' + l.text : l.text)}</span>${l.by ? `<span class="who">${esc(l.by)}</span>` : ''}</div>` : '<span class="faint">—</span>'}</td>
    <td class="when">${esc(ago(b.updated))}</td>
    <td class="acts">${b.live ? `<button class="btn small quiet" data-share="${esc(b.id)}" aria-haspopup="dialog">Share</button>` : ''}<button class="more" data-more="${esc(b.id)}" aria-label="More for ${esc(b.name)}" aria-haspopup="menu">${MORE}</button></td>
  </tr>`;
}
function render() {
  const c = L.conn;
  const needs = L.list.filter((b) => b.status === 'needs').length;
  let h = `<header class="nhead">${c ? chipOf(c, 32) : ''}<div class="who"><div class="nm"><h1>App Builder</h1></div>
    <div class="sub">Apps for Pylon, built with an agent. Each opens in its own window.</div></div>
    <button class="btn small primary" data-act="new">New app</button></header>`;
  if (!L.list.length) {
    h += `<div class="bempty"><b>No apps yet.</b><span>Describe an app, like “a standup board for my team”. An agent asks a few questions, designs it and builds it. You try it and publish when it’s right.</span><button class="btn small primary" data-act="new">New app</button></div>`;
  } else {
    h += `<div class="bbar"><span class="grow">${L.list.length} app${L.list.length === 1 ? '' : 's'}${needs ? ` · ${needs} need${needs === 1 ? 's' : ''} you` : ''}</span></div>
    <div class="btable"><table><thead><tr><th>App</th><th>Version</th><th>Status</th><th>Latest</th><th>Updated</th><th></th></tr></thead><tbody>${L.list.map(row).join('')}</tbody></table></div>`;
  }
  $('main').innerHTML = h;
}
async function load() {
  const r = await call('builds-list');
  L.list = r.list || [];
  L.conn = r.conn;
  render();
}
let timer = null;
const later = () => { clearTimeout(timer); timer = setTimeout(load, 200); };
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-act]');
  if (a && a.dataset.act === 'new') { call('build-new'); return; }
  const sh = e.target.closest('[data-share]');
  if (sh) { const b = L.list.find((x) => x.id === sh.dataset.share); if (b) sharePop(sh, 'apps', b.cmd, b.name); return; }
  const m = e.target.closest('[data-more]');
  if (m) {
    const b = L.list.find((x) => x.id === m.dataset.more);
    const items = [{ id: 'open', label: 'Open' }];
    if (b && b.live) items.push({ id: 'live', label: 'Open the live app' });
    items.push({ sep: true }, { id: 'remove', label: b && b.live ? 'Stop building (keeps the live app)…' : 'Delete draft…' });
    popMenu(m, items, (id) => {
      if (id === 'open') call('build-open', { id: b.id });
      else if (id === 'live') call('build-live', { id: b.id });
      else if (id === 'remove' && confirm(b.live ? `Stop building “${b.name}”? Its draft goes to the Trash; the live app (v${b.live}) stays.` : `Move the draft of “${b.name}” to the Trash?`)) call('build-remove', { id: b.id });
    });
    return;
  }
  const r = e.target.closest('[data-open]');
  if (r) call('build-open', { id: r.dataset.open });
});
document.addEventListener('keydown', (e) => { const r = e.target.closest && e.target.closest('[data-open]'); if (r && e.key === 'Enter') call('build-open', { id: r.dataset.open }); });
api.on('builds', later);
api.on('tasks', later);
api.on('share', later);
setInterval(load, 15000);
load();
