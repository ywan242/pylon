'use strict';
// Notes, the app's own page: every note in one list. A note opens in a tab of its own.
const N = { notes: [], dir: '', conn: null, filter: 'all', q: '', trig: null };
const short = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : s < 172800 ? 'yesterday' : Math.round(s / 86400) + ' days ago'; };
const theirs = (n) => !!(n.share && n.share.owner);
const mine = (n) => !n.agent && !theirs(n);

function render() {
  const c = N.conn;
  const counts = { all: N.notes.length, mine: N.notes.filter(mine).length, agents: N.notes.filter((n) => n.agent && !theirs(n)).length, shared: N.notes.filter(theirs).length };
  const q = N.q.trim().toLowerCase();
  const shown = N.notes.filter((n) => (N.filter === 'all' || (N.filter === 'mine' ? mine(n) : N.filter === 'shared' ? theirs(n) : n.agent && !theirs(n))) && (!q || (n.title + ' ' + n.snippet + ' ' + n.folder).toLowerCase().includes(q)));
  let h = `<header class="nhead">${c ? chipOf(c, 32) : ''}<div class="who"><div class="nm"><h1>Notes</h1><span class="kind">app</span><span class="stt"><span class="dot ok"></span>On this Mac</span></div>
    <div class="sub"><button class="link mono" data-act="folder" title="Show the folder in Finder">${esc(N.dir.replace(/^\/Users\/[^/]+/, '~'))}</button> · pyl notes</div></div>
    <label class="search"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg><input id="q" type="search" placeholder="Search notes" value="${esc(N.q)}" aria-label="Search notes"></label>
    <button class="btn primary" data-act="new">New note</button></header>`;
  if (!N.notes.length) {
    h += `<div class="nempty"><p><b>No notes yet.</b></p><button class="btn" data-act="new">New note</button></div>`;
  } else {
    h += `<div class="nbar"><div class="segbar" role="group" aria-label="Show">${[['all', 'All'], ['mine', 'Mine'], ['agents', 'By agents']].concat(counts.shared ? [['shared', 'Shared']] : []).map(([k, l]) => `<button class="${N.filter === k ? 'on' : ''}" data-filter="${k}">${l} <span class="faint">${counts[k]}</span></button>`).join('')}</div><span class="grow"></span><span class="faint">Newest first</span></div>`;
    h += `<table class="ntable"><thead><tr><th>Title</th><th class="w-f">Folder</th><th class="w-e">Last edit</th><th class="w-w">Words</th></tr></thead><tbody>`;
    h += shown.map((n) => `<tr data-rel="${esc(n.rel)}" tabindex="0"><td><div class="t">${esc(n.title)}${shareBadge(n.share)}</div><div class="s">${esc(n.snippet) || '<span class="faint">Empty</span>'}</div></td>
      <td class="dim">${esc(n.folder) || '<span class="faint">—</span>'}</td><td class="dim">${esc(n.by)} · ${esc(short(n.at))}</td><td class="dim num">${n.words.toLocaleString()}</td></tr>`).join('');
    if (!shown.length) h += `<tr class="none"><td colspan="4" class="faint">No note matches.</td></tr>`;
    h += '</tbody></table>';
  }
  h += triggersSection(N.trig);
  const had = document.activeElement && document.activeElement.id === 'q';
  const pos = had ? document.activeElement.selectionStart : 0;
  $('main').innerHTML = h;
  if (had) { const i = $('q'); i.focus(); i.setSelectionRange(pos, pos); }
}
async function load() {
  const r = await call('notes-list');
  Object.assign(N, { notes: r.notes || [], dir: r.dir || '', conn: r.conn });
  N.trig = r.conn ? await call('triggers-list', r.conn.id) : null;
  render();
}
document.addEventListener('input', (e) => { if (e.target.id === 'q') { N.q = e.target.value; render(); } });
document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-filter]');
  if (f) { N.filter = f.dataset.filter; render(); return; }
  const a = e.target.closest('[data-act]');
  if (a && a.dataset.act === 'new') { call('note-new', {}); return; }
  if (a && a.dataset.act === 'folder') { call('notes-folder'); return; }
  const r = e.target.closest('tr[data-rel]');
  if (r) call('note-open', r.dataset.rel);
});
document.addEventListener('keydown', (e) => { const r = e.target.closest && e.target.closest('tr[data-rel]'); if (r && e.key === 'Enter') call('note-open', r.dataset.rel); });
let soon = null;
api.on('notes', () => { clearTimeout(soon); soon = setTimeout(load, 150); });
api.on('triggers', () => { clearTimeout(soon); soon = setTimeout(load, 150); });
setInterval(() => { if (document.visibilityState === 'visible') render(); }, 60000); // "5 min ago" stays true
load();
