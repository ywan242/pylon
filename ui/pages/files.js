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
const FOLDER = '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5v8h11v-6.5H8L6.5 4.5z"/></svg>';
const FILE = '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/></svg>';
const PICTURE = '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 11l3-3 3 3 2-2 2.5 2.5"/></svg>';
const TABLE = '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M6.5 6.5V13"/></svg>';
const SPIN = '<span class="ui-spinner sm"></span>';
const PIN = '<svg class="pinned" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-label="Pinned"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6z"/><path d="M8 8.5V14"/></svg>';
const CHECK = '<svg class="okk" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3 3 7-7"/></svg>';
const CROSS = '<svg class="bad" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
// A file's icon, by kind: a table, a picture, or a page. The name says the rest.
function extTag(name) {
  const e = (String(name).match(/\.([a-z0-9]{1,6})$/i) || [, ''])[1].toLowerCase();
  return /^(xlsx?|xlsm|csv|tsv|numbers|ods)$/.test(e) ? TABLE : /^(png|jpe?g|gif|webp|heic|heif|tiff?|bmp|avif|svg)$/.test(e) ? PICTURE : FILE;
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
    pin.dataset.tip = d.pinned ? 'Pinned. Click to unpin.' : 'Pin so Files won’t sort into it';
  }
  $('hist').classList.toggle('on', F.view === 'history');
  // While a folder is empty, the empty state carries Add files.
  $('add').hidden = F.view === 'list' && !!d && !d.folders.length && !d.files.length;
  document.title = F.rel && F.view === 'list' ? F.rel.split('/').pop() : 'Files';
  // Beside a task the same, in the panel's bar (docs/PANEL.md); asking stays in the page, a row
  // that shows when Search is pressed (or an answer is up).
  const crumbs = [{ id: 'go:', text: 'Files' }];
  parts.forEach((p, i) => crumbs.push({ id: 'go:' + parts.slice(0, i + 1).join('/'), text: p }));
  if (F.view === 'history') crumbs.push({ id: 'history', text: 'History' });
  if (F.view === 'ask') crumbs.splice(1, crumbs.length, { id: 'ask', text: 'Ask' });
  const actions = [{ id: 'search', icon: 'search', title: 'Search or ask', on: F.searching || F.view === 'ask' }];
  if (!pin.hidden) actions.push({ id: 'pin', label: d.pinned ? 'Pinned' : 'Pin', title: pin.dataset.tip, on: !!d.pinned });
  actions.push({ id: 'history', icon: 'history', title: 'History', on: F.view === 'history' });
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
    body.innerHTML = F.rel ? emptyHtml('No files here yet', 'Drop files here, or add them.', 'Add files')
      : emptyHtml('No files yet', 'Drop files here, or add them. Each is named and put in a folder.', 'Add files');
    return;
  }
  let h = d.about ? `<p class="about">${esc(d.about)}</p>` : '';
  h += '<div class="rows">';
  if (d.folders.length) {
    h += `<div class="rhead"><span>Name</span><span>What’s in it</span><span class="num col-n">Files</span><span class="up col-up">Updated</span></div>`;
    for (const f of d.folders) {
      h += `<div class="row" tabindex="0" role="button" data-folder="${esc(f.rel)}" data-pinned="${f.pinned ? 1 : ''}"><span class="nm">${FOLDER}<span>${esc(f.name)}</span>${f.pinned ? PIN : ''}</span>`
        + `<span class="what" data-about="${esc(f.about || '')}">${esc(f.about || '')}</span><span class="num col-n">${f.count}</span><span class="up col-up">${esc(when(f.updated))}</span></div>`;
    }
  }
  if (d.files.length) {
    h += d.folders.length ? `<div class="sect">${plural(d.files.length, 'file')}</div>` : `<div class="rhead"><span>Name</span><span>What it is</span><span class="num col-n">Size</span><span class="up col-up">Added</span></div>`;
    for (const f of d.files) {
      h += `<div class="row${F.open && F.open.rel === f.rel ? ' sel' : ''}" tabindex="0" role="button" data-file="${esc(f.rel)}"><span class="nm">${extTag(f.name)}<span title="${esc(f.name)}">${esc(f.name)}</span></span>`
        + `<span class="what">${esc(f.summary || (!f.read ? 'Not read yet' : !f.size ? 'Empty' : f.text ? '' : 'No text in it'))}</span><span class="num col-n">${esc(size(f.size))}</span><span class="up col-up">${esc(when(f.mtime))}</span></div>`;
    }
  }
  // Drawn again, the row the keyboard is on stays it.
  const on = document.activeElement && document.activeElement.classList.contains('row') ? document.activeElement.dataset.file || document.activeElement.dataset.folder : '';
  body.innerHTML = h + '</div>';
  if (on) { const r = [...body.querySelectorAll('.row')].find((x) => (x.dataset.file || x.dataset.folder) === on); if (r) r.focus({ preventScroll: true }); }
}

