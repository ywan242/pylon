'use strict';
// The window's own layer: the panel of sources (Home, connections, tasks, pages not connected,
// Settings), the chosen source's tabs, a website tab's toolbar, and the dialog for
// adding a connection. Everything it knows comes from the main process as one state.
const api = window.browser;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let S = null;

const ICON = {
  up: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M4 7.5l4-4 4 4"/></svg>',
  web: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 2.2 2 9.8 0 12M8 2c-2 2.2-2 9.8 0 12"/></svg>',
  api: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.5c-1.4 0-2 .7-2 1.9v1.8c0 .9-.5 1.6-1.5 1.8 1 .2 1.5.9 1.5 1.8v1.8c0 1.2.6 1.9 2 1.9M10 2.5c1.4 0 2 .7 2 1.9v1.8c0 .9.5 1.6 1.5 1.8-1 .2-1.5.9-1.5 1.8v1.8c0 1.2-.6 1.9-2 1.9"/></svg>',
  ssh: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2"/><path d="M4.8 6.3l2 1.7-2 1.7M8.6 10h2.8"/></svg>',
  gear: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M14.2 8h-1.6M3.4 8H1.8M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1M12.4 12.4l-1.1-1.1M4.7 4.7L3.6 3.6"/></svg>',
  home: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.5L8 3l5.5 4.5V13h-11z"/></svg>',
  x: '<svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8"/></svg>',
};
ICON.house = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.2L8 2.5l5.5 4.7V13a.5.5 0 0 1-.5.5H9.6V10H6.4v3.5H3a.5.5 0 0 1-.5-.5z"/></svg>';
ICON.loose = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-dasharray="2 1.6" aria-hidden="true"><circle cx="8" cy="8" r="6"/></svg>';
ICON.cog = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M14.2 8h-1.6M3.4 8H1.8M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1M12.4 12.4l-1.1-1.1M4.7 4.7L3.6 3.6"/></svg>';
ICON.more = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/></svg>';
ICON.spark = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8l1.5 4.7 4.7 1.5-4.7 1.5L8 14.2l-1.5-4.7L1.8 8l4.7-1.5z"/></svg>';
ICON.memo = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 1.8h6l3 3v9.4H4z"/><path d="M10 1.8v3h3M6.2 8h4.6M6.2 10.6h4.6"/></svg>';
ICON.pen = '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16h9a1.5 1.5 0 0 0 1.5-1.5V11"/><path d="M14.5 3.5l2 2L10 12H8v-2z"/></svg>';
ICON.plus = '<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9"/></svg>';
// A connection's mark: its site's icon when it has one, else its letter on its color.
const chip = (o) => (o && o.icon ? `<span class="chip fav"><img src="${esc(o.iconSmall || o.icon)}" alt=""></span>` : o && o.letter ? `<span class="chip" style="background:${esc(o.color)};color:${esc(o.fg || '#fff')}">${esc(o.letter)}</span>` : '');

/* ---------- Left ---------- */
// Connections: the first ten, the rest behind "Show more". Tasks: their own section, those that
// need you first; the ones from the last day (or the latest few when none are), the rest behind "All tasks".
const SHOW = { conns: false, tasks: false };
const CONN_CAP = 5, TASK_CAP = 8, TASK_RECENT = 4;
const MARK = (status) => (status === 'running' ? '<i></i>' : status === 'needs' ? '<b></b>' : '<s></s>');
// One status cue, the same for tasks and connections, at the right of the row: a blinking cursor
// while it's working, an orange dot when it needs you, a blue dot when a task finished and you
// haven't opened it yet (red when it failed). Nothing when there's nothing to say.
const CUE = { running: ['run', 'Working'], needs: ['needs', 'Needs you'], done: ['new', 'Done, not opened'], failed: ['bad', 'Failed, not opened'] };
const cue = (k, title) => (k && CUE[k] ? `<span class="cue ${CUE[k][0]}" title="${esc(title || CUE[k][1])}"></span>` : '');
function taskRow(t) {
  const on = S.activeTask === t.id;
  const title = t.status === 'needs' ? `Needs you${t.waiting ? ': ' + t.waiting : ''}` : { running: 'Working', done: 'Done', failed: 'Failed', stopped: 'Stopped' }[t.status] || '';
  const k = t.status === 'needs' ? 'needs' : t.status === 'running' ? 'running' : t.unseen && (t.status === 'done' || t.status === 'failed') ? t.status : '';
  if (RN.kind === 'task' && RN.id === t.id) return renameRow('trow' + (on ? ' on' : ''), '');
  return `<button class="trow ${on ? 'on' : ''} ${esc(t.status)} ${menuOn('task', t.id) ? 'menu' : ''}" data-task="${esc(t.id)}" title="${esc(title + (t.prompt ? ' · ' + t.prompt : ''))}"><span class="name">${esc(t.title)}</span>${t.on ? `<span class="tconn">${esc(t.on)}</span>` : ''}${cue(k, title)}${dots('task', t.id)}</button>`;
}
/* A row's ⋯ (on hover, where its status cue is): a menu of what to do with it. Rename happens in
   the row itself; removing or deleting asks in the menu. */
