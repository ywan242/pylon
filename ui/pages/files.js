'use strict';
// Files' page: just your folders. Add files (the Mac's picker) or drag them in; they're read,
// named and put in folders by your coding agent, which shows only in a small card in the corner,
// then a line with Show and Undo. Ask your files: an answer with the files it used, each opening
// beside it at the page it came from.
const F = { rel: new URLSearchParams(location.search).get('at') || '', data: null, view: 'list', ask: null, hits: null, open: null, batches: {}, min: false, hist: null, drag: null };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function when(t) {
  if (!t) return '';
  const d = new Date(t), n = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const k = Math.round((day(n) - day(d)) / 86400000);
  if (k === 0) return 'Today';
  if (k === 1) return 'Yesterday';
  return d.getFullYear() === n.getFullYear() ? `${MON[d.getMonth()]} ${d.getDate()}` : `${MON[d.getMonth()]} ${d.getFullYear()}`;
}
const size = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const crumb = (rel) => String(rel || '').split('/').filter(Boolean).join(' / ');
const FOLDER = '<svg class="ico" viewBox="0 0 16 16" fill="var(--folder)" stroke="var(--folder-line)" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 4h4.5l1.5 1.5h7V13h-13z"/></svg>';
const PIN = '<svg class="pinned" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-label="Pinned"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6z"/><path d="M8 8.5V14"/></svg>';
const CHECK = '<svg class="okk" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3 3 7-7"/></svg>';
const CROSS = '<svg class="bad" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
function extTag(name) {
  const e = (String(name).match(/\.([a-z0-9]{1,6})$/i) || [, ''])[1].toLowerCase();
  const kind = e === 'pdf' ? 'pdf' : /^(docx?|rtf|odt|pages|txt|md)$/.test(e) ? 'doc' : /^(xlsx?|xlsm|csv|tsv|numbers|ods)$/.test(e) ? 'xls' : /^(pptx?|key|odp)$/.test(e) ? 'ppt' : '';
  return `<span class="ext ${kind}">${esc(e.slice(0, 4).toUpperCase())}</span>`;
}

/* ---------- Loading ---------- */
let loading = false, again = false;
async function load() {
  if (loading) { again = true; return; }
  loading = true;
  try {
    const d = await call('files-list', F.rel);
    if (!d) return;
    if (d.rel !== F.rel) F.rel = d.rel; // the folder went away: back to the top
    F.data = d;
    for (const b of d.active || []) F.batches[b.id] = b;
    if (F.view === 'history') F.hist = await call('files-history');
    render();
    renderCard();
  } finally { loading = false; if (again) { again = false; load(); } }
}