// The empty state: what's missing, what to do, and one button.
const EMPTY_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5v8h11v-6.5H8L6.5 4.5z"/></svg>';
const CLOCK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3l2 1.5"/></svg>';
const PLUS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
function emptyHtml(title, line, button, icon) {
  return `<div class="ui-empty page">${icon || EMPTY_ICON}<h2>${esc(title)}</h2><p>${esc(line)}</p>${button ? `<button class="ui-button primary" data-act="add">${PLUS}${esc(button)}</button>` : ''}</div>`;
}

/* ---------- History ---------- */
function historyHtml() {
  const list = F.hist || [];
  if (!list.length) return emptyHtml('No history yet', 'Files you add show here, each with a way to undo.', '', CLOCK);
  return '<div class="hlist">' + list.map((b) => {
    const placed = b.items.filter((it) => it.to);
    const folders = [...new Set(placed.map((it) => it.folder))];
    const head = b.undone ? `Put ${plural(b.items.filter((it) => it.state === 'undone').length, 'file')} back` : b.state === 'working' ? `Sorting ${plural(b.items.length, 'file')}` : `${plural(placed.length, 'file')} into ${plural(folders.length, 'folder')}`;
    const by = b.by && b.by !== 'You' ? ` · by ${esc(b.by)}` : '';
    const its = b.items.slice(0, 40).map((it) => `<div class="bit"><span class="was" title="${esc(it.src || '')}">${esc(it.was)}</span><span class="now">${it.to && !b.undone
      ? `<a data-file="${esc(it.to)}">${esc(it.name)}</a> <span class="f">in ${esc(crumb(it.folder))}</span>` : `<span class="f">${it.state === 'undone' ? 'put back' : it.state === 'failed' ? 'couldn’t be moved' : '…'}</span>`}</span></div>`).join('');
    return `<div class="batch${b.undone ? ' undone' : ''}"><div class="bh"><b>${head}</b><span class="when">${esc(when(b.at))} ${esc(new Date(b.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}${by}${b.into ? ` · dropped on ${esc(crumb(b.into))}` : ''}</span><span class="grow"></span>${!b.undone ? `<button class="ui-button sm" data-undo="${esc(b.id)}">Undo</button>` : ''}</div>`
      + `<div class="bits">${its}${b.items.length > 40 ? `<div class="f">and ${b.items.length - 40} more</div>` : ''}</div>${b.error ? `<div class="err">${esc(b.error)}</div>` : ''}</div>`;
  }).join('') + '</div>';
}