const RM = { kind: '', id: '', confirm: false };
const RN = { kind: '', id: '', value: '', err: '', fresh: false };
const DOTS = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';
const MI = {
  pen: '<path d="M10.5 2.5l3 3L6 13H3v-3z"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  tick: '<path d="M3.5 8.5l3 3 6-7"/>',
  check: '<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"/>',
  go: '<path d="M6 3.5h6.5V10M12.5 3.5L4 12"/>',
  term: '<path d="M3.5 5l3 3-3 3M8.5 11.5h4"/>',
  copy: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M3 10.5V3.5A1 1 0 0 1 4 2.5h6.5"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
  stop: '<rect x="4" y="4" width="8" height="8" rx="1.5"/>',
  again: '<path d="M2.5 8a5.5 5.5 0 0 1 9.4-3.9L13.5 5.5M13.5 2.5v3h-3M13.5 8a5.5 5.5 0 0 1-9.4 3.9L2.5 10.5M2.5 13.5v-3h3"/>',
  pin: '<path d="M6 2.5h4l-.6 4 2.1 2.1v1.2h-7V8.6L6.6 6.5zM8 9.8v3.7"/>',
  folder: '<path d="M2 4.5A1 1 0 0 1 3 3.5h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/>',
};
const menuOn = (kind, id) => RM.kind === kind && RM.id === id;
const dots = (kind, id) => `<span class="rdots ${menuOn(kind, id) ? 'open' : ''}" role="button" data-rmenu="${kind}" data-rid="${esc(id)}" aria-label="More" title="More"><span>${DOTS}</span></span>`;
function renameRow(cls, lead) {
  return `<div class="${cls} renaming">${lead}<input class="rname" id="rnInput" value="${esc(RN.value)}" spellcheck="false" autocomplete="off" aria-label="Name"></div>${RN.err ? `<div class="rerr">${esc(RN.err)}</div>` : ''}`;
}
function menuItems() {
  const mi = (act, ic, label, extra) => `<button class="wsi ${act === 'remove' || act === 'delete' ? 'red' : ''}" role="menuitem" data-ract="${act}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MI[ic]}</svg><span class="name">${esc(label)}</span>${extra ? `<span class="k">${esc(extra)}</span>` : ''}</button>`;
  const sep = '<div class="sep"></div>';
  if (RM.kind === 'sort') {
    const p = S.prefs || {}, sort = p.sideSort || 'added', group = p.sideGroup || 'none';
    const pick = (act, label, on, extra) => `<button class="wsi" role="menuitemradio" aria-checked="${on}" data-ract="${act}"><span class="name">${esc(label)}${extra ? `<span style="color:var(--side-faint)"> · ${esc(extra)}</span>` : ''}</span>${on ? `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MI.tick}</svg>` : ''}</button>`;
    return '<div class="mh">Sort by</div>' + [['added', 'Date added'], ['name', 'Name'], ['newest', 'Newest first'], ['used', 'Recently used']].map(([k, l]) => pick('sort:' + k, l, sort === k)).join('')
      + sep + '<div class="mh">Group</div>' + pick('group:none', 'None', group === 'none') + pick('group:provider', 'By provider', group === 'provider') + pick('group:kind', 'By kind', group === 'kind');
  }
  if (RM.kind === 'multi') return multiItems(mi, sep);
  if (RM.kind === 'svc') return mi('rename', 'pen', 'Rename');
  if (RM.kind === 'conn') {
    const c = S.conns.find((x) => x.id === RM.id);
    if (!c) return '';
    if (RM.confirm) return `<div class="conf">Remove <b>${esc(c.name)}</b>? ${c.kind === 'app' ? 'Its data on this Mac is deleted. You can get it again.' : 'Its sign-in and memo are deleted.'}</div><div class="cb"><button class="r" data-ract="remove-yes">Remove</button><button class="q" data-ract="cancel">Cancel</button></div>`;
    if (c.kind === 'app') return mi('task', 'plus', 'New task') + mi('unpin', 'pin', 'Remove from sidebar') + (c.fromCatalog ? sep + mi('remove', 'trash', 'Remove…') : '');
    const go = c.kind === 'web' ? (c.state === 'needs' ? ['check', 'Sign in'] : ['go', 'Open']) : c.kind === 'ssh' ? ['term', 'Open terminal'] : ['check', 'Check'];
    return mi('rename', 'pen', 'Rename') + mi('task', 'plus', 'New task') + mi('go', go[0], go[1]) + mi('copy', 'copy', 'Copy pyl name', c.id) + sep + mi('remove', 'trash', 'Remove…');
  }
  const t = (S.tasks || []).find((x) => x.id === RM.id);
  if (!t) return '';
  if (RM.confirm) return `<div class="conf">Delete <b>${esc(t.title)}</b>? Its conversation is deleted. Its files stay.</div><div class="cb"><button class="r" data-ract="delete-yes">Delete</button><button class="q" data-ract="cancel">Cancel</button></div>`;
  const working = t.status === 'running' || t.status === 'needs';
  return mi('rename', 'pen', 'Rename') + (working ? mi('stop', 'stop', 'Stop') : mi('again', 'again', 'Run again')) + mi('files', 'folder', 'Show files') + sep + mi('delete', 'trash', 'Delete…');
}
// A menu open in the sidebar may reach over the page, which is drawn above this window: while
// it's open, this window's layer goes on top (see-through where it draws nothing).
let menuUp = false;
function menuOver(on) {
  if (on === menuUp) return;
  menuUp = on;
  document.body.classList.toggle('over', on || !$('modal').hidden);
  if (!on && !$('modal').hidden) return; // the Add dialog still wants the layer on top
  api.invoke('overlay', { on, keep: true });
}
function renderRowMenu() {
  let m = $('rowMenu');
  const multi = RM.kind === 'multi' && SEL.size > 0;
  const row = !multi && RM.kind && document.querySelector(`[data-rmenu="${RM.kind}"][data-rid="${CSS.escape(RM.id)}"]`);
  const html = multi || row ? menuItems() : '';
  if (!html) { if (m) m.remove(); const f = $('rowSub'); if (f) f.remove(); menuOver(false); if (RM.kind) { RM.kind = ''; RM.id = ''; RM.confirm = false; } return; }
  menuOver(true);
  if (!m) { m = document.createElement('div'); m.id = 'rowMenu'; m.className = 'rowmenu'; m.setAttribute('role', 'menu'); document.body.appendChild(m); }
  m.innerHTML = html;
  m.classList.toggle('wide', multi && RM.step === 'confirm');
  if (multi) {
    const h = m.offsetHeight, w = m.offsetWidth;
    m.style.left = Math.max(8, Math.min(RM.at.x, window.innerWidth - w - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(RM.at.y, window.innerHeight - h - 8)) + 'px';
    renderSub();
    return;
  }
  const r = (row.closest('.row, .trow') || row).getBoundingClientRect();
  const h = m.offsetHeight;
  m.style.left = Math.max(8, r.right - m.offsetWidth) + 'px';
  m.style.top = (r.bottom + 4 + h > window.innerHeight - 8 ? Math.max(8, r.top - 4 - h) : r.bottom + 4) + 'px';
}
function closeMenu() { if (!RM.kind) return; RM.kind = ''; RM.id = ''; RM.confirm = false; RM.step = ''; RM.sub = ''; RM.check = null; renderSide(); }

/* Several connections at once: ⌘-click or ⇧-click rows in Connections to pick them, then right-click
   (or right-click one) for Add to / Move to another workspace. A connection is shared, so Add keeps
   it here too; Move takes it out of this workspace, and says first what here would stop working. */
const SEL = new Set();
let selAnchor = '';
const unitOf = (el) => el && el.closest('#conns [data-src], #conns [data-svc]');
function unitIds(el) {
  if (el.dataset.svc) return S.conns.filter((c) => c.svc === el.dataset.svc && c.kind !== 'app').map((c) => c.id);
  const c = S.conns.find((x) => x.id === el.dataset.src);
  return c && c.kind !== 'app' ? [c.id] : [];
}
function pickUnit(el, range) {
  const ids = unitIds(el);
  if (!ids.length) return;
  if (range && selAnchor) {
    const order = [...document.querySelectorAll('#conns [data-src], #conns [data-svc]')].flatMap(unitIds);
    let i = order.indexOf(selAnchor), j = order.indexOf(ids[0]);
    if (i > j) [i, j] = [j, i];
    if (i >= 0) order.slice(i, j + ids.length).forEach((id) => SEL.add(id));
    ids.forEach((id) => SEL.add(id));
  } else {
    if (ids.every((id) => SEL.has(id))) ids.forEach((id) => SEL.delete(id));
    else ids.forEach((id) => SEL.add(id));
    selAnchor = ids[0];
  }
  renderSide();
}
const wsNameOf = (id) => ((S.ws && S.ws.list.find((w) => w.id === id)) || { name: id }).name;
function selLabel(ids) {
  if (ids.length === 1) return (S.conns.find((c) => c.id === ids[0]) || { name: ids[0] }).name;
  return `${ids.length} connections`;
}
function multiItems(mi, sep) {
  const ids = [...SEL], label = selLabel(ids), here = S.ws ? S.ws.cur : '';
  const others = S.ws ? S.ws.list.filter((w) => w.id !== here) : [];
  const go = (act, label, sub) => `<button class="wsi${RM.sub && act === 'step:' + RM.sub ? ' on' : ''}" role="menuitem" aria-haspopup="menu" aria-expanded="${RM.sub && act === 'step:' + RM.sub ? 'true' : 'false'}" data-ract="${act}" data-sub="${act.slice(5)}"><span class="name">${esc(label)}</span>${sub ? `<span class="k">${esc(sub)}</span>` : ''}<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg></button>`;
  if (RM.step === 'confirm') {
    const to = wsNameOf(RM.to), from = wsNameOf(here);
    return `<div class="conf">Move <b>${esc(label)}</b> to <b>${esc(to)}</b>? ${ids.length === 1 ? 'It leaves' : 'They leave'} ${esc(from)}, with ${ids.length === 1 ? 'its' : 'their'} sign-ins, keys and memos. In ${esc(from)}, these stop working until you add ${ids.length === 1 ? 'it' : 'them'} back:</div>`
      + `<div class="brk">${RM.check.breaks.map((b) => `<div><b>${esc(b.name)}</b> <span>${esc({ dashboard: 'dashboard', trigger: 'trigger', app: 'app' }[b.kind] || '')}</span><i>${esc(b.what)}</i></div>`).join('')}</div>`
      + `<div class="conf">Tasks, files and dashboards stay in ${esc(from)}.</div>`
      + `<div class="cb"><button class="p" data-ract="move-yes">Move</button><button class="q" data-ract="add-instead">Add to ${esc(to)} instead</button><button class="q" data-ract="cancel">Cancel</button></div>`;
  }
  let h = `<div class="mh">${esc(label)}</div>`;
  // A service's own row (a website and its APIs): its name is Pylon's to change.
  const svcIds = RM.svc ? S.conns.filter((c) => c.svc === RM.svc && c.kind !== 'app').map((c) => c.id) : [];
  if (svcIds.length && svcIds.length === ids.length && svcIds.every((id) => SEL.has(id))) h += mi('rename-svc', 'pen', 'Rename') + sep;
  if (others.length) h += go('step:add', 'Add to') + go('step:move', 'Move to');
  else h += `<div class="conf">Add ${ids.length === 1 ? 'it' : 'them'} to another workspace: make one first.</div>` + mi('newws', 'plus', 'New workspace');
  if (ids.length === 1) h += sep + mi('task', 'plus', 'New task');
  return h;
}
// Add to / Move to: the workspaces, in a submenu beside the item, open while the pointer is on it.
function subItems() {
  const ids = [...SEL], here = S.ws ? S.ws.cur : '', add = RM.sub === 'add';
  return (S.ws ? S.ws.list.filter((w) => w.id !== here) : []).map((w) => {
    const there = add && ids.every((id) => ((S.conns.find((c) => c.id === id) || {}).ws || []).includes(w.id));
    return `<button class="wsi" role="menuitem" data-ract="ws:${esc(w.id)}"${there ? ' disabled' : ''}>${wsDot(w)}<span class="name">${esc(w.name)}</span>${there ? '<span class="k">Already there</span>' : ''}</button>`;
  }).join('');
}
function renderSub() {
  let f = $('rowSub');
  const m = $('rowMenu');
  const item = m && RM.sub && m.querySelector(`[data-sub="${RM.sub}"]`);
  if (!item || RM.kind !== 'multi' || RM.step === 'confirm') { if (f) f.remove(); return; }
  if (!f) { f = document.createElement('div'); f.id = 'rowSub'; f.className = 'rowmenu'; f.setAttribute('role', 'menu'); document.body.appendChild(f); }
  f.innerHTML = subItems();
  const r = item.getBoundingClientRect(), mr = m.getBoundingClientRect(), w = f.offsetWidth, h = f.offsetHeight;
  const right = mr.right + 2 + w <= window.innerWidth - 8;
  f.style.left = (right ? mr.right + 2 : Math.max(8, mr.left - 2 - w)) + 'px';
  f.style.top = Math.max(8, Math.min(r.top - 4, window.innerHeight - h - 8)) + 'px';
}
document.addEventListener('mouseover', (e) => {
  if (RM.kind !== 'multi' || !e.target.closest) return;
  if (e.target.closest('#rowSub')) return;
  const it = e.target.closest('#rowMenu [data-sub]');
  const sub = it ? it.dataset.sub : e.target.closest('#rowMenu .wsi') ? '' : RM.sub;
  if (sub !== RM.sub) { RM.sub = sub; renderRowMenu(); }
});
async function multiAct(act) {
  const ids = [...SEL], here = S.ws.cur;
  if (act.startsWith('step:')) { RM.sub = act.slice(5); renderRowMenu(); return; } // a click opens its submenu too
  if (act === 'cancel') { closeMenu(); return; }
  if (act === 'rename-svc') { const svc = RM.svc; closeMenu(); startRename('svc', svc); return; }
  if (act === 'newws') { closeMenu(); WSM.open = true; WSM.edit = 'new'; renderWs(); return; }
  if (act === 'task') { closeMenu(); api.invoke('task-new', ids[0]); return; }
  if (act === 'move-yes') { const to = RM.to; closeMenu(); doMove(ids, here, to); return; }
  if (act === 'add-instead') { const to = RM.to; closeMenu(); doAdd(ids, to); return; }
  if (act.startsWith('ws:')) {
    const to = act.slice(3);
    RM.step = RM.sub;
    if (RM.step === 'add') { closeMenu(); doAdd(ids, to); return; }
    const check = await api.invoke('conns-ws-check', { ids, from: here }).catch(() => ({ breaks: [] }));
    if (!check.breaks.length) { closeMenu(); doMove(ids, here, to); return; }
    Object.assign(RM, { step: 'confirm', to, check });
    renderRowMenu();
  }
}
const cnt = (n) => `${n} connection${n === 1 ? '' : 's'}`;
async function doAdd(ids, to) {
  const label = selLabel(ids);
  const r = await api.invoke('conns-ws', { ids, add: [to] });
  SEL.clear(); renderSide();
  if (!r.added.length) { sideToast(`${ids.length === 1 ? label + ' is' : 'They’re'} already in ${wsNameOf(to)}.`); return; }
  sideToast(`Added ${r.added.length === 1 ? selLabel(r.added) : cnt(r.added.length)} to ${wsNameOf(to)}`, [
    ['Undo', () => api.invoke('conns-ws', { ids: r.added, remove: [to] })],
    [`Go to ${wsNameOf(to)}`, () => api.invoke('ws-switch', to)],
  ]);
}
async function doMove(ids, from, to) {
  const label = selLabel(ids);
  const r = await api.invoke('conns-ws', { ids, add: [to], remove: [from] });
  SEL.clear(); renderSide();
  sideToast(`Moved ${ids.length === 1 ? label : cnt(ids.length)} to ${wsNameOf(to)}`, [
    ['Undo', async () => { await api.invoke('conns-ws', { ids: r.removed, add: [from] }); await api.invoke('conns-ws', { ids: r.added, remove: [to] }); }],
    [`Go to ${wsNameOf(to)}`, () => api.invoke('ws-switch', to)],
  ]);
}
let toastTimer = null;
function sideToast(text, actions) {
  let t = $('sideToast');
  if (!t) { t = document.createElement('div'); t.id = 'sideToast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.innerHTML = `<span>${esc(text)}</span>` + (actions || []).map((a, i) => `<button data-tact="${i}">${esc(a[0])}</button>`).join('');
  t.onclick = (e) => { const b = e.target.closest('[data-tact]'); if (!b) return; const a = actions[Number(b.dataset.tact)]; t.remove(); a[1](); };
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 9000);
}
document.addEventListener('contextmenu', (e) => {
  const u = unitOf(e.target);
  if (!u) return;
  e.preventDefault();
  const ids = unitIds(u);
  if (!ids.length) return;
  if (!ids.every((id) => SEL.has(id))) { SEL.clear(); ids.forEach((id) => SEL.add(id)); selAnchor = ids[0]; }
  Object.assign(RM, { kind: 'multi', id: '', svc: u.dataset.svc || '', confirm: false, step: '', sub: '', check: null, at: { x: e.clientX, y: e.clientY } });
  renderSide();
});
function startRename(kind, id) {
  const x = kind === 'svc' ? (S.svcs || {})[id] && { name: S.svcs[id] } : kind === 'conn' ? S.conns.find((c) => c.id === id) : (S.tasks || []).find((t) => t.id === id);
  if (!x) return;
  RM.kind = ''; RM.id = ''; RM.confirm = false;
  Object.assign(RN, { kind, id, value: kind === 'task' ? x.title : x.name, err: '', fresh: true });
  renderSide();
}
async function endRename(save) {
  if (!RN.kind || RN.busy) return;
  const { kind, id } = RN;
  const name = RN.value.replace(/\s+/g, ' ').trim();
  const was = kind === 'svc' ? (S.svcs || {})[id] : kind === 'conn' ? (S.conns.find((c) => c.id === id) || {}).name : ((S.tasks || []).find((t) => t.id === id) || {}).title;
  if (save && name && name !== was) {
    RN.busy = true;
    try { await api.invoke(kind === 'svc' ? 'svc-rename' : kind === 'conn' ? 'row-conn-rename' : 'row-task-rename', kind === 'svc' ? { svc: id, name } : { id, name }); }
    catch (err) { RN.busy = false; RN.err = String(err.message || err).replace(/^Error invoking remote method 'ui': (Error: )?/, ''); RN.fresh = true; renderSide(); return; }
    RN.busy = false;
  }
  RN.kind = ''; RN.id = ''; RN.err = '';
  renderSide();
}
async function rowAct(act) {
  if (RM.kind === 'multi') return multiAct(act);
  const { kind, id } = RM;
  const [ok, v] = act.split(':');
  if (kind === 'sort' && v) { S.prefs = await api.invoke('side-order', { [ok]: v }); renderSide(); return; } // the menu stays open: sort and group both
  const c = kind === 'conn' ? S.conns.find((x) => x.id === id) : null;
  if (act === 'rename') { startRename(kind, id); return; }
  if (act === 'remove' || act === 'delete') { RM.confirm = true; renderRowMenu(); return; }
  if (act === 'cancel') { RM.confirm = false; renderRowMenu(); return; }
  closeMenu();
  if (act === 'task') api.invoke('task-new', c ? c.id : '');
  else if (act === 'unpin') api.invoke('app-pin', { id, on: false });
  else if (act === 'go') api.invoke('row-conn-go', id);
  else if (act === 'copy') api.invoke('row-copy', id);
  else if (act === 'remove-yes') api.invoke(c && c.kind === 'app' ? 'app-remove' : 'row-conn-remove', id);
  else if (act === 'stop') api.invoke('row-task-stop', id);
  else if (act === 'again') api.invoke('row-task-again', id);
  else if (act === 'files') api.invoke('row-task-files', id);
  else if (act === 'delete-yes') api.invoke('row-task-delete', id);
}
document.addEventListener('input', (e) => { if (e.target.id === 'rnInput') { RN.value = e.target.value; if (RN.err) { RN.err = ''; const x = e.target.parentNode.nextElementSibling; if (x && x.classList.contains('rerr')) x.remove(); } } });
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'rnInput') {
    if (e.key === 'Enter') { e.preventDefault(); endRename(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(false); }
    return;
  }
  if (e.key === 'Escape' && RM.kind) { e.stopPropagation(); closeMenu(); }
  else if (e.key === 'Escape' && SEL.size) { e.stopPropagation(); SEL.clear(); renderSide(); }
}, true);
document.addEventListener('focusout', (e) => { if (e.target.id === 'rnInput' && !RN.busy) setTimeout(() => { if (document.activeElement && document.activeElement.id === 'rnInput') return; endRename(true); }, 0); });
document.addEventListener('mousedown', (e) => { if (RM.kind && !e.target.closest('#rowMenu') && !e.target.closest('#rowSub') && !e.target.closest('[data-rmenu]')) closeMenu(); });
window.addEventListener('blur', () => { if (RM.kind) closeMenu(); });
$('side').addEventListener('scroll', () => { if (RM.kind) closeMenu(); }, true);
const rowCls = (src) => 'row' + (S.src === src ? ' on' : '');
const moreRow = (id, label, count) => `<button class="row dim more" id="${id}"><span class="ico">${ICON.more}</span><span class="name">${esc(label)}</span>${count ? `<span class="count">${esc(count)}</span>` : ''}</button>`;
// The workspace switcher: the one shown; its pop-up switches, adds one (a name, then it's made and
// shown), or opens Settings › Workspaces (rename, remove). Each has its own color, by its place.
const WS_COLORS = ['#3B6FD8', '#1F8A5B', '#7A4E9C', '#B5602B', '#2C6E91', '#9C4E6A', '#5A6B2F', '#4E5A9C'];
const WSM = { open: false, edit: '', err: '' }; // edit: '' | 'new'
const wsColor = (id) => WS_COLORS[Math.max(0, (S.ws.list.findIndex((w) => w.id === id))) % WS_COLORS.length];
const wsDot = (w) => `<span class="wsdot" style="background:${wsColor(w.id)}">${esc((w.name[0] || '?').toUpperCase())}</span>`;
const CHECK = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';
const SELECT = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6l3-3 3 3M5 10l3 3 3-3"/></svg>';
function renderWs() {
  if (!S.ws) { $('wsNav').innerHTML = ''; return; }
  const cur = S.ws.list.find((w) => w.id === S.ws.cur) || S.ws.list[0];
  // On the rail: the workspace's letter on its color; its name in the tooltip and the menu.
  let h = `<button class="wsb ${WSM.open ? 'open' : ''}" id="wsBtn" title="${esc(cur.name)} · ${esc(cur.folder)}" aria-label="Workspace: ${esc(cur.name)}" aria-expanded="${WSM.open}">${wsDot(cur)}</button>`;
  if (WSM.open) {
    h += `<div class="wsmenu" role="menu"><div class="mh">Workspaces</div>`;
    h += S.ws.list.map((w) => `<button class="wsi" role="menuitem" data-ws="${esc(w.id)}" title="${esc(w.folder)}">${wsDot(w)}<span class="name">${esc(w.name)}</span>${w.id === cur.id ? `<span class="ok">${CHECK}</span>` : ''}</button>`).join('');
    h += '<div class="sep"></div>';
    if (WSM.edit) {
      h += `<input id="wsName" placeholder="Workspace name" spellcheck="false" autocomplete="off" aria-label="Workspace name">`;
      if (WSM.err) h += `<div class="err">${esc(WSM.err)}</div>`;
    } else {
      h += `<button class="wsi dim" id="wsNew" role="menuitem"><span class="wsdot plain">${ICON.plus}</span><span class="name">New workspace</span></button>`;
      h += `<button class="wsi dim" id="wsManage" role="menuitem"><span class="wsdot plain">${ICON.gear}</span><span class="name">Manage workspaces…</span></button>`;
    }
    h += '</div>';
  }
  $('wsNav').innerHTML = h;
  const i = $('wsName');
  if (i && document.activeElement !== i) { i.focus(); i.select(); }
}
function wsClose() { WSM.open = false; WSM.edit = ''; WSM.err = ''; renderWs(); }
async function wsSubmit() {
  const name = (($('wsName') || {}).value || '').trim();
  if (!name) { WSM.err = 'Enter a name.'; renderWs(); return; }
  try {
    await api.invoke('ws-new', name);
    wsClose();
  } catch (err) { WSM.err = String(err.message || err).replace(/^Error invoking remote method 'ui': (Error: )?/, ''); renderWs(); }
}
document.addEventListener('keydown', (e) => {
  if (e.target.id !== 'wsName') return;
  if (e.key === 'Enter') { e.preventDefault(); wsSubmit(); }
  else if (e.key === 'Escape') { e.preventDefault(); WSM.edit = ''; WSM.err = ''; renderWs(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && WSM.open && e.target.id !== 'wsName') wsClose(); });
document.addEventListener('input', (e) => { if (e.target.id === 'wsName' && WSM.err) { WSM.err = ''; const n = $('wsName').nextElementSibling; if (n && n.classList.contains('err')) n.remove(); } });
document.addEventListener('mousedown', (e) => { if (WSM.open && !e.target.closest('#wsNav')) wsClose(); });
window.addEventListener('blur', () => { if (WSM.open && !WSM.edit) wsClose(); }); // a click on the page beside it
// The sidebar's connections in the order the user picked (the sort button), and with grouping,
// each one's group: its provider (AWS, Google…, from its address) or its kind.
const PROVIDERS = [[/(^|\.)(aws\.amazon\.com|amazonaws\.com)$/, 'AWS'], [/(^|\.)(google\.com|googleapis\.com|gmail\.com)$/, 'Google'], [/(^|\.)(github\.com|githubusercontent\.com)$/, 'GitHub'], [/(^|\.)(microsoft\.com|live\.com|office\.com|azure\.com)$/, 'Microsoft']];
function providerOf(x) {
  if (x.kind === 'ssh') return 'Servers';
  const h = x.site || '';
  for (const [re, name] of PROVIDERS) if (re.test(h)) return name;
  if (/^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/.test(h) || /\.localhost$/.test(h)) return 'On this Mac';
  if (/^\d+(\.\d+){3}$/.test(h)) return h;
  const parts = h.split('.');
  const base = parts.length > 2 && /^(co|com|org|net|gov|ac)$/.test(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2] || h;
  return base ? base[0].toUpperCase() + base.slice(1) : 'Other';
}
const KIND_GROUP = { web: 'Websites', api: 'APIs', ssh: 'Servers' };
function ordered(list, p) {
  const by = { name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }), newest: (a, b) => (b.created || 0) - (a.created || 0), used: (a, b) => (b.usedAt || 0) - (a.usedAt || 0) || (b.created || 0) - (a.created || 0) }[p.sideSort];
  let out = list.map((x, i) => Object.assign({}, x, { i }));
  if (by) out.sort((a, b) => by(a, b) || a.i - b.i);
  if (!p.sideGroup || p.sideGroup === 'none') return out;
  for (const x of out) x.grp = p.sideGroup === 'kind' ? KIND_GROUP[x.kind] || 'Other' : providerOf(x);
  // A provider with only one connection goes under Other; groups in the order of their first member.
  if (p.sideGroup === 'provider') {
    const n = {};
    for (const x of out) n[x.grp] = (n[x.grp] || 0) + 1;
    for (const x of out) if (n[x.grp] === 1 && x.kind !== 'ssh') x.grp = 'Other';
  }
  const rank = {};
  out.forEach((x, i) => { x.j = i; if (!(x.grp in rank)) rank[x.grp] = x.grp === 'Other' ? 1e5 : i; });
  return out.sort((a, b) => rank[a.grp] - rank[b.grp] || a.j - b.j);
}
// The rail picks which list shows beside it: Tasks, Connections or Apps. It follows the page shown
// (a connection's page shows Connections), and a click on the rail shows that list without leaving
// the page. Settings is a page of its own.
const RAIL = { sec: 'tasks', src: '' };
function secOf(src) {
  if (!src || src === 'settings') return '';
  if (src === 'allapps' || src.startsWith('app:')) return 'apps';
  const c = S.conns.find((x) => x.id === src);
  if (c) return c.kind === 'app' ? 'apps' : 'conns';
  return src === 'loose' ? 'conns' : 'tasks';
}
function renderRail() {
  if (S.src !== RAIL.src) { RAIL.src = S.src; RAIL.sec = secOf(S.src) || RAIL.sec; }
  for (const b of document.querySelectorAll('.rbtn[data-sec]')) {
    const on = b.dataset.sec === RAIL.sec && S.src !== 'settings';
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
  $('railSet').classList.toggle('on', S.src === 'settings');
  const needs = (S.tasks || []).filter((t) => t.status === 'needs').length;
  const badge = (sec, n, dot, title) => {
    const el = document.querySelector(`.rbtn[data-sec="${sec}"] .rbadge`);
    el.hidden = !n && !dot;
    el.className = 'rbadge' + (n ? '' : ' dot');
    el.textContent = n ? String(n) : '';
    el.title = title || '';
  };
  badge('tasks', needs, false, needs ? `${needs} need${needs === 1 ? 's' : ''} you` : '');
  const cn = S.conns.filter((x) => x.kind !== 'app');
  badge('conns', 0, cn.some((x) => x.state === 'needs' || x.ask), 'Needs you');
  badge('apps', 0, S.conns.some((x) => x.kind === 'app' && x.state === 'needs'), 'Needs you');
  $('listTitle').textContent = { tasks: 'Tasks', conns: 'Connections', apps: 'Apps' }[RAIL.sec];
  for (const x of document.querySelectorAll('.lpane')) x.hidden = x.dataset.pane !== RAIL.sec;
  for (const x of document.querySelectorAll('.lhead .heads')) x.hidden = x.dataset.for !== RAIL.sec;
}
function renderSide() {
  if (!WSM.edit) renderWs(); // not while a name is being typed
  renderRail();
  $('homeNav').innerHTML = `<button class="${rowCls('home')}" id="newTaskSide" title="New task (⌘N)"><span class="ico">${ICON.pen}</span><span class="name">New task</span></button>`;
  const p = S.prefs || {}, closed = {}; // the lists don't close: each has the rail to itself
  // Apps: the pinned ones (an app off the sidebar still shows while it's open), then All apps.
  const appsAll = S.conns.filter((x) => x.kind === 'app');
  const off = new Set(p.unpinned || []);
  let appsShown = appsAll.filter((x) => !off.has(x.id));
  const curApp = appsAll.find((x) => x.id === S.src);
  if (curApp && !appsShown.includes(curApp)) appsShown = appsShown.concat([curApp]);
  const secHead = (sec, n, needs) => {
    const b = document.querySelector(`.sectog[data-sec="${sec}"]`);
    if (!b) return;
    b.setAttribute('aria-expanded', String(!closed[sec]));
    b.querySelector('.secn').textContent = closed[sec] ? String(n) : '';
    b.querySelector('.cue').hidden = !(closed[sec] && needs);
  };
  secHead('apps', appsAll.length, appsAll.some((x) => x.state === 'needs'));
  $('apps').hidden = !!closed.apps;
  $('apps').innerHTML = closed.apps ? '' : appsShown.map((x) => connRow(x)).join('')
    + `<button class="${rowCls('allapps')} dim more" data-src="allapps"><span class="ico">${ICON.more}</span><span class="name">All apps</span><span class="count">${appsAll.length}</span></button>`;
  const c = ordered(S.conns.filter((x) => x.kind !== 'app'), p);
  secHead('conns', c.length, c.some((x) => x.state === 'needs' || x.ask));
  $('conns').hidden = !!closed.conns;
  const grouped = (S.prefs || {}).sideGroup && S.prefs.sideGroup !== 'none';
  // A website and its APIs are one service: one row that opens to show them, APIs first (not when
  // grouped by kind, which keeps websites and APIs apart).
  const svcs = p.sideGroup === 'kind' ? {} : S.svcs || {};
  const units = [], seen = new Set();
  for (const x of c) {
    if (!svcs[x.svc]) { units.push(x); continue; }
    if (seen.has(x.svc)) continue;
    seen.add(x.svc);
    const m = c.filter((y) => y.svc === x.svc);
    units.push({ svc: x.svc, name: svcs[x.svc], grp: x.grp, members: m.filter((y) => y.kind === 'api').concat(m.filter((y) => y.kind !== 'api')) });
  }
  let shown = SHOW.conns || grouped ? units : units.slice(0, CONN_CAP); // grouped, every one shows: a group cut short reads as all there is
  const cur = c.find((x) => x.id === S.src);
  const curUnit = cur && units.find((u) => u === cur || (u.members && u.members.includes(cur)));
  if (curUnit && !shown.includes(curUnit)) shown = shown.concat([curUnit]);
  const sortBtn = $('sortConns');
  if (sortBtn) sortBtn.classList.toggle('open', RM.kind === 'sort');
  let lastGrp = null;
  $('conns').innerHTML = closed.conns ? '' : c.length ? shown.map((x) => {
    const head = grouped && x.grp !== lastGrp ? `<div class="sidegrp">${esc(x.grp)}</div>` : '';
    lastGrp = x.grp;
    return head + (x.members ? svcRows(x) : connRow(x));
  }).join('') + (!grouped && units.length > CONN_CAP ? moreRow('moreConns', SHOW.conns ? 'Show fewer' : 'All connections', SHOW.conns ? '' : String(units.length)) : '')
    : '<div class="empty-side">No connections yet. <button id="emptyAdd">Add</button></div>';
  function connRow(x, sub) {
    const off = !x.state && x.kind === 'ssh';
    const lead = sub ? `<span class="kglyph" title="${x.kind === 'api' ? 'API' : 'Website'}">${ICON[x.kind] || ''}</span>` : chip(x);
    if (RN.kind === 'conn' && RN.id === x.id) return renameRow(rowCls(x.id) + (sub ? ' sub' : ''), lead);
    return `<button class="${rowCls(x.id)} ${sub ? 'sub' : ''} ${off ? 'off' : ''} ${menuOn('conn', x.id) ? 'menu' : ''} ${SEL.has(x.id) ? 'picked' : ''}" data-src="${esc(x.id)}" title="${esc(x.stateNote || x.name)}">${lead}<span class="name">${esc(x.name)}</span>${x.state === 'needs' ? cue('needs', x.stateNote || 'Needs you to sign in') : x.ask ? cue('needs', 'Waiting for you') : x.working ? cue('running', 'In use by a task') : ''}${dots('conn', x.id)}</button>`;
  }
  // A service: its row (the website's icon, its name), then its connections when it's open. Closed,
  // it says when one of them needs the user, and the one open in the window still shows.
  function svcRows(g) {
    const isOpen = !!(p.svcOpen || {})[g.svc];
    const lead = chip(g.members.find((m) => m.kind === 'web') || g.members[0]);
    const needs = g.members.find((m) => m.state === 'needs' || m.ask), busy = g.members.some((m) => m.working);
    const chev = `<svg class="chev" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.75 5 6.25l2.5-2.5"/></svg>`;
    const row = RN.kind === 'svc' && RN.id === g.svc ? renameRow('row svc', lead)
      : `<button class="row svc ${menuOn('svc', g.svc) ? 'menu' : ''} ${g.members.every((m) => SEL.has(m.id)) ? 'picked' : ''}" data-svc="${esc(g.svc)}" aria-expanded="${isOpen}" title="${esc(g.members.map((m) => m.name).join(', '))}">${lead}<span class="name">${esc(g.name)}</span>${!isOpen && needs ? cue('needs', needs.stateNote || 'Waiting for you') : !isOpen && busy ? cue('running', 'In use by a task') : `<span class="count">${g.members.length}</span>`}${chev}</button>`; // no ⋯: rename is in its right-click menu
    const list = isOpen ? g.members : g.members.filter((m) => m.id === S.src);
    return row + list.map((m) => connRow(m, true)).join('');
  }
  const all = S.tasks || [];
  const day = Date.now() - 24 * 3600 * 1000;
  let list = SHOW.tasks ? all : all.filter((t) => t.status === 'running' || t.status === 'needs' || t.updated > day).slice(0, TASK_CAP);
  // Nothing recent: the latest few, so the section never reads as empty.
  if (!list.length) list = all.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, TASK_RECENT);
  const open = all.find((t) => t.id === S.activeTask);
  if (open && !list.includes(open)) list = list.concat([open]);
  $('tasks').innerHTML = list.map(taskRow).join('') + (all.length > list.length || SHOW.tasks ? moreRow('moreTasks', SHOW.tasks ? 'Show fewer' : 'All tasks', SHOW.tasks ? '' : String(all.length)) : '')
    + (all.length ? '' : '<div class="empty-side">No tasks yet.</div>');
  const loose = S.looseCount || S.src === 'loose';
  $('elseHead').hidden = !loose;
  $('loose').innerHTML = loose ? `<button class="${rowCls('loose')} dim" data-src="loose"><span class="ico">${ICON.loose}</span><span class="name">Not connected</span><span class="count">${S.looseCount || ''}</span></button>` : '';
  // Until pyl is on the PATH, one click above Settings puts it there (in plain words: agents in
  // the user's terminal can then use Pylon).
  // A newer Pylon, downloaded and waiting: one click restarts into it.
  $('setNav').innerHTML = (S.update ? `<button class="row upd" id="updNow" title="Restart into Pylon ${esc(S.update)}. Running tasks carry on."><span class="ico">${ICON.up}</span><span class="name">Update Pylon</span></button>` : '')
    + (S.pylOnPath === false ? `<button class="row" id="pylPath" title="Let agents in Terminal use Pylon"><span class="ico">${ICON.ssh}</span><span class="name">Connect your terminal</span><span class="cue needs"></span></button>` : '');
  $('setNav').closest('.foot').hidden = !$('setNav').innerHTML;
  renderRowMenu();
  const i = $('rnInput');
  if (i && RN.fresh) { RN.fresh = false; i.focus(); i.select(); }
  else if (i && document.activeElement !== i) i.focus();
}

