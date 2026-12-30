'use strict';
// The window's own layer: the panel of sources (Home, connections, tasks, pages not connected,
// Settings), the chosen source's tabs, a website tab's toolbar, and the dialog for
// adding a connection. Everything it knows comes from the main process as one state.
const api = window.browser;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let S = null;
// Draw only what changed: an open menu keeps its place (and doesn't appear again), a row its hover,
// a caret its beat, however often Pylon's state comes in.
// The keyboard's place stays where it was: on the same button, drawn again.
function put(el, html) {
  if (el._h === html) return false;
  const a = document.activeElement, data = (b) => [...b.attributes].filter((x) => x.name.startsWith('data-')).map((x) => `${x.name}=${x.value}`).join(' ');
  const at = a && a.tagName === 'BUTTON' && el.contains(a) ? data(a) : '';
  el._h = html; el.innerHTML = html;
  if (at) { const b = [...el.querySelectorAll('button')].find((x) => data(x) === at); if (b) b.focus({ preventScroll: true }); }
  return true;
}
// A menu leaving fades out: a copy of it, as the real one is gone at once.
function fadeOut(m, where) {
  const g = m.cloneNode(true);
  g.removeAttribute('id'); g.classList.add('leaving'); g.inert = true; g.setAttribute('aria-hidden', 'true');
  (where || document.body).appendChild(g);
  setTimeout(() => g.remove(), 100);
}
// The side panel's menus from the keyboard, as the pages' menus (ui.menu): arrows move, Home and
// End jump, Enter picks, Escape closes and goes back to the button.
document.addEventListener('keydown', (e) => {
  const m = $('rowSub') && $('rowSub').contains(document.activeElement) ? $('rowSub') : $('rowMenu') || document.querySelector('.wsmenu:not(.leaving)');
  if (!m || e.target.tagName === 'INPUT') return;
  const list = [...m.querySelectorAll('button:not(:disabled)')], i = list.indexOf(document.activeElement);
  const to = { ArrowDown: list[i + 1] || list[0], ArrowUp: i < 0 ? list[list.length - 1] : list[i - 1] || list[list.length - 1], Home: list[0], End: list[list.length - 1] }[e.key];
  if (to) { e.preventDefault(); to.focus(); }
});

const ICON = {
  asks: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3.5h10c.6 0 1 .4 1 1v6c0 .6-.4 1-1 1H8.5L5.5 14v-2.5H3c-.6 0-1-.4-1-1v-6c0-.6.4-1 1-1z"/><path d="M6.7 6.4a1.35 1.35 0 1 1 1.9 1.25c-.4.2-.6.45-.6.85M8 9.7h.01"/></svg>',
  web: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 2.2 2 9.8 0 12M8 2c-2 2.2-2 9.8 0 12"/></svg>',
  api: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.5c-1.4 0-2 .7-2 1.9v1.8c0 .9-.5 1.6-1.5 1.8 1 .2 1.5.9 1.5 1.8v1.8c0 1.2.6 1.9 2 1.9M10 2.5c1.4 0 2 .7 2 1.9v1.8c0 .9.5 1.6 1.5 1.8-1 .2-1.5.9-1.5 1.8v1.8c0 1.2-.6 1.9-2 1.9"/></svg>',
  ssh: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2"/><path d="M4.8 6.3l2 1.7-2 1.7M8.6 10h2.8"/></svg>',
  gear: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M8.00 2.00L8.39 2.09L8.75 2.32L9.06 2.65L9.34 3.00L9.60 3.29L9.88 3.47L10.20 3.54L10.59 3.52L11.03 3.47L11.49 3.46L11.91 3.54L12.24 3.76L12.46 4.09L12.54 4.51L12.53 4.97L12.48 5.41L12.46 5.80L12.53 6.12L12.71 6.40L13.00 6.66L13.35 6.94L13.68 7.25L13.91 7.61L14.00 8.00L13.91 8.39L13.68 8.75L13.35 9.06L13.00 9.34L12.71 9.60L12.53 9.88L12.46 10.20L12.48 10.59L12.53 11.03L12.54 11.49L12.46 11.91L12.24 12.24L11.91 12.46L11.49 12.54L11.03 12.53L10.59 12.48L10.20 12.46L9.88 12.53L9.60 12.71L9.34 13.00L9.06 13.35L8.75 13.68L8.39 13.91L8.00 14.00L7.61 13.91L7.25 13.68L6.94 13.35L6.66 13.00L6.40 12.71L6.12 12.53L5.80 12.46L5.41 12.48L4.97 12.53L4.51 12.54L4.09 12.46L3.76 12.24L3.54 11.91L3.46 11.49L3.47 11.03L3.52 10.59L3.54 10.20L3.47 9.88L3.29 9.60L3.00 9.34L2.65 9.06L2.32 8.75L2.09 8.39L2.00 8.00L2.09 7.61L2.32 7.25L2.65 6.94L3.00 6.66L3.29 6.40L3.47 6.12L3.54 5.80L3.52 5.41L3.47 4.97L3.46 4.51L3.54 4.09L3.76 3.76L4.09 3.54L4.51 3.46L4.97 3.47L5.41 3.52L5.80 3.54L6.12 3.47L6.40 3.29L6.66 3.00L6.94 2.65L7.25 2.32L7.61 2.09L8.00 2.00z"/><circle cx="8" cy="8" r="2"/></svg>',
  home: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.5L8 3l5.5 4.5V13h-11z"/></svg>',
  x: '<svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8"/></svg>',
};
ICON.apps = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.5"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1.5"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1.5"/><rect x="9" y="9" width="4.5" height="4.5" rx="1.5"/></svg>';
ICON.plug = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2v3M10.5 2v3M3 5h10v2a5 5 0 0 1-10 0zM8 12v2"/></svg>';
ICON.cog = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M14.2 8h-1.6M3.4 8H1.8M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1M12.4 12.4l-1.1-1.1M4.7 4.7L3.6 3.6"/></svg>';
ICON.spark = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8l1.5 4.7 4.7 1.5-4.7 1.5L8 14.2l-1.5-4.7L1.8 8l4.7-1.5z"/></svg>';
ICON.memo = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 1.8h6l3 3v9.4H4z"/><path d="M10 1.8v3h3M6.2 8h4.6M6.2 10.6h4.6"/></svg>';
ICON.plus = '<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9"/></svg>';
// A connection's mark: its site's icon when it has one, else its letter on its color.
// A site's icon that doesn't load (many name one they don't have): its letter, never a broken picture.
const NOICON = new Set();
const chip = (o) => (o && o.icon && !NOICON.has(o.iconSmall || o.icon) ? `<span class="chip fav"><img src="${esc(o.iconSmall || o.icon)}" alt=""></span>` : o && o.letter ? `<span class="chip" style="background:${esc(o.color)};color:${esc(o.fg || '#fff')}">${esc(o.letter)}</span>` : '');

/* ---------- Left ---------- */
// Home, Apps and Connections as rows that open their pages; then every task, none hidden.
const MARK = (status) => (status === 'running' ? '<i></i>' : status === 'needs' ? '<b></b>' : '<s></s>');
// One status cue, the same for tasks and connections, at the right of the row: a blinking cursor
// while it's working, an orange dot when it needs you, a blue dot when a task finished and you
// haven't opened it yet (red when it failed). Nothing when there's nothing to say.
const CUE = { running: ['run', 'Working'], needs: ['needs', 'Needs you'], done: ['new', 'Done, not opened'], failed: ['bad', 'Failed, not opened'] };
const cue = (k, title) => (k && CUE[k] ? `<span class="cue ${CUE[k][0]}" title="${esc(title || CUE[k][1])}"></span>` : '');
/* A row's ⋯ (on hover, where its status cue is): a menu of what to do with it. Rename happens in
   the row itself; removing or deleting asks in the menu. */
