'use strict';
// Notes, the app's own page: every note in one list. A note opens in a tab of its own.
const N = { notes: [], dir: '', conn: null, q: '' };
const short = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : s < 172800 ? 'yesterday' : Math.round(s / 86400) + ' days ago'; };
const svg = (d, fill) => `<svg width="16" height="16" viewBox="0 0 16 16" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true">${d}</svg>`;
const ICON = {
  search: svg('<circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25 13.5 13.5"/>'),
  more: svg('<circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/>', true),
  plus: svg('<path d="M8 3.5v9M3.5 8h9"/>'),
  note: svg('<path d="M4 2.5h5.5L12 5v8.5H4z"/><path d="M9.5 2.5V5H12M6 8.5h4M6 11h3"/>'),
  folder: svg('<path d="M2.5 4.5v8h11v-6.5H8L6.5 4.5z"/>'),
};

// A list to look at: rows with the first line, who and when, folders as small heads. Search only
// once it's long. Notes are written by agents (and typed into on their page); nothing to operate here.
const LONG = 20;
function render() {
  const q = N.q.trim().toLowerCase(), long = N.notes.length > LONG;
  if (!long) N.q = '';
  const shown = N.notes.filter((n) => !q || (n.title + ' ' + n.snippet + ' ' + n.folder).toLowerCase().includes(q) || (N.hitsFor === q && N.hits.has(n.rel)));
  const row = (n) => `<div class="irow" data-rel="${esc(n.rel)}" data-part="${esc(n.rel)}" data-label="${esc(`Note “${n.title}”, ${n.rel}`)}" role="button" tabindex="0">${ICON.note}<span class="nm"><b>${esc(n.title)}${shareBadge(n.share)}</b><small>${esc((q && N.hitsFor === q && !n.snippet.toLowerCase().includes(q) && N.hits.get(n.rel)) || n.snippet) || 'Empty'}</small></span><span class="st">${esc(n.by)} · ${esc(short(n.at))}</span></div>`;
  const folders = [...new Set(shown.map((n) => n.folder))].sort((x, y) => x.localeCompare(y));
  let h = pageBar({ title: 'Notes', count: N.notes.length || '' }) + '<div class="icol">';
  if (!N.notes.length) h += '<p class="iempty">No notes yet. Ask any agent to write one.</p>';
  else {
    if (long) h += `<label class="ui-search">${ICON.search}<input id="q" class="ui-field" type="search" placeholder="Search notes" value="${esc(N.q)}" aria-label="Search notes"></label>`;
    for (const f of folders.filter((x) => x === '').concat(folders.filter((x) => x !== ''))) h += (f ? `<div class="ihead">${esc(f)}</div>` : '') + `<div class="irows">${shown.filter((n) => n.folder === f).map(row).join('')}</div>`;
    if (!shown.length) h += `<p class="inone">No note matches “${esc(N.q.trim())}”.</p>`;
  }
  h += '</div>';
  const had = document.activeElement && document.activeElement.id === 'q';
  const pos = had ? document.activeElement.selectionStart : 0;
  $('main').innerHTML = h;
  if (had) { const i = $('q'); i.focus(); i.setSelectionRange(pos, pos); }
  if (C) C.get();
}
async function load() {
  const r = await call('notes-list');
  N.hitsFor = ''; if (N.q) look();
  Object.assign(N, { notes: r.notes || [], dir: r.dir || '', conn: r.conn });
  render();
}
// What's in the notes themselves is looked up as you type; titles match at once.
let looking = 0;
async function look() {
  const q = N.q.trim().toLowerCase();
  if (!q || N.hitsFor === q) return;
  const r = await call('notes-search', q).catch(() => []);
  if (N.q.trim().toLowerCase() !== q) return;
  N.hitsFor = q; N.hits = new Map(r.map((x) => [x.rel, x.hit.replace(/[#*_`>|]+/g, ' ').replace(/\s+/g, ' ').trim()]));
  render();
}
document.addEventListener('input', (e) => {
  if (e.target.id !== 'q') return;
  N.q = e.target.value; render();
  clearTimeout(looking); looking = setTimeout(look, 150);
});
document.addEventListener('click', (e) => {
  if (C && C.mode) return;
  if (e.target.closest('#pbMore')) { window.ui.menu(e.target.closest('#pbMore'), [{ label: 'Show in Finder', icon: ICON.folder, run: () => call('notes-folder') }]); return; }
  const r = e.target.closest('[data-rel]');
  if (r) call('note-open', r.dataset.rel);
});
document.addEventListener('keydown', (e) => { const r = e.target.closest && e.target.closest('[data-rel]'); if (r && e.key === 'Enter') call('note-open', r.dataset.rel); });
let soon = null;
api.on('notes', () => { clearTimeout(soon); soon = setTimeout(load, 150); });
setInterval(() => { if (document.visibilityState === 'visible') render(); }, 60000); // "5 min ago" stays true
// Comment: to Assistant (or the workspace's first agent), on a note's row or the list.
const C = typeof pylonPageComments === 'function' ? pylonPageComments({ key: () => 'notes:' }) : null;
load();
