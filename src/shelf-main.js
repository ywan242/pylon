'use strict';
const SHELF = require('./shelf');
const path = require('path');
const { app, shell } = require('electron');
const fs = require('fs');
const SH = require('./sheets');
const KN = require('./kinds');
// Handed in (main.js, give):
//   ground: wsOfTask taskName sendPages pushState wsNow kindOf param isTask allTabs send wsFor
//   layout-main: beside
//   made-main: madeBy openThing
//   main: workspaces conns
//   messages-main: thingKey THINGS
//   run-main: taskFilePath fileUrl
//   tabs-main: keysHere openPage
//   taskview-main: fileView
//   things-main: filesConn filesViewUrl filesViewer renameSheet
//   workspaces-main: bundle switchWs pageWs wsq WS
let workspaces, bundle, madeBy, conns, wsOfTask, taskName, taskFilePath, sendPages, thingKey, pushState, wsNow, switchWs,
  filesConn, kindOf, param, pageWs, keysHere, fileUrl, filesViewUrl, wsq, isTask, openThing, fileView, beside, openPage,
  filesViewer, WS, allTabs, renameSheet, send, wsFor, THINGS;
function take(o) {
  ({ workspaces = workspaces, bundle = bundle, madeBy = madeBy, conns = conns, wsOfTask = wsOfTask, taskName = taskName,
    taskFilePath = taskFilePath, sendPages = sendPages, thingKey = thingKey, pushState = pushState, wsNow = wsNow,
    switchWs = switchWs, filesConn = filesConn, kindOf = kindOf, param = param, pageWs = pageWs, keysHere = keysHere,
    fileUrl = fileUrl, filesViewUrl = filesViewUrl, wsq = wsq, isTask = isTask, openThing = openThing, fileView = fileView,
    beside = beside, openPage = openPage, filesViewer = filesViewer, WS = WS, allTabs = allTabs, renameSheet = renameSheet,
    send = send, wsFor = wsFor, THINGS = THINGS } = o);
}

/* ---------- Everything that's a file: the side panel's lists and the Files page (src/shelf.js) ---------- */
let shelfNow = null;
const shelf = () => shelfNow || (shelfNow = new SHELF.Shelf({ file: path.join(app.getPath('userData'), 'pins.json'), ids: () => workspaces.list().map((w) => w.id), bundle: (id) => bundle(id), made: madeBy,
  tasks: () => conns.tasks, task: (id) => conns.task(id), wsOf: (t) => wsOfTask(t), nameOf: (t) => taskName(t), path: (id, name) => taskFilePath(id, name), about: sheetAbout }));