/* ---------- Header ---------- */
function header() {
  const d = F.data;
  const parts = F.rel ? F.rel.split('/') : [];
  let h = F.view === 'list' && !parts.length ? 'Files' : `<span class="crumb" data-go="">Files</span>`;
  parts.forEach((p, i) => {
    const r = parts.slice(0, i + 1).join('/');
    h += `<span class="sl">/</span>${i === parts.length - 1 && F.view === 'list' ? `<span>${esc(p)}</span>` : `<span class="crumb" data-go="${esc(r)}">${esc(p)}</span>`}`;
  });
  if (F.view === 'history') h += '<span class="sl">/</span><span>History</span>';
  // Beside a file there's less room: only where you are (Back goes up).
  if ($('split').classList.contains('open') && F.view === 'list' && parts.length) h = `<span>${esc(parts[parts.length - 1])}</span>`;
  if (F.view === 'ask') h = `<span class="crumb" data-go="">Files</span><span class="sl">/</span><span>Ask</span>`;
  $('crumbs').innerHTML = h;
  $('back').hidden = F.view === 'list' && !F.rel;
  $('count').textContent = F.view === 'list' && !F.rel && d && d.total ? `${plural(d.total, 'file')} · ${plural(d.folderCount, 'folder')}` : '';
  const pin = $('pin');
  pin.hidden = !(F.view === 'list' && F.rel && F.rel !== 'Inbox');
  if (!pin.hidden) {
    pin.classList.toggle('on', !!d.pinned);
    pin.textContent = d.pinned ? 'Pinned' : 'Pin';
    pin.title = d.pinned ? 'Pinned: Files leaves it as it is. Click to let Files sort into it again.' : 'Pin it: Files won’t sort anything into it (files dropped on it stay as they are)';
  }
  $('hist').classList.toggle('on', F.view === 'history');
  document.title = F.rel && F.view === 'list' ? F.rel.split('/').pop() : 'Files';
  // Beside a task the same, in the panel's bar (docs/PANEL.md); asking stays in the page, a row
  // that shows when Search is pressed (or an answer is up).
  const crumbs = [{ id: 'go:', text: 'Files' }];
  parts.forEach((p, i) => crumbs.push({ id: 'go:' + parts.slice(0, i + 1).join('/'), text: p }));
  if (F.view === 'history') crumbs.push({ id: 'history', text: 'History' });
  if (F.view === 'ask') crumbs.splice(1, crumbs.length, { id: 'ask', text: 'Ask' });
  const actions = [{ id: 'search', icon: 'search', title: 'Ask your files, or search them', on: F.searching || F.view === 'ask' }];
  if (!pin.hidden) actions.push({ id: 'pin', label: d.pinned ? 'Pinned' : 'Pin', title: pin.title, on: !!d.pinned });
  actions.push({ id: 'history', icon: 'history', title: 'History: every sort, with Undo', on: F.view === 'history' });
  actions.push({ id: 'add', label: 'Add files', primary: true });
  Frame.set({ back: !$('back').hidden, crumbs, meta: $('count').textContent, actions });
  document.body.classList.toggle('searching', !!F.searching || F.view === 'ask');
}
Frame.on(async (id) => {
  if (id === 'back') back();
  else if (id.startsWith('go:')) go(id.slice(3));
  else if (id === 'history') openHistory();
  else if (id === 'add') pick();
  else if (id === 'pin') { await call('files-pin', { rel: F.rel, on: !F.data.pinned }); load(); }
  else if (id === 'search') {
    F.searching = !(F.searching || F.view === 'ask');
    if (!F.searching && F.view === 'ask') back();
    header();
    if (F.searching) { $('ask').focus(); $('ask').select(); }
  }
});

/* ---------- The list ---------- */
function render() {
  header();
  const body = $('body');
  if (F.view === 'history') { body.innerHTML = historyHtml(); return; }
  if (F.view === 'ask') { body.innerHTML = askHtml(); return; }
  const d = F.data;
  if (!d) return;
  if (!d.folders.length && !d.files.length) {
    body.innerHTML = F.rel ? '<div class="empty"><div>Nothing in this folder.</div></div>'
      : `<div class="empty"><div><div class="big">Drop files here</div><div>Documents, slides, spreadsheets, PDFs: each is read, given a clear name and put in a folder.<br>You can ask about them after.</div><button class="addb" data-act="add">Add files</button></div></div>`;
    return;
  }
  let h = d.about ? `<p class="about">${esc(d.about)}</p>` : '';
  h += '<div class="rows">';
  if (d.folders.length) {
    h += `<div class="rhead"><span>Name</span><span>What’s in it</span><span class="num col-n">Files</span><span class="up col-up">Updated</span></div>`;
    for (const f of d.folders) {
      h += `<div class="row" data-folder="${esc(f.rel)}" data-pinned="${f.pinned ? 1 : ''}"><span class="nm">${FOLDER}<span>${esc(f.name)}</span>${f.pinned ? PIN : ''}</span>`
        + `<span class="what" data-about="${esc(f.about || '')}">${esc(f.about || '')}</span><span class="num col-n">${f.count}</span><span class="up col-up">${esc(when(f.updated))}</span></div>`;
    }
  }
  if (d.files.length) {
    h += d.folders.length ? `<div class="sect">${plural(d.files.length, 'file')}</div>` : `<div class="rhead"><span>Name</span><span>What it is</span><span class="num col-n">Size</span><span class="up col-up">Added</span></div>`;
    for (const f of d.files) {
      h += `<div class="row${F.open && F.open.rel === f.rel ? ' sel' : ''}" data-file="${esc(f.rel)}"><span class="nm">${extTag(f.name)}<span title="${esc(f.name)}">${esc(f.name)}</span></span>`
        + `<span class="what">${esc(f.summary || (f.read ? '' : 'Not read yet'))}</span><span class="num col-n">${esc(size(f.size))}</span><span class="up col-up">${esc(when(f.mtime))}</span></div>`;
    }
  }
  body.innerHTML = h + '</div>';
}

