'use strict';
(() => { // its own scope: the Apps page loads this beside home.js
// App Builder, the app's own page: every app you've started, saved or built here, with its
// version, where it stands and the latest words in its conversation. Each opens in a window of its
// own (its conversation, design, draft and files); New app starts one.
const L = { list: [] };
// A letter tile for an app people made, in one of the data colors (an app's icon tile).
const COLORS = ['--c-green', '--c-purple', '--c-yellow', '--c-blue', '--c-pink', '--c-teal', '--c-indigo', '--c-red'];
const colorOf = (s) => { let h = 0; for (const ch of String(s || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return `var(${COLORS[h % COLORS.length]})`; };
const MORE = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/></svg>';
const PLUS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
const CUBE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M8 2 13.5 5v6L8 14 2.5 11V5zM2.5 5 8 8l5.5-3M8 8v6"/></svg>';
const STATUS_WORDS = { building: 'Building', needs: 'Needs you', live: 'Live', changed: 'Live, draft changed', draft: 'Draft', stopped: 'Stopped' };
const STATUS_MARK = { building: '<span class="ui-caret" aria-hidden="true"></span>', needs: '<span class="ui-dot agent"></span>', live: '<span class="ui-dot ok"></span>', changed: '<span class="ui-dot ok"></span>', stopped: '<span class="ui-dot off"></span>' };
function status(b) {
  const w = STATUS_WORDS[b.status] || b.status;
  const sh = b.shared && b.shared.role === 'owner' ? `<span class="ui-badge">Shared${b.shared.people ? ' · ' + esc(b.shared.people) : ''}</span>` : '';
  const st = b.status === 'draft' ? '<span class="ui-badge">Draft</span>' : `<span class="st ${esc(b.status)}">${STATUS_MARK[b.status] || '<span class="ui-dot"></span>'}${esc(w)}</span>`;
  return `<span class="stc">${st}${sh}</span>`;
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
    <td class="acts">${b.live ? `<button class="ui-button quiet sm" data-share="${esc(b.id)}" aria-haspopup="dialog">Share</button>` : ''}<button class="ui-button ui-icon-button sm" data-more="${esc(b.id)}" aria-label="More for ${esc(b.name)}" aria-haspopup="menu">${MORE}</button></td>
  </tr>`;
}
// On the Apps page (its Building tab) the list is a part of that page: home.js sets EMBED_BUILDS
// to its own render (or false off that view) and takes the table from buildsTable().
const EMBED = typeof window.EMBED_BUILDS === 'undefined' ? null : window.EMBED_BUILDS;
// App Builder's own page is gone (an app is made in a task): a page of it kept from before opens Apps.
if (EMBED === null && /^browser:\/\/builder/.test(location.href)) location.replace('browser://home/?view=apps');
function buildsTable() {
  return L.list.length ? `<div class="btable ui-rows"><table class="ui-table"><thead><tr><th>Name</th><th>Version</th><th>Status</th><th>Latest</th><th>Updated</th><th></th></tr></thead><tbody>${L.list.map(row).join('')}</tbody></table></div>`
    : `<div class="ui-empty">${CUBE}<h2>Nothing being built</h2><p>Describe what you want: an app, a tool for agents, a web page, a game. An agent asks a few questions, then builds it.</p>${EMBED ? '' : `<button class="ui-button primary" data-act="new">${PLUS}Build one</button>`}</div>`;
}
window.Builds = { L, table: buildsTable, load: () => load() };
function render() {
  if (EMBED) return EMBED();
  const n = L.list.length;
  const needs = L.list.filter((b) => b.status === 'needs').length;
  // While there are no apps, the empty state carries the one primary button.
  let h = `<header class="ui-page-head"><h1>App Builder</h1>${n ? `<span class="ui-count">${n}${needs ? ` · ${needs} need${needs === 1 ? 's' : ''} you` : ''}</span>` : ''}<span class="ui-spacer"></span>
    ${n ? `<button class="ui-button primary" data-act="new">${PLUS}Build one</button>` : ''}</header>`;
  if (!n) {
    h += buildsTable();
  } else {
    h += `<div class="content">${buildsTable()}</div>`;
  }
  const was = $('main').dataset.shape, shape = n ? 'list' : 'empty';
  $('main').innerHTML = h;
  // Rise in only when the page changes shape, not on every refresh.
  if (was === shape) $('main').querySelectorAll('.content, .ui-empty').forEach((x) => { x.style.animation = 'none'; });
  $('main').dataset.shape = shape;
}
async function load() {
  const r = await call('builds-list');
  L.list = r.list || [];
  render();
}
if (EMBED !== false) {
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
    if (b && b.live) items.push({ id: 'live', label: 'Open live app' });
    items.push({ sep: true }, { id: 'remove', label: b && b.live ? 'Stop building…' : 'Delete draft…', danger: true });
    popMenu(m, items, (id) => {
      if (id === 'open') call('build-open', { id: b.id });
      else if (id === 'live') call('build-live', { id: b.id });
      else if (id === 'remove') {
        const ask = b.live ? ui.confirm(`Stop building “${b.name}”?`, `Its draft goes to the Trash. The live app (v${b.live}) stays.`, 'Stop building', { danger: true })
          : ui.confirm(`Delete the draft of “${b.name}”?`, 'It goes to the Trash.', 'Delete draft', { danger: true });
        ask.then((yes) => { if (yes) call('build-remove', { id: b.id }); });
      }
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
}
})();