/* ---------- Tabs ---------- */
function tabLead(t) {
  if (t.kind === 'task') return t.task ? `<span class="chip tmark ${esc(t.status)}">${MARK(t.status)}</span>` : `<span class="chip gearchip">${ICON.spark}</span>`;
  if (t.kind === 'settings') return `<span class="chip gearchip">${ICON.gear}</span>`;
  if (t.kind === 'home') return `<span class="chip gearchip">${ICON.home}</span>`;
  if (t.kind === 'term') return '<span class="chip termchip">›</span>';
  if (t.kind === 'memo') return `<span class="chip gearchip">${ICON.memo}</span>`;
  if (t.kind === 'note') return `<span class="chip gearchip">${ICON.memo}</span>`;
  if (t.kind === 'connection') return chip(t);
  // A page of a connection shows the connection's icon, as in the left panel; others, their own.
  if ((t.conn || t.kind === 'app') && (t.icon || t.letter)) return chip(t);
  if (t.favicon) return `<span class="chip fav"><img src="${esc(t.favicon)}" alt=""></span>`;
  return `<span class="chip gearchip">${ICON.web.replace('width="16" height="16"', 'width="13" height="13"')}</span>`;
}
function renderTabs() {
  $('tabs').innerHTML = S.tabs.map((t) => `<div class="tabw ${t.id === S.active ? 'on' : ''} ${t.pinned ? 'pin' : ''}" data-id="${esc(t.id)}" data-kind="${esc(t.kind)}" title="${esc(t.title)}">
    <button class="tabb" data-select="${esc(t.id)}">${tabLead(t)}<span class="t">${esc(t.title || 'Loading…')}</span>${t.busy && t.id !== S.active ? '<span class="busy" title="Agent working"></span>' : ''}${t.ask ? '<span class="tabask" title="Waiting for you"></span>' : ''}</button>
    ${t.kind === 'home' ? '' : `<button class="tabx" data-close="${esc(t.id)}" aria-label="Close tab">${ICON.x}</button>`}
  </div>`).join('');
  // The +: a new task, with this connection checked; among pages not connected, a blank page.
  const c = S.conns.find((x) => x.id === S.src);
  const b = $('newTab');
  b.hidden = S.src === 'settings';
  b.title = S.src === 'loose' ? 'New tab (⌘T)' : c ? `New task with ${c.name} (⌘N)` : 'New task (⌘N)';
  b.setAttribute('aria-label', b.title);
}

