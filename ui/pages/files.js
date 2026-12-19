'use strict';
// Files' page: everything in a workspace that's a file. Documents, notes, sheets, designs and what
// agents showed, with what's pinned first; or only what one agent made (?of=<agent>). A document or
// a picture opens beside the list; a note, a sheet or a design on its own page.
// The folders are yours. Add files (the Mac's picker) or drag them in; they're read,
// named and put in folders by your coding agent, which shows only in a small card in the corner,
// then a line with Show and Undo. Ask your files: an answer with the files it used, each opening
// beside it at the page it came from.
const Q = new URLSearchParams(location.search);
const F = { rel: Q.get('at') || '', of: Q.get('of') || '', shelf: null, show: 'all', q: '', found: null, data: null, view: 'list', ask: null, hits: null, open: null, batches: {}, min: false, hist: null, drag: null };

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
const NOTE = '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM5.5 6h5M5.5 8.5h5M5.5 11h3"/></svg>';
const DESIGN = '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="1.5"/><circle cx="6" cy="6.3" r="1"/><path d="M2.5 11.5l3.2-3 2.6 2.3 2-1.8 3.2 2.8"/></svg>';
const LOOKS = { note: NOTE, sheet: TABLE, picture: PICTURE, design: DESIGN, doc: FILE, folder: FOLDER };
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
    const [d, sh] = await Promise.all([call('files-list', F.rel), call('shelf-list', { of: F.of })]);
    if (!d || !sh) return;
    if (F.of && !sh.of) F.of = ''; // that agent is gone
    F.shelf = sh;
    if (F.q) F.found = await call('shelf-search', { q: F.q, of: F.of });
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
  const sh = F.shelf || { list: [], folders: [], wss: [] }, who = F.of && sh.of, top = F.view === 'list' && !parts.length;
  let h = top && !who ? 'Files' : `<span class="crumb" data-go="">Files</span>`;
  if (who) h += `<span class="sl">/</span><span class="who"><span class="ui-mark">${esc(([...who.name][0] || '?').toUpperCase())}</span>${esc(who.name)}</span>`;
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
  $('count').textContent = !top || !d ? '' : F.q ? `${(F.found || []).length + (who ? 0 : foundFolders().length)} found` : sh.list.length || '';
  // Which workspace: another one's files are a click away. An agent's are its own, wherever they are.
  const ws = $('ws'), cur = sh.wss.find((w) => w.id === sh.ws);
  ws.hidden = !top || sh.wss.length < 2 || (!!who && !who.all);
  ws.firstChild.textContent = who ? 'All workspaces' : cur ? cur.name : '';
  $('ask').placeholder = who ? `Search ${who.name}’s files` : 'Search or ask';
  $('ask').setAttribute('aria-label', $('ask').placeholder);
  $('hist').classList.toggle('on', F.view === 'history');
  // While there's nothing, the empty state carries Add files. An agent's files aren't added by you.
  $('hist').hidden = !!who;
  $('add').hidden = !!who || (F.view === 'list' && !!d && (F.rel ? !d.folders.length && !d.files.length : !sh.list.length && !sh.folders.length));
  document.title = F.rel && F.view === 'list' ? F.rel.split('/').pop() : who ? `${who.name}’s files` : 'Files';
  // Beside a task the same, in the panel's bar (docs/PANEL.md); asking stays in the page, a row
  // that shows when Search is pressed (or an answer is up).
  const crumbs = [{ id: 'go:', text: 'Files' }];
  parts.forEach((p, i) => crumbs.push({ id: 'go:' + parts.slice(0, i + 1).join('/'), text: p }));
  if (who) crumbs.push({ id: 'who', text: who.name });
  if (F.view === 'history') crumbs.push({ id: 'history', text: 'History' });
  if (F.view === 'ask') crumbs.splice(1, crumbs.length, { id: 'ask', text: 'Ask' });
  const actions = [{ id: 'search', icon: 'search', title: $('ask').placeholder, on: F.searching || F.view === 'ask' }];
  if (!who) actions.push({ id: 'history', icon: 'history', title: 'History', on: F.view === 'history' });
  actions.push({ id: 'more', icon: 'more', title: 'More', menu: moreItems().map((x) => (x === 'sep' ? { sep: true } : { id: 'm:' + x.id, label: x.label + (x.detail ? ' ' + x.detail : '') })) });
  if (!who) actions.push({ id: 'add', label: 'Add files', primary: true });
  Frame.set({ back: !$('back').hidden, crumbs, meta: $('count').textContent, actions });
  document.body.classList.toggle('searching', !!F.searching || F.view === 'ask');
}
Frame.on(async (id) => {
  if (id === 'back') back();
  else if (id.startsWith('go:')) go(id.slice(3));
  else if (id === 'history') openHistory();
  else if (id === 'add') pick();
  else if (id.startsWith('m:')) { const x = moreItems().find((y) => y.id === id.slice(2)); if (x) x.run(); }
  else if (id === 'search') {
    F.searching = !(F.searching || F.view === 'ask');
    if (!F.searching && F.view === 'ask') back();
    if (!F.searching && F.q) clearSearch();
    header();
    if (F.searching) { $('ask').focus(); $('ask').select(); }
  }
});