/* ---------- History ---------- */
function historyHtml() {
  const list = F.hist || [];
  if (!list.length) return '<div class="empty"><div>Nothing sorted yet. Every time files are added, it shows here, with Undo.</div></div>';
  return list.map((b) => {
    const placed = b.items.filter((it) => it.to);
    const folders = [...new Set(placed.map((it) => it.folder))];
    const head = b.undone ? `Put ${plural(b.items.length, 'file')} back` : b.state === 'working' ? `Sorting ${plural(b.items.length, 'file')}` : `${plural(placed.length, 'file')} into ${plural(folders.length, 'folder')}`;
    const by = b.by && b.by !== 'You' ? ` · by ${esc(b.by)}` : '';
    const its = b.items.slice(0, 40).map((it) => `<div class="bit"><span class="was" title="${esc(it.src || '')}">${esc(it.was)}</span><span class="now">${it.to && !b.undone
      ? `<a data-file="${esc(it.to)}">${esc(it.name)}</a> <span class="f">in ${esc(crumb(it.folder))}</span>` : `<span class="f">${it.state === 'undone' ? 'put back' : it.state === 'failed' ? 'couldn’t be moved' : '…'}</span>`}</span></div>`).join('');
    return `<div class="batch${b.undone ? ' undone' : ''}"><div class="bh"><b>${head}</b><span class="when">${esc(when(b.at))} ${esc(new Date(b.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}${by}${b.into ? ` · dropped on ${esc(crumb(b.into))}` : ''}</span><span class="grow"></span>${!b.undone ? `<button data-undo="${esc(b.id)}">Undo</button>` : ''}</div>`
      + `<div class="bits">${its}${b.items.length > 40 ? `<div class="f">and ${b.items.length - 40} more</div>` : ''}</div>${b.error ? `<div class="err">${esc(b.error)}</div>` : ''}</div>`;
  }).join('');
}

/* ---------- Asking ---------- */
function askHtml() {
  const a = F.ask;
  if (!a) return '';
  let h = `<div class="askv"><div class="q">${esc(a.q)}</div>`;
  if (a.busy) h += '<div class="wait"><span class="spin big"></span>Reading your files…</div>';
  else if (a.error) h += `<div class="ans"><p>${esc(a.error)}</p></div>`;
  else if (a.res) {
    const cites = (html) => html.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (m, ns) => ns.split(/\s*,\s*/).map((n) => (a.res.sources.some((s) => s.n === +n) ? `<button class="cite${F.open && F.open.n === +n ? ' on' : ''}" data-cite="${n}">${n}</button>` : '')).join(''));
    h += `<article class="ans">${cites(md(a.res.answer || ''))}</article>`;
    if (a.res.sources.length) {
      h += '<section class="srcs" aria-label="Sources"><div class="lab">From your files</div>' + a.res.sources.map((s) => `<button class="src${F.open && F.open.n === s.n ? ' on' : ''}" data-cite="${s.n}"><span class="k">${s.n}</span>${extTag(s.name)}<span class="sn">${esc(s.name)}</span>${s.loc ? `<span class="sl">${esc(s.loc)}</span>` : ''}<span class="sf">${esc(crumb(s.folder))}</span></button>`).join('') + '</section>';
    }
    h += '<div class="acts"><button data-act="task">Ask as a task</button><button class="q2" data-act="again">New question</button></div>';
  }
  // While it reads (or if it found nothing to cite): the parts that matched.
  if ((a.busy || (a.res && !a.res.sources.length)) && a.hits && a.hits.length) {
    h += '<div class="hits"><div class="lab">Matching</div>' + a.hits.slice(0, 8).map((x) => `<button class="hit" data-file="${esc(x.rel)}" data-loc="${esc(x.loc || '')}"><div class="hn">${esc(x.name)}<span class="sl">${esc([crumb(x.folder), x.loc].filter(Boolean).join(' · '))}</span></div><div class="hs">${esc(x.snippet).replace(/«/g, '<mark>').replace(/»/g, '</mark>')}</div></button>`).join('') + '</div>';
  }
  return h + '</div>';
}
async function ask(q) {
  q = String(q || '').trim();
  if (!q) return;
  const mine = F.ask = { q, busy: true, res: null, hits: null };
  F.view = 'ask';
  render();
  call('files-search', q).then((hits) => { if (F.ask === mine) { mine.hits = hits; render(); } }).catch(() => {});
  try { mine.res = await api.invoke('files-ask', q); } catch (e) { mine.error = String(e.message || e).replace(/^Error invoking remote method 'page': (Error: )?/, ''); }
  if (F.ask !== mine) return;
  mine.busy = false;
  render();
  const s = mine.res && mine.res.sources[0];
  if (s) openSide(s.rel, s.loc, s.n);
}