/* ---------- Toolbar ---------- */
let editing = false;
function renderBar() {
  const t = S.cur;
  const web = t && t.kind === 'web';
  $('bar').hidden = !web;
  if (!web) return;
  $('back').disabled = !t.back;
  $('fwd').disabled = !t.fwd;
  const ch = $('addrChip');
  // The page's own icon; else its connection's; else the connection's letter.
  const img = t.favicon || t.icon;
  if (img) { ch.className = 'chip fav'; ch.style.background = ''; ch.innerHTML = `<img src="${esc(img)}" alt="">`; }
  else if (t.letter) { ch.className = 'chip'; ch.style.background = t.color; ch.style.color = t.fg || '#fff'; ch.textContent = t.letter; }
  else { ch.className = 'chip gearchip'; ch.style.background = ''; ch.innerHTML = ICON.web.replace('width="16" height="16"', 'width="13" height="13"'); }
  if (!editing) {
    let host = '', rest = '';
    if (t.url === 'about:blank') host = '';
    else { try { const u = new URL(t.url); host = u.host; rest = (u.pathname === '/' ? '' : u.pathname) + u.search; } catch (e) { host = t.url; } }
    $('addrHost').textContent = host;
    $('addrPath').textContent = rest;
  }
  const n = t.note;
  const live = n && Date.now() - n.at < 15000 && t.busy;
  $('agentPill').hidden = !live;
  if (live) $('agentText').textContent = `${n.who} is using this tab · ${n.label}${n.task ? ` · “${n.task}”` : ''}`;
  // A connection's page: Auto (agents can use it) or Manual (you drive it; see tabs.js).
  const mp = $('modePill'), onSite = t.kind === 'web' && !!t.conn && /^https?:/.test(t.url || '');
  mp.hidden = !onSite;
  mp.className = 'mode-pill' + (t.manual ? ' manual' : '');
  mp.textContent = t.manual ? 'Manual' : 'Auto';
  mp.title = t.manual ? 'You’re driving: agents can’t see or use this page. Click for Auto.' : 'Agents can use this page. Click to drive it yourself.';
  mp.dataset.manual = t.manual ? '0' : '1';
  mp.dataset.tab = t.id;
  $('handBack').hidden = !(onSite && t.handBack);
  $('handBack').dataset.tab = t.id;
  const b = $('addrConn');
  b.hidden = t.url === 'about:blank';
  if (t.conn) { b.className = 'addr-conn'; b.textContent = t.connName; b.dataset.conn = t.conn; delete b.dataset.connect; b.title = 'Open connection'; }
  else { b.className = 'addr-conn connect'; b.textContent = 'Connect this site'; b.dataset.connect = t.id; delete b.dataset.conn; b.title = ''; }
}
function startEdit() {
  const t = S && S.cur;
  if (!t || t.kind !== 'web') return;
  editing = true;
  $('addrShow').hidden = true;
  const i = $('addrInput');
  i.hidden = false;
  i.value = t.url === 'about:blank' ? '' : t.url;
  i.focus();
  i.select();
}
function endEdit() {
  editing = false;
  $('addrInput').hidden = true;
  $('addrShow').hidden = false;
  if (S) renderBar();
}

