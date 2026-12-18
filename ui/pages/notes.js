'use strict';
// Notes, the app's own page: every note in one list. A note opens in a tab of its own.
const N = { notes: [], dir: '', conn: null, filter: 'all', q: '', trig: null };
const short = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : s < 172800 ? 'yesterday' : Math.round(s / 86400) + ' days ago'; };
const theirs = (n) => !!(n.share && n.share.owner);
const mine = (n) => !n.agent && !theirs(n);
const svg = (d, fill) => `<svg width="16" height="16" viewBox="0 0 16 16" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true">${d}</svg>`;
const ICON = {
  search: svg('<circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25 13.5 13.5"/>'),
  more: svg('<circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/>', true),
  plus: svg('<path d="M8 3.5v9M3.5 8h9"/>'),
  note: svg('<path d="M4 2.5h5.5L12 5v8.5H4z"/><path d="M9.5 2.5V5H12M6 8.5h4M6 11h3"/>'),
  folder: svg('<path d="M2.5 4.5v8h11v-6.5H8L6.5 4.5z"/>'),
};

function render() {
  const c = N.conn;
  const counts = { all: N.notes.length, mine: N.notes.filter(mine).length, agents: N.notes.filter((n) => n.agent && !theirs(n)).length, shared: N.notes.filter(theirs).length };
  const q = N.q.trim().toLowerCase();
  const shown = N.notes.filter((n) => (N.filter === 'all' || (N.filter === 'mine' ? mine(n) : N.filter === 'shared' ? theirs(n) : n.agent && !theirs(n))) && (!q || (n.title + ' ' + n.snippet + ' ' + n.folder).toLowerCase().includes(q) || (N.hitsFor === q && N.hits.has(n.rel))));
  const has = N.notes.length > 0;
  let h = `<header class="ui-page-head"><h1>Notes</h1>${has ? `<span class="ui-count">${counts.all}</span>` : ''}<span class="ui-spacer"></span>
    ${has ? `<label class="ui-search">${ICON.search}<input id="q" class="ui-field" type="search" placeholder="Search notes" value="${esc(N.q)}" aria-label="Search notes"></label>` : ''}
    <button class="ui-button ui-icon-button" data-act="more" data-align="end" aria-label="More" aria-haspopup="menu" aria-expanded="false">${ICON.more}</button>
    ${has ? `<button class="ui-button primary" data-act="new">${ICON.plus}New note</button>` : ''}</header><div class="nbody">`;
  if (!has) {
    h += `<div class="ui-empty page">${ICON.note}<h2>No notes yet</h2><p>Write one, or ask an agent in a task to take notes.</p><button class="ui-button primary" data-act="new">${ICON.plus}New note</button></div>`;
  } else {
    h += `<div class="ui-seg" role="group" aria-label="Show">${[['all', 'All'], ['mine', 'Mine'], ['agents', 'By agents']].concat(counts.shared ? [['shared', 'Shared']] : []).map(([k, l]) => `<button class="${N.filter === k ? 'on' : ''}" aria-pressed="${N.filter === k}" data-filter="${k}">${l}<span class="ui-count">${counts[k]}</span></button>`).join('')}</div>`;
    h += `<table class="ui-table ntable"><thead><tr><th>Title</th><th class="w-f">Folder</th><th class="w-e">Last edit</th><th class="w-w">Words</th></tr></thead><tbody>`;
    h += shown.map((n) => `<tr data-rel="${esc(n.rel)}" tabindex="0"><td><div class="t">${esc(n.title)}${shareBadge(n.share)}</div><div class="s">${esc((q && N.hitsFor === q && !n.snippet.toLowerCase().includes(q) && N.hits.get(n.rel)) || n.snippet) || 'Empty'}</div></td>
      <td>${esc(n.folder) || '<span class="faint">—</span>'}</td><td>${esc(n.by)} · ${esc(short(n.at))}</td><td class="num">${n.words.toLocaleString()}</td></tr>`).join('');
    if (!shown.length) h += `<tr class="none"><td colspan="4">No matches</td></tr>`;
    h += '</tbody></table>';
  }
  h += triggersSection(N.trig) + '</div>';
  const had = document.activeElement && document.activeElement.id === 'q';
  const pos = had ? document.activeElement.selectionStart : 0;
  $('main').innerHTML = h;
  if (had) { const i = $('q'); i.focus(); i.setSelectionRange(pos, pos); }
}
async function load() {
  const r = await call('notes-list');
  N.hitsFor = ''; if (N.q) look();
  Object.assign(N, { notes: r.notes || [], dir: r.dir || '', conn: r.conn });
  N.trig = r.conn ? await call('triggers-list', r.conn.id) : null;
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
  const f = e.target.closest('[data-filter]');
  if (f) { N.filter = f.dataset.filter; render(); return; }
  const a = e.target.closest('[data-act]');
  if (a && a.dataset.act === 'new') { call('note-new', {}); return; }
  if (a && a.dataset.act === 'more') { window.ui.menu(a, [{ label: 'Show in Finder', icon: ICON.folder, run: () => call('notes-folder') }]); return; }
  const r = e.target.closest('tr[data-rel]');
  if (r) call('note-open', r.dataset.rel);
});
document.addEventListener('keydown', (e) => { const r = e.target.closest && e.target.closest('tr[data-rel]'); if (r && e.key === 'Enter') call('note-open', r.dataset.rel); });
let soon = null;
api.on('notes', () => { clearTimeout(soon); soon = setTimeout(load, 150); });
api.on('triggers', () => { clearTimeout(soon); soon = setTimeout(load, 150); });
setInterval(() => { if (document.visibilityState === 'visible') render(); }, 60000); // "5 min ago" stays true
load();