/* ---------- A file beside the list ---------- */
async function openSide(rel, loc, n) {
  const r = await call('files-open', { rel, loc: loc || '' });
  if (r && r.beside) return; // beside a task: it opened in the task's panel
  F.open = { rel, loc: loc || '', n: n || 0, tab: r.tab };
  $('sname').textContent = [crumb(rel.split('/').slice(0, -1).join('/')), loc].filter(Boolean).join(' · ');
  $('split').classList.add('open');
  render();
  sent = '';
  sendPane();
}
function closeSide() {
  if (!F.open) return;
  F.open = null;
  $('split').classList.remove('open');
  sendPane();
  call('files-close').catch(() => {});
  render();
}
// Where the file goes, in this page's own coordinates (the viewer is laid over it).
let sent = '';
function sendPane() {
  let msg = { open: false, tab: '' };
  if (F.open && $('split').classList.contains('open')) {
    const r = $('pbody').getBoundingClientRect();
    if (r.width > 40) msg = { open: true, tab: F.open.tab, rect: { x: r.left, y: r.top, width: r.width, height: r.height }, vw: window.innerWidth };
  }
  const key = JSON.stringify(msg);
  if (key === sent) return;
  sent = key;
  call('pane', msg).catch(() => {});
}
new ResizeObserver(() => sendPane()).observe($('pbody'));
window.addEventListener('resize', () => { sent = ''; sendPane(); });