function render() {
  if (!S) return;
  document.body.classList.toggle('dark', !!S.prefs.dark);
  document.body.classList.toggle('nolist', S.src === 'settings'); // Settings lists its own sections
  document.body.classList.toggle('nostrip', !!(S.cur && ['home', 'task', 'calendar', 'files', 'settings'].includes(S.cur.kind)));
  document.body.classList.toggle('small', S.prefs.uiText === 'small');
  document.body.classList.toggle('large', S.prefs.uiText === 'large');
  renderSide();
  renderTabs();
  renderBar();
}

/* ---------- Adding a connection ---------- */
// The address (and an API's sign-in), and in a line what it's for: the name comes from the address.
// Add and set it up starts the setup task: an agent signs in with you, looks around and writes the memo.
const A = { kind: 'web', auth: 'bearer' };
function field(id, label, opts) {
  const o = opts || {};
  return `<label for="${id}">${esc(label)}</label><input id="${id}" name="${id}" class="field ${o.mono ? 'mono' : ''}" ${o.type ? `type="${o.type}"` : ''} placeholder="${esc(o.ph || '')}" value="${esc(o.value || '')}" spellcheck="false" autocomplete="off">`;
}
function renderAdd(keep) {
  const f = $('addFields');
  const v = (id) => (keep && f.querySelector('#' + id) ? f.querySelector('#' + id).value : (A.prefill && A.prefill[id]) || '');
  for (const b of $('kindSeg').children) { const on = b.dataset.kind === A.kind; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
  let h = '';
  if (A.kind === 'web') {
    h += field('aUrl', 'Address', { mono: true, value: v('aUrl'), ph: 'admin.example.com' });
    h += `<div class="twin" id="aTwin" hidden></div>`;
    h += `<label for="aName" class="twinrow" hidden>Name</label><input id="aName" name="aName" class="field twinrow" hidden value="${esc(v('aName'))}" spellcheck="false" autocomplete="off">`;
  }
  else if (A.kind === 'api') {
    h += field('aBase', 'Base URL', { mono: true, value: v('aBase'), ph: 'https://api.example.com/v1' });
    h += `<span class="label">Sign-in</span><div class="seg small" id="authSeg">${[['bearer', 'Token'], ['header', 'Header'], ['basic', 'Basic'], ['aws', 'AWS key'], ['client', 'Client ID'], ['none', 'None']].map(([k, l]) => `<button type="button" data-auth="${k}" class="${A.auth === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (A.auth === 'header') h += field('aHeader', 'Header', { mono: true, value: v('aHeader') || 'X-API-Key' });
    if (A.auth === 'bearer' || A.auth === 'header') h += field('aToken', 'Token', { mono: true, type: 'password', value: v('aToken') });
    if (A.auth === 'basic') h += field('aUser', 'Username', { value: v('aUser') }) + field('aPass', 'Password', { type: 'password', value: v('aPass') });
    if (A.auth === 'client') h += field('aTokenUrl', 'Token address', { mono: true, value: v('aTokenUrl'), ph: 'https://…/oauth/token' }) + field('aUser', 'Client ID', { mono: true, value: v('aUser') }) + field('aPass', 'Client secret', { mono: true, type: 'password', value: v('aPass') }) + field('aHeader', 'Send it as', { mono: true, value: v('aHeader'), ph: 'Authorization (Bearer)' });
    if (A.auth === 'aws') h += field('aUser', 'Access key ID', { mono: true, value: v('aUser'), ph: 'AKIA…' }) + field('aPass', 'Secret access key', { mono: true, type: 'password', value: v('aPass') });
  } else {
    h += field('aHost', 'Address', { mono: true, value: v('aHost'), ph: 'deploy@10.0.4.21' });
    h += `<span></span><label class="check"><input type="checkbox" id="aProd" ${keep && f.querySelector('#aProd') && f.querySelector('#aProd').checked ? 'checked' : ''}> Production: ask before changes</label>`;
  }
  h += field('aFor', 'Used for', { value: v('aFor'), ph: 'Optional' });
  f.innerHTML = h;
  if (A.kind === 'web') twinCheck();
  $('addHint').textContent = {
    web: 'You sign in once, then an agent writes its memo.',
    api: 'The token is kept in your vault.',
    ssh: 'You sign in once, then an agent writes its memo.',
  }[A.kind];
}
// A site there is a connection for already: this one is another account. It gets a name of its own
// and its own sign-in, so the other stays signed in as it was.
const siteOf = (u) => { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } };
function twinOf(url) {
  const h = siteOf(String(url || '').trim());
  if (!h) return null;
  const all = (S ? S.conns : []).filter((c) => c.kind === 'web' && (c.hosts || []).some((x) => h === x || h.endsWith('.' + x)));
  return all.find((c) => !c.own) || all[0] || null;
}
function twinCheck() {
  const t = twinOf(($('aUrl') || {}).value);
  const note = $('aTwin');
  if (!note) return;
  note.hidden = !t;
  for (const x of document.querySelectorAll('.twinrow')) x.hidden = !t;
  if (!t) return;
  note.innerHTML = `You already have <b>${esc(t.name)}</b>. This one can be another account.`;
  $('aName').placeholder = `${t.name} 2`;
}
function spec() {
  const val = (id) => (($(id) || {}).value || '').trim();
  const s = { kind: A.kind, usedFor: val('aFor') };
  if (A.kind === 'web') { s.url = val('aUrl'); if (twinOf(s.url) && val('aName')) s.name = val('aName'); }
  else if (A.kind === 'api') Object.assign(s, { baseUrl: val('aBase'), authType: A.auth, authHeader: val('aHeader'), tokenUrl: val('aTokenUrl'), token: ($('aToken') || {}).value || '', username: val('aUser'), password: ($('aPass') || {}).value || '' });
  else {
    // user@host:port, the user and port optional
    const m = val('aHost').replace(/^ssh\s+/, '').match(/^(?:([^@\s]+)@)?([^:\s@]+)(?::(\d+))?$/) || [];
    Object.assign(s, { host: m[2] || val('aHost'), user: m[1] || '', port: Number(m[3]) || 22, production: !!($('aProd') || {}).checked });
  }
  return s;
}
function openAdd(prefill) {
  const p = prefill || {};
  A.kind = p.kind || 'web';
  A.auth = 'bearer';
  A.prefill = { aUrl: p.url || '' };
  $('addError').hidden = true;
  $('modal').hidden = false;
  document.body.classList.add('over');
  api.invoke('overlay', { on: true, keep: true });
  renderAdd(false);
  setTimeout(() => { const i = $('addFields').querySelector('input'); if (i) i.focus(); }, 30);
}
function closeAdd() {
  $('modal').hidden = true;
  document.body.classList.remove('over');
  api.invoke('overlay', { on: false });
}
$('kindSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-kind]');
  if (!b || b.dataset.kind === A.kind) return;
  A.kind = b.dataset.kind;
  A.prefill = { aFor: (($('aFor') || {}).value || '') };
  renderAdd(false);
  const i = $('addFields').querySelector('input');
  if (i) i.focus();
});
$('addFields').addEventListener('click', (e) => {
  const b = e.target.closest('[data-auth]');
  if (b) { A.auth = b.dataset.auth; renderAdd(true); }
});
$('addClose').addEventListener('click', closeAdd);
$('addCancel').addEventListener('click', closeAdd);
$('modal').addEventListener('mousedown', (e) => { if (e.target === $('modal')) closeAdd(); });
async function add(setup) {
  const s = Object.assign(spec(), { setup });
  $('addOk').disabled = true;
  try {
    await api.invoke('conn-add', s);
    closeAdd();
  } catch (err) {
    $('addError').textContent = String(err.message || err).replace(/^Error invoking remote method 'ui': (Error: )?/, '');
    $('addError').hidden = false;
  } finally { $('addOk').disabled = false; }
}
$('addForm').addEventListener('submit', (e) => { e.preventDefault(); if (SUG.open && SUG.i >= 0) { pickSug(SUG.i); return; } add(true); });

