'use strict';
// Sheets: your spreadsheets (in ~/Pylon/Sheets, and others opened lately), and one open in the
// editor (sheet.js). Agents make and change sheets with pyl sheet; their changes show here as they go.
// A list to look at, and a grid to type in: making, renaming and deleting go by asking (Comment).
/* global mountSheet, ui, pylonPageComments */
const P = { list: [], file: '', editor: null, dir: '' };
const XL = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6.5h11M6.5 6.5v7"/></svg>';
const PINIT = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6z"/><path d="M8 8.5V14"/></svg>';
const FINDER = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5a1 1 0 011-1h3l1.5 1.5h4.5a1 1 0 011 1v6a1 1 0 01-1 1h-9a1 1 0 01-1-1z"/></svg>';
const short = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : s < 172800 ? 'yesterday' : Math.round(s / 86400) + ' days ago'; };
const byWords = (x) => (!x.by ? '' : x.by === 'You' ? 'You' : x.by === 'Outside Pylon' ? 'Outside Pylon' : x.by);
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
  const here = d.list.filter((x) => x.here), other = d.list.filter((x) => !x.here);
  $('lbar').innerHTML = pageBar({ title: 'Sheets', count: here.length || '' });
  const row = (x) => `<div class="irow" data-file="${esc(x.file)}" data-part="${esc(x.file)}" data-label="${esc(`Sheet “${x.name}”, ${x.file}`)}" role="button" tabindex="0">${XL}<span class="nm"><b>${esc(x.name)}${x.ext !== 'xlsx' ? `<span class="ui-badge">${esc(x.ext.toUpperCase())}</span>` : ''}${shareBadge(x.share)}</b>${!x.here ? `<small>${esc(whereOf(x.file, d.dir))}</small>` : ''}</span><span class="st">${esc([byWords(x), short(x.at)].filter(Boolean).join(' · '))}</span></div>`;
  $('body').innerHTML = '<div class="icol">' + (!d.list.length ? '<p class="iempty">No sheets yet. Ask any agent to make one.</p>'
    : (here.length ? `<div class="irows">${here.map(row).join('')}</div>` : '') + (other.length ? `<div class="ihead">Opened lately</div><div class="irows">${other.map(row).join('')}</div>` : '')) + '</div>';
  if (C) C.get();
}

function openBook(file) {
  P.file = file;
  $('list').hidden = true; $('book').hidden = false;
  const x = P.list.find((y) => y.file === file);
  const name = x ? x.name : file.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
  const meta = file.endsWith('.csv') ? 'CSV, values only' : x && x.share && x.share.owner ? `${x.share.owner}’s · ${x.share.role === 'edit' ? 'you can edit' : 'you can view'}` : x ? [x.by && x.by !== 'You' ? (x.by === 'Outside Pylon' ? 'Edited outside Pylon' : `Edited by ${x.by}`) : '', short(x.at)].filter(Boolean).join(' · ') : '';
  $('lbar').replaceChildren(); // one page bar at a time: they share their ids
  $('bbar').innerHTML = pageBar({ back: true, title: name, meta, kbd: false });
  if (x && !x.here) $('pbName').title = whereOf(file, P.dir);
  document.title = name;
  const host = $('host');
  host.replaceChildren();
  const el = document.createElement('div');
  host.appendChild(el);
  P.editor = mountSheet(el, { file, onSaved: () => { const m = $('pbMeta'); if (m) m.textContent = 'Saved'; }, onCopy: (f) => { loadList().then(() => openBook(f)); } });
  history.replaceState(null, '', `?${new URLSearchParams({ id: params.get('id') || '', file })}`);
  if (C) C.get();
}
async function closeBook() {
  if (P.editor) await P.editor.leave(); // what is being typed in a cell is kept
  P.file = ''; P.editor = null;
  $('book').hidden = true; $('list').hidden = false;
  $('host').replaceChildren(); $('bbar').replaceChildren();
  document.title = 'Sheets';
  history.replaceState(null, '', `?${new URLSearchParams({ id: params.get('id') || '' })}`);
  loadList();
}

document.addEventListener('click', async (e) => {
  if (C && C.mode) return;
  const t = (s) => e.target.closest(s);
  let b;
  if (t('#pbBack')) { closeBook(); return; }
  if ((b = t('#pbMore'))) {
    if (!P.file) { ui.menu(b, [{ label: 'Show in Finder', icon: FINDER, run: () => call('sheet-reveal', { file: P.dir }) }]); return; }
    const x = P.list.find((y) => y.file === P.file), file = P.file, name = $('pbName').textContent;
    const p = x && x.here ? await pinChoice('sheet', file.split('/').pop()) : null;
    ui.menu(b, [
      x && x.here && x.ext === 'xlsx' && { label: 'Share…', run: () => sharePop(b, 'sheets', file, name) },
      'sep',
      ...SHEET_EXPORT.map((o) => ({ label: `Export as ${o.label}`, run: () => exportSheet(file, P.editor && P.editor.sheet, o.id) })),
      'sep',
      p && Object.assign(p, { icon: PINIT }),
      { label: 'Show in Finder', icon: FINDER, run: () => call('sheet-reveal', { file }) },
    ].filter(Boolean));
    return;
  }
  if ((b = t('[data-file]'))) openBook(b.dataset.file);
});
document.addEventListener('keydown', (e) => { const r = e.target.closest && e.target.closest('[data-file]'); if (r && e.key === 'Enter') openBook(r.dataset.file); });
api.on('sheets', (d) => {
  if (d && d.moved && P.file === d.moved[0]) { loadList().then(() => openBook(d.moved[1])); return; }
  if (d && d.open) { loadList().then(() => openBook(d.open)); return; }
  if (!P.file) loadList();
});
// Comment: on a sheet's row in the list, or a cell (or a selection) in the sheet; it goes to the
// agent that last changed the sheet, else Assistant.
const cellPart = (el, x, y) => (!P.file ? el.closest('[data-part]') : P.editor && P.editor.partAt ? P.editor.partAt(x, y) : null);
const C = typeof pylonPageComments === 'function' ? pylonPageComments({ key: () => (P.file ? 'sheet:' + P.file : 'sheets:'), part: cellPart, typed: () => !!P.file }) : null;

loadList().then(() => { const f = params.get('file'); if (f) openBook(f); });