/* ---------- Sorting: the card, then a line ---------- */
function renderCard() {
  const working = Object.values(F.batches).filter((b) => b.state === 'working');
  const card = $('card');
  if (!working.length) { card.hidden = true; return; }
  const items = working.flatMap((b) => b.items);
  const done = items.filter((it) => !['waiting', 'reading', 'placing'].includes(it.state)).length;
  const row = (it) => {
    if (it.state === 'done' || it.state === 'inbox') return `<div class="it">${CHECK}<span class="n" title="${esc(it.was)}">${esc(it.name)}</span><span class="w">${esc(crumb(it.folder))}</span></div>`;
    if (it.state === 'failed') return `<div class="it">${CROSS}<span class="n">${esc(it.was)}</span><span class="w">couldn’t be moved</span></div>`;
    if (it.state === 'undone') return `<div class="it waiting">${CROSS}<span class="n">${esc(it.was)}</span><span class="w">put back</span></div>`;
    if (it.state === 'reading') return `<div class="it reading"><span class="spin"></span><span class="n">${esc(it.was)}</span><span class="w">${/\.(png|jpe?g|gif|webp|heic|heif|tiff?|bmp|avif)$/i.test(it.was) ? 'Looking…' : 'Reading…'}</span></div>`;
    if (it.state === 'placing') return `<div class="it placing"><span class="spin"></span><span class="n">${esc(it.was)}</span><span class="w">Finding its place…</span></div>`;
    return `<div class="it waiting"><span class="ring"></span><span class="n">${esc(it.was)}</span></div>`;
  };
  card.innerHTML = `<div class="ch"><span class="spin big"></span><b>Sorting ${plural(items.length, 'file')}</b><span class="of">${done} of ${items.length}</span><span class="grow"></span>`
    + `<button class="tb" data-act="min" aria-label="${F.min ? 'Show' : 'Hide'} the files" title="${F.min ? 'Show' : 'Hide'}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${F.min ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'}"/></svg></button></div>`
    + `<div class="its">${items.map(row).join('')}</div><div class="cfoot"><button data-undo="${esc(working[0].id)}">Undo</button></div>`;
  card.classList.toggle('min', F.min);
  card.hidden = false;
}
let doneTimer = 0;
function showDone(b) {
  const el = $('done');
  const placed = b.items.filter((it) => it.to);
  const folders = [...new Set(placed.map((it) => it.folder))];
  if (b.undone) {
    el.innerHTML = `${CHECK}<span class="t">Put ${plural(b.items.filter((it) => it.state === 'undone').length, 'file')} back where ${b.items.length === 1 ? 'it was' : 'they were'}</span>`;
  } else if (!placed.length) {
    el.innerHTML = `${CROSS}<span class="t">${esc(b.error || 'Nothing could be added.')}</span><button data-act="history">History</button>`;
  } else {
    const inbox = placed.filter((it) => it.state === 'inbox').length;
    const words = folders.length === 1 ? `Put ${plural(placed.length, 'file')} in ${crumb(folders[0])}` : `Sorted ${plural(placed.length, 'file')} into ${plural(folders.length, 'folder')}`;
    el.innerHTML = `${inbox === placed.length ? CROSS : CHECK}<span class="t" title="${esc(b.error || '')}">${esc(words)}${b.error ? ` (${esc(b.error)})` : ''}</span>`
      + `<button class="pri" data-show="${esc(b.id)}">Show</button><button data-undo="${esc(b.id)}">Undo</button>`;
  }
  el.hidden = false;
  clearTimeout(doneTimer);
  doneTimer = setTimeout(() => { el.hidden = true; }, b.error ? 9000 : 6000);
}
$('done').addEventListener('mouseenter', () => clearTimeout(doneTimer));
$('done').addEventListener('mouseleave', () => { doneTimer = setTimeout(() => { $('done').hidden = true; }, 2500); });
function onProgress(b) {
  const was = F.batches[b.id];
  F.batches[b.id] = b;
  renderCard();
  if (b.state !== 'working' && (!was || was.state === 'working' || (b.undone && !was.undone))) showDone(b);
  if (F.view === 'history') call('files-history').then((h) => { F.hist = h; if (F.view === 'history') render(); });
}
// Show: the folder they all went to, or History when they went to several.
function showBatch(id) {
  const b = F.batches[id];
  $('done').hidden = true;
  if (!b) return;
  const folders = [...new Set(b.items.filter((it) => it.to).map((it) => it.folder))];
  if (folders.length === 1) go(folders[0]);
  else openHistory();
}
async function undo(id) {
  const r = await call('files-undo', id);
  if (r) onProgress(r);
}

/* ---------- Moving around ---------- */
function go(rel) { F.view = 'list'; F.rel = rel || ''; F.data = null; $('body').scrollTop = 0; load(); }
async function openHistory() {
  if (F.view === 'history') { F.view = 'list'; render(); return; }
  F.view = 'history';
  F.hist = await call('files-history');
  render();
}
function back() {
  if (F.view !== 'list') { F.view = 'list'; render(); return; }
  if (F.rel) go(F.rel.split('/').slice(0, -1).join('/'));
}