/* Suggestions under the website address: type a name ("linkedin"), pick the site. */
const SUG = { list: [], i: -1, open: false, timer: null, q: '' };
function sugBox() {
  let b = $('aSug');
  const inp = $('aUrl');
  if (!b && inp) { b = document.createElement('div'); b.id = 'aSug'; b.className = 'sug'; b.setAttribute('role', 'listbox'); inp.parentNode.insertBefore(b, inp.nextSibling); }
  return b;
}
function renderSug() {
  const b = sugBox();
  if (!b) return;
  SUG.open = SUG.list.length > 0 && document.activeElement === $('aUrl');
  b.hidden = !SUG.open;
  if (!SUG.open) return;
  const inp = $('aUrl');
  b.style.left = inp.offsetLeft + 'px'; b.style.top = (inp.offsetTop + inp.offsetHeight + 4) + 'px'; b.style.width = inp.offsetWidth + 'px';
  b.innerHTML = SUG.list.map((s, i) => `<button type="button" class="sugi ${i === SUG.i ? 'on' : ''}" data-sug="${i}" role="option">`
    + `<span class="chip fav">${s.icon ? `<img src="${esc(s.icon)}" alt="">` : ICON.web.replace('width="16" height="16"', 'width="13" height="13"')}</span>`
    + `<span class="sh">${esc(s.host)}</span><span class="st">${esc(s.added ? `Added as ${s.added}` : s.title || (s.from === 'guess' ? 'Your guess' : ''))}</span></button>`).join('');
}
function pickSug(i) {
  const s = SUG.list[i];
  if (!s) return;
  $('aUrl').value = s.address;
  SUG.list = []; SUG.i = -1; renderSug();
  twinCheck();
  const next = twinOf(s.address) ? $('aName') : $('aFor'); if (next) next.focus();
}
document.addEventListener('input', (e) => {
  if (e.target.id !== 'aUrl') return;
  twinCheck();
  const q = e.target.value.trim();
  clearTimeout(SUG.timer);
  if (q.length < 2) { SUG.list = []; renderSug(); return; }
  SUG.timer = setTimeout(async () => {
    SUG.q = q;
    let list = [];
    try { list = await api.invoke('site-suggest', q); } catch (err) { list = []; }
    if (SUG.q !== q || ($('aUrl') || {}).value.trim() !== q) return; // typed on meanwhile
    SUG.list = list; SUG.i = list.length ? 0 : -1; renderSug();
  }, 140);
});
document.addEventListener('keydown', (e) => {
  if (e.target.id !== 'aUrl' || !SUG.open) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); SUG.i = (SUG.i + (e.key === 'ArrowDown' ? 1 : SUG.list.length - 1)) % SUG.list.length; renderSug(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); SUG.list = []; renderSug(); }
  else if ((e.key === 'Tab' || e.key === 'Enter') && SUG.i >= 0) { e.preventDefault(); e.stopPropagation(); pickSug(SUG.i); }
}, true);
document.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-sug]'); if (b) { e.preventDefault(); pickSug(Number(b.dataset.sug)); } });
document.addEventListener('focusout', (e) => { if (e.target.id === 'aUrl') setTimeout(renderSug, 0); });
$('addOnly').addEventListener('click', () => add(false));

