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

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const crumb = (rel) => String(rel || '').split('/').filter(Boolean).join(' / ');
const SPIN = '<span class="ui-spinner sm"></span>';
const PIN = '<svg class="pinned" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-label="Pinned"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6z"/><path d="M8 8.5V14"/></svg>';
const CHECK = '<svg class="okk" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3 3 7-7"/></svg>';
const CROSS = '<svg class="bad" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
// What a file is, by its ending: its word on the right of its row, and its icon.
const ENDS = [[/^(xlsx?|xlsm|csv|tsv|numbers|ods)$/, 'Sheet', 'sheet'], [/^(png|jpe?g|gif|webp|heic|heif|tiff?|bmp|avif|svg)$/, 'Picture', 'picture'], [/^pdf$/, 'PDF'], [/^(docx?|pages|rtf|odt)$/, 'Document'],
  [/^(pptx?|key|odp)$/, 'Slides'], [/^(txt|md|log)$/, 'Text'], [/^html?$/, 'Web page'], [/^(zip|gz|tar|7z)$/, 'Archive'], [/^(mp4|mov|m4v|webm)$/, 'Video'], [/^(mp3|m4a|wav|aac|flac|ogg)$/, 'Audio']];
function kindOf(name) {
  const e = (String(name).match(/\.([a-z0-9]{1,6})$/i) || [, ''])[1].toLowerCase(), k = ENDS.find((x) => x[0].test(e));
  return { word: k ? k[1] : e.toUpperCase() || 'File', icon: KIND_ICON[(k && k[2]) || 'doc'] };
}

// The bar, once; header() below keeps it true. Search is a field, or an icon beside an open file.
$('bar').outerHTML = pageBar({ back: true, title: 'Files', extra: `<button class="ui-button ui-icon-button quiet" id="find" aria-label="Search" title="Search">${PB_ICON.search}</button><form class="askbox" id="askform" role="search"><label class="ui-search">${PB_ICON.search}<input class="ui-field" id="ask" type="text" autocomplete="off" spellcheck="false" placeholder="Search or ask" aria-label="Search or ask"></label></form>` });
$('pbName').closest('.pgbar').classList.add('fhd');
$('pbMeta').insertAdjacentHTML('afterend', `<button class="wspick" id="ws" aria-haspopup="menu" aria-expanded="false" hidden><span></span>${CHEVRON}</button>`);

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
    PINME.look();
    for (const b of d.active || []) F.batches[b.id] = b;
    if (F.view === 'history') F.hist = await call('files-history');
    if (F.open && F.open.rel && !(await call('files-there', F.open.rel))) closeSide(); // deleted while it's open
    render();
    renderCard();
  } finally { loading = false; if (again) { again = false; load(); } }
}