/* ---------- The list ---------- */
function render() {
  if (document.querySelector('.rn')) return; // a name being typed: drawn once it's done
  header();
  const body = $('body');
  if (F.view === 'history') { body.innerHTML = historyHtml(); return; }
  if (F.view === 'ask') { body.innerHTML = askHtml(); return; }
  const d = F.data;
  if (!d || !F.shelf) return;
  const was = document.activeElement && document.activeElement.classList.contains('row') ? keyAt(document.activeElement) : '';
  if (!F.rel) { body.innerHTML = shelfHtml(); focusRow(was); return; }
  if (!d.folders.length && !d.files.length) {
    body.innerHTML = emptyHtml('No files here yet', 'Drop files here, or add them.', 'Add files');
    return;
  }
  let h = d.about ? `<p class="about">${esc(d.about)}</p>` : '';
  h += '<div class="rows">';
  if (d.folders.length) {
    h += `<div class="rhead"><span>Name</span><span>What’s in it</span><span class="num col-n">Files</span><span class="up col-up">Updated</span></div>`;
    for (const f of d.folders) {
      h += `<div class="row" tabindex="0" role="button" data-folder="${esc(f.rel)}" data-kept="${f.pinned ? 1 : ''}"><span class="nm">${FOLDER}<span>${esc(f.name)}</span>${pinned('folder', f.rel) ? PIN : ''}</span>`
        + `<span class="what" data-about="${esc(f.about || '')}">${esc(f.about || '')}</span><span class="num col-n">${f.count}</span><span class="up col-up">${esc(when(f.updated))}</span></div>`;
    }
  }
  if (d.files.length) {
    h += d.folders.length ? `<div class="sect">${plural(d.files.length, 'file')}</div>` : `<div class="rhead"><span>Name</span><span>What it is</span><span class="num col-n">Size</span><span class="up col-up">Added</span></div>`;
    for (const f of d.files) {
      h += `<div class="row${F.open && F.open.rel === f.rel ? ' sel' : ''}" tabindex="0" role="button" data-file="${esc(f.rel)}"><span class="nm">${extTag(f.name)}<span title="${esc(f.name)}">${esc(f.name)}</span>${pinned('doc', f.rel) ? PIN : ''}</span>`
        + `<span class="what">${esc(f.summary || (!f.read ? 'Not read yet' : !f.size ? 'Empty' : f.text ? '' : 'No text in it'))}</span><span class="num col-n">${esc(size(f.size))}</span><span class="up col-up">${esc(when(f.mtime))}</span></div>`;
    }
  }
  body.innerHTML = h + '</div>';
  focusRow(was);
}
// Drawn again, the row the keyboard is on stays it.
const keyAt = (r) => r.dataset.key || r.dataset.file || r.dataset.folder || '';
function focusRow(on) { const r = on && [...document.querySelectorAll('#body .row')].find((x) => keyAt(x) === on); if (r) r.focus({ preventScroll: true }); }
const pinned = (kind, rel) => !!F.shelf && F.shelf.pins.includes(`${kind}|${F.shelf.ws}|${rel}`);

