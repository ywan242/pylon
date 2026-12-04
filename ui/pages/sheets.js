'use strict';
// Sheets: your spreadsheets (in ~/Pylon/Sheets, and others opened lately), and one open in the
// editor (sheet.js). Agents edit the same sheets with pyl sheet; their changes show here as they go.
/* global mountSheet */
const P = { list: [], file: '', editor: null, filter: 'all' };
const XL = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="1.8"/><path d="M2.5 6.2h11M2.5 9.8h11M6.3 2.5v11"/></svg>';
const MORE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';
const when = (t) => { const d = new Date(t), now = new Date(); const same = d.toDateString() === now.toDateString(); return same ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.getFullYear() === now.getFullYear() ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }); };
const isAgent = (by) => by && !['You', 'Outside Pylon'].includes(by);
function whereOf(f, dir) {
  if (f.startsWith(dir + '/')) return '';
  if (/\/Tasks\/[^/]+\//.test(f)) return 'In a task’s folder';
  if (/\/Files\//.test(f)) return 'In Files: ' + f.replace(/^.*\/Files\//, '').replace(/\/[^/]+$/, '');
  return f.replace(/^\/Users\/[^/]+/, '~').replace(/\/[^/]+$/, '');
}

async function loadList() {
  const d = await call('sheets-list');
  if (!d) return;
  P.list = d.list; P.dir = d.dir;
  // Shared with you: All, Mine, Shared (only once something is).
  const shared = d.list.filter((x) => x.share && x.share.owner);
  if (!shared.length) P.filter = 'all';
  $('filter').hidden = !shared.length;
  $('filter').innerHTML = [['all', 'All'], ['mine', 'Mine'], ['shared', 'Shared']].map(([k, l]) => `<button class="${P.filter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('');
  const pick = (x) => P.filter === 'all' || (P.filter === 'shared' ? !!(x.share && x.share.owner) : !(x.share && x.share.owner));
  const here = d.list.filter((x) => x.here && pick(x)), other = P.filter === 'shared' ? [] : d.list.filter((x) => !x.here);
  $('count').textContent = here.length ? String(here.length) : '';
  if (!d.list.length) {
    $('body').innerHTML = `<div class="sempty"><div class="big"><svg width="28" height="28" viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="1.3" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="1.8"/><path d="M2.5 6.2h11M2.5 9.8h11M6.3 2.5v11"/></svg></div>
      <h2>No sheets yet</h2><p>Make one here, open a spreadsheet you have, or ask an agent to build one for you. You'll see its changes as it works.</p>
      <div class="btns"><button class="btn" data-act="import">Open…</button><button class="btn primary" data-act="new">New sheet</button></div></div>`;
    return;
  }
  const row = (x) => `<div class="srow" data-file="${esc(x.file)}">
      <span class="ic${x.ext !== 'xlsx' ? ' csv' : ''}">${x.ext === 'xlsx' ? XL : esc(x.ext.toUpperCase())}</span>
      <span class="nm">${esc(x.name)}${shareBadge(x.share)}${!x.here ? `<small>${esc(whereOf(x.file, d.dir))}</small>` : ''}</span>
      <span class="by${isAgent(x.by) ? ' agent' : ''}">${x.by ? esc(x.by === 'You' ? 'Edited by you' : x.by === 'Outside Pylon' ? 'Changed outside Pylon' : 'Edited by ' + x.by) : ''}</span>
      <span class="at">${when(x.at)}</span>
      ${x.here ? `<button class="more" data-more="${esc(x.file)}" aria-label="More for ${esc(x.name)}" title="More">${MORE}</button>` : '<span></span>'}
    </div>`;
  $('body').innerHTML = `<div class="shead"><span></span><span>Name</span><span class="h-by">Last edit</span><span>Changed</span><span></span></div>${here.map(row).join('')}${other.length ? `<div class="sgroup">Opened lately, elsewhere</div>${other.map(row).join('')}` : ''}`;
}

function openBook(file) {
  P.file = file;
  $('list').hidden = true; $('book').hidden = false;
  const x = P.list.find((y) => y.file === file);
  $('bname').value = x ? x.name : file.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
  $('bname').readOnly = !(x && x.here);
  $('bwhere').textContent = x && !x.here ? whereOf(file, P.dir) : file.endsWith('.csv') ? 'CSV: values only' : x && x.share && x.share.owner ? `${x.share.owner}’s · ${x.share.role === 'edit' ? 'you can edit' : 'you can view'}` : '';
  $('share').hidden = !(x && x.here && x.ext === 'xlsx');
  document.title = $('bname').value;
  const host = $('host');
  host.replaceChildren();
  const el = document.createElement('div');
  host.appendChild(el);
  P.editor = mountSheet(el, { file, onCopy: (f) => { loadList().then(() => openBook(f)); } });
  history.replaceState(null, '', `?${new URLSearchParams({ id: params.get('id') || '', file })}`);
}
function closeBook() {
  P.file = ''; P.editor = null;
  $('book').hidden = true; $('list').hidden = false;
  $('host').replaceChildren();
  document.title = 'Sheets';
  history.replaceState(null, '', `?${new URLSearchParams({ id: params.get('id') || '' })}`);
  loadList();
}
async function newSheet() {
  const r = await call('sheets-new', { name: 'Untitled sheet' });
  await loadList();
  openBook(r.file);
  setTimeout(() => { $('bname').focus(); $('bname').select(); }, 50);
}
async function importSheets() {
  const r = await call('sheets-import');
  await loadList();
  if (r && r.files && r.files.length === 1) openBook(r.files[0]);
}

document.addEventListener('click', async (e) => {
  const t = (s) => e.target.closest(s);
  let b;
  if (t('#new') || (b = t('[data-act="new"]'))) { newSheet(); return; }
  if (t('#import') || t('[data-act="import"]')) { importSheets(); return; }
  if (t('#back')) { closeBook(); return; }
  if ((b = t('#share'))) { sharePop(b, 'sheets', P.file, $('bname').value); return; }
  if ((b = t('[data-filter]'))) { P.filter = b.dataset.filter; loadList(); return; }
  if ((b = t('#export'))) { popMenu(b, SHEET_EXPORT, (as) => exportSheet(P.file, P.editor && P.editor.sheet, as)); return; }
  if (t('#reveal')) { call('sheet-reveal', { file: P.file }); return; }
  if ((b = t('[data-more]'))) {
    e.stopPropagation();
    const f = b.dataset.more, x = P.list.find((y) => y.file === f);
    if (x && confirm(`Move “${x.name}” to the Trash?`)) { await call('sheets-trash', f); loadList(); }
    return;
  }
  if ((b = t('.srow'))) openBook(b.dataset.file);
});
// The name: a rename of the file in Sheets.
$('bname').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('bname').blur(); } if (e.key === 'Escape') { const x = P.list.find((y) => y.file === P.file); $('bname').value = x ? x.name : $('bname').value; $('bname').blur(); } });
$('bname').addEventListener('blur', async () => {
  const x = P.list.find((y) => y.file === P.file);
  const name = $('bname').value.trim();
  if (!x || !x.here || !name || name === x.name) { if (x) $('bname').value = x.name; return; }
  try {
    const r = await call('sheets-rename', { file: P.file, name });
    await loadList();
    openBook(r.file);
  } catch (err) { $('bname').value = x.name; }
});
api.on('sheets', (d) => {
  if (d && d.open) { loadList().then(() => openBook(d.open)); return; }
  if (!P.file) loadList();
});
document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n' && !P.file) { e.preventDefault(); newSheet(); } });

loadList().then(() => { const f = params.get('file'); if (f) openBook(f); });