// What it shows, in its own address: its row in the left panel is lit by it (pins-main.js pinShown), and it's there again
// when the page comes back. Beside a task the address stays as it was.
function here() {
  if (Q.get('for')) return;
  const u = new URLSearchParams({ id: Q.get('id') || '' }), list = F.view === 'list';
  for (const [k, v] of [['of', F.of], ['at', list && !F.q ? F.rel : ''], ['open', F.open ? F.open.key : '']]) if (v) u.set(k, v);
  if (`?${u}` !== location.search) history.replaceState(null, '', `?${u}`);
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
  $('pbName').innerHTML = h;
  $('pbBack').hidden = F.view === 'list' && !F.rel;
  // Nothing in it at all: nothing to look for, comment on or show.
  const none = top && !who && !!F.shelf && !F.q && !sh.list.length && !sh.folders.length;
  for (const id of ['find', 'askform', 'comment', 'pbMore']) $(id).hidden = none || (id === 'pbMore' && !moreItems().length);
  $('pbMeta').textContent = F.rel && F.view === 'list' && d ? d.folders.reduce((n, f) => n + f.count, d.files.length) || '' : !top || !d ? '' : F.q ? `${(F.found || []).length + (who ? 0 : foundFolders().length)} found` : sh.list.length || '';
  // Which workspace: another one's files are a click away. An agent's are its own, wherever they are.
  const ws = $('ws'), cur = sh.wss.find((w) => w.id === sh.ws);
  ws.hidden = !top || sh.wss.length < 2 || (!!who && !who.all);
  ws.firstChild.textContent = who ? 'All workspaces' : cur ? cur.name : '';
  $('ask').placeholder = who ? `Search ${who.name}’s files` : 'Search or ask';
  $('ask').setAttribute('aria-label', $('ask').placeholder);
  document.title = F.rel && F.view === 'list' ? F.rel.split('/').pop() : who ? `${who.name}’s files` : 'Files';
  // Beside a task the same, in the panel's bar (docs/PANEL.md); asking stays in the page, a row
  // that shows when Search is pressed (or an answer is up).
  const crumbs = [{ id: 'go:', text: 'Files' }];
  parts.forEach((p, i) => crumbs.push({ id: 'go:' + parts.slice(0, i + 1).join('/'), text: p }));
  if (who) crumbs.push({ id: 'who', text: who.name });
  if (F.view === 'history') crumbs.push({ id: 'history', text: 'History' });
  if (F.view === 'ask') crumbs.splice(1, crumbs.length, { id: 'ask', text: 'Ask' });
  const actions = [{ id: 'search', icon: 'search', title: $('ask').placeholder, on: F.searching || F.view === 'ask' }];
  actions.push({ id: 'comment', icon: 'comment', label: 'Comment', on: !!(C && C.mode) });
  Frame.set({ back: !$('pbBack').hidden, crumbs, meta: $('pbMeta').textContent, actions });
  document.body.classList.toggle('searching', !!F.searching || F.view === 'ask');
}
Frame.on(async (id) => {
  if (id === 'comment') { if (C) C.toggle(); return; }
  if (id === 'back') back();
  else if (id.startsWith('go:')) go(id.slice(3));
  else if (id === 'history') openHistory();
  else if (id.startsWith('m:')) { const x = moreItems().find((y) => y.id === id.slice(2)); if (x) x.run(); }
  else if (id === 'search') {
    F.searching = !(F.searching || F.view === 'ask');
    if (!F.searching && F.view === 'ask') back();
    if (!F.searching && F.q) clearSearch();
    header();
    if (F.searching) findNow();
  }
});

/* ---------- The list ---------- */
function render() {
  here();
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
    body.innerHTML = emptyState(KIND_ICON.folder, 'No files here yet', 'Drop files on Pylon and they’re sorted here.');
    return;
  }
  let h = '<div class="icol">' + (d.about ? `<p class="about">${esc(d.about)}</p>` : '');
  if (d.folders.length) h += `<div class="irows">${d.folders.map(folderRow).join('')}</div>`;
  if (d.files.length) {
    h += (d.folders.length ? `<div class="ihead">${plural(d.files.length, 'file')}</div>` : '') + '<div class="irows">';
    for (const f of d.files) {
      const k = kindOf(f.name);
      h += appRow({ cls: 'row' + (F.open && F.open.rel === f.rel ? ' sel' : ''), attrs: `data-file="${esc(f.rel)}" data-part="file:${esc(f.rel)}" data-label="${esc(`File “${f.name}”, Files/${f.rel}`)}" title="${esc(f.name)}"`, icon: k.icon, name: f.name, badge: pinned('doc', f.rel) ? PIN : '',
        line: f.summary || (!f.read ? 'Not read yet' : !f.size ? 'Empty' : f.text ? '' : 'No text in it'), end: esc([k.word, whenAt(f.mtime)].filter(Boolean).join(' · ')) });
    }
    h += '</div>';
  }
  body.innerHTML = h + '</div>';
  focusRow(was);
}
// A folder: its name, what's in it, how many and when it last changed.
function folderRow(f) {
  const rel = f.rel || f.item, n = f.count, at = f.updated || f.at;
  return appRow({ cls: 'row', attrs: `draggable="true" data-folder="${esc(rel)}" data-kept="${f.pinned || f.kept ? 1 : ''}" data-about="${esc(f.about || '')}" data-part="folder:${esc(rel)}" data-label="${esc(`Folder “${f.name}”, Files/${rel}`)}"`, icon: KIND_ICON.folder, name: f.name, badge: f.pin || pinned('folder', rel) ? PIN : '',
    line: f.about, mark: marked, end: esc([n, whenAt(at)].filter((x) => x !== '' && x != null).join(' · ')) });
}
// Drawn again, the row the keyboard is on stays it.
const keyAt = (r) => r.dataset.key || r.dataset.file || r.dataset.folder || '';
function focusRow(on) { const r = on && [...document.querySelectorAll('#body .row')].find((x) => keyAt(x) === on); if (r) r.focus({ preventScroll: true }); }
const pinned = (kind, rel) => !!F.shelf && F.shelf.pins.includes(`${kind}|${F.shelf.ws}|${rel}`);