/* ---------- Asking ---------- */
function askHtml() {
  const a = F.ask;
  if (!a) return '';
  let h = `<div class="askv"><div class="q">${esc(a.q)}</div>`;
  if (a.busy) h += '<div class="wait"><span class="ui-spinner"></span>Reading your files…</div>';
  else if (a.error) h += `<div class="ans"><p>${esc(a.error)}</p></div>`;
  else if (a.res) {
    const cites = (html) => html.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (m, ns) => ns.split(/\s*,\s*/).map((n) => (a.res.sources.some((s) => s.n === +n) ? `<button class="cite${F.open && F.open.n === +n ? ' on' : ''}" data-cite="${n}">${n}</button>` : '')).join(''));
    h += `<article class="ans">${cites(md(a.res.answer || '').replace(/<a href="#" data-dlink="[^"]*">(.*?)<\/a>/g, '$1'))}</article>`;
    if (a.res.sources.length) {
      h += '<section class="srcs" aria-label="Sources"><div class="lab">Sources</div>' + a.res.sources.map((s) => `<button class="src${F.open && F.open.n === s.n ? ' on' : ''}" data-cite="${s.n}"><span class="k">${s.n}</span>${extTag(s.name)}<span class="sn">${esc(s.name)}</span>${s.loc ? `<span class="sl">${esc(s.loc)}</span>` : ''}<span class="sf">${esc(crumb(s.folder))}</span></button>`).join('') + '</section>';
    }
    h += '<div class="acts"><button class="ui-button" data-act="task">Ask as a task</button><button class="ui-button quiet" data-act="again">New question</button></div>';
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
    if (it.state === 'reading') return `<div class="it reading">${SPIN}<span class="n">${esc(it.was)}</span><span class="w">${/\.(png|jpe?g|gif|webp|heic|heif|tiff?|bmp|avif)$/i.test(it.was) ? 'Looking…' : 'Reading…'}</span></div>`;
    if (it.state === 'placing') return `<div class="it placing">${SPIN}<span class="n">${esc(it.was)}</span><span class="w">Filing…</span></div>`;
    return `<div class="it waiting"><span class="ring"></span><span class="n">${esc(it.was)}</span></div>`;
  };
  card.innerHTML = `<div class="ch"><span class="ui-spinner"></span><b>Sorting ${plural(items.length, 'file')}</b><span class="of">${done} of ${items.length}</span><span class="grow"></span>`
    + `<button class="ui-button ui-icon-button sm" data-act="min" aria-label="${F.min ? 'Show the files' : 'Hide the files'}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${F.min ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'}"/></svg></button></div>`
    + `<div class="its">${items.map(row).join('')}</div><div class="cfoot"><button class="ui-button sm quiet" data-undo="${esc(working[0].id)}">Undo</button></div>`;
  card.classList.toggle('min', F.min);
  card.hidden = false;
}
let doneTimer = 0;
function showDone(b) {
  const el = $('done');
  const placed = b.items.filter((it) => it.to);
  const folders = [...new Set(placed.map((it) => it.folder))];
  if (b.undone && !b.items.some((it) => it.state === 'undone')) {
    el.innerHTML = `${CROSS}<span class="t">Nothing to put back: ${b.items.length === 1 ? 'the file isn’t' : 'the files aren’t'} in Files any more</span>`;
  } else if (b.undone) {
    el.innerHTML = `${CHECK}<span class="t">Put ${plural(b.items.filter((it) => it.state === 'undone').length, 'file')} back where ${b.items.length === 1 ? 'it was' : 'they were'}</span>`;
  } else if (!placed.length) {
    el.innerHTML = `${CROSS}<span class="t">${esc(b.error || 'Nothing could be added.')}</span><button data-act="history">History</button>`;
  } else {
    const inbox = placed.filter((it) => it.state === 'inbox').length;
    const words = folders.length === 1 ? `Put ${plural(placed.length, 'file')} in ${crumb(folders[0])}` : `Sorted ${plural(placed.length, 'file')} into ${plural(folders.length, 'folder')}`;
    el.innerHTML = `${inbox === placed.length ? CROSS : CHECK}<span class="t" title="${esc(b.error || '')}">${esc(words)}${b.error ? ` (${esc(b.error)})` : ''}</span>`
      + `<button data-show="${esc(b.id)}">Show</button><button data-undo="${esc(b.id)}">Undo</button>`;
  }
  el.classList.remove('leaving');
  el.hidden = false;
  clearTimeout(doneTimer);
  doneTimer = setTimeout(hideDone, b.error ? 9000 : 6000);
}
// Leaving: a quick fade (ui-toast's .leaving), then gone.
function hideDone() {
  const el = $('done');
  if (el.hidden) return;
  clearTimeout(doneTimer);
  el.classList.add('leaving');
  doneTimer = setTimeout(() => { el.hidden = true; el.classList.remove('leaving'); }, 100);
}
$('done').addEventListener('mouseenter', () => clearTimeout(doneTimer));
$('done').addEventListener('mouseleave', () => { doneTimer = setTimeout(hideDone, 2500); });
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
  hideDone();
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
    row.querySelector('.what').textContent = row.dataset.pinned || (F.data && F.data.pinned) ? `Put ${many} in ${name} as they are` : `Put ${many} in ${name}`;
  }
  const d = $('drop');
  d.classList.toggle('faint', !!row);
  if (!row) {
    $('dropt').textContent = F.rel && F.view === 'list' ? `Drop to add ${many} to ${F.rel.split('/').pop()}` : `Drop to add ${many}`;
    $('drops').textContent = F.rel && F.view === 'list' ? (F.data && F.data.pinned ? 'This folder is pinned. They go in as they are.' : 'Each is named and put in a subfolder.') : 'Each is named and put in a folder.';
    $('droph').textContent = 'Moved, not copied. Or drop on a folder.';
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
  if (!paths.length) { toast('Those can’t be added. Drop files from Finder or Mail.'); return; }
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
    else if (act === 'history') { hideDone(); openHistory(); }
    else if (act === 'task') call('files-task', F.ask.q);
    else if (act === 'again') { $('ask').value = ''; $('ask').focus(); }
    return;
  }
  if (el('#add')) { pick(); return; }
  if (el('#hist')) { openHistory(); return; }
  if ((b = el('#more'))) { moreMenu(b); return; }
  if (el('#back')) { back(); return; }
  if (el('#sclose')) { closeSide(); return; }
  if (el('#pin')) { await call('files-pin', { rel: F.rel, on: !F.data.pinned }); load(); }
});
// The ⋯ menu: the folder you're in, in Finder.
function moreMenu(at) {
  window.ui.menu(at, [{ label: 'Show in Finder', run: () => revealFolder(F.view === 'list' ? F.rel : '') }]);
}
async function pinFolder(rel, on) { await call('files-pin', { rel, on }); load(); }
// A folder in Finder (files-reveal); until Pylon has it, the folder opened at its first file.
async function revealFolder(rel) {
  const r = await api.invoke('files-reveal', { rel }).catch(() => null);
  if (r) return;
  const d = rel === F.rel ? F.data : await call('files-list', rel);
  const f = d && d.files && d.files[0];
  if (f) call('task-file', { f: f.rel, act: 'reveal' });
  else toast('Open a folder with files to show it in Finder');
}
// Right-click a row: open it, show it in Finder, or pin a folder.
document.addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.row[data-file], .row[data-folder]');
  if (!row) return;
  e.preventDefault();
  const at = { x: e.clientX, y: e.clientY };
  if (row.dataset.file) {
    const rel = row.dataset.file;
    window.ui.menu(at, [{ label: 'Open', run: () => openSide(rel, '', 0) }, { label: 'Show in Finder', run: () => call('task-file', { f: rel, act: 'reveal' }) }]);
  } else {
    const rel = row.dataset.folder, pinned = !!row.dataset.pinned;
    window.ui.menu(at, [{ label: 'Open', run: () => go(rel) }, { label: 'Show in Finder', run: () => revealFolder(rel) },
      ...(rel !== 'Inbox' ? ['sep', { label: pinned ? 'Unpin folder' : 'Pin folder', run: () => pinFolder(rel, !pinned) }] : [])]);
  }
});
async function pick() {
  const b = await call('files-pick', { into: F.view === 'list' ? F.rel : '' });
  if (b) onProgress(b);
}
$('askform').addEventListener('submit', (e) => { e.preventDefault(); ask($('ask').value); $('ask').blur(); });
document.addEventListener('keydown', (e) => {
  // The list by keyboard: up and down its rows, Enter opens one.
  const at = document.activeElement, row = at && at.classList && at.classList.contains('row') ? at : null;
  if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); row.click(); return; }
  if (row && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    const l = [...document.querySelectorAll('.row')], to = l[l.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (to) { e.preventDefault(); to.focus(); }
    return;
  }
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