/* ---------- Doing things ---------- */
document.addEventListener('click', async (e) => {
  const q = (sel) => e.target.closest(sel);
  let el;
  if ((el = q('[data-rmenu]'))) { e.stopPropagation(); if (menuOn(el.dataset.rmenu, el.dataset.rid)) closeMenu(); else { RM.kind = el.dataset.rmenu; RM.id = el.dataset.rid; RM.confirm = false; renderSide(); } return; }
  if ((el = q('[data-ract]'))) { if (!el.disabled) rowAct(el.dataset.ract); return; }
  if (q('.renaming')) return;
  if ((el = unitOf(e.target)) && (e.metaKey || e.shiftKey)) { e.preventDefault(); pickUnit(el, e.shiftKey); return; }
  if (SEL.size && !q('#sideToast')) { SEL.clear(); selAnchor = ''; renderSide(); }
  if ((el = q('[data-connect]'))) { e.stopPropagation(); api.invoke('connect-tab', el.dataset.connect); return; }
  if ((el = q('#modePill'))) { e.stopPropagation(); api.invoke('tab-manual', { id: el.dataset.tab, on: el.dataset.manual === '1' }); return; }
  if ((el = q('#handBack'))) { e.stopPropagation(); api.invoke('tab-manual', { id: el.dataset.tab, on: false, back: true }); return; }
  if ((el = q('[data-close]'))) { api.invoke('tab-close', el.dataset.close); return; }
  if ((el = q('[data-select]'))) { api.invoke('tab-select', el.dataset.select); return; }
  if (q('#wsBtn')) { WSM.open = !WSM.open; WSM.edit = ''; WSM.err = ''; renderWs(); return; }
  if ((el = q('[data-ws]'))) { const id = el.dataset.ws; wsClose(); if (id !== S.ws.cur) api.invoke('ws-switch', id); return; }
  if (q('#wsNew')) { WSM.edit = 'new'; renderWs(); return; }
  if (q('#wsManage')) { wsClose(); api.invoke('ws-manage'); return; }
  if ((el = q('.rbtn[data-sec]'))) { RAIL.sec = el.dataset.sec; closeMenu(); renderSide(); return; }
  if ((el = q('.sectog'))) { const sec = el.dataset.sec; S.prefs = await api.invoke('side-closed', { sec, closed: !((S.prefs || {}).sideClosed || {})[sec] }); renderSide(); return; }
  if (q('#addApp')) { api.invoke('show-src', 'allapps'); return; }
  if (q('#moreConns')) { SHOW.conns = !SHOW.conns; renderSide(); return; }
  if (q('#moreTasks')) { SHOW.tasks = !SHOW.tasks; renderSide(); return; }
  if (q('#newTaskSide')) { api.invoke('task-new', ''); return; }
  if (q('#pylPath')) { api.invoke('cli-quick'); return; }
  if (q('#updNow')) { const b = q('#updNow'); b.disabled = true; b.querySelector('.name').textContent = 'Restarting…'; api.invoke('update-now'); return; }
  if ((el = q('[data-svc]'))) { const k = el.dataset.svc; S.prefs = await api.invoke('svc-open', { svc: k, open: !((S.prefs || {}).svcOpen || {})[k] }); renderSide(); return; }
  if ((el = q('[data-task]'))) { api.invoke('open-task', el.dataset.task); return; }
  if ((el = q('[data-src]'))) { api.invoke('show-src', el.dataset.src); return; }
  if ((el = q('[data-conn]'))) { api.invoke('open-conn', el.dataset.conn); return; }
  if (q('#addConn') || q('#emptyAdd')) { openAdd(); return; }
  if (q('#newTab')) { api.invoke('strip-plus'); return; }
  if (q('#back')) api.invoke('back');
  else if (q('#fwd')) api.invoke('forward');
  else if (q('#reload')) api.invoke('reload');
  else if (q('#addrShow') || q('#addrChip')) startEdit();
});
// Middle-click closes a tab.
$('tabs').addEventListener('auxclick', (e) => { const w = e.target.closest('.tabw'); if (w && e.button === 1 && w.dataset.kind !== 'home') api.invoke('tab-close', w.dataset.id); });
$('addrInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const v = e.target.value.trim(); endEdit(); if (v) api.invoke('navigate', v); }
  if (e.key === 'Escape') endEdit();
});
$('addrInput').addEventListener('blur', endEdit);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('modal').hidden) closeAdd(); });

api.on('pyl', (st) => { S = st; render(); });
api.on('prefs', (p) => { if (S) { S.prefs = p; render(); } });
api.on('add-conn', (p) => openAdd(p));
api.on('focus-address', startEdit);
// The agent's note on a tab fades after a few seconds.
setInterval(() => { if (S) renderBar(); }, 1000);
api.invoke('state').then((st) => { S = st; render(); });