// Renamed or moved: its pin goes with it, and so do its cards in conversations.
function shelfMoved(from, to) {
  shelf().moved(from, to);
  sendPages('files', { moved: [from, to] });
  const k = SHELF.parseKey(to), name = path.basename(k.item), title = name.replace(/\.[^.]+$/, '') || name, has = (s) => (s.things || []).some((x) => thingKey(x) === from);
  const on = (l) => l.map((s) => (has(s) ? Object.assign({}, s, { things: s.things.map((x) => (thingKey(x) === from ? Object.assign({}, x, { item: k.item, title }, x.name ? { name } : {}, x.sub && x.sub === x.name ? { sub: name } : {}) : x)) }) : s));
  for (const t of conns.tasks) if ((t.steps || []).some(has) || (t.queue || []).some(has) || (t.news || []).some(has)) conns.updateTask(t.id, { steps: on(t.steps || []), ...(t.queue ? { queue: on(t.queue) } : {}), ...(t.news ? { news: on(t.news) } : {}) });
}
// Something there was made, changed or deleted: the lists follow in a moment (many changes, once).
const shelfSoon = { what: new Set(), timer: null };
function shelfStale(ws, kind) {
  shelfSoon.what.add(`${ws}|${kind}`);
  if (shelfSoon.timer) return;
  shelfSoon.timer = setTimeout(() => {
    shelfSoon.timer = null;
    for (const k of shelfSoon.what) shelf().stale(...k.split('|'));
    shelfSoon.what.clear();
    pushState();
    sendPages('files', { change: true });
  }, 300);
}
// What a sheet holds, in a few words: its first tab's headings. Read once for each time it's saved,
// one after another; the page shows them as they come.
const sheetWords = new Map(), sheetLine = [];
let sheetReading = false;
function sheetAbout(file) {
  let st;
  try { st = fs.statSync(file); } catch (e) { return null; }
  const was = sheetWords.get(file);
  if (was && was.at === st.mtimeMs) return was;
  if (st.size < 5 * 1024 * 1024 && !sheetLine.includes(file)) sheetLine.push(file);
  readSheets();
  return was || null;
}
const sheetSays = (file) => { const x = sheetAbout(file); return x ? x.text || (x.read ? 'Empty' : '') : ''; };
async function readSheets() {
  if (sheetReading || !sheetLine.length) return;
  sheetReading = true;
  let told = false;
  while (sheetLine.length) {
    const file = sheetLine[0];
    let text = '', at = 0, read = false;
    try {
      at = fs.statSync(file).mtimeMs;
      const b = new SH.Book(file);
      await SH.load(b);
      const sh = b.sheets[0], row = sh ? (SH.textRows(b, sh).find((r) => r.some((v) => String(v === null || v === undefined ? '' : v).trim())) || []) : [];
      text = row.map((v) => String(v === null || v === undefined ? '' : v).trim()).filter(Boolean).slice(0, 8).join(', ').slice(0, 160);
      read = true;
    } catch (e) { /* locked, or not readable: without words */ }
    if (at) { sheetWords.set(file, { at, text, read }); told = told || read; }
    sheetLine.shift();
  }
  sheetReading = false;
  if (told) { sendPages('files', { change: true }); sendPages('sheets', { list: true }); }
}
// Files' page: a workspace's (shown first, if it isn't), or what one agent made. open: one to show there.
function openFiles(ws, of, open) {
  if (ws && ws !== wsNow()) switchWs(ws);
  const c = filesConn() || conns.add({ kind: 'app', app: 'files' });
  const url = `browser://files/?id=${encodeURIComponent(c.id)}${of ? `&of=${encodeURIComponent(of)}` : ''}${open ? `&open=${encodeURIComponent(open)}` : ''}`;
  const t = tabs.all().find((x) => !x.wc.isDestroyed() && kindOf(x) === 'files' && !param(x, 'for') && !pageWs(x));
  if (!t) return tabs.open(url);
  tabs.select(t.id);
  if ((t.wc.getURL() || t.wanted) !== url) { t.go(url); keysHere(t); } else if (open) t.wc.send('page:files', { open });
  return t;
}
// An agent's memory is in its folder, where it can write: a plain file in plain folders from the
// workspace down, read and written without following a link (O_NOFOLLOW).
function memPlain(p) {
  const w = workspaces.list().map((x) => workspaces.dir(x.id)).find((d) => p.startsWith(d + path.sep));
  if (!w) return false;
  try {
    let at = w;
    for (const step of path.relative(w, p).split(path.sep)) { at = path.join(at, step); if (fs.lstatSync(at).isSymbolicLink()) return false; }
    return fs.lstatSync(p).isFile();
  } catch (e) { return false; }
}
const NOFOLLOW = fs.constants.O_NOFOLLOW || 0;
function memRead(p) { const fd = fs.openSync(p, fs.constants.O_RDONLY | NOFOLLOW); try { return fs.readFileSync(fd, 'utf8'); } finally { fs.closeSync(fd); } }
function memWrite(p, text) { const fd = fs.openSync(p, fs.constants.O_WRONLY | fs.constants.O_TRUNC | NOFOLLOW); try { fs.writeFileSync(fd, text); } finally { fs.closeSync(fd); } }
// An agent's memory changes on disk (it writes it itself): its page beside is told.
const memOurs = new Map(), memWatched = new Set();
function memWatch(p, id) {
  if (memWatched.has(p)) return;
  memWatched.add(p);
  fs.watchFile(p, { interval: 1500 }, (cur, prev) => { if (cur.mtimeMs !== prev.mtimeMs && memOurs.get(p) !== cur.mtimeMs) sendPages('notes', { mem: id }); });
}
const agentFiles = (id) => { const t = conns.task(String(id || '')); if (!t) return false; openFiles(wsOfTask(t), t.id); return true; };
const shelfUrl = (x, task) => {
  if (x.kind === 'shown') return fileUrl(x.task, x.item.slice(x.task.length + 1));
  const p = KN.inProject(x.item);
  return `${p ? `browser://file/?pj=${p.id}&f=${encodeURIComponent(p.rel)}` : filesViewUrl(x.item)}${task ? `&task=${encodeURIComponent(task)}&name=${encodeURIComponent(x.name)}` : ''}${wsq(x.ws)}`;
};
// One opened: beside the conversation that's open, else as a page of its own (a document, beside the
// Files page), in its workspace.
async function shelfOpen(key) {
  const x = shelf().get(String(key || ''));
  if (!x || (x.kind === 'shown' && !taskFilePath(x.task, x.item.slice(x.task.length + 1)))) { shelfStale(SHELF.parseKey(key).ws, SHELF.parseKey(key).kind); throw new Error('That isn’t there any more.'); }
  const a = tabs.active, task = a && isTask(a) && conns.task(param(a, 'id'));
  const B = bundle(x.ws), p = x.kind === 'sheet' ? path.join(B.sheets.dir, x.item) : '';
  if (task) {
    const pk = `${x.kind}:${p || x.item}`;
    if ((task.closedPanes || {})[pk]) { task.closedPanes = Object.assign({}, task.closedPanes); delete task.closedPanes[pk]; conns.saveTasks(); }
    const o = { task: task.id, ws: x.ws };
    if (x.kind !== 'doc' && x.kind !== 'shown') { const t = openThing(x.kind, x.item, o); return { tab: t ? t.id : '' }; }
    const f = await fileView(task.id, shelfUrl(x, task.id));
    pushState();
    setTimeout(() => beside(f, task.id), 300);
    return { tab: f.id };
  }
  if (KN.inProject(x.item)) { const t = openPage(shelfUrl(x)); return { tab: t ? t.id : '' }; }
  if (x.kind === 'doc' || x.kind === 'shown') { openFiles(x.ws, x.kind === 'shown' && x.agent ? x.maker : '', x.key); return {}; }
  if (x.ws !== wsNow()) switchWs(x.ws);
  const t = openThing(x.kind, x.item, {});
  return { tab: t ? t.id : '' };
}
// Beside the Files page's own list: a document, or a file an agent showed.
async function shelfView(t, key) {
  const x = shelf().get(String(key || ''));
  if (!x || (x.kind !== 'doc' && x.kind !== 'shown')) throw new Error('That isn’t there any more.');
  return { tab: await filesViewer(t, shelfUrl(x)), name: x.name, at: x.folder || (x.kind === 'shown' ? x.from : '') };
}
// A file that's open under another name now: the sheet open in it is saved there from now on, and the
// pages showing it go on with it. is: what else to change in a page's address, when it shows it.
const flushBook = (p) => Promise.all([...WS.values()].map((B) => B.sheets.flush(p)));
function fileMoved(from, to, is) {
  for (const { sheets: S } of WS.values()) {
    const b = S.open.get(from);
    S.open.delete(from);
    if (b && !(b instanceof Promise)) { b.file = to; S.open.set(to, b); try { b.savedAt = fs.statSync(to).mtimeMs; } catch (e) { /* gone since */ } }
    if (S.meta.books[from]) { S.meta.books[to] = S.meta.books[from]; delete S.meta.books[from]; S.saveMeta(); }
  }
  for (const t of allTabs()) {
    if (t.wc.isDestroyed() || kindOf(t) !== 'file') continue;
    const set = param(t, 'sheet') === from ? { sheet: to } : is(t);
    if (!set) continue;
    const u = new URL(t.wc.getURL() || t.wanted);
    for (const [k, v] of Object.entries(set)) u.searchParams.set(k, v);
    t.go(`${u.href.split('?')[0]}?${[...u.searchParams].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`);
  }
}
async function shelfRename(key, name) {
  const x = shelf().get(String(key || ''));
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!x) throw new Error('That isn’t there any more.');
  if (!name) throw new Error('Give it a name.');
  const B = bundle(x.ws);
  if (x.kind === 'note') { // its title is its first heading
    B.notes.write(x.item, require('./notes').retitle(B.notes.read(x.item), name), 'You');
  } else if (x.kind === 'sheet') await renameSheet(B, path.join(B.sheets.dir, x.item), name);
  else if (x.kind === 'design' || x.kind === 'video' || x.kind === 'dashboard') await B[x.kind + 's'].rename(x.item, name, 'You');
  else if (x.kind === 'doc') { await flushBook(B.files.abs(x.item)); B.files.moveTo(x.item, x.folder, name); }
  else { // an agent's own: its answers name it as it's called now
    const from = taskFilePath(x.task, x.item.slice(x.task.length + 1)), was = x.item.slice(x.task.length + 1), ext = path.extname(was);
    const base = name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/^[.\s]+/, '').trim();
    if (!from || !base) throw new Error('Give it a name.');
    const now = path.join(path.dirname(was), path.extname(base).toLowerCase() === ext.toLowerCase() ? base : base + ext), to = path.join(path.dirname(from), path.basename(now));
    if (to === from) return true;
    if (fs.existsSync(to) && to.toLowerCase() !== from.toLowerCase()) throw new Error(`There’s already a file “${path.basename(now)}”.`);
    await flushBook(from);
    fs.renameSync(from, to);
    const t = conns.task(x.task);
    conns.updateTask(t.id, { steps: t.steps.map((s) => (s.kind === 'files' && (s.names || []).includes(was) ? Object.assign({}, s, { names: s.names.map((n) => (n === was ? now : n)) }) : s)) });
    shelfMoved(x.key, SHELF.keyOf('shown', x.ws, `${x.task}/${now}`));
    shelfStale(x.ws, 'shown');
    fileMoved(from, to, (y) => !param(y, 'f') && param(y, 'task') === x.task && param(y, 'name') === was && { name: now });
  }
  return true;
}
function shelfReveal(key) {
  const x = shelf().get(String(key || ''));
  if (!x || ['design', 'dashboard', 'video'].includes(x.kind)) return false;
  const B = bundle(x.ws), p = x.kind === 'note' ? B.notes.full(x.item) : x.kind === 'sheet' ? path.join(B.sheets.dir, x.item) : x.kind === 'doc' ? KN.docFile(B.files, x.item) : taskFilePath(x.task, x.item.slice(x.task.length + 1));
  if (p) shell.showItemInFolder(p);
  return !!p;
}
// The user's alone. told: from a page, where the side panel's list may be closed: it says so, with Undo.
function shelfPin(a, told) {
  const key = String(a.key || ''), k = SHELF.parseKey(key);
  if (!workspaces.get(k.ws)) return false;
  shelf().pin(key, !!a.on, a.before ? String(a.before) : '');
  if (told) send('side-toast', { text: a.on ? 'Pinned' : 'Unpinned', pin: { key, on: !a.on } });
  pushState();
  sendPages('files', { change: true });
  return true;
}
// An agent suggests one (pyl files suggest): a card with Pin under its answer, once for each.
function suggestPin(name, ctx) {
  const task = ctx && ctx.task && conns.task(ctx.task);
  if (!task) return { out: 'pyl files suggest works in a task: the card goes under its answer.', code: 64 };
  const ws = wsFor(ctx), l = shelf().find(ws, name, task.id);
  if (!l.length) return { out: `Nothing called “${name}” here. It can be a note, a sheet, a design, a file in Files, or one you showed in an earlier answer.`, code: 64 };
  if (l.length > 1) return { out: `Several are called “${name}”: ${l.map((x) => `${x.name} (${x.kind === 'shown' ? 'shown' : x.kind})`).join(', ')}. Use the whole file name.`, code: 64 };
  const x = l[0];
  if (x.pin) return { out: `“${x.title}” is pinned already.`, code: 0 };
  if ((task.suggested || []).includes(x.key)) return { out: `You suggested “${x.title}” before. The user has seen it: leave it.`, code: 64 };
  if ((task.pinAsk || []).length >= 3) return { out: 'At most 3 in one answer.', code: 64 };
  conns.updateTask(task.id, { pinAsk: (task.pinAsk || []).concat(x.key), suggested: (task.suggested || []).concat(x.key).slice(-200) });
  return { out: `“${x.title}” goes under your answer with a Pin button. Say in a sentence why they may want it at hand.`, code: 0 };
}
async function pinCards(t) {
  const keys = t.pinAsk || [], at = Date.now();
  if (!keys.length) return;
  const list = keys.map((k) => shelf().get(k)).filter((x) => x && !x.pin).map((x) => ({ kind: x.kind, ws: x.ws, item: x.item, title: x.title, name: x.name, at, ...(x.kind === 'doc' || x.kind === 'shown' ? { sub: x.name } : {}) }));
  conns.updateTask(t.id, { pinAsk: [], ...(list.length ? { steps: conns.task(t.id).steps.concat([{ kind: 'made', pin: true, things: list, at }]) } : {}) });
  for (const x of list) {
    if (x.kind === 'doc' || x.kind === 'shown') continue;
    try {
      const [r] = await THINGS.ready([THINGS.all(x.ws).find((y) => y.kind === x.kind && y.item === x.item)], false), now = conns.task(t.id);
      if (now) conns.updateTask(t.id, { steps: now.steps.map((s) => (s.kind === 'made' && s.pin && s.at === at ? Object.assign({}, s, { things: s.things.map((y) => (y.kind === x.kind && y.item === x.item ? r.thing : y)) }) : s)) });
    } catch (e) { console.error('A card’s picture:', e.message); }
  }
}
// Files on show, for the side panel to light its row: whose they are.
const filesShown = (t) => (t && kindOf(t) === 'files' ? { ws: pageWs(t) || wsNow(), of: param(t, 'of') } : null);

module.exports = { take,
  shelf, shelfMoved, shelfStale, sheetSays, openFiles, memPlain, memRead, memWrite, memOurs, memWatch, agentFiles, shelfUrl,
  shelfOpen, shelfView, fileMoved, shelfRename, shelfReveal, shelfPin, suggestPin, pinCards, filesShown };