const RM = { kind: '', id: '', confirm: false };
const RN = { kind: '', id: '', value: '', err: '', fresh: false };
const DOTS = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';
const MI = {
  pen: '<path d="M10.5 2.5l3 3-8 8h-3v-3z"/>',
  plus: '<path d="M8 2.5v11M2.5 8h11"/>',
  tick: '<path d="M3 8.5 6.5 12 13 4.5"/>',
  check: '<path d="M13.5 8a5.5 5.5 0 1 1-1.61-3.89L13.5 5.5M13.5 2.5v3h-3"/>',
  go: '<path d="M3.5 12.5l9-9M5.5 3.5h7v7"/>',
  term: '<path d="M3 4l4 4-4 4M8.5 12H13"/>',
  copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="2"/><path d="M10.5 5.5v-1a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h1"/>',
  trash: '<path d="M3 4.5h10M6 4.5V4a2 2 0 0 1 4 0v.5M4 4.5l.55 7.65A2 2 0 0 0 6.55 14h2.9a2 2 0 0 0 2-1.85L12 4.5"/>',
  plug: '<path d="M5.5 2v3M10.5 2v3M3 5h10v2a5 5 0 0 1-10 0zM8 12v2"/>',
  memo: '<path d="M5 2h4.5L13 5.5V12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM6 8h4M6 10.5h4"/>',
  box: '<path d="M8 2.2l5 2.9v5.8l-5 2.9-5-2.9V5.1zM3 5.1l5 2.9 5-2.9M8 8v5.8"/>',
  pylon: '<path d="M8 1.7 3.1 8 8 14.3 12.9 8z"/><path d="M3.1 8 8 9.8 12.9 8"/>', // Pylon's own mark: the project whose agents change it
  chat: '<path d="M4 2.5h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7.5L4.5 14v-2.5H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z"/>',
  agent: '<circle cx="8" cy="4.5" r="2.5"/><path d="M3 14a5 4.5 0 0 1 10 0"/>',
  archive: '<rect x="2" y="3" width="12" height="3" rx="1"/><path d="M3 6v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V6M6.5 9h3"/>',
  stop: '<rect x="3.5" y="3.5" width="9" height="9" rx="2"/>',
  again: '<path d="M2.5 8a5.5 5.5 0 0 1 9.39-3.89L13.5 5.5M13.5 2.5v3h-3M13.5 8a5.5 5.5 0 0 1-9.39 3.89L2.5 10.5M2.5 13.5v-3h3"/>',
  pin: '<path d="M5 2h6M6 2v4.5L3.5 9v1.5h9V9L10 6.5V2M8 10.5V14"/>',
  folder: '<path d="M2 5a2 2 0 0 1 2-2h2l2 2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/>',
  mac: '<rect x="2" y="2.5" width="12" height="8.5" rx="2"/><path d="M8 11v2.5M5.5 13.5h5"/>',
  code: '<path d="M6 4 2 8l4 4M10 4l4 4-4 4"/>',
};
const menuOn = (kind, id) => RM.kind === kind && RM.id === id;
const dots = (kind, id) => `<span class="rdots ${menuOn(kind, id) ? 'open' : ''}" role="button" data-rmenu="${kind}" data-rid="${esc(id)}" aria-label="More" title="More"><span>${DOTS}</span></span>`;
function renameRow(cls, lead) {
  return `<div class="${cls} renaming">${lead}<input class="rname" id="rnInput" value="${esc(RN.value)}" spellcheck="false" autocomplete="off" aria-label="Name"></div>${RN.err ? `<div class="rerr">${esc(RN.err)}</div>` : ''}`;
}
function menuItems() {
  const mi = (act, ic, label, extra) => `<button class="wsi ${act === 'remove' ? 'red' : ''}" role="menuitem" data-ract="${act}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MI[ic]}</svg><span class="name">${esc(label)}</span>${extra ? `<span class="k">${esc(extra)}</span>` : ''}</button>`;
  const sep = '<div class="sep"></div>';
  if (RM.kind === 'multi') return multiItems(mi, sep);
  if (RM.kind === 'new') return mi('new-ws', 'folder', 'New workspace') + mi('new-project', 'box', 'New project') + mi('new-agent', 'chat', 'New agent') + mi('new-conn', 'plug', 'New connection') + sep + mi('device', 'mac', 'Connect a device…'); // the + at the top
  if (RM.kind === 'svc') return mi('rename', 'pen', 'Rename');
  if (RM.kind === 'conn') {
    const c = S.conns.find((x) => x.id === RM.id);
    if (!c) return '';
    if (RM.confirm) return `<div class="conf">Remove <b>${esc(c.name)}</b>? ${c.kind === 'app' ? 'Its data on this Mac is deleted. You can get it again.' : 'Its sign-in and memo are deleted.'}</div><div class="cb"><button class="r" data-ract="remove-yes">Remove</button><button class="q" data-ract="cancel">Cancel</button></div>`;
    if (c.kind === 'app') return mi('unpin', 'pin', 'Remove from sidebar') + (c.fromCatalog ? sep + mi('remove', 'trash', 'Remove…') : '');
    const go = c.kind === 'web' ? (c.state === 'needs' ? ['check', 'Sign in'] : ['go', 'Open']) : c.kind === 'ssh' ? ['term', 'Open terminal'] : ['check', 'Check'];
    return mi('rename', 'pen', 'Rename') + mi('go', go[0], go[1]) + mi('copy', 'copy', 'Copy pyl name', c.id) + sep + mi('remove', 'trash', 'Remove…');
  }
  const conf = (text, act, label) => `<div class="conf">${text}</div><div class="cb"><button class="r" data-ract="${act}">${label}</button><button class="q" data-ract="cancel">Cancel</button></div>`;
  if (RM.kind === 'ws') {
    const w = S.ws && S.ws.list.find((x) => x.id === RM.id);
    if (!w) return '';
    if (RM.confirm) return conf(`Archive <b>${esc(w.name)}</b>? It leaves the list with its agents and tasks. Nothing is deleted: its folder stays where it is, and Settings › Archived brings it back.`, 'ws-archive-yes', 'Archive');
    return mi('agent-new', 'plus', 'New agent here') + mi('project-new', 'box', 'New project here') + mi('rename', 'pen', 'Rename') + mi('ws-conns', 'plug', 'Connections') + mi('ws-memory', 'memo', 'Memory') + mi('ws-reveal', 'folder', 'Show in Finder')
      + (S.ws.list.length > 1 ? sep + mi('delete', 'archive', 'Archive workspace…') : '');
  }
  if (RM.kind === 'project') {
    const p = projectBy(RM.id);
    if (!p) return '';
    if (p.there) return RM.confirm ? conf(`Archive <b>${esc(p.name)}</b>? It leaves the list with its agents, and ${esc(p.there.from)} would have to invite you again. Your conversations are kept in Settings › Archived.`, 'project-archive-yes', 'Archive') : mi('delete', 'archive', 'Archive project…');
    if (RM.confirm) return conf(`Archive <b>${esc(p.name)}</b>? It leaves the list with its agents. Nothing is deleted: its files and changes are kept, and Settings › Archived brings it back.`, 'project-archive-yes', 'Archive');
    return mi('project-agent', 'plus', 'New agent here') + mi('rename', 'pen', 'Rename') + mi('project-reveal', 'folder', 'Show in Finder') + sep + mi('delete', 'archive', 'Archive project…');
  }
  if (RM.kind === 'file') {
    const x = fileOf(RM.id);
    return x ? mi('file-pin', 'pin', x.pin ? 'Unpin' : 'Pin') + mi('rename', 'pen', 'Rename') + (x.kind === 'design' ? '' : mi('file-reveal', 'folder', 'Show in Finder')) : '';
  }
  const t = (S.tasks || []).find((x) => x.id === RM.id);
  if (!t) return '';
  if (RM.kind === 'agent') {
    if (RM.confirm) return conf(`Archive <b>${esc(t.title)}</b>? It leaves the list${(S.tasks || []).some((x) => x.parent === t.id) ? ', with the agents under it' : ''}. Nothing is deleted: its conversation, memory and files are kept.`, 'delete-yes', 'Archive');
    const subm = (act, label) => `<button class="wsi${RM.sub === act ? ' on' : ''}" role="menuitem" aria-haspopup="menu" aria-expanded="${RM.sub === act}" data-ract="step:${act}" data-sub="${act}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MI[act === 'move' ? 'go' : act === 'project' ? 'box' : 'agent']}</svg><span class="name">${esc(label)}</span><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg></button>`;
    return mi('rename', 'pen', 'Rename') + mi('agent-memory', 'memo', 'Memory') + mi('files', 'folder', 'Show files')
      + (S.ws.list.length > 1 ? subm('move', 'Move to workspace') : '') + (ownProjects(t.ws).length && !t.assistant ? subm('project', 'Put in a project') : '') + subm('under', 'Put under an agent') + mi('agent-sub', 'plus', 'New agent under it')
      + sep + mi('delete', 'archive', 'Archive agent…');
  }
  return '';
}
// A menu open in the sidebar may reach over the page, which is drawn above this window: while
// it's open, this window's layer goes on top (see-through where it draws nothing).
// Pylon busy: it can't put this layer on top at once, and the page would cover part of the menu. So the
// menu waits for its word a moment, and then opens inside the panel instead, whole.
let menuUp = false, menuAt = ''; // where it opens: '' not known yet, 'over' the page, 'in' the panel
function menuOver(on) {
  if (on === menuUp) return;
  menuUp = on; menuAt = '';
  const dialog = !$('modal').hidden || !$('agModal').hidden || !$('wsModal').hidden;
  document.body.classList.toggle('over', on || dialog);
  if (!on && dialog) return; // a dialog still wants the layer on top
  const done = api.invoke('overlay', { on, keep: true });
  if (!on) return;
  const at = (x) => { if (menuUp && !menuAt) { menuAt = x; renderRowMenu(); } };
  done.then(() => at('over')).catch(() => at('in'));
  setTimeout(() => at('in'), 120);
}
function renderRowMenu() {
  let m = $('rowMenu');
  const multi = RM.kind === 'multi' && SEL.size > 0;
  const row = !multi && RM.kind && document.querySelector(`[data-rmenu="${RM.kind}"][data-rid="${CSS.escape(RM.id)}"]`);
  const html = multi || row ? menuItems() : '';
  const nb = $('newBtn'), nu = RM.kind === 'new' && !!html; // lit while its menu is open, and no tooltip over it
  nb.classList.toggle('on', nu); nb.setAttribute('aria-expanded', nu); nb.title = nu ? '' : 'New';
  if (!html) { if (m) { fadeOut(m); m.remove(); } const f = $('rowSub'); if (f) f.remove(); menuOver(false); if (RM.kind) { RM.kind = ''; RM.id = ''; RM.confirm = false; } return; }
  menuOver(true);
  if (!m) { m = document.createElement('div'); m.id = 'rowMenu'; m.className = 'rowmenu'; m.setAttribute('role', 'menu'); document.body.appendChild(m); }
  put(m, html);
  m.classList.toggle('wide', multi && RM.step === 'confirm');
  m.classList.toggle('waits', !menuAt);
  const room = menuAt === 'in' ? $('side').getBoundingClientRect().right : window.innerWidth;
  if (multi) {
    const h = m.offsetHeight, w = m.offsetWidth;
    m.style.left = Math.max(8, Math.min(RM.at.x, room - w - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(RM.at.y, window.innerHeight - h - 8)) + 'px';
    renderSub();
    return;
  }
  // It starts at its button and goes on over the page, as any menu does.
  let r = row.getBoundingClientRect();
  if (!r.width) r = (row.closest('.row, .trow, .wsl') || row).getBoundingClientRect();
  const h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.left, room - m.offsetWidth - 8)) + 'px';
  m.style.top = (r.bottom + 4 + h > window.innerHeight - 8 ? Math.max(8, r.top - 4 - h) : r.bottom + 4) + 'px';
  renderSub();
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
  return h;
}
// Add to / Move to: the workspaces, in a submenu beside the item, open while the pointer is on it.
function subItems() {
  const ids = [...SEL], here = S.ws ? S.ws.cur : '', add = RM.sub === 'add';
  return (S.ws ? S.ws.list.filter((w) => w.id !== here) : []).map((w) => {
    const there = add && ids.every((id) => ((S.conns.find((c) => c.id === id) || {}).ws || []).includes(w.id));
    return `<button class="wsi" role="menuitem" data-ract="ws:${esc(w.id)}"${there ? ' disabled' : ''}>${mark(w.name, 'sm')}<span class="name">${esc(w.name)}</span>${there ? '<span class="k">Already there</span>' : ''}</button>`;
  }).join('');
}
function renderSub() {
  let f = $('rowSub');
  const m = $('rowMenu');
  const item = m && RM.sub && m.querySelector(`[data-sub="${RM.sub}"]`);
  if (!item || (RM.kind !== 'multi' && RM.kind !== 'agent') || RM.step === 'confirm') { if (f) f.remove(); return; }
  if (!f) { f = document.createElement('div'); f.id = 'rowSub'; f.className = 'rowmenu'; f.setAttribute('role', 'menu'); document.body.appendChild(f); }
  put(f, RM.kind === 'agent' ? agentSubItems() : subItems());
  const r = item.getBoundingClientRect(), mr = m.getBoundingClientRect(), w = f.offsetWidth, h = f.offsetHeight;
  const right = mr.right + 2 + w <= window.innerWidth - 8;
  f.style.left = (right ? mr.right + 2 : Math.max(8, mr.left - 2 - w)) + 'px';
  f.style.top = Math.max(8, Math.min(r.top - 4, window.innerHeight - h - 8)) + 'px';
}
// An agent's Move to workspace / Put under an agent: where it can go.
function agentSubItems() {
  const all = S.tasks || [], me = all.find((x) => x.id === RM.id);
  if (!me) return '';
  if (RM.sub === 'move') return S.ws.list.filter((w) => w.id !== me.ws).map((w) => `<button class="wsi" role="menuitem" data-ract="move:${esc(w.id)}">${mark(w.name, 'sm')}<span class="name">${esc(w.name)}</span></button>`).join('');
  if (RM.sub === 'project') return (me.project ? '<button class="wsi" role="menuitem" data-ract="project:"><span class="name">No project</span></button><div class="sep"></div>' : '')
    + ownProjects(me.ws).map((p) => `<button class="wsi" role="menuitem" data-ract="project:${esc(p.id)}"${p.id === me.project && !me.parent ? ' disabled' : ''}><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p.pylon ? MI.pylon : MI.box}</svg><span class="name">${esc(p.name)}</span>${p.id === me.project ? '<span class="k">Now</span>' : ''}</button>`).join('');
  const team = new Set([me.id]);
  for (let grew = true; grew;) { grew = false; for (const x of all) if (x.agent && team.has(x.parent) && !team.has(x.id)) { team.add(x.id); grew = true; } }
  const can = all.filter((x) => x.agent && x.ws === me.ws && !team.has(x.id));
  return (me.parent ? `<button class="wsi" role="menuitem" data-ract="under:"><span class="name">On its own</span></button><div class="sep"></div>` : '')
    + (can.length ? can.map((x) => `<button class="wsi" role="menuitem" data-ract="under:${esc(x.id)}"${x.id === me.parent ? ' disabled' : ''}>${mark(x.title, 'sm')}<span class="name">${esc(x.title)}</span>${x.id === me.parent ? '<span class="k">Now</span>' : ''}</button>`).join('') : '<div class="conf">No other agents in this workspace yet.</div>');
}
document.addEventListener('mouseover', (e) => {
  if ((RM.kind !== 'multi' && RM.kind !== 'agent') || !e.target.closest) return;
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
  if (act === 'newws') { closeMenu(); newWs(ids); return; }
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
const plainErr = (e) => String(e.message || e).replace(/^Error invoking remote method 'ui': (Error: )?/, '');
document.addEventListener('contextmenu', (e) => {
  const r = e.target.closest && e.target.closest('#tasks [data-file]');
  if (!r) return;
  e.preventDefault();
  Object.assign(RM, { kind: 'file', id: r.dataset.file, confirm: false, step: '', sub: '' });
  renderSide();
});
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
  const x = kind === 'file' ? fileOf(id) : kind === 'svc' ? (S.svcs || {})[id] && { name: S.svcs[id] } : kind === 'conn' ? S.conns.find((c) => c.id === id) : kind === 'ws' ? S.ws.list.find((w) => w.id === id) : kind === 'project' ? projectBy(id) : (S.tasks || []).find((t) => t.id === id);
  if (!x) return;
  RM.kind = ''; RM.id = ''; RM.confirm = false;
  Object.assign(RN, { kind, id, value: kind === 'task' || kind === 'agent' || kind === 'file' ? x.title : x.name, err: '', fresh: true });
  renderSide();
  sideKeys(true).then(() => { const i = $('rnInput'); if (i && document.activeElement !== i) { i.focus(); i.select(); } });
}
async function endRename(save) {
  if (!RN.kind || RN.busy) return;
  const { kind, id } = RN;
  const name = RN.value.replace(/\s+/g, ' ').trim();
  const was = kind === 'file' ? (fileOf(id) || {}).title : kind === 'svc' ? (S.svcs || {})[id] : kind === 'conn' ? (S.conns.find((c) => c.id === id) || {}).name : kind === 'ws' ? (S.ws.list.find((w) => w.id === id) || {}).name : kind === 'project' ? (projectBy(id) || {}).name : ((S.tasks || []).find((t) => t.id === id) || {}).title;
  if (save && name && name !== was) {
    RN.busy = true;
    try { await api.invoke(kind === 'file' ? 'shelf-rename' : kind === 'svc' ? 'svc-rename' : kind === 'conn' ? 'row-conn-rename' : kind === 'ws' ? 'ws-rename' : kind === 'project' ? 'project-rename' : 'row-task-rename', kind === 'svc' ? { svc: id, name } : { id, name }); }
    catch (err) { RN.busy = false; RN.err = String(err.message || err).replace(/^Error invoking remote method 'ui': (Error: )?/, ''); RN.fresh = true; renderSide(); return; }
    RN.busy = false;
  }
  RN.kind = ''; RN.id = ''; RN.err = '';
  renderSide();
  sideKeys(false);
}
async function rowAct(act) {
  if (RM.kind === 'multi') return multiAct(act);
  const { kind, id } = RM;
  const [ok, v] = act.split(':');
  const c = kind === 'conn' ? S.conns.find((x) => x.id === id) : null;
  if (act === 'rename') { startRename(kind, id); return; }
  if (act === 'remove' || act === 'delete') { RM.confirm = true; renderRowMenu(); return; }
  if (act.startsWith('step:')) { RM.sub = act.slice(5); renderRowMenu(); return; }
  const err = (e) => sideToast(String(e.message || e).replace(/^Error invoking remote method 'ui': (Error: )?/, ''));
  if (ok === 'move' && v) { closeMenu(); api.invoke('agent-move', { id, ws: v }).catch(err); return; }
  if (ok === 'project' && act.includes(':')) { closeMenu(); api.invoke('agent-project', { id, project: v || '' }).catch(err); return; }
  if (ok === 'under') { closeMenu(); api.invoke('agent-under', { id, parent: v || '' }).catch(err); return; }
  if (act === 'cancel') { RM.confirm = false; renderRowMenu(); return; }
  closeMenu();
  if (act === 'unpin') api.invoke('app-pin', { id, on: false });
  else if (act === 'go') api.invoke('row-conn-go', id);
  else if (act === 'copy') api.invoke('row-copy', id);
  else if (act === 'remove-yes') api.invoke(c && c.kind === 'app' ? 'app-remove' : 'row-conn-remove', id);
  else if (act === 'stop') api.invoke('row-task-stop', id);
  else if (act === 'files') api.invoke('row-task-files', id).catch(err);
  else if (act === 'file-pin') api.invoke('shelf-pin', { key: id, on: !(fileOf(id) || {}).pin }).catch(err);
  else if (act === 'file-reveal') api.invoke('shelf-reveal', { key: id }).catch(err);
  else if (act === 'delete-yes') api.invoke('row-task-delete', id);
  else if (act === 'agent-memory') api.invoke('agent-memory', id);
  else if (act === 'agent-sub') { const me = (S.tasks || []).find((x) => x.id === id); if (me) newAgent(me.ws, id); }
  else if (act === 'agent-new') newAgent(id, '');
  else if (act === 'project-new') newProject(id);
  else if (act === 'new-project') newProject(S.ws.cur);
  else if (act === 'project-agent') { const p = projectBy(id); if (p) newAgent(p.ws, '', '', p.id); }
  else if (act === 'project-reveal') api.invoke('project-reveal', id).catch(err);
  else if (act === 'project-archive-yes') api.invoke('project-archive', id).catch(err);
  else if (act === 'ws-memory') api.invoke('ws-memory', id);
  else if (act === 'ws-conns') api.invoke('conns-filter', id).then(() => api.invoke('show-src', 'allconns')); // its tab of Connections; the workspace shown stays
  else if (act === 'ws-reveal') api.invoke('ws-reveal', id);
  else if (act === 'new-ws') newWs();
  else if (act === 'new-agent') newAgent(S.ws.cur, '');
  else if (act === 'new-conn') openAdd();
  else if (act === 'device') deviceDialog('');
  else if (act === 'ws-archive-yes') api.invoke('ws-archive', id).catch(err);
}
document.addEventListener('input', (e) => { if (e.target.id === 'rnInput') { RN.value = e.target.value; if (RN.err) { RN.err = ''; const x = e.target.parentNode.nextElementSibling; if (x && x.classList.contains('rerr')) x.remove(); } } });
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'rnInput') {
    if (e.key === 'Enter') e.preventDefault();
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
    else return;
    const { kind, id } = RN;
    endRename(e.key === 'Enter').then(() => {
      const dots = !RN.kind && document.querySelector(`[data-rmenu="${kind}"][data-rid="${CSS.escape(id)}"]`);
      if (dots && dots.closest('button')) dots.closest('button').focus();
    });
    return;
  }
  if (e.key === 'Escape' && RM.kind) {
    e.stopPropagation();
    const { kind, id } = RM;
    closeMenu();
    const row = id && document.querySelector(`[data-rmenu="${kind}"][data-rid="${CSS.escape(id)}"]`);
    if (row) (row.closest('button') || row).focus();
  }
  else if (e.key === 'Escape' && SEL.size) { e.stopPropagation(); SEL.clear(); renderSide(); }
}, true);
document.addEventListener('focusout', (e) => { if (e.target.id === 'rnInput' && !RN.busy) setTimeout(() => { if (document.activeElement && document.activeElement.id === 'rnInput') return; endRename(true); }, 0); });
document.addEventListener('mousedown', (e) => { if (RM.kind && !e.target.closest('#rowMenu') && !e.target.closest('#rowSub') && !e.target.closest('[data-rmenu]')) closeMenu(); });
window.addEventListener('blur', () => { if (RM.kind) closeMenu(); });
$('side').addEventListener('scroll', () => { if (RM.kind) closeMenu(); }, true);
// Workspaces: each a label in the left panel you can fold, with its agents (a tree: an agent's team
// under it) and then its tasks. Its + makes an agent there; its ⋯ has the rest. The one shown (its
// apps and connections above) is the one you last opened something in, or clicked the name of.
const mark = (name, cls) => `<span class="ui-mark${cls ? ' ' + cls : ''}">${esc(([...String(name)][0] || '?').toUpperCase())}</span>`;
const CHEV = '<svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6l3.5 3.5L11.5 6"/></svg>';
const PLUS = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9"/></svg>';
let FOLD = new Set();
try { FOLD = new Set(JSON.parse(localStorage.getItem('pylon.fold') || '[]')); } catch (e) { /* none folded */ }
const fold = (id, on) => { if (on) FOLD.add(id); else FOLD.delete(id); localStorage.setItem('pylon.fold', JSON.stringify([...FOLD])); };
// The agents opened to the files they made (the arrow in the letter's place); Pylon remembers which.
const ic16 = (d, size) => `<svg width="${size || 14}" height="${size || 14}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const FICON = {
  note: '<rect x="3" y="2" width="10" height="12" rx="2"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/>',
  sheet: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6.5h12M6.5 6.5V13"/>',
  picture: '<rect x="2" y="3" width="12" height="10" rx="2"/><circle cx="5.5" cy="6.5" r="1"/><path d="M2.5 12 6 9l2 1.75L10.5 8 14 11"/>',
  design: '<path d="M4.5 2v9.5H14M2 4.5h9.5V14"/>',
  doc: '<path d="M5 2h4.5L13 5.5V12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM9.5 2v3.5H13"/>',
  folder: '<path d="M2 5a2 2 0 0 1 2-2h2l2 2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/>',
  pin: '<path d="M5 2h6M6 2v4.5L3.5 9v1.5h9V9L10 6.5V2M8 10.5V14"/>',
};
const fileOf = (key) => { for (const a of Object.values((S.files || {}).agents || {})) { const x = a.list.find((y) => y.key === key); if (x) return x; } return null; };
// Beside a workspace's name, as its + and ⋯: everything in it that's a file, on the Files page. Lit while that's open.
function filesBtn(w) {
  const p = (S.files || {}).page;
  return `<span class="wsplus wsfiles${p && p.ws === w.id && !p.of ? ' on' : ''}" role="button" data-filesof="${esc(w.id)}" aria-label="Files in ${esc(w.name)}" title="Files">${ic16(FICON.folder, 14)}</span>`;
}
function agentRow(t, depth) {
  // Lit for its conversation, and for its files on the Files page.
  const on = S.activeTask === t.id || !!(S.files && S.files.page && S.files.page.of === t.id);
  const title = t.status === 'needs' ? `Needs you${t.waiting ? ': ' + t.waiting : ''}` : t.status === 'running' ? 'Working' : '';
  const k = t.status === 'needs' ? 'needs' : t.status === 'running' ? 'running' : t.unseen && (t.status === 'done' || t.status === 'failed') ? t.status : '';
  const pad = `style="padding-left:${10 + depth * 16}px"`;
  const av = mark(t.title), own = !t.there; // (one of someone else's project stays where it is)
  if (RN.kind === 'agent' && RN.id === t.id) return renameRow('trow arow' + (on ? ' on' : ''), av).replace('class="trow', `${pad} class="trow`);
  return `<button class="trow arow ${on ? 'on' : ''} ${menuOn('agent', t.id) ? 'menu' : ''}" ${pad} ${own ? `draggable="true" data-agent="${esc(t.id)}" ` : ''}data-task="${esc(t.id)}" title="${esc(t.about || t.title)}">${av}<span class="name">${esc(t.title)}</span>${cue(k, title)}${own ? dots('agent', t.id) : ''}</button>`;
}
// A workspace's agents, each followed by its team, oldest first (an agent stays where you put it);
// Assistant, the one Pylon comes with, before them.
const projectBy = (id) => (S.projects || []).find((p) => p.id === id) || null;
const projectsOf = (ws) => (S.projects || []).filter((p) => p.ws === ws);
const ownProjects = (ws) => projectsOf(ws).filter((p) => !p.there); // not those of others, shared with the user: nobody is put on one here
// A project's row: a place, so a plain icon as Apps has, no letter and no working mark (docs/PROJECTS.md).
function projectRow(p) {
  const on = S.src === 'project:' + p.id, ico = `<span class="pico">${ic16(p.pylon ? MI.pylon : MI.box, 16)}</span>`;
  if (RN.kind === 'project' && RN.id === p.id) return renameRow('trow' + (on ? ' on' : ''), ico);
  return `<button class="trow prow ${on ? 'on' : ''} ${menuOn('project', p.id) ? 'menu' : ''}" data-project="${esc(p.id)}" title="${esc(p.name)}">${ico}<span class="name">${esc(p.name)}</span>${p.there ? `<span class="yof">${p.there.on ? `${esc(p.there.from)}’s` : 'Offline'}</span>` : ''}${dots('project', p.id)}</button>`;
}
// A workspace's projects, each followed by the agents on it; then the agents on none.
const wsTree = (ws, agents) => projectsOf(ws).map((p) => projectRow(p) + agentTree(agents.filter((t) => t.project === p.id), 1)).join('') + agentTree(agents.filter((t) => !projectBy(t.project)));
function agentTree(list, from) {
  const ids = new Set(list.map((t) => t.id)), out = [];
  const kids = (p) => list.filter((t) => (t.parent && ids.has(t.parent) ? t.parent : '') === p).sort((a, b) => !!b.assistant - !!a.assistant || (a.created || 0) - (b.created || 0));
  const walk = (p, d) => { for (const t of kids(p)) { out.push(agentRow(t, d)); walk(t.id, d + 1); } };
  walk('', from || 0);
  return out.join('');
}
function wsGroups() {
  if (!S.ws) return '';
  const all = S.tasks || [];
  let h = S.ws.list.map((w) => {
    const mine = all.filter((t) => t.ws === w.id && t.agent), folded = FOLD.has(w.id), cur = w.id === S.ws.cur;
    const n = mine.filter((t) => t.status === 'needs').length;
    const label = RN.kind === 'ws' && RN.id === w.id ? renameRow('wsl', '')
      : `<div class="wsl ${cur ? 'cur' : ''} ${menuOn('ws', w.id) ? 'menu' : ''}" data-wsl="${esc(w.id)}"><button class="wsn" data-wsfold="${esc(w.id)}" aria-expanded="${!folded}" title="${esc(w.folder)}"><span class="chev ${folded ? 'shut' : ''}">${CHEV}</span><span class="name">${esc(w.name)}</span>${folded && n ? '<span class="cue needs"></span>' : ''}</button>${filesBtn(w)}<span class="wsplus" role="button" data-wsadd="${esc(w.id)}" aria-label="New agent in ${esc(w.name)}" title="New agent here">${PLUS}</span>${dots('ws', w.id)}</div>`;
    if (folded) return `<div class="wsg">${label}</div>`;
    const agents = mine.filter((t) => t.agent);
    return `<div class="wsg">${label}<div class="tlist">${wsTree(w.id, agents)}${agents.length || projectsOf(w.id).length ? '' : `<button class="trow newag" data-wsadd="${esc(w.id)}"><span class="plusm">${PLUS}</span><span class="name">New agent</span></button>`}</div></div>`;
  }).join('');
  return h;
}
// A field in the panel takes the keys from the page beside it while it's open.
const sideKeys = (on) => api.invoke('side-keys', on).catch(() => {});
// A new agent: a form over the window. The + of a workspace and "New agent under it" fill in where it
// goes; only the name is needed. Return creates it, wherever the keys are; Escape puts it away.
function agUnder(ws, parent, project) {
  const ps = ownProjects(ws), group = (label, h) => (ps.length ? `<optgroup label="${label}">${h}</optgroup>` : h);
  const list = (S.tasks || []).filter((t) => t.agent && !t.there && t.ws === ws).sort((a, b) => a.title.localeCompare(b.title));
  $('agUnder').innerHTML = `<option value="">${ps.length ? 'Nothing' : 'No one'}</option>` + (ps.length ? group('Projects', ps.map((p) => `<option value="${esc(p.id)}"${p.id === project ? ' selected' : ''}>${esc(p.name)}</option>`).join('')) : '')
    + (list.length ? group('Agents', list.map((t) => `<option value="${esc(t.id)}"${t.id === parent ? ' selected' : ''}>${esc(t.title)}</option>`).join('')) : '');
}
const agErr = (s) => { $('agErr').textContent = s || ''; $('agErr').hidden = !s; $('agName').classList.toggle('error', !!s); };
const agCan = () => { $('agOk').disabled = AG.busy || !$('agName').value.trim(); };
const AG = { busy: false, project: false }; // project: the same form makes a project: a name and a workspace
function newProject(ws) { newAgent(ws, '', '', '', true); }
function newAgent(ws, parent, page, project, isProject) {
  closeWs();
  AG.project = !!isProject;
  $('agTitle').textContent = isProject ? 'New project' : 'New agent'; $('agOk').textContent = isProject ? 'Create project' : 'Create agent';
  $('agName').placeholder = isProject ? 'For example, Website' : 'For example, Bookkeeping';
  $('agAboutBox').hidden = $('agUnderBox').hidden = !!isProject; $('agPlace').hidden = !isProject; $('agTwo').classList.toggle('two', !isProject);
  AG.page = page || ''; // the page its comments come from, when made there
  $('agName').value = ''; $('agAbout').value = ''; agErr('');
  AG.busy = false; agCan();
  $('agWs').innerHTML = S.ws.list.map((w) => `<option value="${esc(w.id)}"${w.id === ws ? ' selected' : ''}>${esc(w.name)}</option>`).join('');
  agUnder($('agWs').value, parent || '', project || '');
  $('agModal').hidden = false;
  document.body.classList.add('over');
  api.invoke('overlay', { on: true, keep: true, keys: true });
  setTimeout(() => $('agName').focus(), 30);
}
function closeAgent() {
  if ($('agModal').hidden) return;
  $('agModal').hidden = true;
  document.body.classList.remove('over');
  api.invoke('overlay', { on: false });
}
$('agForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('agOk').disabled) return;
  AG.busy = true; agCan();
  const ws = $('agWs').value;
  try {
    if (AG.project) await api.invoke('project-new', { ws, name: $('agName').value });
    else await api.invoke('agent-new', { ws, ...(projectBy($('agUnder').value) ? { project: $('agUnder').value } : { parent: $('agUnder').value }), name: $('agName').value, about: $('agAbout').value, page: AG.page });
    fold(ws, false); closeAgent(); renderSide();
  } catch (err) { agErr(String(err.message || err).replace(/^Error invoking remote method 'ui': (Error: )?/, '')); $('agName').focus(); $('agName').select(); }
  AG.busy = false; agCan();
});
$('agForm').addEventListener('input', (e) => {
  if (e.target.id === 'agName') { agErr(''); agCan(); }
  if (e.target.id === 'agWs') agUnder(e.target.value, '');
});
$('agForm').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'agAbout' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('agForm').requestSubmit(); } });
$('agCancel').addEventListener('click', closeAgent);
// A click beside it puts it away, but never with something written in it.
$('agModal').addEventListener('mousedown', (e) => { if (e.target === $('agModal') && !$('agName').value.trim() && !$('agAbout').value.trim()) closeAgent(); });
// A new workspace: a form over the window, as a new agent's. Only the name is needed; the connections
// it uses can be checked too (none are at first). The same list, alone ("Connections to use"), changes
// them later. A website and its APIs are one row, as on the Connections page.
const WD = { ws: '', units: [], on: new Set(), busy: false }; // ws: whose connections are being picked; '' for a new workspace
const KINDS = [['web', 'Website', 'websites'], ['api', 'API', 'APIs'], ['ssh', 'SSH', 'servers']];
function connUnits() {
  const svcs = S.svcs || {}, by = new Map();
  for (const c of S.conns.filter((x) => x.kind !== 'app').sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0))) {
    const k = svcs[c.svc] ? 'svc:' + c.svc : c.id;
    if (!by.has(k)) by.set(k, { name: svcs[c.svc] || c.name, m: [] });
    by.get(k).m.push(c);
  }
  return [...by.values()].map((u) => {
    const n = (k) => u.m.filter((c) => c.kind === k).length;
    return { name: u.name, ids: u.m.map((c) => c.id), lead: u.m.find((c) => c.kind === 'web') || u.m[0],
      kind: KINDS.filter(([k]) => n(k)).map(([k, one, many]) => (n(k) === 1 ? one : `${n(k)} ${many}`)).join(' and '),
      words: [u.name].concat(u.m.flatMap((c) => [c.name, c.site || ''])).join(' ').toLowerCase(),
      // Only in this workspace: these can't leave it (a site's other ones still can, or come in).
      stuck: WD.ws ? u.m.filter((c) => (c.ws || []).length === 1 && c.ws[0] === WD.ws).map((c) => c.id) : [] };
  });
}
const wsErr = (t) => { $('wsErr').textContent = t || ''; $('wsErr').hidden = !t; $('wsNote').hidden = !!t; $('wsName').classList.toggle('error', !!t); };
const wsCan = () => { $('wsOk').disabled = WD.busy || (!WD.ws && (!$('wsName').value.trim() || !$('wsErr').hidden)); };
const wsCount = () => { const n = WD.units.filter((u) => u.ids.some((id) => WD.on.has(id))).length; $('wsCount').textContent = n ? `${n} chosen` : WD.ws ? 'None chosen' : 'Optional'; };
function wsRows() {
  const q = $('wsFind').value.trim().toLowerCase().split(/\s+/);
  const hit = WD.units.map((u, i) => [u, i]).filter(([u]) => q.every((w) => u.words.includes(w)));
  const fixed = (u) => u.stuck.length === u.ids.length;
  $('wsList').innerHTML = hit.map(([u, i]) => `<label class="ci${fixed(u) ? ' stuck' : ''}"${fixed(u) ? ' title="Only in this workspace"' : ''}><input type="checkbox" class="ui-check" data-unit="${i}"${fixed(u) ? ' disabled' : ''}>${chip(u.lead)}<span class="nm" title="${esc(u.name)}">${esc(u.name)}</span><span class="k">${esc(u.kind)}</span></label>`).join('')
    || `<div class="none">No connection matches “${esc($('wsFind').value.trim())}”.</div>`;
  $('wsList').querySelectorAll('[data-unit]').forEach(wsTick);
  wsCount();
}
function wsTick(b) {
  const ids = WD.units[b.dataset.unit].ids, n = ids.filter((id) => WD.on.has(id)).length;
  b.checked = n === ids.length; b.indeterminate = n > 0 && n < ids.length; // only its website, or only its API
}
// The line under the list; with what stops working when these leave, Save has to be pressed again.
function wsNote(warn) {
  WD.warned = !!warn;
  $('wsListNote').textContent = warn || (WD.units.some((u) => u.stuck.length) ? 'A connection is in at least one workspace.' : 'They stay in your other workspaces too.');
  $('wsOk').textContent = !WD.ws ? 'Create workspace' : warn ? 'Save anyway' : 'Save';
}
function wsDialog(ws, ids) {
  closeAgent(); if (!$('modal').hidden) closeAdd();
  WD.ws = ws; WD.busy = false;
  WD.units = connUnits();
  WD.on = new Set(ids);
  $('wsTitle').textContent = ws ? 'Connections to use' : 'New workspace';
  $('wsNameBox').hidden = !!ws; $('wsConnsLabel').hidden = !!ws;
  $('wsName').value = ''; $('wsFind').value = ''; wsErr('');
  $('wsConns').hidden = !WD.units.length;
  $('wsFindBox').hidden = WD.units.length <= 8;
  $('wsFind').placeholder = `Search ${WD.units.length} connections`;
  wsNote(''); wsRows(); wsCan();
  $('wsModal').hidden = false;
  $('wsList').scrollTop = 0;
  document.body.classList.add('over');
  api.invoke('overlay', { on: true, keep: true, keys: true });
  setTimeout(() => (!ws ? $('wsName') : $('wsFindBox').hidden ? $('wsList').querySelector('input:not(:disabled)') || $('wsCancel') : $('wsFind')).focus(), 30);
}
const newWs = (ids) => { if (S && S.ws) wsDialog('', ids || []); };
const chooseConns = (ws) => wsDialog(ws, S.conns.filter((c) => (c.ws || []).includes(ws)).map((c) => c.id));
function closeWs() {
  if ($('wsModal').hidden) return;
  $('wsModal').hidden = true;
  document.body.classList.remove('over');
  api.invoke('overlay', { on: false });
}
$('wsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('wsOk').disabled) return;
  WD.busy = true; wsCan();
  try {
    if (WD.ws) {
      const was = new Set(S.conns.filter((c) => (c.ws || []).includes(WD.ws)).map((c) => c.id)), all = WD.units.flatMap((u) => u.ids);
      const add = all.filter((id) => WD.on.has(id) && !was.has(id)), gone = all.filter((id) => !WD.on.has(id) && was.has(id));
      // As Move to does: first what stops working here without the ones taken out.
      const { breaks } = gone.length && !WD.warned ? await api.invoke('conns-ws-check', { ids: gone, from: WD.ws }) : { breaks: [] };
      if (breaks.length) { wsNote(`These stop working in ${wsNameOf(WD.ws)} until you add ${gone.length === 1 ? 'it' : 'them'} back: ${breaks.map((b) => `${b.name} (${b.what})`).join('; ')}.`); WD.busy = false; wsCan(); return; }
      if (add.length) await api.invoke('conns-ws', { ids: add, add: [WD.ws] });
      if (gone.length) await api.invoke('conns-ws', { ids: gone, remove: [WD.ws] });
    } else await api.invoke('ws-new', { name: $('wsName').value, conns: [...WD.on] });
    closeWs();
  } catch (err) {
    const t = String(err.message || err).replace(/^Error invoking remote method 'ui': (Error: )?/, '');
    if (WD.ws) $('wsListNote').textContent = t; else { wsErr(t); $('wsName').focus(); $('wsName').select(); }
  }
  WD.busy = false; wsCan();
});
$('wsForm').addEventListener('input', (e) => {
  if (e.target.id === 'wsName') { wsErr(''); wsCan(); }
  if (e.target.id === 'wsFind') { wsRows(); $('wsList').scrollTop = 0; }
});
$('wsForm').addEventListener('change', (e) => {
  if (e.target.dataset.unit === undefined) return;
  const u = WD.units[e.target.dataset.unit];
  for (const id of u.ids) if (e.target.checked) WD.on.add(id); else if (!u.stuck.includes(id)) WD.on.delete(id);
  wsTick(e.target);
  if (WD.warned) wsNote('');
  wsCount();
});
// Return in the search checks the first one found; it never creates the workspace.
$('wsFind').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  const b = $('wsFind').value.trim() && $('wsList').querySelector('input:not(:disabled)');
  if (b) b.click();
});
$('wsCancel').addEventListener('click', closeWs);
// A click beside it puts it away, but never with something typed or checked.
$('wsModal').addEventListener('mousedown', (e) => { if (e.target === $('wsModal') && !WD.ws && !$('wsName').value.trim() && !WD.on.size) closeWs(); });
/* ---------- Connect a device: this Pylon on another Mac or a phone, or another Mac's here (src/devices.js) ---------- */
// One window, one step at a time: the choices, then the code this Mac shows and its question, or the
// code typed from the other one. from: the choice a step was opened from (Settings opens one straight).
// Or a link (“Get a link”) that waits a day; and the same link, opened on the other Mac: asked once.
const DV = { step: '', from: false, code: '', typed: '', name: '', err: '', busy: false, awake: false, run: 0, url: '', until: 0, copied: false, making: false, fault: '', lerr: '', linkFrom: '' };
const DEV = { phone: () => (S && S.devices && S.devices.on ? `Use ${S.devices.mac}’s Pylon on your phone` : 'Use this Pylon on your phone'), code: () => (S && S.devices && S.devices.on ? `Use ${S.devices.mac}’s Pylon on another device` : 'Use this Pylon on another device'), type: 'Use another Mac’s Pylon here' };
const dvSvg = (d, n) => `<svg width="${n}" height="${n}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PHONE = '<rect x="4.6" y="1.8" width="6.8" height="12.4" rx="1.6"/><path d="M7.2 12.2h1.6"/>', LAPTOP = '<rect x="3.2" y="3.2" width="9.6" height="6.8" rx="1.2"/><path d="M1.8 12.6h12.4"/>', TWO = '<path d="M8.6 10.4H3.4a1.2 1.2 0 0 1-1.2-1.2V4.4a1.2 1.2 0 0 1 1.2-1.2h7.4A1.2 1.2 0 0 1 12 4.4M1.6 12.8h7"/><rect x="10.4" y="6.4" width="4" height="6.8" rx="1"/>', LINKED = '<path d="M6.9 9.1a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.7.7M9.1 6.9a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.7-.7"/>', TICK = '<path d="M3.5 8.5l3 3 6-7"/>';
// “21 hours”, and under an hour “12 minutes”.
const dvLeft = (until) => { const m = Math.max(1, Math.ceil((until - Date.now()) / 60000)), h = Math.ceil(m / 60), n = m < 60 ? m : h; return `${n} ${m < 60 ? 'minute' : 'hour'}${n === 1 ? '' : 's'}`; };
const dvWaits = () => (S && S.devices && S.devices.link && S.devices.link.until > Date.now() ? S.devices.link : null);
function deviceDialog(step) {
  closeAgent(); closeWs(); if (!$('modal').hidden) closeAdd();
  Object.assign(DV, { step: '', from: !step, pick: !step && dvWaits() ? 'link' : 'code' });
  $('dvModal').hidden = false;
  document.body.classList.add('over');
  api.invoke('overlay', { on: true, keep: true, keys: true });
  dvGo(step || 'choose');
}
function dvEnds() { DV.run++; if (['code', 'phone', 'ask'].includes(DV.step)) api.invoke('device-offer-end'); if (DV.step === 'wait' || DV.busy) api.invoke('device-join-end'); }
async function dvGo(step) {
  dvEnds();
  const run = DV.run;
  Object.assign(DV, { step, code: '', qr: null, typed: '', err: '', busy: false, making: false, copied: false });
  if (['code', 'phone', 'type', 'link'].includes(step)) DV.pick = step;
  dvDraw();
  if (step !== 'code' && step !== 'phone') return;
  const r = await api.invoke(step === 'phone' ? 'device-phone' : 'device-offer').catch((e) => ({ error: plainErr(e) }));
  if (run !== DV.run) return;
  if (r.error) DV.err = r.error; else { DV.code = DV.code || r.code; DV.qr = r.qr || null; }
  dvDraw();
}
// Made (and copied) the first time; after that, the one that waits. The code stays up until it's there.
async function dvGetLink() {
  const run = DV.run, from = DV.step;
  DV.making = true; DV.lerr = '';
  if (from === 'code') dvDraw();
  const r = await api.invoke('device-link').catch((e) => ({ error: plainErr(e) }));
  if (run !== DV.run || $('dvModal').hidden) return;
  DV.making = false;
  if (r.error) { if (from === 'code') { DV.lerr = r.error; dvDraw(); } else sideToast(r.error); return; }
  dvEnds();
  Object.assign(DV, { step: 'link', linkFrom: from, url: r.url, until: r.until, copied: !!r.made, err: '' });
  if (S.devices) S.devices.link = { until: r.until };
  dvDraw();
}
// A link opened on this Mac (main.js, offerConnect): x is { name, until, fault }, never the link itself.
// One that comes while another is asked about waits for nothing: the question on show keeps its name and its link.
function dvLinkOpened(x) {
  if (!$('dvModal').hidden && DV.step === 'open' && !DV.fault) return;
  deviceDialog('open');
  Object.assign(DV, { id: x.id, name: x.name, until: x.until, fault: x.fault || '', at: Date.now() });
  dvDraw();
}
async function dvLinkJoin() {
  const run = ++DV.run;
  DV.busy = true; DV.fault = '';
  dvDraw();
  const r = await api.invoke('device-link-join', DV.id).catch(() => ({ fault: 'net' }));
  if (run !== DV.run || $('dvModal').hidden) return;
  DV.busy = false;
  if (r && (r.name || r.ended)) { closeDevice(); return; } // its window takes this one's place
  DV.fault = (r && r.fault) || 'net'; dvDraw();
}
function dvFault() {
  const n = esc(DV.name), close = (c) => `<button type="button" class="ui-button lg${c}" data-dv="close">Close</button>`;
  const left = DV.until > Date.now() ? ` The link still works for ${dvLeft(DV.until)}.` : '';
  const [t, p, again] = {
    old: ['This link has run out', `It worked for 24 hours. Get a new one on ${n}.`],
    used: ['This link doesn’t work any more', `It was used or cancelled. Get a new one on ${n}.`],
    mine: ['This link is for another Mac', 'Open it on the Mac you want to use this Pylon from.'],
    offline: [`${n} can’t be reached`, `It may be asleep, off or offline.${left}`, true],
    net: [`${n} can’t be reached`, `Check the internet connection on this Mac.${left}`, true],
  }[DV.fault];
  return `<h2 id="dvTitle">${t}</h2><p>${p}</p><div class="ui-actions">${close(again ? '' : ' primary')}${again ? '<button type="button" class="ui-button primary lg" data-dv="join">Try again</button>' : ''}</div>`;
}
// The QR code: always dark on white, with its white edge, so any camera reads it.
const dvQr = (rows) => `<svg width="200" height="200" viewBox="-2 -2 ${rows.length + 4} ${rows.length + 4}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect x="-2" y="-2" width="${rows.length + 4}" height="${rows.length + 4}" fill="#fff"/><path fill="#16171A" d="${rows.map((r, y) => [...r].map((c, x) => (c === '1' ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('')}"/></svg>`;
function dvDraw() {
  const chev = `<em>${dvSvg('<path d="M6.2 4l4 4-4 4"/>', 14)}</em>`, back = DV.from ? '<button type="button" class="ui-button lg back" data-dv="back">Back</button>' : '', cancel = '<button type="button" class="ui-button lg" data-dv="close">Cancel</button>';
  const opt = (k, ic, t, d) => `<button type="button" class="chc ${DV.pick === k ? 'on' : ''}" data-dv="${k}">${dvSvg(ic, 20)}<span><b>${esc(t)}</b><small>${d}</small></span>${chev}</button>`;
  const err = `<div class="ui-error" id="dvErr" role="alert"${DV.err ? '' : ' hidden'}>${esc(DV.err)}</div>`;
  const alt = () => (DV.err ? '' : `<div class="alt"><span>${DV.lerr ? esc(DV.lerr) : dvWaits() ? `Your link is waiting, ${dvLeft(dvWaits().until)} left` : 'Not at the other Mac now?'}</span><button type="button" class="ui-button" data-dv="getlink"${DV.making ? ' disabled' : ''}>${DV.making ? '<span class="ui-spinner sm"></span>' : ''}${dvWaits() ? 'Show link' : 'Get a link'}</button></div>`);
  const H = {
    choose: () => `<h2 id="dvTitle">Connect a device</h2><div class="chs">${dvWaits() ? opt('link', LINKED, 'Your link is waiting', `${dvLeft(dvWaits().until)} left. Copy it again, or cancel it.`) : ''}${opt('phone', PHONE, DEV.phone(), 'Shows a QR code to scan. Agents, approvals and what they show.')}${opt('code', TWO, DEV.code(), 'Shows a code to type on the other Mac.')}${opt('type', MI.mac, DEV.type, 'Type the code the other Mac shows. Nothing is copied.')}</div><div class="ui-actions">${cancel}</div>`,
    code: () => `<h2 id="dvTitle">${esc(DEV.code())}</h2><p>In the other Mac’s Pylon, choose + and “Connect a device”, then “Use another Mac’s Pylon here”. Type:</p>${DV.err ? err : `<div class="bigc" role="status">${DV.code ? `${DV.code.slice(0, 4)}-${DV.code.slice(4)}` : '<span class="ui-spinner sm"></span>'}</div><div class="ui-note">Works once, for 10 minutes.</div>`}${alt()}<div class="ui-actions">${back}${DV.err ? '<button type="button" class="ui-button lg" data-dv="code">New code</button>' : ''}${cancel}</div>`,
    phone: () => `<h2 id="dvTitle">${esc(DEV.phone())}</h2><p>Point the phone’s camera at this.</p>${DV.err ? err : `<div class="qr">${DV.qr ? dvQr(DV.qr) : '<span class="qw"><span class="ui-spinner sm"></span></span>'}</div><div class="ui-note qn">Works once, for 10 minutes.</div><div class="cd"><span>If the phone asks for a code</span><b>${DV.qr ? `${DV.code.slice(0, 4)}-${DV.code.slice(4)}` : ''}</b></div><p class="warn">Whoever scans it gets this whole Pylon.</p>${S.devices && !S.devices.awake ? `<label class="ui-check-row awake"><input type="checkbox" class="ui-check" id="dvAwakeLink"><span>Keep ${S.devices.on ? esc(S.devices.mac) : 'this Mac'} awake while it’s plugged in</span></label>` : ''}`}<div class="ui-actions">${back}${DV.err ? '<button type="button" class="ui-button lg" data-dv="phone">New QR code</button>' : ''}${cancel}</div>`,
    link: () => `<h2 id="dvTitle">Open this link on the other Mac</h2><p>It connects that Mac straight away, and works once.</p><div class="lk"><input class="ui-field" id="dvUrl" aria-label="Link" readonly value="${esc(DV.url)}"><button type="button" class="ui-button lg${DV.copied ? ' ok' : ''}" data-dv="copy">${DV.copied ? `${dvSvg(TICK, 16)}Copied` : 'Copy'}</button></div><div class="ui-note">${dvLeft(DV.until)} left</div><p class="warn">Whoever opens it gets this whole Pylon.</p>${S.devices && !S.devices.awake ? `<label class="ui-check-row awake"><input type="checkbox" class="ui-check" id="dvAwakeLink"><span>Keep ${S.devices.on ? esc(S.devices.mac) : 'this Mac'} awake while it’s plugged in, so the link works</span></label>` : ''}<div class="ui-actions"><button type="button" class="ui-button lg back" data-dv="unlink">Cancel link</button><button type="button" class="ui-button primary lg" data-dv="close">Done</button></div>`,
    open: () => (DV.fault ? dvFault() : `<h2 id="dvTitle">Connect to ${esc(DV.name)}?</h2><p>Its Pylon opens here: agents, files and sign-ins. Nothing is copied.</p><div class="ui-actions"><button type="button" class="ui-button lg" data-dv="close">${DV.busy ? 'Cancel' : 'Not now'}</button><button type="button" class="ui-button primary lg" data-dv="join"${DV.busy ? ' disabled' : ''}>${DV.busy ? 'Connecting…' : 'Connect'}</button></div>`),
    ask: () => `<h2 id="dvTitle">Let ${esc(DV.name)} use this Pylon?</h2><p>${DV.phone ? 'It can talk to every agent here, and answer what they ask.' : 'It can do everything you can do here: agents, files, sign-ins and approvals.'}</p><div class="mrow">${dvSvg(DV.phone ? PHONE : LAPTOP, 24)}<b>${esc(DV.name)}</b></div>${S.devices && !S.devices.awake ? '<label class="ui-check-row awake"><input type="checkbox" class="ui-check" id="dvAwake"><span>Keep this Mac awake while it’s plugged in, so it can always be reached</span></label>' : ''}<div class="ui-actions"><button type="button" class="ui-button lg" data-dv="no">Not now</button><button type="button" class="ui-button primary lg" data-dv="yes">Connect</button></div>`,
    type: () => `<h2 id="dvTitle">${DEV.type}</h2><p>In the other Mac’s Pylon, choose + and “Connect a device”, then “Use this Pylon on another device”. Type the code it shows.</p><div class="codein"><input id="dvCode" aria-label="Code" aria-describedby="dvErr" maxlength="16" spellcheck="false" autocapitalize="characters"><div class="cbx" id="dvBoxes"></div></div>${err}<div class="ui-actions">${back}${cancel}<button type="submit" class="ui-button primary lg" id="dvOk" disabled>Connect</button></div>`,
    wait: () => `<h2 id="dvTitle">${DEV.type}</h2><p class="waitl" role="status"><span class="ui-spinner sm"></span>Say yes on the other Mac</p><div class="ui-actions">${cancel}</div>`,
  };
  $('dvForm').innerHTML = H[DV.step]();
  if (DV.step === 'type') { $('dvCode').value = DV.typed; dvBoxes(); }
  const f = { choose: '.chc.on', ask: '[data-dv="yes"]', type: '#dvCode', link: '[data-dv="copy"]' }[DV.step] || '[data-dv="close"]';
  // The question a link brings up comes by itself: no button has the keys, so an Enter meant for something else does nothing.
  if (DV.step === 'open') { $('dvForm').tabIndex = -1; $('dvForm').focus({ focusVisible: false }); return; }
  setTimeout(() => { const x = $('dvForm').querySelector(f); if (x && !$('dvModal').hidden) x.focus(); }, 30);
}
const dvClean = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
function dvBoxes() {
  const v = DV.typed, on = document.activeElement === $('dvCode') ? Math.min(v.length, 7) : -1;
  const b = (i) => `<b class="${i === on ? 'on' : ''}">${esc(v[i] || '')}</b>`;
  $('dvBoxes').innerHTML = [0, 1, 2, 3].map(b).join('') + '<i></i>' + [4, 5, 6, 7].map(b).join('');
  $('dvOk').disabled = v.length < 8 || DV.busy;
  $('dvOk').textContent = DV.busy ? 'Connecting…' : 'Connect';
}
function closeDevice() {
  if ($('dvModal').hidden) return;
  dvEnds();
  Object.assign(DV, { step: '', url: '', fault: '', lerr: '', busy: false });
  $('dvModal').hidden = true;
  document.body.classList.remove('over');
  api.invoke('overlay', { on: false });
}
$('dvForm').addEventListener('input', (e) => { if (e.target.id !== 'dvCode') return; DV.typed = dvClean(e.target.value); e.target.value = DV.typed; if (DV.err) { DV.err = ''; $('dvErr').hidden = true; } dvBoxes(); });
for (const ev of ['focusin', 'focusout']) $('dvForm').addEventListener(ev, () => { if (DV.step === 'type' && $('dvBoxes')) setTimeout(() => { if ($('dvBoxes')) dvBoxes(); }); });
$('dvForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (DV.step !== 'type' || DV.typed.length < 8 || DV.busy) return;
  DV.busy = true; DV.err = ''; dvBoxes();
  const typed = DV.typed, run = DV.run;
  const r = await api.invoke('device-join', typed).catch((err) => ({ error: plainErr(err) }));
  if (run !== DV.run || $('dvModal').hidden) return;
  DV.busy = false;
  if (r && r.name) { closeDevice(); return; } // its window takes this one's place
  Object.assign(DV, { step: 'type', typed, err: (r && r.error) || '' }); dvDraw();
});
$('dvForm').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-dv]');
  if (!b) return;
  const a = b.dataset.dv;
  if (a === 'close') closeDevice();
  else if (a === 'back') dvGo('choose');
  else if (['code', 'phone', 'type'].includes(a)) dvGo(a);
  else if (a === 'link' || a === 'getlink') dvGetLink();
  else if (a === 'copy') { await api.invoke('device-link-copy').catch((err) => sideToast(plainErr(err))); if (DV.step !== 'link') return; DV.copied = true; dvDraw(); }
  else if (a === 'unlink') { b.disabled = true; const from = DV.linkFrom; await api.invoke('device-link-cancel'); if (S.devices) S.devices.link = null; if (DV.step === 'link') dvGo(from === 'choose' ? 'choose' : 'code'); }
  else if (a === 'join') { if (Date.now() - DV.at > 600) dvLinkJoin(); } // (not a click meant for what was there before)
  else if (a === 'no') { api.invoke('device-answer', false); DV.step = ''; closeDevice(); }
  else if (a === 'yes') { b.disabled = true; if ($('dvAwake') && $('dvAwake').checked) await api.invoke('keep-awake', true); api.invoke('device-answer', true); }
});
$('dvForm').addEventListener('keydown', (e) => {
  if (DV.step !== 'choose' || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  const all = [...$('dvForm').querySelectorAll('.chc')], at = all.findIndex((x) => x.dataset.dv === DV.pick);
  DV.pick = all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].dataset.dv;
  all.forEach((x) => { x.classList.toggle('on', x.dataset.dv === DV.pick); if (x.dataset.dv === DV.pick) x.focus(); });
});
$('dvForm').addEventListener('change', (e) => { if (e.target.id === 'dvAwakeLink') api.invoke('keep-awake', e.target.checked); });
$('dvModal').addEventListener('mousedown', (e) => { if (e.target === $('dvModal') && DV.step === 'choose') closeDevice(); });
api.on('device-dialog', (o) => (o && o.step === 'open' ? dvLinkOpened(o) : deviceDialog(o && ['type', 'phone'].includes(o.step) ? o.step : 'code')));
api.on('devices', (x) => {
  if (!x || $('dvModal').hidden) return;
  if (x.link) { // used (its notice says by whom), or its day is over
    if (DV.step === 'link' && x.link.used) closeDevice();
    else if (DV.step === 'link' && x.link.end === 'old') { if (S.devices) S.devices.link = null; dvGo('choose'); }
    return;
  }
  if (x.wait && DV.step === 'type') { DV.step = 'wait'; dvDraw(); }
  else if (x.code && (DV.step === 'code' || (DV.step === 'phone' && DV.qr))) { const tick = $('dvAwakeLink') && $('dvAwakeLink').checked; DV.code = x.code; dvDraw(); if (tick && $('dvAwakeLink')) $('dvAwakeLink').checked = true; }
  else if (x.asking && ['code', 'phone'].includes(DV.step)) { DV.was = DV.step; DV.phone = !!x.phone; DV.step = 'ask'; DV.name = x.asking; dvDraw(); }
  else if (x.done) { DV.step = ''; closeDevice(); sideToast(`${x.done} is connected`); }
  else if (x.end && x.end !== 'done' && ['code', 'phone', 'ask'].includes(DV.step)) { DV.run++; DV.step = DV.step === 'ask' ? DV.was : DV.step; DV.err = x.end === 'old' ? 'That code has run out.' : 'That code isn’t used any more.'; dvDraw(); }
});
// A workspace's Files button. Before the row's own click. (An agent's files are beside its conversation.)
$('tasks').addEventListener('click', (e) => {
  if (e.target.closest('[data-rmenu]')) return;
  const w = e.target.closest('[data-filesof]');
  if (!w) return;
  e.stopPropagation();
  api.invoke('shelf-files', { ws: w.dataset.filesof });
});
api.on('side-toast', (p) => sideToast(p.text, p.pin ? [['Undo', () => api.invoke('shelf-pin', p.pin)]] : []));
// Files from the Mac dropped on a workspace's name go into its Files; on a project, into its Resources.
const macFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
const offFiles = () => document.querySelectorAll('.dropf').forEach((x) => x.classList.remove('dropf'));
document.addEventListener('dragend', offFiles);
document.addEventListener('dragover', (e) => {
  const mac = macFiles(e), t = mac ? e.target.closest && e.target.closest('[data-wsl], [data-project]') : null;
  document.querySelectorAll('.dropf').forEach((x) => { if (x !== t) offFiles(); });
  if (mac) e.preventDefault(); // dropped anywhere else here, nothing happens
  if (mac && !t) e.dataTransfer.dropEffect = 'none';
  if (!t) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = t.dataset.project ? 'copy' : 'move';
  t.classList.add('dropf');
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) offFiles(); });
document.addEventListener('drop', (e) => {
  if (!macFiles(e)) return;
  e.preventDefault();
  const t = e.target.closest && e.target.closest('[data-wsl], [data-project]');
  offFiles();
  if (!t) return;
  const paths = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (t.dataset.project) {
    const p = projectBy(t.dataset.project);
    api.invoke('project-drop', { id: t.dataset.project, paths }).then((n) => sideToast(n ? `Added ${n === 1 ? '1 item' : `${n} items`} to ${p ? p.name : 'the project'}` : 'Those can’t be added.')).catch((err) => sideToast(plainErr(err)));
    return;
  }
  api.invoke('shelf-drop', { ws: t.dataset.wsl, paths }).then((n) => sideToast(n ? `Adding ${n === 1 ? 'a file' : `${n} files`} to Files` : 'Those can’t be added.')).catch((err) => sideToast(plainErr(err)));
});
// Dragging an agent onto another puts it under that one; onto a project, on it; onto a workspace's label, at its top level.
let dragId = '';
document.addEventListener('dragstart', (e) => { const r = e.target.closest && e.target.closest('[data-agent]'); if (!r) return; dragId = r.dataset.agent; e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.setData(`pylon/agent-${dragId}`, dragId); }); // (its number in the type too: a project's page, which it may be dropped on, reads only that before the drop)
document.addEventListener('dragend', () => { dragId = ''; document.querySelectorAll('.dropon').forEach((x) => x.classList.remove('dropon')); });
const dropAt = (e) => (dragId && e.target.closest ? e.target.closest('[data-agent], [data-project], [data-wsl]') : null);
document.addEventListener('dragover', (e) => {
  const t = dropAt(e);
  document.querySelectorAll('.dropon').forEach((x) => { if (x !== t) x.classList.remove('dropon'); });
  if (!t || t.dataset.agent === dragId) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move'; t.classList.add('dropon');
});
document.addEventListener('drop', (e) => {
  const t = dropAt(e);
  if (!t || t.dataset.agent === dragId) return;
  e.preventDefault();
  const id = dragId; dragId = '';
  document.querySelectorAll('.dropon').forEach((x) => x.classList.remove('dropon'));
  const me = (S.tasks || []).find((x) => x.id === id);
  if (t.dataset.project) { if ((projectBy(t.dataset.project) || {}).there) return; api.invoke('agent-project', { id, project: t.dataset.project }).catch((err) => sideToast(plainErr(err))); }
  else if (t.dataset.agent) api.invoke('agent-under', { id, parent: t.dataset.agent }).catch((err) => sideToast(String(err.message || err).replace(/^Error invoking remote method 'ui': (Error: )?/, '')));
  else if (me && me.ws !== t.dataset.wsl) api.invoke('agent-move', { id, ws: t.dataset.wsl }).catch((err) => sideToast(String(err.message || err).replace(/^Error invoking remote method 'ui': (Error: )?/, '')));
  else api.invoke('agent-under', { id, parent: '' }).catch((err) => sideToast(plainErr(err)));
});
const SUX = '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6"/></svg>';
const SUTICK = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.5l2.3 2.3 4.7-5.3"/></svg>';
// Set up and ready: its row goes by itself after ten seconds, once someone is there to see it (main.js looks).
let readyT = null, readyIds = '';
function readyRows(ids) {
  const k = ids.join(' ');
  if (k === readyIds) return;
  readyIds = k;
  clearInterval(readyT);
  if (ids.length) readyT = setInterval(() => api.invoke('conn-setup-seen', ids), 10000);
}
function renderSide() {
  // Home, then Apps and Connections: each a page of its own (a view of Home), lit while one of its
  // own is shown. Beside Connections, how many wait for you; under it, each service being set up (its
  // website and APIs, set up by one task, are one row), until it's ready, and some seconds more. A click
  // goes where it needs you, or on with one that stopped; × puts it away.
  const cs = S.conns.filter((x) => x.kind !== 'app');
  const busy = [], rowOf = new Map(), FIRST = ['needs', 'stopped', 'running', 'ready'];
  for (const c of cs.filter((x) => x.setup && (x.setup.state === 'running' || (x.setup.state === 'needs' && !x.setup.aside) || x.setup.unseen)).sort((a, b) => a.setup.at - b.setup.at)) {
    const svc = (S.svcs || {})[c.svc], k = svc ? `svc:${c.svc}:${c.setup.task || ''}` : c.id, r = rowOf.get(k);
    if (!r) { const n = Object.assign({}, c, { ids: [c.id] }, svc ? { name: svc } : {}); rowOf.set(k, n); busy.push(n); continue; }
    r.ids.push(c.id);
    // Where it is: the part that needs the most says it, and a click opens that one's.
    if (FIRST.indexOf(c.setup.state) < FIRST.indexOf(r.setup.state)) Object.assign(r, { id: c.id, setup: c.setup });
  }
  busy.sort((a, b) => FIRST.indexOf(a.setup.state) - FIRST.indexOf(b.setup.state)); // those that need you first
  readyRows(busy.slice(0, 5).filter((x) => x.setup.state === 'ready').flatMap((x) => x.ids));
  // (One whose row under it says so already isn't counted on Connections too.)
  const said = new Set(busy.slice(0, 5).filter((x) => ['needs', 'stopped'].includes(x.setup.state)).map((x) => ((S.svcs || {})[x.svc] ? x.svc : x.id)));
  const waits = new Set(cs.filter((x) => x.need).map((x) => ((S.svcs || {})[x.svc] ? x.svc : x.id)).filter((k) => !said.has(k))).size;
  const setupRow = (c) => {
    const s = c.setup, st = s.state, q = s.ask || {};
    const words = { running: s.agent ? s.who : 'Setting up', needs: q.question ? 'Answer' : q.why === 'sign-in' ? 'Sign in' : 'Open', stopped: 'Retry', ready: 'Ready' }[st];
    const why = { running: s.now || `${s.who} is setting it up`, needs: q.question ? 'It has a question for you' : q.why === 'sign-in' ? 'It needs you to sign in' : 'It waits for you', stopped: s.problem || 'The setup isn’t finished', ready: 'Ready' }[st];
    const away = ['needs', 'stopped'].includes(st) ? `<span class="sux" data-aside="${esc(c.ids.join(' '))}" role="button" aria-label="Put away" title="Put away">${SUX}</span>` : '';
    return `<button class="row setup${away ? ' act' : ''}${!s.agent && S.activeTask === s.task ? ' on' : ''}" data-setup="${esc(c.id)}" title="${esc(`${c.name}: ${why}`)}"><span class="ico">${chip(c)}</span><span class="name">${esc(c.name)}</span><span class="slab">${esc(words)}</span>${st === 'ready' ? `<span class="sutick">${SUTICK}</span>` : `<span class="cue ${st === 'running' ? 'run' : 'needs'}"></span>`}${away}</button>`;
  };
  const srcConn = S.conns.find((x) => x.id === S.src);
  // A file's own row here, or its workspace's Files, is lit instead of Apps.
  const groups = wsGroups(), onFile = /class="trow (?:fit|fall)[^"]* on\b/.test(groups) || !!(S.files && S.files.page);
  const onApps = !onFile && (S.src === 'allapps' || /^app:/.test(S.src || '') || !!(srcConn && srcConn.kind === 'app'));
  const onConns = S.src === 'allconns' || S.src === 'loose' || !!(srcConn && srcConn.kind !== 'app');
  const navRow = (src, on, ico, name, n, tail) => `<button class="row${on ? ' on' : ''}" data-src="${src}"><span class="ico">${ico}</span><span class="name">${name}</span>${tail || (n ? `<span class="count">${n}</span>` : '')}</button>`;
  // What waits for you, all of it: a row only while there is something, or its page is on show.
  const needs = S.needs || S.src === 'needs' ? navRow('needs', S.src === 'needs' && !onFile, ICON.asks, 'Needs you', 0, S.needs ? `<span class="cue needs"></span><span class="count">${S.needs}</span>` : '') : '';
  $('sideShow').classList.toggle('needs', !!S.needs);
  put($('homeNav'), needs + navRow('allapps', onApps, ICON.apps, 'Apps', 0)
    + navRow('allconns', onConns, ICON.plug, 'Connections', 0, waits ? `<span class="cue needs"></span><span class="count">${waits}</span>` : '')
    + busy.slice(0, 5).map(setupRow).join('') + (busy.length > 5 ? `<button class="row dim" data-src="allconns"><span class="ico"></span><span class="name">${busy.length - 5} more</span></button>` : ''));
  // Each workspace with its agents and tasks: none hidden behind a Show more; the list scrolls.
  put($('tasks'), groups);
  put($('setNav'), aiRow() + macRow() + micRow());
  renderRowMenu();
  const i = $('rnInput');
  if (i && RN.fresh) { RN.fresh = false; i.focus(); i.select(); }
  else if (i && document.activeElement !== i) i.focus();
}