/* ---------- Everything, by kind ---------- */
// The words searched for, marked.
function marked(text) {
  const words = F.q ? F.q.normalize('NFC').split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : [];
  if (!words.length) return esc(text);
  return String(text).normalize('NFC').split(new RegExp(`(${words.join('|')})`, 'gi')).map((p, i) => (i % 2 ? `<mark>${esc(p)}</mark>` : esc(p))).join('');
}
// What it is, from just before the first word searched for when that's further on than the row shows.
function near(text) {
  text = text.normalize('NFC');
  const low = text.toLowerCase(), at = Math.min(...(F.q ? F.q.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean) : []).map((w) => low.indexOf(w)).filter((i) => i >= 0));
  if (!(at > 24 && at < Infinity)) return text;
  const from = text.lastIndexOf(' ', at - 12) + 1;
  return from ? '…' + text.slice(from) : text;
}
// What a comment on a row tells the agent, which can't see the page: the kind, the name, where it is.
const KIND_WORD = { doc: 'File', shown: 'File', note: 'Note', sheet: 'Sheet', design: 'Design', video: 'Video', dashboard: 'Dashboard' };
function partLabel(x) {
  const where = x.kind === 'doc' ? `Files/${x.item}` : x.kind === 'shown' ? `shown by ${x.from || 'an agent'}` : x.item;
  return `${KIND_WORD[x.kind] || 'Item'} “${x.kind === 'doc' || x.kind === 'shown' ? x.name : x.title}”, ${where}`;
}
function itemRow(x, last) {
  if (x.kind === 'folder') return folderRow(x);
  const file = x.kind === 'doc' || x.kind === 'shown', k = file ? kindOf(x.name) : { word: KIND_WORD[x.kind], icon: KIND_ICON[x.kind] };
  const from = last === 'ws' ? (F.shelf.wss.find((w) => w.id === x.ws) || {}).name : last === 'where' && x.folder ? crumb(x.folder) : '';
  return appRow({ cls: 'row' + (F.open && F.open.key === x.key ? ' sel' : ''), attrs: `draggable="true" data-key="${esc(x.key)}" data-part="${esc(x.key)}" data-label="${esc(partLabel(x))}" title="${esc(x.name)}"`, icon: k.icon, name: file ? x.name : x.title, badge: x.pin ? PIN : '',
    line: x.hit ? `“…${x.hit.trim()}…”` : near(x.about || ''), mark: marked, end: [k.word, from, whenAt(x.at)].filter(Boolean).map(esc).join(' · ') });
}
function foundFolders() { const low = F.q.toLowerCase().split(/\s+/).filter(Boolean); return F.shelf.folders.filter((f) => low.every((w) => `${f.name} ${f.about}`.toLowerCase().includes(w))); }
function shelfHtml() {
  const sh = F.shelf, of = !!F.of, q = !!F.q;
  if (!sh.list.length && !sh.folders.length) {
    return of ? emptyState(KIND_ICON.folder, 'No files yet', `The notes, sheets, designs, videos and files ${sh.of.name} makes for you show here.`) : emptyState(KIND_ICON.folder, 'No files yet', 'Drop files on Pylon and they’re sorted here. What your agents make shows here too.');
  }
  const last = of ? (sh.of.all || new Set(sh.list.map((x) => x.ws)).size > 1 ? 'ws' : 'where') : q ? 'where' : '';
  const group = (t, l, more) => (l.length ? (t ? `<div class="ihead">${t}</div>` : '') + `<div class="irows">${l.map((x) => itemRow(x, last)).join('')}${more || ''}</div>` : '');
  let h = '<div class="icol">';
  if (q) {
    const l = (F.found || []).concat(foundFolders());
    h += l.length ? group('', l) : `<p class="inone">Nothing matches “${esc(F.q)}”.</p>`;
    if (!of) h += `<div class="askq"><button class="ui-button quiet sm" data-act="ask">Ask your files “${esc(F.q)}”<span class="ui-kbd">↩</span></button></div>`;
    return h + '</div>';
  }
  if (of) return h + group('', sh.list) + '</div>';
  // The folders first; then files in none, and the latest of what agents made (each is in its own app too, so the rest
  // waits behind Show all).
  const fs = sh.folders, loose = sh.list.filter((x) => x.kind === 'doc' && !x.folder), made = sh.list.filter((x) => x.kind !== 'doc');
  const few = !F.all && made.length > 4;
  h += group('', fs) + group('Not in a folder', loose)
    + group('Made by agents', few ? made.slice(0, 3) : made, few ? `<button class="irow all" data-act="all"><span class="nm">Show all ${made.length}</span>${CHEVRON}</button>` : '');
  return h + '</div>';
}
// Searching as you type: names and what's inside. Return asks (an answer from the documents).
let searchT = 0;
// The field to type in: beside an open file it's behind its icon.
function findNow() { document.querySelector('.fhd').classList.add('finding'); $('ask').focus(); $('ask').select(); }
$('ask').addEventListener('blur', () => { if (!$('ask').value.trim()) document.querySelector('.fhd').classList.remove('finding'); });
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
  if (kind === 'folder') { closeSide(); go(key.split('|').slice(2).join('|')); return; } // (pinned in the left panel)
  if (F.open && F.open.key === key) { closeSide(); return; }
  if (Frame.framed || (kind !== 'doc' && kind !== 'shown')) { await call('shelf-open', { key }); return; }
  const r = await call('shelf-view', { key });
  if (r) showSide({ key, rel: kind === 'doc' ? key.split('|').slice(2).join('|') : '', loc: '', n: 0, tab: r.tab }, r.name);
}