/* ---------- Everything, by kind ---------- */
const SHOWS = [['all', 'All', () => true], ['pinned', 'Pinned', (x) => x.pin], ['docs', 'Documents', (x) => x.kind === 'doc' || x.kind === 'shown'], ['notes', 'Notes', (x) => x.kind === 'note'], ['sheets', 'Sheets', (x) => x.kind === 'sheet'], ['designs', 'Designs', (x) => x.kind === 'design']];
// The words searched for, marked.
function marked(text) {
  const words = F.q ? F.q.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : [];
  if (!words.length) return esc(text);
  return String(text).split(new RegExp(`(${words.join('|')})`, 'gi')).map((p, i) => (i % 2 ? `<mark>${esc(p)}</mark>` : esc(p))).join('');
}
// What it is, from just before the first word searched for when that's further on than the row shows.
function near(text) {
  const low = text.toLowerCase(), at = Math.min(...(F.q ? F.q.toLowerCase().split(/\s+/).filter(Boolean) : []).map((w) => low.indexOf(w)).filter((i) => i >= 0));
  if (!(at > 24 && at < Infinity)) return text;
  const from = text.lastIndexOf(' ', at - 12) + 1;
  return from ? '…' + text.slice(from) : text;
}
function itemRow(x, last) {
  const what = x.hit ? `“…${x.hit.trim()}…”` : near(x.about || '');
  const from = last === 'ws' ? esc((F.shelf.wss.find((w) => w.id === x.ws) || {}).name || '') : x.kind === 'folder' ? plural(x.count, 'file') : last === 'where' ? esc(x.folder ? crumb(x.folder) : 'Not in a folder')
    : x.agent ? `<button class="fromw" data-of="${esc(x.maker)}" title="${esc(x.from)}’s files">${esc(x.from)}</button>` : esc(x.from);
  return `<div class="row${F.open && F.open.key === x.key ? ' sel' : ''}" tabindex="0" role="button" ${x.kind === 'folder' ? `data-folder="${esc(x.item)}" data-kept="${x.kept ? 1 : ''}"` : `data-key="${esc(x.key)}"`}><span class="nm">${LOOKS[x.look] || FILE}<span title="${esc(x.name)}">${marked(x.kind === 'doc' || x.kind === 'shown' ? x.name : x.title)}</span>${x.pin ? PIN : ''}</span>`
    + `<span class="what" data-about="${esc(what)}">${marked(what)}</span><span class="from col-f">${from}</span><span class="up col-up">${esc(when(x.at))}</span></div>`;
}
function foundFolders() { const low = F.q.toLowerCase().split(/\s+/).filter(Boolean); return F.shelf.folders.filter((f) => low.every((w) => `${f.name} ${f.about}`.toLowerCase().includes(w))); }
function shelfHtml() {
  const sh = F.shelf, of = !!F.of, q = !!F.q;
  if (!sh.list.length && !sh.folders.length) {
    return of ? emptyHtml('No files yet', `The notes, sheets, designs and files ${sh.of.name} makes for you show here.`) : emptyHtml('No files yet', 'Drop files here, or add them. Each is named and put in a folder. What your agents make shows here too.', 'Add files');
  }
  const folders = q ? foundFolders() : sh.folders;
  const all = q ? F.found || [] : sh.list, n = (fn) => all.filter(fn).length + folders.filter((f) => fn === SHOWS[1][2] && f.pin).length;
  // An agent's: only the kinds it has. The one chosen stays while a search finds none of it.
  const shows = SHOWS.filter(([id, , fn]) => id === 'all' || !of || id === F.show || n(fn));
  const show = shows.find(([id]) => id === F.show) || shows[0];
  let h = `<div class="kinds"><div class="ui-seg" role="group" aria-label="Show">${shows.map(([id, label, fn]) => { const c = id === 'all' ? all.length + (q ? folders.length : 0) : n(fn); return `<button aria-pressed="${id === show[0]}" data-kind="${id}">${label}${c ? ` <span class="ui-count">${c}</span>` : ''}</button>`; }).join('')}</div></div>`;
  const last = of ? (sh.of.all || new Set(sh.list.map((x) => x.ws)).size > 1 ? 'ws' : 'where') : q ? 'where' : 'from';
  const sect = (t) => `<div class="sect">${t}</div>`, rows = (l) => l.map((x) => itemRow(x, last)).join('');
  const head = `<div class="rhead"><span>Name</span><span>What it is</span><span class="col-f">${{ ws: 'Workspace', where: 'Where', from: 'From' }[last]}</span><span class="up col-up">Updated</span></div>`;
  const list = all.filter(show[2]);
  let body = '';
  if (q) body = rows(list.concat(show[0] === 'all' || show[0] === 'pinned' ? folders.filter(show[2]) : []));
  else if (show[0] === 'pinned') body = rows(inOrder(list.concat(folders.filter((f) => f.pin))));
  else {
    const top = list.filter((x) => x.pin), rest = list.filter((x) => !x.pin), isAll = show[0] === 'all' && !of;
    const pins = isAll ? inOrder(top.concat(folders.filter((f) => f.pin))) : top, fs = isAll ? folders.filter((f) => !f.pin) : [];
    // In All, what's in a folder is in it; the rest is listed here.
    const loose = isAll ? rest.filter((x) => x.kind !== 'doc' || !x.folder) : rest;
    body = rows(pins) + (fs.length ? (pins.length ? sect('Folders') : '') + rows(fs) : '') + (loose.length ? (pins.length || fs.length ? sect(isAll ? 'Not in a folder' : 'Newest first') : '') + rows(loose) : '');
  }
  if (!body) body = `<div class="none">${q ? `Nothing ${show[0] === 'all' ? '' : 'here '}matches “${esc(F.q)}”.` : 'Nothing here yet.'}</div>`;
  h += `<div class="rows shelf">${head}${body}</div>`;
  if (q && !of) h += `<div class="askq"><button class="ui-button quiet sm" data-act="ask">Ask your files “${esc(F.q)}”<span class="ui-kbd">↩</span></button></div>`;
  return h;
}
const inOrder = (l) => l.sort((a, b) => F.shelf.pins.indexOf(a.key) - F.shelf.pins.indexOf(b.key));
// Searching as you type: names and what's inside. Return asks (an answer from the documents).
let searchT = 0;
function clearSearch() { F.q = ''; F.found = null; $('ask').value = ''; render(); }
$('ask').addEventListener('input', () => {
  clearTimeout(searchT);
  searchT = setTimeout(async () => {
    const q = $('ask').value.trim();
    if (F.view === 'ask') return;
    if (!q) { if (F.q) { F.q = ''; F.found = null; render(); } return; }
    const found = await call('shelf-search', { q, of: F.of });
    if ($('ask').value.trim() !== q) return;
    if (F.view !== 'list' || F.rel) { F.view = 'list'; F.rel = ''; }
    F.q = q; F.found = found || [];
    render();
  }, 160);
});
// One of them opened: a document beside the list, the rest on their own pages (beside a task, in its panel).
async function openItem(key) {
  const kind = key.split('|')[0];
  if (F.open && F.open.key === key) { closeSide(); return; }
  if (Frame.framed || (kind !== 'doc' && kind !== 'shown')) { await call('shelf-open', { key }); return; }
  const r = await call('shelf-view', { key });
  if (r) showSide({ key, rel: kind === 'doc' ? key.split('|').slice(2).join('|') : '', loc: '', n: 0, tab: r.tab }, r.at || r.name);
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
  if (!r || r.beside) return; // beside a task: it opened in the task's panel
  showSide({ rel, key: `doc|${F.shelf ? F.shelf.ws : ''}|${rel}`, loc: loc || '', n: n || 0, tab: r.tab }, [crumb(rel.split('/').slice(0, -1).join('/')), loc].filter(Boolean).join(' · '));
}
function showSide(open, name) {
  F.open = open;
  $('sname').textContent = name;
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
function go(rel) { if (F.of) { call('shelf-files', {}); return; } F.q = ''; F.found = null; $('ask').value = ''; F.view = 'list'; F.rel = rel || ''; F.data = null; $('body').scrollTop = 0; load(); }
async function openHistory() {
  if (F.view === 'history') { F.view = 'list'; render(); return; }
  F.view = 'history';
  F.hist = await call('files-history');
  render();
}
function back() {
  if (F.view !== 'list') { F.view = 'list'; render(); return; }
  if (F.q) { clearSearch(); return; }
  if (F.rel) go(F.rel.split('/').slice(0, -1).join('/'));
  else if (F.of) go('');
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
    row.querySelector('.what').textContent = row.dataset.kept || (F.data && F.data.pinned) ? `Put ${many} in ${name} as they are` : `Put ${many} in ${name}`;
  }
  const d = $('drop');
  d.classList.toggle('faint', !!row);
  if (!row) {
    $('dropt').textContent = F.rel && F.view === 'list' ? `Drop to add ${many} to ${F.rel.split('/').pop()}` : `Drop to add ${many}`;
    $('drops').textContent = F.rel && F.view === 'list' ? (F.data && F.data.pinned ? 'Files doesn’t sort into this folder: they go in as they are.' : 'Each is named and put in a subfolder.') : 'Each is named and put in a folder.';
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
  if (F.of) { e.dataTransfer.dropEffect = 'none'; return; } // an agent's files: nothing is added here
  e.dataTransfer.dropEffect = 'move';
  dragShow(e);
  clearTimeout(dragOff);
  dragOff = setTimeout(dragHide, 150);
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) { clearTimeout(dragOff); dragOff = setTimeout(dragHide, 60); } });
document.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (F.of) return;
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
  if ((b = el('[data-of]'))) { call('shelf-files', { of: b.dataset.of }); return; }
  if ((b = el('[data-kind]'))) { F.show = b.dataset.kind; render(); const on = document.querySelector('[data-kind][aria-pressed="true"]'); if (on) on.focus(); return; }
  if ((b = el('[data-key]'))) { openItem(b.dataset.key); return; }
  if ((b = el('#ws'))) { wsMenu(b); return; }
  if ((b = el('[data-folder]'))) { go(b.dataset.folder); return; }
  if ((b = el('[data-file]'))) { if (F.open && F.open.rel === b.dataset.file && !b.dataset.loc) closeSide(); else openSide(b.dataset.file, b.dataset.loc || '', 0); return; }
  if ((b = el('[data-act]'))) {
    const act = b.dataset.act;
    if (act === 'add') pick();
    else if (act === 'min') { F.min = !F.min; renderCard(); }
    else if (act === 'history') { hideDone(); openHistory(); }
    else if (act === 'ask') ask(F.q);
    else if (act === 'task') call('files-task', F.ask.q);
    else if (act === 'again') { $('ask').value = ''; $('ask').focus(); }
    return;
  }
  if (el('#add')) { pick(); return; }
  if (el('#hist')) { openHistory(); return; }
  if ((b = el('#more'))) { moreMenu(b); return; }
  if (el('#back')) { back(); return; }
  if (el('#sclose')) closeSide();
});
// The ⋯ menu: the folder you're in (or an agent's, with its working files), in Finder.
function moreItems() {
  const who = F.of && F.shelf && F.shelf.of, inFolder = F.view === 'list' && F.rel;
  if (who) return [{ id: 'reveal', label: 'Show its folder in Finder', run: () => call('agent-open', { id: F.of, what: 'files' }) }];
  return [{ id: 'reveal', label: 'Show in Finder', run: () => revealFolder(inFolder ? F.rel : '') }, ...(inFolder ? ['sep', ...folderItems(F.rel, !!(F.data && F.data.pinned))] : [])];
}
// What a folder can be told: first in the list, and whether Files sorts into it.
function folderItems(rel, kept) {
  if (rel === 'Inbox') return [];
  const on = pinned('folder', rel);
  return [{ id: 'pin', label: on ? 'Unpin' : 'Pin', run: () => pin('folder|' + F.shelf.ws + '|' + rel, !on) },
    { id: 'sorting', label: 'Let Files sort into it', detail: kept ? '' : '✓', run: async () => { await call('files-pin', { rel, on: !kept }); load(); } }];
}
async function pin(key, on) { await call('shelf-pin', { key, on }); }
function moreMenu(at) { window.ui.menu(at, moreItems()); }
function wsMenu(at) {
  const sh = F.shelf;
  window.ui.menu(at, sh.wss.map((w) => ({ label: w.name, detail: !F.of && w.id === sh.ws ? '✓' : '', run: () => call('shelf-files', { ws: w.id }) })));
}
// Its name, typed in its row. Return keeps it, Escape doesn't.
function renameItem(x) {
  const row = [...document.querySelectorAll('#body .row')].find((r) => keyAt(r) === x.key || `doc|${F.shelf.ws}|${r.dataset.file}` === x.key), at = row && row.querySelector('.nm > span');
  if (!at) return;
  const f = document.createElement('input');
  f.className = 'ui-field rn'; f.value = x.title; f.spellcheck = false; f.setAttribute('aria-label', 'Name');
  let over = false;
  const end = async (keep) => {
    if (over) return;
    over = true;
    const name = f.value.trim();
    f.remove();
    if (keep && name && name !== x.title) await call('shelf-rename', { key: x.key, name });
    load();
  };
  f.onclick = (e) => e.stopPropagation();
  f.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); end(true); } if (e.key === 'Escape') end(false); };
  f.onblur = () => end(true);
  at.replaceWith(f);
  f.focus(); f.select();
}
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
  const row = e.target.closest('.row[data-key], .row[data-file], .row[data-folder]');
  if (!row) return;
  e.preventDefault();
  const at = { x: e.clientX, y: e.clientY };
  if (!row.dataset.folder) {
    const key = row.dataset.key || `doc|${F.shelf.ws}|${row.dataset.file}`, x = (F.found || []).concat(F.shelf.list).find((y) => y.key === key);
    if (!x) return;
    window.ui.menu(at, [{ label: 'Open', run: () => (row.dataset.key ? openItem(key) : openSide(row.dataset.file, '', 0)) }, { label: pinned(x.kind, x.item) || x.pin ? 'Unpin' : 'Pin', run: () => pin(key, !x.pin) }, { label: 'Rename', run: () => renameItem(x) },
      ...(x.kind === 'design' ? [] : [{ label: 'Show in Finder', run: () => call('shelf-reveal', { key }) }])]);
  } else {
    const rel = row.dataset.folder, more = folderItems(rel, !!row.dataset.kept);
    window.ui.menu(at, [{ label: 'Open', run: () => go(rel) }, { label: 'Show in Finder', run: () => revealFolder(rel) },
      ...(more.length ? ['sep', ...more] : [])]);
  }
});
async function pick() {
  const b = await call('files-pick', { into: F.view === 'list' ? F.rel : '' });
  if (b) onProgress(b);
}
$('askform').addEventListener('submit', (e) => { e.preventDefault(); if (F.of) return; clearTimeout(searchT); ask($('ask').value); $('ask').blur(); });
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
    if (document.activeElement === $('ask')) { if (F.q) clearSearch(); else $('ask').blur(); return; }
    if (F.open) closeSide();
    else back();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); $('ask').focus(); $('ask').select(); }
});

let changeT = 0;
api.on('files', (d) => {
  if (!d) return;
  if (d.open) openItem(d.open);
  if (d.moved && F.open && F.open.key === d.moved[0]) { // renamed while it's beside the list: still that one
    const [kind, , ...item] = d.moved[1].split('|');
    F.open.key = d.moved[1];
    if (kind === 'doc') F.open.rel = item.join('|');
    const last = (k) => k.split(/[|/]/).pop();
    if ($('sname').textContent === last(d.moved[0])) $('sname').textContent = last(d.moved[1]);
  }
  if (d.progress) onProgress(d.progress);
  if (d.change) { clearTimeout(changeT); changeT = setTimeout(load, 120); }
});
// Back on show (another tab was in front): put the file beside it again.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { sent = ''; sendPane(); } });
load().then(() => { if (Q.get('open') && F.shelf) openItem(Q.get('open')); });