/* ---------- Tabs ---------- */
// More tabs than fit: the strip scrolls (a wheel or a swipe), and the one you're on is in view.
let tabShown = '';
function showTab() { const t = document.querySelector('#tabs .tabw.on'); if (t) t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
window.addEventListener('resize', showTab);
$('tabs').addEventListener('wheel', (e) => { if (!e.deltaX && e.deltaY) $('tabs').scrollLeft += e.deltaY; }, { passive: true });
const favOf = (t) => (t.favicon && !NOICON.has(t.favicon) ? t.favicon : '');
document.addEventListener('error', (e) => {
  const i = e.target;
  if (!i || i.tagName !== 'IMG' || !i.closest('.chip.fav')) return;
  const src = i.getAttribute('src');
  NOICON.add(src); setTimeout(() => NOICON.delete(src), 10 * 60000); // it may only have been offline
  renderTabs(); renderBar();
}, true);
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
  if (favOf(t)) return `<span class="chip fav"><img src="${esc(favOf(t))}" alt=""></span>`;
  return `<span class="chip gearchip">${ICON.web.replace('width="16" height="16"', 'width="13" height="13"')}</span>`;
}
function renderTabs() {
  put($('tabs'), S.tabs.map((t) => `<div class="tabw ${t.id === S.active ? 'on' : ''} ${t.pinned ? 'pin' : ''}" data-id="${esc(t.id)}" data-kind="${esc(t.kind)}" title="${esc(t.title)}">
    <button class="tabb" data-select="${esc(t.id)}">${tabLead(t)}<span class="t">${esc(t.title || 'Loading…')}</span>${t.busy && t.id !== S.active ? '<span class="busy" title="Agent working"></span>' : ''}${t.ask ? '<span class="tabask" title="Waiting for you"></span>' : ''}</button>
    ${t.kind === 'home' ? '' : `<button class="tabx" data-close="${esc(t.id)}" aria-label="Close tab">${ICON.x}</button>`}
  </div>`).join(''));
  if (tabShown !== S.active) { tabShown = S.active; showTab(); }
  // The +, as ⌘T: another page of this website, or a blank page. Nowhere else (a server has one terminal).
  const c = S.conns.find((x) => x.id === S.src);
  const b = $('newTab');
  b.hidden = !(S.src === 'loose' || (c && c.kind === 'web'));
  b.title = 'New tab (⌘T)';
  b.setAttribute('aria-label', b.title);
}