const CLOCK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3l2 1.5"/></svg>';

/* ---------- History ---------- */
function historyHtml() {
  const list = F.hist || [];
  if (!list.length) return emptyState(CLOCK, 'No history yet', 'Files you add show here, each with a way to undo.');
  return '<div class="icol hlist">' + list.map((b) => {
    const placed = b.items.filter((it) => it.to);
    const folders = [...new Set(placed.map((it) => it.folder))];
    const head = b.undone ? `Put ${plural(b.items.filter((it) => it.state === 'undone').length, 'file')} back` : b.state === 'working' ? `Sorting ${plural(b.items.length, 'file')}` : `${plural(placed.length, 'file')} into ${plural(folders.length, 'folder')}`;
    const by = b.by && b.by !== 'You' ? ` · by ${esc(b.by)}` : '';
    const its = b.items.slice(0, 40).map((it) => `<div class="bit"><span class="was" title="${esc(it.src || '')}">${esc(it.was)}</span><span class="now">${it.to && !b.undone
      ? `<a data-file="${esc(it.to)}">${esc(it.name)}</a> <span class="f">in ${esc(crumb(it.folder))}</span>` : `<span class="f">${it.state === 'undone' ? 'put back' : it.state === 'failed' ? 'couldn’t be moved' : '…'}</span>`}</span></div>`).join('');
    return `<div class="batch${b.undone ? ' undone' : ''}"><div class="bh"><b>${head}</b><span class="when">${esc(whenAt(b.at))}${by}${b.into ? ` · dropped on ${esc(crumb(b.into))}` : ''}</span><span class="grow"></span>${!b.undone ? `<button class="ui-button sm" data-undo="${esc(b.id)}">Undo</button>` : ''}</div>`
      + `<div class="bits">${its}${b.items.length > 40 ? `<div class="f">and ${b.items.length - 40} more</div>` : ''}</div>${b.error ? `<div class="err">${esc(b.error)}</div>` : ''}</div>`;
  }).join('') + '</div>';
}