/* ---------- Dragging files in ---------- */
// Over the page: sorted anywhere (or inside the folder you're in). Over a folder: put there; it
// only picks the subfolder and the names. Moved, not copied.
const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
let dragOff = 0;
function dragShow(e) {
  const n = e.dataTransfer.items ? e.dataTransfer.items.length : 0;
  const row = e.target.closest && e.target.closest('[data-folder]');
  const target = row ? row.dataset.folder : '';
  const many = n ? plural(n, 'file') : 'files';
  for (const r of document.querySelectorAll('.row.target')) if (r !== row) { r.classList.remove('target'); const w = r.querySelector('.what'); if (w) w.textContent = w.dataset.about; }
  if (row && !row.classList.contains('target')) {
    row.classList.add('target');
    const name = target.split('/').pop();
    row.querySelector('.what').textContent = row.dataset.pinned || (F.data && F.data.pinned) ? `Put ${many} in ${name}, as they are` : `Put ${many} in ${name}: it picks the subfolder`;
  }
  const d = $('drop');
  d.classList.toggle('faint', !!row);
  if (!row) {
    $('dropt').textContent = F.rel && F.view === 'list' ? `Drop to add ${many} to ${F.rel.split('/').pop()}` : `Drop to add ${many}`;
    $('drops').textContent = F.rel && F.view === 'list' ? (F.data && F.data.pinned ? 'They go in as they are: this folder is pinned.' : 'Each is read and named; it picks the subfolder.') : 'Each is read, named and put in a folder.';
    $('droph').textContent = 'They’re moved here, not copied. Or move over a folder to put them there.';
  }
  d.hidden = false;
  F.drag = { target: row ? target : (F.view === 'list' ? F.rel : '') };
}
function dragHide() {
  $('drop').hidden = true;
  for (const r of document.querySelectorAll('.row.target')) { r.classList.remove('target'); const w = r.querySelector('.what'); if (w) w.textContent = w.dataset.about; }
  F.drag = null;
}
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  dragShow(e);
  clearTimeout(dragOff);
  dragOff = setTimeout(dragHide, 150);
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) { clearTimeout(dragOff); dragOff = setTimeout(dragHide, 60); } });
document.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  clearTimeout(dragOff);
  const into = F.drag ? F.drag.target : '';
  dragHide();
  const paths = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (!paths.length) { toast('Those can’t be added: drop files from Finder, Mail or the desktop.'); return; }
  const b = await call('files-add', { paths, into });
  if (b) onProgress(b);
});

/* ---------- Clicks and keys ---------- */
document.addEventListener('click', async (e) => {
  const el = (s) => e.target.closest(s);
  let b;
  if ((b = el('[data-undo]'))) { undo(b.dataset.undo); return; }
  if ((b = el('[data-show]'))) { showBatch(b.dataset.show); return; }
  if ((b = el('[data-cite]'))) { const s = F.ask && F.ask.res && F.ask.res.sources.find((x) => x.n === +b.dataset.cite); if (s) openSide(s.rel, s.loc, s.n); return; }
  if ((b = el('[data-go]'))) { go(b.dataset.go); return; }
  if ((b = el('[data-folder]'))) { go(b.dataset.folder); return; }
  if ((b = el('[data-file]'))) { if (F.open && F.open.rel === b.dataset.file && !b.dataset.loc) closeSide(); else openSide(b.dataset.file, b.dataset.loc || '', 0); return; }
  if ((b = el('[data-act]'))) {
    const act = b.dataset.act;
    if (act === 'add') pick();
    else if (act === 'min') { F.min = !F.min; renderCard(); }
    else if (act === 'history') { $('done').hidden = true; openHistory(); }
    else if (act === 'task') call('files-task', F.ask.q);
    else if (act === 'again') { $('ask').value = ''; $('ask').focus(); }
    return;
  }
  if (el('#add')) { pick(); return; }
  if (el('#hist')) { openHistory(); return; }
  if (el('#back')) { back(); return; }
  if (el('#sclose')) { closeSide(); return; }
  if (el('#pin')) { await call('files-pin', { rel: F.rel, on: !F.data.pinned }); load(); }
});
async function pick() {
  const b = await call('files-pick', { into: F.view === 'list' ? F.rel : '' });
  if (b) onProgress(b);
}
$('askform').addEventListener('submit', (e) => { e.preventDefault(); ask($('ask').value); $('ask').blur(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (document.activeElement === $('ask')) { $('ask').blur(); return; }
    if (F.open) closeSide();
    else back();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); $('ask').focus(); $('ask').select(); }
});

let changeT = 0;
api.on('files', (d) => {
  if (!d) return;
  if (d.progress) onProgress(d.progress);
  if (d.change) { clearTimeout(changeT); changeT = setTimeout(load, 120); }
});
// Back on show (another tab was in front): put the file beside it again.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { sent = ''; sendPane(); } });
load();