/* ---------- Toolbar ---------- */
let editing = false;
// An app someone made: Pylon's bar over its page, its name, who made it, and Comment.
function renderAppBar() {
  const t = S.cur, on = !!t && t.kind === 'app';
  $('abar').hidden = !on;
  if (!on) return;
  const ch = $('abarChip');
  if (t.icon && !NOICON.has(t.icon)) { ch.className = 'chip fav'; ch.style.background = ''; ch.innerHTML = `<img src="${esc(t.icon)}" alt="">`; }
  else { ch.className = 'chip'; ch.style.background = t.color || ''; ch.style.color = t.fg || '#fff'; ch.textContent = t.letter || ''; }
  $('abarName').textContent = t.title || '';
  $('abarBy').textContent = t.by ? `Made by ${t.by}` : '';
  const c = $('abarComment');
  c.dataset.tab = t.id;
  c.setAttribute('aria-pressed', String(!!t.commenting));
  c.lastChild.textContent = t.commenting ? 'Comment · Esc' : 'Comment';
}
function renderBar() {
  renderAppBar();
  const t = S.cur;
  const web = t && t.kind === 'web';
  $('bar').hidden = !web;
  if (!web) return;
  $('back').disabled = !t.back;
  $('fwd').disabled = !t.fwd;
  const ch = $('addrChip');
  // The page's own icon; else its connection's; else the connection's letter.
  const img = favOf(t) || (NOICON.has(t.icon) ? '' : t.icon);
  if (img) { ch.className = 'chip fav'; ch.style.background = ''; ch.innerHTML = `<img src="${esc(img)}" alt="">`; }
  else if (t.letter) { ch.className = 'chip'; ch.style.background = t.color; ch.style.color = t.fg || '#fff'; ch.textContent = t.letter; }
  else { ch.className = 'chip gearchip'; ch.style.background = ''; ch.innerHTML = ICON.web.replace('width="16" height="16"', 'width="13" height="13"'); }
  if (!editing) {
    let host = '', rest = '';
    if (t.url === 'about:blank') host = '';
    else if (t.made) host = t.made;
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
  b.hidden = t.url === 'about:blank' || !!t.made;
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

/* ---------- Talk to Pylon: the mic at the bottom of the side panel (ui/voice.js does the call) ---------- */
const MIC = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="2" width="5" height="7" rx="2.5"/><path d="M3 7a5 5 0 0 0 10 0M8 12v2"/></svg>';
const VS = { state: 'off', speaking: false, error: '' };
function micRow() {
  const st = VS.state === 'starting' ? 'starting' : VS.state === 'live' ? (VS.speaking ? 'speaking' : 'live') : VS.error ? 'error' : 'off';
  const name = { starting: 'Starting…', live: 'Listening…', speaking: 'Speaking…' }[st] || 'Talk to Pylon';
  const tail = st === 'error' ? `<span class="count micerr" title="${esc(VS.error)}">${/Codex/.test(VS.error) ? 'Needs Codex' : /Plus/.test(VS.error) ? 'Needs Plus' : 'Didn’t start'}</span>`
    : st === 'starting' ? '' : '<span class="kbd">⌥ Space</span>';
  return `<button class="row mic v-${st}" id="micRow" title="${st === 'error' ? esc(VS.error) : 'Talk to Pylon (⌥Space)'}"><span class="ico">${MIC}</span><span class="name">${name}</span>${tail}</button>`;
}
// Which Mac's Pylon this is, once there's another: the row over Talk to Pylon opens a menu of them.
// (Shown on another Mac, this Pylon's window is drawn there: the row has this Mac's name.)
// The AI's trouble, one plain line over Talk to Pylon (ember dot: only you can mend it). Opens Settings at AI.
function aiRow() {
  return (S.aiTrouble || []).map((a) => `<button class="row airow" data-ai="${esc(a.agent)}" title="${esc(a.line)}">${a.needs ? '<span class="ico"><span class="ui-dot agent"></span></span>' : '<span class="ico"></span>'}<span class="name">${esc(a.short)}</span></button>`).join('');
}
function macRow() {
  const d = S.devices;
  if (!d) return '';
  // Others use this Pylon now: said quietly, and where to see which.
  const also = !d.on && (d.also || []).length ? `<button class="row macrow" id="alsoRow" title="Settings › Devices"><span class="ico"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LAPTOP}</svg></span><span class="name">Also on ${esc(d.also.length > 1 ? `${d.also.length} devices` : d.also[0])}</span></button>` : '';
  if (!d.on && !d.homes.length) return also;
  return also + `<button class="row macrow" id="macRow" aria-haspopup="menu" title="Which Mac’s Pylon is shown"><span class="ico"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MI.mac}</svg></span><span class="name">${esc(d.on ? d.mac : 'This Mac')}</span><svg class="dn" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6.2L8 3.2l3 3M5 9.8l3 3 3-3"/></svg></button>`;
}
function renderMic() { const r = $('micRow'); if (r) r.outerHTML = micRow(); }
function talk(o) {
  if (!window.Voice) return;
  if (!(o && o.stop) && (VS.state === 'off' || VS.state === 'error')) { VS.state = 'starting'; VS.error = ''; renderMic(); Voice.start().catch((e) => { VS.state = 'error'; VS.error = e.message; renderMic(); }); }
  else if (VS.state !== 'off') Voice.stop();
}
api.on('voice-toggle', (o) => talk(o));
document.addEventListener('pylon-voice', (ev) => {
  const e = ev.detail || {};
  if (e.type === 'state') { VS.state = e.state; if (e.state === 'error') VS.error = e.message || 'Voice didn’t start.'; if (e.state !== 'live') VS.speaking = false; renderMic(); }
});
document.addEventListener('pylon-voice-level', (ev) => { const sp = VS.state === 'live' && ev.detail.it > 0.03; if (sp !== VS.speaking) { VS.speaking = sp; renderMic(); } });

function render() {
  if (!S) return;
  document.body.classList.toggle('dark', !!S.prefs.dark);
  document.body.classList.toggle('nostrip', !!S.bare);
  document.body.classList.toggle('small', S.prefs.uiText === 'small');
  document.body.classList.toggle('large', S.prefs.uiText === 'large');
  document.body.classList.toggle('sidehid', !!S.prefs.panelHidden);
  $('setBtn').classList.toggle('on', S.src === 'settings');
  // On the gear, a dot: something blocks agents until you act (ember), or a newer Pylon is ready (blue).
  // No number: too small to read (the user). The tooltip says what.
  const sn = S.setNeeds || 0, sm = sn ? '<i class="new needs"></i>' : S.update ? '<i class="new"></i>' : '';
  if ($('setMark').innerHTML !== sm) $('setMark').innerHTML = sm;
  $('setBtn').title = sn ? `Settings: ${sn === 1 ? 'one thing needs' : sn + ' things need'} you (⌘,)` : S.update ? `Settings: Pylon ${S.update} is ready (⌘,)` : 'Settings (⌘,)';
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
    h += '<label for="aGoogle" class="googlerow" hidden>Google account</label><select id="aGoogle" class="field googlerow" hidden></select>';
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
  A.google = null;
  if (A.kind === 'web') twinCheck();
  $('addHint').textContent = {
    web: 'You sign in once, then an agent writes its memo.',
    api: ['bearer', 'header'].includes(A.auth) ? 'No token? Leave it empty: an agent makes one.' : 'The token is kept in your vault.', // (a client ID needs its token address, which can't be left empty)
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
// Several Google accounts connected: which one this app of Google's is in. Filled in already.
async function googleCheck() {
  const h = siteOf((($('aUrl') || {}).value || '').trim()), rows = () => document.querySelectorAll('.googlerow');
  if (!rows().length || A.google === h) return; // (asked once for each address: what they chose stays)
  A.google = h;
  const r = /(^|\.)(google|gmail)\.com$/.test(h) ? await api.invoke('google-accounts', h).catch(() => null) : null;
  if (A.google !== h || !$('aGoogle')) return; // typed on meanwhile
  for (const x of rows()) x.hidden = !r;
  $('aGoogle').innerHTML = r ? r.list.map((a) => `<option value="${esc(a.id)}"${a.id === r.pick ? ' selected' : ''}>${esc(a.name)}</option>`).join('') + '<option value="another">Another account</option>' : '';
}
function twinCheck() {
  googleCheck();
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
  if (A.kind === 'web') { s.url = val('aUrl'); if (twinOf(s.url) && val('aName')) s.name = val('aName'); if ($('aGoogle') && !$('aGoogle').hidden) s.account = $('aGoogle').value; }
  else if (A.kind === 'api') Object.assign(s, { baseUrl: val('aBase'), authType: A.auth, authHeader: val('aHeader'), tokenUrl: val('aTokenUrl'), token: ($('aToken') || {}).value || '', username: val('aUser'), password: ($('aPass') || {}).value || '' });
  else {
    // user@host:port, the user and port optional
    const m = val('aHost').replace(/^ssh\s+/, '').match(/^(?:([^@\s]+)@)?([^:\s@]+)(?::(\d+))?$/) || [];
    Object.assign(s, { host: m[2] || val('aHost'), user: m[1] || '', port: Number(m[3]) || 22, production: !!($('aProd') || {}).checked });
  }
  return s;
}
function openAdd(prefill) {
  closeAgent(); closeWs();
  const p = prefill || {};
  A.kind = p.kind || 'web';
  A.auth = 'bearer';
  A.prefill = { aUrl: p.url || '' };
  $('addError').hidden = true;
  $('modal').hidden = false;
  document.body.classList.add('over');
  api.invoke('overlay', { on: true, keep: true, keys: true });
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
  if ((el = q('#abarComment'))) { e.stopPropagation(); api.invoke('app-comment', el.dataset.tab); return; }
  if ((el = q('#modePill'))) { e.stopPropagation(); api.invoke('tab-manual', { id: el.dataset.tab, on: el.dataset.manual === '1' }); return; }
  if ((el = q('#handBack'))) { e.stopPropagation(); api.invoke('tab-manual', { id: el.dataset.tab, on: false, back: true }); return; }
  if ((el = q('[data-close]'))) { api.invoke('tab-close', el.dataset.close); return; }
  if ((el = q('[data-select]'))) { api.invoke('tab-select', el.dataset.select); return; }
  if ((el = q('[data-wsadd]'))) { newAgent(el.dataset.wsadd, ''); return; }
  if ((el = q('[data-wsfold]'))) {
    // The chevron folds; the name shows that workspace (its apps and connections), and opens it.
    const id = el.dataset.wsfold;
    if (q('.chev') || id === S.ws.cur) { fold(id, !FOLD.has(id)); renderSide(); return; }
    fold(id, false); api.invoke('ws-switch', id); return;
  }
  if (q('#sideHide') || q('#sideShow')) { S.prefs = await api.invoke('side-hidden', { hidden: !S.prefs.panelHidden }); render(); return; }
  if (q('#setBtn')) { api.invoke('show-src', 'settings'); return; }
  if (q('#micRow')) { talk(); return; }
  if (q('.airow')) { api.invoke('settings-open', 'ai'); return; }
  if (q('#alsoRow')) { api.invoke('devices-open'); return; }
  if (q('#macRow')) { const r = $('macRow').getBoundingClientRect(); api.invoke('devices-menu', { x: r.left + 8, y: r.top - 8 }); return; }
  if ((el = q('[data-svc]'))) { const k = el.dataset.svc; S.prefs = await api.invoke('svc-open', { svc: k, open: !((S.prefs || {}).svcOpen || {})[k] }); renderSide(); return; }
  if ((el = q('[data-project]'))) { api.invoke('project-open', el.dataset.project).catch((err) => sideToast(plainErr(err))); return; }
  if ((el = q('[data-task]'))) { S.activeTask = el.dataset.task; api.invoke('open-task', { id: el.dataset.task, at: Date.now() }); renderSide(); return; } // (its row is lit at once)
  // Connections at the top: all of them, in every workspace.
  if ((el = q('[data-src]'))) { if (el.dataset.src === 'allconns') api.invoke('conns-filter', ''); api.invoke('show-src', el.dataset.src); return; }
  if ((el = q('[data-aside]'))) { api.invoke('conn-setup-aside', el.dataset.aside.split(' ')); return; }
  if ((el = q('[data-setup]'))) { api.invoke('conn-setup-go', el.dataset.setup); return; }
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
// Escape closes the dialog; Tab stays inside it.
document.addEventListener('keydown', (e) => {
  const ag = !$('agModal').hidden, nw = !$('wsModal').hidden, dv = !$('dvModal').hidden;
  if (!ag && !nw && !dv && $('modal').hidden) return;
  if (e.key === 'Escape' && !e.isComposing) { if (dv) closeDevice(); else if (ag) closeAgent(); else if (nw) closeWs(); else closeAdd(); }
  if (e.key !== 'Tab') return;
  const f = [...$(dv ? 'dvForm' : ag ? 'agForm' : nw ? 'wsForm' : 'addForm').querySelectorAll('button, input, select, textarea')].filter((x) => !x.disabled && x.offsetParent), i = f.indexOf(document.activeElement);
  if (i < 0 || (e.shiftKey ? i === 0 : i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
});

api.on('pyl', (st) => { S = st; render(); });
api.on('prefs', (p) => { if (S) { S.prefs = p; render(); } });
api.on('add-conn', (p) => openAdd(p));
api.on('agent-window', (p) => newAgent(p.ws, '', p.page, p.project));
api.on('new-ws', (p) => newWs(p && p.conns));
api.on('choose-conns', (p) => chooseConns(p.ws));
api.on('focus-address', startEdit);
// The agent's note on a tab fades after a few seconds.
setInterval(() => { if (S) renderBar(); }, 1000);
api.invoke('state').then((st) => { S = st; render(); });