/* ---------- Asking ---------- */
function askHtml() {
  const a = F.ask;
  if (!a) return '';
  let h = `<div class="icol askv"><div class="q">${esc(a.q)}</div>`;
  if (a.busy) h += '<div class="wait"><span class="ui-spinner"></span>Reading your files…</div>';
  else if (a.error) h += `<div class="ans"><p>${esc(a.error)}</p></div>`;
  else if (a.res) {
    const cites = (html) => html.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (m, ns) => ns.split(/\s*,\s*/).map((n) => (a.res.sources.some((s) => s.n === +n) ? `<button class="cite${F.open && F.open.n === +n ? ' on' : ''}" data-cite="${n}">${n}</button>` : '')).join(''));
    h += `<article class="ans">${cites(md(a.res.answer || '').replace(/<a href="#" data-dlink="[^"]*">(.*?)<\/a>/g, '$1'))}</article>`;
    if (a.res.sources.length) {
      h += '<section class="srcs" aria-label="Sources"><div class="lab">Sources</div>' + a.res.sources.map((s) => `<button class="src${F.open && F.open.n === s.n ? ' on' : ''}" data-cite="${s.n}"><span class="k">${s.n}</span>${kindOf(s.name).icon}<span class="sn">${esc(s.name)}</span>${s.loc ? `<span class="sl">${esc(s.loc)}</span>` : ''}<span class="sf">${esc(crumb(s.folder))}</span></button>`).join('') + '</section>';
    }
    h += '<div class="acts"><button class="ui-button" data-act="task">Ask an agent</button><button class="ui-button quiet" data-act="again">New question</button></div>';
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
  try { mine.res = await api.invoke('files-ask', q); } catch (e) { mine.error = String(e.message || e); }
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
  showSide({ rel, key: `doc|${F.shelf ? F.shelf.ws : ''}|${rel}`, loc: loc || '', n: n || 0, tab: r.tab }, rel.split('/').pop());
}
function showSide(open, name) {
  F.open = open;
  $('sname').textContent = name;
  $('smeta').textContent = '';
  $('split').classList.add('open');
  document.querySelector('.fhd').classList.toggle('finding', !!F.q);
  $('smore').before($('comment')); // one Comment, over the file: it's for the list too
  sideBar();
  render();
  sent = '';
  sendPane();
}
function closeSide() {
  if (!F.open) return;
  F.open = null; F.frame = null;
  if (C && C.mode) C.setMode(false);
  $('split').classList.remove('open');
  $('pbMore').before($('comment'));
  sendPane();
  call('files-close').catch(() => {});
  render();
}
// The open file's bar: what its page says of it (Frame in common.js; pages-commands.js passes it on), and what's
// pressed here goes back to it.
function sideBar() {
  const f = F.open && F.frame && F.frame.tab === F.open.tab ? F.frame.spec : null;
  if (!f) return;
  if (f.title) $('sname').textContent = f.title;
  $('smeta').textContent = f.meta || '';
  const c = (f.actions || []).find((x) => x.id === 'comment');
  // Comment turned on or off over the file: here too.
  const was = !!F.over;
  F.over = !!(c && c.on); // (first: turning it off here must not press it there again)
  if (c && C && was !== c.on && C.mode !== c.on) C.setMode(c.on);
}
const sideAct = (id, at) => { const r = at && at.getBoundingClientRect(); return call('frame-act', { tab: F.open.tab, id, rect: r && { x: r.right - 200, y: r.y, height: r.height } }); };
// Where the file goes, in this page's own coordinates (the viewer is laid over it).
let sent = '';
function sendPane() {
  let msg = { open: false, tab: '' };
  if (F.open && $('split').classList.contains('open')) {
    const r = $('pbody').getBoundingClientRect();
    if (r.width > 40) msg = { open: true, tab: F.open.tab, rect: { x: r.left, y: r.top, width: r.width, height: r.height }, vw: window.innerWidth, col: [380, 0.42, 600] }; // (files.css .fleft)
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
  doneTimer = setTimeout(() => hideDone(), b.error ? 9000 : 6000);
}
// By itself: in a quick fade (ui-toast's .leaving), then gone. Closed (now): gone at once.
function hideDone(now) {
  const el = $('done');
  if (el.hidden) return;
  clearTimeout(doneTimer);
  if (now) { el.hidden = true; return; }
  el.classList.add('leaving');
  doneTimer = setTimeout(() => { el.hidden = true; }, 100); // (--d-fade)
}
$('done').addEventListener('mouseenter', () => clearTimeout(doneTimer));
$('done').addEventListener('mouseleave', () => { doneTimer = setTimeout(() => hideDone(), 2500); });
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
  hideDone(true);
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
const rowSays = (row, text) => { let w = row.querySelector('small'); if (!w) { w = document.createElement('small'); row.querySelector('.nm').append(w); } w.textContent = text; };
const unTarget = (row) => { row.classList.remove('target'); if (row.dataset.about) rowSays(row, row.dataset.about); else { const w = row.querySelector('small'); if (w) w.remove(); } };
function dragShow(e) {
  const n = e.dataTransfer.items ? e.dataTransfer.items.length : 0;
  const row = e.target.closest && e.target.closest('[data-folder]');
  const target = row ? row.dataset.folder : '';
  const many = n ? plural(n, 'file') : 'files';
  for (const r of document.querySelectorAll('.row.target')) if (r !== row) unTarget(r);
  if (row && !row.classList.contains('target')) {
    row.classList.add('target');
    const name = target.split('/').pop();
    rowSays(row, row.dataset.kept || (F.data && F.data.pinned) ? `Put ${many} in ${name} as they are` : `Put ${many} in ${name}`);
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
  for (const r of document.querySelectorAll('.row.target')) unTarget(r);
  F.drag = null;
}
// A row dragged into the left panel, onto a project or a workspace, is pinned there (ui/pins.js).
const keyOfRow = (r) => r.dataset.key || (r.dataset.folder ? `folder|${F.shelf.ws}|${r.dataset.folder}` : `doc|${F.shelf.ws}|${r.dataset.file}`);
document.addEventListener('dragstart', (e) => {
  const r = e.target.closest && e.target.closest('.row[draggable]');
  if (!r || !F.shelf) return;
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData('pylon/thing', keyOfRow(r));
  const n = r.querySelector('.nm');
  if (n) e.dataTransfer.setDragImage(n, 0, n.offsetHeight / 2);
});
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
  if (C && C.mode && !e.target.closest('.pgbar, .fbar2')) return;
  const el = (s) => e.target.closest(s);
  let b;
  if ((b = el('[data-undo]'))) { undo(b.dataset.undo); return; }
  if ((b = el('[data-show]'))) { showBatch(b.dataset.show); return; }
  if ((b = el('[data-cite]'))) { const s = F.ask && F.ask.res && F.ask.res.sources.find((x) => x.n === +b.dataset.cite); if (s) openSide(s.rel, s.loc, s.n); return; }
  if ((b = el('[data-go]'))) { go(b.dataset.go); return; }
  if ((b = el('[data-of]'))) { call('shelf-files', { of: b.dataset.of }); return; }
  if ((b = el('[data-key]'))) { openItem(b.dataset.key); return; }
  if ((b = el('#ws'))) { wsMenu(b); return; }
  if ((b = el('[data-folder]'))) { go(b.dataset.folder); return; }
  if ((b = el('[data-file]'))) { if (F.open && F.open.rel === b.dataset.file && !b.dataset.loc) closeSide(); else openSide(b.dataset.file, b.dataset.loc || '', 0); return; }
  if ((b = el('[data-act]'))) {
    const act = b.dataset.act;
    if (act === 'all') { F.all = true; render(); }
    else if (act === 'min') { F.min = !F.min; renderCard(); }
    else if (act === 'history') { hideDone(true); openHistory(); }
    else if (act === 'ask') ask(F.q);
    else if (act === 'task') call('files-task', F.ask.q);
    else if (act === 'again') { $('ask').value = ''; $('ask').focus(); }
    return;
  }
  if (el('#pbBack')) { back(); return; }
  if (el('#find')) { findNow(); return; }
  if ((b = el('#pbMore'))) { moreMenu(b); return; }
  if ((b = el('#smore'))) { if (F.open) sideAct('more', b); return; }
  if (el('#sclose')) closeSide();
});
// The ⋯ menu: the folder you're in (or an agent's, with its working files), in Finder.
function moreItems() {
  const who = F.of && F.shelf && F.shelf.of, inFolder = F.view === 'list' && F.rel;
  if (who) return window.ui.finder({ id: 'reveal', label: 'Show its folder in Finder', run: () => call('agent-open', { id: F.of, what: 'files' }) });
  return [...window.ui.finder({ id: 'reveal', label: 'Show in Finder', run: () => revealFolder(inFolder ? F.rel : '') }), ...(inFolder ? ['sep', ...(PINME.items().length && folderItems(F.rel, false).length ? [...PINME.items(), 'sep'] : []), ...folderItems(F.rel, !!(F.data && F.data.pinned))] : [])];
}
// What a folder can be told: whether Files sorts into it.
function folderItems(rel, kept) {
  if (rel === 'Inbox') return [];
  return [{ id: 'sorting', label: 'Let Files sort into it', detail: kept ? '' : '✓', run: async () => { await call('files-pin', { rel, on: !kept }); load(); } }];
}
// The folder you're in, pinned in the left panel (a row's: asked as its menu opens).
const PINME = pinsOf(() => (F.rel && F.rel !== 'Inbox' && !F.of ? { kind: 'folder', item: F.rel } : null), header);
function moreMenu(at) { PINME.look().then(() => window.ui.menu(at, moreItems())); }
function wsMenu(at) {
  const sh = F.shelf;
  window.ui.menu(at, sh.wss.map((w) => ({ label: w.name, detail: !F.of && w.id === sh.ws ? '✓' : '', run: () => call('shelf-files', { ws: w.id }) })));
}
// Its name, typed in its row. Return keeps it, Escape doesn't.
function renameItem(x) {
  const row = [...document.querySelectorAll('#body .row')].find((r) => keyAt(r) === x.key || `doc|${F.shelf.ws}|${r.dataset.file}` === x.key), at = row && row.querySelector('.nm > b > span, .nm > span');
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
// Right-click a row: open it, show it in Finder, or pin it in the left panel.
document.addEventListener('contextmenu', async (e) => {
  const row = e.target.closest('.row[data-key], .row[data-file], .row[data-folder]');
  if (!row) return;
  e.preventDefault();
  const at = { x: e.clientX, y: e.clientY };
  if (!row.dataset.folder) {
    const key = row.dataset.key || `doc|${F.shelf.ws}|${row.dataset.file}`, x = (F.found || []).concat(F.shelf.list).find((y) => y.key === key);
    if (!x) return;
    const pins = await pinItems({ key });
    window.ui.menu(at, [{ label: 'Open', run: () => (row.dataset.key ? openItem(key) : openSide(row.dataset.file, '', 0)) }, { label: 'Rename', run: () => renameItem(x) },
      ...(['design', 'video', 'dashboard'].includes(x.kind) ? [] : window.ui.finder({ label: 'Show in Finder', run: () => call('shelf-reveal', { key }) })), ...(pins.length ? ['sep', ...pins] : [])]);
  } else {
    const rel = row.dataset.folder, sorts = folderItems(rel, !!row.dataset.kept), pins = sorts.length ? await pinItems({ kind: 'folder', item: rel }) : [], more = [...pins, ...sorts];
    window.ui.menu(at, [{ label: 'Open', run: () => go(rel) }, ...window.ui.finder({ label: 'Show in Finder', run: () => revealFolder(rel) }),
      ...(more.length ? ['sep', ...more] : [])]);
  }
});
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
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); findNow(); }
});

let changeT = 0;
api.on('files', (d) => {
  if (!d) return;
  if (d.frame) { F.frame = d.frame; sideBar(); }
  if (d.open && !(F.open && F.open.key === d.open)) openItem(d.open);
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
api.on('seen', (on) => { if (on) { sent = ''; sendPane(); } });
load().then(() => { if (Q.get('open') && F.shelf) openItem(Q.get('open')); });

// Comment: on a folder, a file or a thing in the list; it goes to Assistant (ownPage in comments-main.js).
const C = typeof pylonPageComments === 'function' ? pylonPageComments({ key: () => 'files:' + (F.of || ''), part: (el) => el.closest('.irow'),
  onMode: (on) => { if (F.open && F.frame && F.frame.tab === F.open.tab && !!F.over !== on) { F.over = on; sideAct('comment').catch(() => {}); } } }) : null;

// The file open beside the list, for an agent that asks (pyl screen): what's selected in it, its own page says.
window.pylonSelected = () => (F.open ? { what: `the open file “${F.open.rel || $('sname').textContent}”`, tab: String(F.open.tab || '') } : null);
