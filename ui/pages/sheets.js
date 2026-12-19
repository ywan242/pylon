'use strict';
// Sheets: your spreadsheets (in ~/Pylon/Sheets, and others opened lately), and one open in the
// editor (sheet.js). Agents edit the same sheets with pyl sheet; their changes show here as they go.
/* global mountSheet, ui */
const P = { list: [], file: '', editor: null, filter: 'all' };
const XL = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6.5h11M6.5 6.5v7"/></svg>';
const MORE = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/></svg>';
const TRASH = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>';
const PLUS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
const PINIT = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6z"/><path d="M8 8.5V14"/></svg>';
const FINDER = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5a1 1 0 011-1h3l1.5 1.5h4.5a1 1 0 011 1v6a1 1 0 01-1 1h-9a1 1 0 01-1-1z"/></svg>';
const when = (t) => { const d = new Date(t), now = new Date(); const same = d.toDateString() === now.toDateString(); return same ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.getFullYear() === now.getFullYear() ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }); };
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
  $('filter').innerHTML = [['all', 'All'], ['mine', 'Mine'], ['shared', 'Shared']].map(([k, l]) => `<button class="${P.filter === k ? 'on' : ''}" aria-pressed="${P.filter === k}" data-filter="${k}">${l}</button>`).join('');
  const pick = (x) => P.filter === 'all' || (P.filter === 'shared' ? !!(x.share && x.share.owner) : !(x.share && x.share.owner));
  const here = d.list.filter((x) => x.here && pick(x)), other = P.filter === 'shared' ? [] : d.list.filter((x) => !x.here);
  $('count').textContent = here.length ? String(here.length) : '';
  // While the list is empty, the empty state carries the primary button.
  $('new').hidden = !d.list.length;
  if (!d.list.length) {
    $('body').innerHTML = `<div class="ui-empty page">${XL}
      <h2>No sheets yet</h2>
      <p>Make one, or open a spreadsheet from your Mac.</p>
      <button class="ui-button primary" data-act="new">${PLUS}New sheet</button></div>`;
    return;
  }
  const row = (x) => `<div class="srow${!x.here ? ' two' : ''}" data-file="${esc(x.file)}">
      <span class="ic">${XL}</span>
      <span class="nm">${esc(x.name)}${x.ext !== 'xlsx' ? `<span class="ui-badge">${esc(x.ext.toUpperCase())}</span>` : ''}${shareBadge(x.share)}${!x.here ? `<small>${esc(whereOf(x.file, d.dir))}</small>` : ''}</span>
      <span class="by">${x.by ? esc(x.by === 'You' ? 'Edited by you' : x.by === 'Outside Pylon' ? 'Changed outside Pylon' : 'Edited by ' + x.by) : ''}</span>
      <span class="at">${when(x.at)}</span>
      ${x.here ? `<button class="ui-button ui-icon-button more" data-more="${esc(x.file)}" aria-haspopup="menu" aria-expanded="false" aria-label="More for ${esc(x.name)}">${MORE}</button>` : '<span></span>'}
    </div>`;
  $('body').innerHTML = `<div class="shead"><span></span><span>Name</span><span class="h-by">Last edit</span><span>Changed</span><span></span></div>${here.map(row).join('')}${other.length ? `<div class="sgroup">Recently opened</div>${other.map(row).join('')}` : ''}`;
}

function openBook(file) {
  P.file = file;
  $('list').hidden = true; $('book').hidden = false;
  const x = P.list.find((y) => y.file === file);
  $('bname').value = x ? x.name : file.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
  $('bname').readOnly = !(x && x.here);
  // No folder path in the header: where it is shows on hover, and Show in Finder is in the ⋯ menu.
  $('bname').title = x && !x.here ? whereOf(file, P.dir) : '';
  $('bwhere').textContent = file.endsWith('.csv') ? 'CSV, values only' : x && x.share && x.share.owner ? `${x.share.owner}’s · ${x.share.role === 'edit' ? 'you can edit' : 'you can view'}` : '';
  $('share').hidden = !(x && x.here && x.ext === 'xlsx');
  document.title = $('bname').value;
  const host = $('host');
  host.replaceChildren();
  const el = document.createElement('div');
  host.appendChild(el);
  P.editor = mountSheet(el, { file, onCopy: (f) => { loadList().then(() => openBook(f)); } });
  history.replaceState(null, '', `?${new URLSearchParams({ id: params.get('id') || '', file })}`);
}
async function closeBook() {
  if (P.editor) await P.editor.leave(); // what is being typed in a cell is kept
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
  if (t('#new') || t('[data-act="new"]')) { newSheet(); return; }
  if (t('#import') || t('[data-act="import"]')) { importSheets(); return; }
  if (t('#back')) { closeBook(); return; }
  if ((b = t('#share'))) { sharePop(b, 'sheets', P.file, $('bname').value); return; }
  if ((b = t('[data-filter]'))) { P.filter = b.dataset.filter; loadList(); return; }
  if ((b = t('#export'))) { popMenu(b, SHEET_EXPORT, (as) => exportSheet(P.file, P.editor && P.editor.sheet, as)); return; }
  if ((b = t('#bmore'))) { b.dataset.align = 'end'; const x = P.list.find((y) => y.file === P.file), file = P.file; Promise.resolve(x && x.here ? pinChoice('sheet', file.split('/').pop()) : null).then((p) => ui.menu(b, [p && Object.assign(p, { icon: PINIT }), { label: 'Show in Finder', icon: FINDER, run: () => call('sheet-reveal', { file }) }])); return; }
  if ((b = t('[data-more]'))) {
    e.stopPropagation();
    const f = b.dataset.more, x = P.list.find((y) => y.file === f);
    if (!x) return;
    b.dataset.align = 'end';
    Promise.resolve(x.here ? pinChoice('sheet', f.split('/').pop()) : null).then((p) => ui.menu(b, [
      p && Object.assign(p, { icon: PINIT }),
      { label: 'Show in Finder', icon: FINDER, run: () => call('sheet-reveal', { file: f }) },
      'sep',
      { label: 'Move to Trash', icon: TRASH, danger: true, run: async () => {
        if (!(await ui.confirm(`Move “${x.name}” to the Trash?`, 'You can get it back from the Trash in Finder.', 'Move to Trash', { danger: true }))) return;
        await call('sheets-trash', f); loadList(); toast(`Moved “${x.name}” to the Trash`);
      } },
    ]));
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
  if (d && d.moved && P.file === d.moved[0]) { loadList().then(() => openBook(d.moved[1])); return; }
  if (d && d.open) { loadList().then(() => openBook(d.open)); return; }
  if (!P.file) loadList();
});
document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n' && !P.file) { e.preventDefault(); newSheet(); } });

loadList().then(() => { const f = params.get('file'); if (f) openBook(f); });
