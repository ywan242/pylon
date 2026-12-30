'use strict';
const path = require('path');
const fs = require('fs');
const { codexThink, codexLook } = require('./codex');
const { think, look: claudeLook, cleanEnv, loginEnv } = require('./claude');
const SH = require('./sheets');
const KN = require('./kinds');
const HK = require('./hooks');
const CAL = require('./calendar');
const VM = require('./video-main');
const { PARTITION } = require('./tabs');
const { app } = require('electron');
const { makeRunner } = require('./dash-run');
const os = require('os');
const DB = require('./dashboards');
const { loadHtml } = require('./draw-page');
const { shotFile } = require('./shots');
// Handed in (main.js, give):
//   comments-main: appPage askTo askSend commentOver commentWrite dashPage me
//   connections-main: openConn
//   ground: kindOf allTabs param wsShown sendPages wsNow pushState cap1 mtimeOf shq taskName wsOfTask withCsp file
//   hooks-main: hookAgent
//   layout-main: beside
//   made-main: thingTab openOne madeKey madeBy besideOf
//   main: pylon conns settings workspaces
//   messages-main: stopTask replyTask
//   notify-main: tellAway
//   run-main: designDrafts
//   serve-main: FILE_KEY
//   share-main: shareNow
//   shelf-main: shelfMoved
//   sites-main: look
//   workspaces-main: bundle wsq pageWs switchWs sameWs WS scriptBox
let bundle, pylon, appPage, askTo, askSend, commentOver, commentWrite, conns, settings, kindOf, workspaces, wsq, thingTab,
  openOne, shareNow, madeKey, madeBy, shelfMoved, allTabs, param, pageWs, wsShown, sendPages, wsNow, besideOf, switchWs,
  openConn, sameWs, pushState, beside, hookAgent, cap1, WS, tellAway, FILE_KEY, scriptBox, mtimeOf, dashPage, me, shq, stopTask,
  replyTask, taskName, look, designDrafts, wsOfTask, withCsp, file;
function take(o) {
  ({ bundle = bundle, pylon = pylon, appPage = appPage, askTo = askTo, askSend = askSend, commentOver = commentOver,
    commentWrite = commentWrite, conns = conns, settings = settings, kindOf = kindOf, workspaces = workspaces, wsq = wsq,
    thingTab = thingTab, openOne = openOne, shareNow = shareNow, madeKey = madeKey, madeBy = madeBy, shelfMoved = shelfMoved,
    allTabs = allTabs, param = param, pageWs = pageWs, wsShown = wsShown, sendPages = sendPages, wsNow = wsNow,
    besideOf = besideOf, switchWs = switchWs, openConn = openConn, sameWs = sameWs, pushState = pushState, beside = beside,
    hookAgent = hookAgent, cap1 = cap1, WS = WS, tellAway = tellAway, FILE_KEY = FILE_KEY, scriptBox = scriptBox,
    mtimeOf = mtimeOf, dashPage = dashPage, me = me, shq = shq, stopTask = stopTask, replyTask = replyTask, taskName = taskName,
    look = look, designDrafts = designDrafts, wsOfTask = wsOfTask, withCsp = withCsp, file = file } = o);
}

function appOfSpace(sp, cmd) {
  const B = bundle(sp), St = B.apps;
  let name = cmd, dir = '';
  try { dir = St.folder(cmd); name = St.get(cmd).name; } catch (e) { /* has problems */ }
  return { B, ws: sp, St, name, dir };
}
// A picture for the agent (a file in its task's folder) and a small one for the card.
async function askPictures(wc, r, dirTask) {
  let pic = '', thumb = '';
  try {
    const z = wc.getZoomFactor() || 1;
    const rr = r ? { x: Math.round(r.x * z), y: Math.round(r.y * z), width: Math.round(r.w * z), height: Math.round(r.h * z) } : null;
    // (With the Mac's screen asleep none comes for a long time: what's asked goes without.)
    const img = await Promise.race([rr && rr.width > 4 && rr.height > 4 ? wc.capturePage(rr) : wc.capturePage(), new Promise((r) => setTimeout(r, 3000))]);
    if (img && !img.isEmpty()) {
      const dir = path.join(pylon.taskDir(dirTask), 'Asked');
      fs.mkdirSync(dir, { recursive: true });
      pic = path.join(dir, `${Date.now().toString(36)}.png`);
      fs.writeFileSync(pic, img.toPNG());
      let t = img;
      const s = t.getSize(), k = 160 / Math.max(s.width, s.height);
      if (k < 1) t = t.resize({ width: Math.max(1, Math.round(s.width * k)), height: Math.max(1, Math.round(s.height * k)), quality: 'good' });
      thumb = t.toDataURL();
    }
  } catch (e) { /* no picture */ }
  return { pic, thumb };
}
// pylon.agent.ask on an app's page: a message to the agent that works on the files it names, else on
// the app, as a comment is (askSend). With nobody, the person chooses in Comment's own box over the page.
async function agentAsk(wc, sp, cmd, a) {
  const A = appOfSpace(sp, cmd), dataDir = path.join(A.dir, 'data');
  const text = String(a.text || '').trim().slice(0, 4000);
  if (!text) throw new Error('Say what you’d like done.');
  const files = (Array.isArray(a.files) ? a.files : a.files ? [a.files] : []).map((x) => String(x).replace(/^\/+|^data\//g, '').slice(0, 300)).filter(Boolean).slice(0, 20);
  const title = String(a.title || '').trim().slice(0, 80);
  const num = (v) => Math.max(0, Math.round(Number(v) || 0));
  const p = a.picture && typeof a.picture === 'object' ? { x: num(a.picture.x), y: num(a.picture.y), w: num(a.picture.w), h: num(a.picture.h) } : null;
  // A ring that follows a part the page moves (a 3D part as it turns): a selector of the page's own.
  const ring = String(a.ring || '').slice(0, 300);
  const tab = tabs.all().find((x) => x.wc === wc);
  const P = appPage(A.B, cmd, files, tab);
  // A quick job the page shows as it goes (a search): done with the app's commands, not a change to the app itself.
  P.do = a.fast ? `Do it with the app’s commands (pyl ${cmd} help), quickly: the user is watching its page fill in. Don’t change the app’s own files, and don’t check it or take screenshots of it.`
    : `The app is ${cmd}, in ${A.dir}; pyl ${cmd} help has its commands and files. Use those, or its data files directly where that’s simpler. When it’s the app itself that has to change: then pyl apps check ${cmd}, and look at it with pyl apps shot ${cmd}.`;
  const go = async (words) => {
    const to = askTo(P);
    if (!to) throw new Error('Choose an agent first.');
    const { pic, thumb } = a.picture ? await askPictures(wc, p, to.id) : { pic: '', thumb: '' };
    const b = askSend(P, to, { text: words, about: title, label: title, files, pic, thumb, on: title || P.title,
      more: `${title ? `It’s about “${title}”. ` : ''}${files.length ? `Its files: ${files.map((x) => path.join(dataDir, x)).join(', ')}.` : `The app’s data: ${dataDir}.`}`,
      anchor: ring ? Object.assign({ kind: 'area' }, p || {}, { path: ring }) : p ? Object.assign({ kind: 'area' }, p) : null });
    A.St.worked(cmd, files, to.id);
    // Nothing says it was sent: the app's page shows the work (a ring on what's changing, results filling in).
    return { id: b.id, n: b.items[0].n, task: to.id, started: false };
  };
  if (askTo(P)) return go(text);
  if (!tab) throw new Error(`No agent works on ${A.name}. Open it and choose one with Comment.`);
  return new Promise((resolve, reject) => {
    // Closed while it's on its way (its picture takes a moment): it's sent all the same, and the app hears that.
    let going = false, shut = false;
    const ask = { text, send: async (words) => { going = true; try { resolve(await go(words)); } catch (e) { going = false; if (shut) reject(e); throw e; } },
      stop: () => { shut = true; if (!going) reject(new Error('Not sent: no agent was chosen.')); } };
    if (commentOver.has(tab.id) || !commentWrite(tab, '', ask)) reject(new Error('Choose an agent first, with Comment.'));
  });
}

/* ---------- Files, Pylon's third app ---------- */
// Real files in ~/Pylon/Files, sorted by the user's coding agent (files.js). Its page shows a file
// beside it the same way a task does: a file viewer tab laid over the page's panel.
const filesConn = () => conns.list().find((c) => c.kind === 'app' && c.app === 'files') || null;
// The agent's one answer, no tools: the one the user picked for tasks.
function filesThink(system, input) {
  return settings.get('agent') === 'codex' ? codexThink(system, input) : think(system, input);
}
// The same agent, looking at pictures.
function filesLook(system, input, images) {
  return settings.get('agent') === 'codex' ? codexLook(system, input, images) : claudeLook(system, input, images);
}
const filesViewUrl = (rel, loc) => `browser://file/?f=${encodeURIComponent(rel)}${loc ? `&loc=${encodeURIComponent(loc)}` : ''}`;
// The viewer beside a Files page (one per page): the file asked for, at the page asked for.
async function filesView(owner, rel, loc) {
  if (!files.abs(rel) || !fs.existsSync(files.abs(rel))) throw new Error('That file isn’t there any more.');
  const url = filesViewUrl(rel, loc);
  return filesViewer(owner, url);
}
async function filesViewer(owner, url) {
  let f = tabs.all().find((x) => !x.wc.isDestroyed() && kindOf(x) === 'file' && x.filesOf === owner.id);
  if (!f) { f = tabs.open(url, { activate: false }); f.filesOf = owner.id; return f.id; }
  if ((f.wc.getURL() || f.wanted) !== url) await f.go(url);
  return f.id;
}
function filesPath(rel) {
  const p = files && files.abs(String(rel || ''));
  return p && fs.existsSync(p) && fs.statSync(p).isFile() ? p : null;
}

/* ---------- Sheets ---------- */
// Spreadsheets anywhere are opened in the sheet editor: those in Sheets, in Files, a task's, or one
// an agent or the user opened (remembered). A page names one by its path; only these are allowed.
const sheetsConn = () => conns.list().find((c) => c.kind === 'app' && c.app === 'sheets') || null;
function sheetPath(p) {
  if (!sheets || typeof p !== 'string' || !path.isAbsolute(p)) return '';
  p = path.resolve(p);
  // (One an agent of another workspace showed opens beside any conversation.)
  const roots = [sheets.dir, files && files.dir].filter(Boolean).concat(workspaces.list().flatMap((w) => ['Tasks', 'Agents'].map((d) => path.join(workspaces.dir(w.id), d))));
  if (!(roots.some((r) => p.startsWith(r + path.sep)) || sheets.known(p))) return '';
  return fs.existsSync(p) && fs.statSync(p).isFile() ? p : '';
}
const sheetUrl = (p, ws) => `browser://file/?sheet=${encodeURIComponent(p)}${wsq(ws)}`;
const sheetTab = (p, ws) => thingTab('sheet', p, ws);
// Shown: beside a task (its panel finds it from the task's pyl sheet commands), or in a tab.
function openSheet(p, o) {
  o = o || {};
  (o.ws ? bundle(o.ws).sheets : sheets).remember(p, { opened: Date.now() });
  if (o.task) return openOne('sheet', p, o);
  const owner = tabs.all().find((x) => !x.wc.isDestroyed() && kindOf(x) === 'sheets');
  if (owner && !o.tab) { tabs.select(owner.id); owner.wc.send('page:sheets', { open: p }); return owner; }
  let t = sheetTab(p);
  if (!t) t = tabs.open(sheetUrl(p), { activate: !o.quiet }); else if (!o.quiet) tabs.select(t.id);
  return t;
}
// A sheet of a workspace's Sheets under another name. Gives its file.
async function renameSheet(B, p, as) {
  const S = B.sheets, name = String(as || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!name) throw new Error('Give it a name.');
  const to = path.join(S.dir, name + path.extname(p));
  if (to === p) return p;
  // Only its capitals changed: that's itself (macOS finds it under either).
  if (fs.existsSync(to) && !(to.toLowerCase() === p.toLowerCase())) throw new Error(`There’s already a sheet “${name}”.`);
  await S.flush(p);
  fs.renameSync(p, to);
  const b = S.open.get(p);
  S.open.delete(p);
  if (b && !(b instanceof Promise)) { b.file = to; S.open.set(to, b); b.savedAt = fs.statSync(to).mtimeMs; }
  S.meta.books[to] = S.meta.books[p] || {}; delete S.meta.books[p]; S.saveMeta();
  shareNow().moved('sheets', B.id, path.basename(p), path.basename(to));
  const from = madeKey('sheet', B.id, path.basename(p)), now = madeKey('sheet', B.id, path.basename(to));
  madeBy().move(from, now); shelfMoved(from, now);
  // A page showing it goes on with it under its new name.
  for (const t of allTabs()) if (!t.wc.isDestroyed() && kindOf(t) === 'file' && param(t, 'sheet') === p) t.go(sheetUrl(to, pageWs(t)));
  S.emit('list');
  if (wsShown(B.id)) sendPages('sheets', { moved: [p, to] });
  return to;
}
// A change from the page: one operation on the open book.
async function sheetOp(p, a) {
  const S = SH;
  const by = 'You';
  const g = (x) => ({ sheet: a.sheet, r1: Math.max(0, x.r1 | 0), c1: Math.max(0, x.c1 | 0), r2: Math.max(0, x.r2 | 0), c2: Math.max(0, x.c2 | 0) });
  const label = { set: 'Edit', rows: 'Paste', paste: 'Paste', clear: 'Clear', format: 'Format', insert: 'Insert', delete: 'Delete', sort: 'Sort', fill: 'Fill', width: 'Column width', freeze: 'Freeze', 'tab-add': 'Add sheet', 'tab-rename': 'Rename sheet', 'tab-delete': 'Delete sheet' }[a.op];
  if (!label) throw new Error('Unknown change.');
  const r = await sheets.change(p, by, label, (b) => {
    const sh = () => b.sheetOr(a.sheet);
    switch (a.op) {
      case 'set': { const t = sh(); for (const [r0, c0, v] of (a.cells || []).slice(0, 200000)) S.setCell(t, r0 | 0, c0 | 0, v); return null; }
      case 'rows': S.setRows(b, sh(), a.r | 0, a.c | 0, (a.rows || []).slice(0, 100000)); return null;
      case 'paste': (a.clip.cut ? S.moveCells : S.pasteCells)(b, sh(), a.r | 0, a.c | 0, { r: a.clip.r | 0, c: a.clip.c | 0, cells: (a.clip.cells || []).map((row) => row.map((x) => (x ? Object.assign(x.f ? { f: x.f } : { v: S.parseInput(x.in === undefined ? null : x.in).v }, x.s ? { s: x.s } : {}, x.rich ? { [S.RICH]: x.rich } : {}) : null))) }); return null;
      case 'clear': S.clearRange(b, g(a.range), a.what || 'values'); return null;
      case 'format': S.formatRange(b, g(a.range), a.d || {}); return { full: true };
      case 'insert': case 'delete': S.shift(b, sh(), a.axis === 'c' ? 'c' : 'r', a.at | 0, (a.op === 'insert' ? 1 : -1) * Math.max(1, a.n | 0)); return { full: true };
      case 'sort': S.sortRange(b, g(a.range), (a.keys || []).map((k) => ({ c: k.c | 0, desc: !!k.desc })), !!a.header); return { full: true };
      case 'fill': S.fillRange(b, g(a.src), g(a.dst)); return null;
      case 'width': { const t = sh(); for (const c of (a.cols || []).slice(0, 500)) t.colW[c | 0] = Math.max(24, Math.min(800, a.px | 0)); return { full: true }; }
      case 'freeze': sh().freeze = { r: Math.max(0, a.r | 0), c: Math.max(0, a.c | 0) }; return { full: true };
      case 'tab-add': b.sheets.push(S.Book.newSheet(S.tabName(b, a.name))); return { full: true };
      case 'tab-rename': {
        const t = sh(), to = S.tabName(b, a.to, t);
        for (const other of b.sheets) for (const [k, cell] of other.cells) if (cell.f) { const f = S.renameInFormula(cell.f, t.name, to); if (f !== cell.f) other.cells.set(k, Object.assign({}, cell, { f })); }
        t.name = to; return { full: true };
      }
      case 'tab-delete': { if (b.sheets.length < 2) throw new Error('A sheet keeps at least one tab.'); b.sheets.splice(b.sheets.indexOf(sh()), 1); return { full: true }; }
    }
    return null;
  });
  return { ok: true, version: r.book.version };
}

/* ---------- Calendar, Pylon's second app ---------- */
// Your entries live in calendar.js; the Agents calendar is the agents' timer hooks (hooks.js), with
// when each came.
// (One beside a conversation, of the workspace it was last opened for: ws, when that isn't the one shown.)
const calUrl = (c, id, ws) => `browser://calendar/?id=${encodeURIComponent(c.id)}&for=${encodeURIComponent(id)}${wsq(ws)}`;
const calTab = (id) => (calConn() ? tabs.all().find((y) => !y.wc.isDestroyed() && kindOf(y) === 'calendar' && param(y, 'for') === id) : null);
const calDay = (item, ws) => { const e = !KN.DAY.test(item) && bundle(ws || wsNow()).calendar.get(item); return { day: e ? e.start : KN.DAY.test(item) ? item : '', item: e ? e.id : '' }; };
const calGo = new Map(); // tab → the entry or the day to show, for a page still opening
function openCalendar(item, o) {
  const c = calConn(), task = besideOf(o.task);
  if (!c) throw new Error('Calendar isn’t added.');
  if (!task && o.ws && o.ws !== wsNow()) switchWs(o.ws);
  let t = task ? calTab(task) : openConn(c.id);
  const other = !!t && !!task && !sameWs(t, o.ws);
  if (!t) t = tabs.open(calUrl(c, task, o.ws), { activate: false });
  if (other || t.wc.isLoading() || !t.wc.getURL()) calGo.set(t.id, item);
  if (other) t.go(calUrl(c, task, o.ws)); else if (!calGo.has(t.id)) t.wc.send('page:calendar', { go: calDay(item, o.ws) });
  if (task) { t.taskOf = task; pushState(); setTimeout(() => beside(t, task, false, o.asked), 300); }
  return t;
}
const calConn = () => conns.list().find((c) => c.kind === 'app' && c.app === 'calendar') || null;
// Each time a timer hook comes (or came) between two moments.
function agentItems(from, to, B) {
  const out = [];
  for (const t of (B || bundle(wsNow())).hooks.list()) {
    if (t.when.kind !== 'time') continue;
    const agent = conns.task(hookAgent(t));
    if (!agent || agent.archived) continue;
    const begin = Math.max(from.getTime(), (t.created || 0) - 60000);
    const runs = (t.history || []).filter((h) => !/^run by /.test(h.why || ''));
    let at = HK.nextAt(t.when, begin - 1);
    for (let n = 0; at && at < to.getTime() && n < 400; n++) {
      const ran = runs.find((h) => Math.abs(h.at - at) < 15 * 60000);
      out.push({ kind: 'agent', id: t.id, key: `${t.id}@${at}`, title: t.name || cap1(String(t.do.text || '').split(/[.;:\n]/)[0].slice(0, 60)), cal: 'agents', start: CAL.stamp(new Date(at)), end: CAL.stamp(new Date(at + 30 * 60000)),
        on: t.on, agent: agent.id, agentName: agent.name, every: HK.whenWords(t.when), says: t.do.text,
        done: ran ? { ok: ran.ok, result: ran.result || '' } : null, past: at < Date.now() });
      if (t.when.once) break;
      at = HK.nextAt(t.when, at);
    }
  }
  return out;
}
function calState(a, B) {
  const W = B || bundle(wsNow()), calendar = W.calendar;
  const from = CAL.parseLocal(a.from) || new Date(), to = CAL.parseLocal(a.to) || new Date(from.getTime() + 7 * 86400000);
  const mine = calendar.occurrences(from, to).map((o) => Object.assign({ kind: 'mine', key: `${o.entry.id}@${o.start.getTime()}`, start: CAL.stamp(o.start), end: o.entry.allDay ? CAL.dayKey(o.end) : CAL.stamp(o.end), at: o.start.getTime() },
    { id: o.entry.id, title: o.entry.title, cal: o.entry.cal, allDay: o.entry.allDay, repeat: o.entry.repeat, remind: o.entry.remind, notes: o.entry.notes, first: o.entry.start, firstEnd: o.entry.end }));
  return { cals: calendar.cals, items: mine.concat(agentItems(from, to, W)), conn: calConn() };
}
// A new entry from an agent (pyl calendar), into one of your calendars. The Agents calendar is the agents' own: ask one.
function calAdd(a, B) {
  const c = B.calendar.cal(a.cal);
  if (c && c.agents) throw new Error('The Agents calendar shows agents’ timers: ask an agent to add one.');
  return { entry: B.calendar.add(a).id };
}
// Your entries, when they're due (and their reminder before): a Mac notification, once each.
const calTold = new Set();
function calTick() {
  for (const B of WS.values()) calTickIn(B.calendar);
}
function calTickIn(calendar) {
  const now = Date.now();
  for (const o of calendar.occurrences(new Date(now - 120000), new Date(now + 8 * 86400000))) {
    const e = o.entry;
    const due = e.allDay ? o.start.getTime() + 8 * 3600000 : o.start.getTime() - (e.remind || 0) * 60000;
    const key = `${e.id}@${o.start.getTime()}`;
    if (due > now || now - due > 120000 || calTold.has(key)) continue;
    calTold.add(key);
    tellAway(e.title, e.allDay ? 'Today' : `${o.start.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${e.remind ? ` · in ${e.remind} min` : ''} · ${(calendar.cal(e.cal) || {}).name || ''}`, () => { const c = calConn(); if (c) openConn(c.id); });
  }
}
const dashboardsConn = () => conns.list().find((c) => c.kind === 'app' && c.app === 'dashboards') || null;
const dashUrl = (item, ws) => `browser://dashboard/?d=${encodeURIComponent(item)}${wsq(ws)}`;
const dashTab = (item, ws) => thingTab('dashboard', item, ws);
const openDashboard = (item, o) => openOne('dashboard', item, o);
/* ---------- Video ---------- */
// The store is src/videos.js, what draws, hears and exports src/video-main.js, pyl video src/video-cmd.js.
const videosConn = () => conns.list().find((c) => c.kind === 'app' && c.app === 'videos') || null;
const videoUrl = (item, ws) => `browser://video/?d=${encodeURIComponent(item)}${wsq(ws)}`;
const videoTab = (item, ws) => thingTab('video', item, ws);
let videoSaved = ''; // the file last exported from a video's page
const videoSavedNow = () => videoSaved;
const setVideoSaved = (v) => { videoSaved = v; };
const videoGo = new Map(); // tab → the moment to go to, for a page still opening
const openVideo = (item, o) => openOne('video', item, o, (t) => { if (!o || o.go === undefined) return; if (t.wc.isLoading()) videoGo.set(t.id, o.go); else sendPages('videos', { ws: o.ws || wsNow(), item, what: 'go', at: o.go }); });
let videoWork = null;
const videoWorkNow = () => videoWork;
const videoMain = () => videoWork || (videoWork = VM.setUp({ key: FILE_KEY, partition: PARTITION, bundle, has: (ws) => !!workspaces.get(ws), shots: path.join(app.getPath('userData'), 'screenshots'),
  send: (ev) => sendPages('videos', ev), env: async () => cleanEnv(await loginEnv()) }));

let dashRunner = null;
const dashBusy = new Map(); // workspace|dashboard|tile → its run
function dashRefresh(B, item, t, run) {
  const k = `${B.id}|${item}|${t.id}`;
  if (dashBusy.has(k)) return dashBusy.get(k);
  if (!dashRunner) dashRunner = makeRunner({ tileRun: (...a) => pylon.tileRun(...a), sheetsFor: (ws) => bundle(ws).sheets, base: () => os.homedir(), box: (ws, ctx, tile) => scriptBox([ws], ctx, [tile.task]) });
  if (wsShown(B.id)) sendPages('dashboards', { item, what: 'busy', tile: t.id });
  const p = dashRunner.refresh(B.dashboards, item, t, run || { who: 'Dashboards', ctx: {}, quiet: true }, B.id).finally(() => dashBusy.delete(k));
  dashBusy.set(k, p);
  return p;
}
// Every 20 s: the kept tiles of open dashboards whose time has come (or whose time range changed).
function dashTick() {
  if (!dashboards || !tabs) return;
  const B = bundle(wsNow());
  const open = new Set(tabs.all().filter((x) => !x.wc.isDestroyed() && kindOf(x) === 'dashboard').map((x) => param(x, 'd')));
  for (const item of open) {
    let m;
    try { if (!B.dashboards.exists(item)) continue; m = B.dashboards.meta(item); } catch (e) { continue; }
    for (const t of m.tiles) {
      if (t.state !== 'kept' || t.paused || !t.src || !B.dashboards.trusted(item, t)) continue;
      const d = B.dashboards.data(item, t.id);
      const range = t.range && t.range !== 'follow' ? t.range : m.range;
      // One that failed is tried again within 5 minutes; a sheet's, as soon as the sheet has changed.
      const wait = Math.min(t.every || 900, d && d.error ? 300 : Infinity) * 1000;
      const changed = t.src.kind === 'sheet' ? !!(d && d.file) && mtimeOf(d.file) > d.at : !!d && d.range !== range;
      if (d && d.at && Date.now() - d.at < wait && !changed) continue;
      dashRefresh(B, item, t).catch(() => {});
    }
  }
}
// Asking for a tile: a message to the agent that made the dashboard, shown on the tile while it's made.
// Nobody made it: { pick }, and the page asks who gets it in Comment's own box.
function dashAsk(t, item, text) {
  text = String(text || '').trim().slice(0, 4000);
  if (!text) throw new Error('Say what you want to see.');
  const P = dashPage(bundle(pageWs(t) || wsNow()), item, t), to = askTo(P), S = P.B.dashboards;
  if (!to) return { pick: true };
  const tid = S.addMaking(item, text, to.id, me()), name = shq(P.title);
  P.do = `It’s a new tile. Find where that data is: the user’s connections (pyl list) or their sheets (pyl sheet list). Write a small script that reads it and prints the tile’s JSON, then add it with\n` +
    `  pyl dashboards tile ${name} "<a short title>" --id ${tid} --as number|line|bar|table --script <file> --conn <conn> [--every …] [--about "<what it reads>"]\n` +
    `(or --sheet <sheet> --range <cells> for a sheet). pyl dashboards help explains a tile’s script and the JSON it prints. That command runs the tile and prints its data or what went wrong: ` +
    `fix it until it shows the right thing. Use real data only, never made-up numbers. The user sees it on the dashboard as New and keeps it (or not).`;
  try { askSend(P, to, { text, label: 'New tile', tile: tid, anchor: { kind: 'el', path: `[data-tile="${tid}"]` } }); } catch (e) { S.discard(item, tid, me()); throw e; }
  return { tile: tid, task: to.id };
}
const tileAsk = (B, item, id) => B.comments.open().find((b) => b.tile === id && b.key === 'dash:' + item) || null;
// The work for a tile is over, and it's still being made: the agent made it under an id of its own
// (why is empty: that one is it), or didn't, and the tile says why.
function tileEnd(B, item, id, why) {
  if (!B.dashboards.exists(item)) return;
  B.dashboards.edit(item, (m) => {
    const i = m.tiles.findIndex((x) => x.id === id), t = m.tiles[i];
    if (!t || t.state !== 'making') return false;
    if (why) { t.state = 'failed'; t.note = why; } else m.tiles.splice(i, 1);
  }, '', 'task');
}
const tileWhy = (t) => (!t ? 'Its agent is gone.' : t.status === 'stopped' ? 'Stopped.' : String(t.answer || t.error || '').trim().slice(0, 600) || 'The agent stopped without making it.');
// Stop on a tile being made. Its message comes out of the agent's line. Worked on already: the turn
// stops when it's for this alone, else the agent is told, as the rest of its turn goes on.
function tileStop(B, item, id) {
  const b = tileAsk(B, item, id), t = b && conns.task(b.to), has = (s) => s.comments && s.comments.id === b.id;
  if (!t) return false;
  const i = t.steps.findIndex(has), was = t.steps[i - 1];
  if (i >= 0 && !(was && (was.kind === 'you' || (was.at || 0) >= (t.turnAt || 0))) && !t.steps.slice(i + 1).some((s) => s.kind === 'you')) return stopTask(t.id);
  B.comments.edit(b.id, (x) => { x.state = 'failed'; });
  tileEnd(B, item, id, 'Stopped.');
  if ((t.queue || []).some(has)) conns.updateTask(t.id, { queue: t.queue.filter((m) => !has(m)) });
  else if (i >= 0) replyTask(t, `Leave out the new tile on ${B.dashboards.meta(item).title}: “${b.items[0].text.slice(0, 200)}”.`, []);
  return true;
}
function dashView(item) {
  if (!dashboards || !dashboards.exists(item)) return null;
  const m = dashboards.meta(item);
  const tiles = m.tiles.map((t) => {
    const d = dashboards.data(item, t.id) || {};
    const x = Object.assign({}, t, { data: d.data || null, error: d.error || '', denied: d.denied || '', at: d.at || 0, okAt: d.okAt || 0, busy: dashBusy.has(`${wsNow()}|${item}|${t.id}`), changed: !!t.prev });
    delete x.prev;
    const tid = t.state === 'making' ? t.task : t.change && t.change.state === 'working' ? t.change.task : '';
    // (Of an agent's conversation, only what it said for this one.)
    const ask = t.state === 'making' && tileAsk(bundle(wsNow()), item, t.id);
    if (tid) { const k = conns.task(tid), i = k && ask ? k.steps.findIndex((s) => s.comments && s.comments.id === ask.id) : 0; x.work = { task: tid, name: k ? taskName(k) : '', status: k ? k.status : 'gone', steps: k && i >= 0 ? k.steps.slice(i).filter((s) => s.kind === 'text' && s.text).slice(-3).map((s) => String(s.text).replace(/[*`#>_]/g, '').split('\n').find((l) => l.trim()) || '').map((l) => l.trim().slice(0, 140)).filter(Boolean) : [] }; }
    if (t.src && t.src.kind === 'script') {
      x.conns = (t.src.conns || []).map((id) => { const c = conns.get(id); return Object.assign({ id, name: c ? c.name : id }, c ? look(c) : {}); });
    }
    return x;
  });
  return { item, title: m.title, range: m.range, ranges: DB.RANGES, by: m.by || '', at: m.at || 0, tiles, me: me(), conn: (dashboardsConn() || {}).id || '' };
}
const BOARD_CSP = "default-src 'none'; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";
function boardResponse(store, item, id) {
  let html;
  // An artboard an agent is writing right now (see onLive): what of it has come so far.
  if (id === '__draft') { const d = designDrafts.get(item) && store === bundle(wsOfTask(conns.task(designDrafts.get(item).task)) || wsNow()).designs ? designDrafts.get(item) : null; return new Response(d ? store.inline(item, d.html) : '', { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': BOARD_CSP, 'cache-control': 'no-store' } }); }
  try { html = store.shown(item, id); } catch (e) { return new Response('Not found', { status: 404 }); }
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': BOARD_CSP, 'cache-control': 'no-store' } });
}
// A picture of an artboard (or each one), at its own width and as tall as its content.
async function shotDesign(item, id, store) {
  const S = store || designs;
  const m = S.meta(item);
  const list = id ? [S.boardOf(item, id)].filter(Boolean) : m.boards;
  if (!list.length) throw new Error(id ? `No artboard “${id}”. pyl designs read “${m.title}” lists them.` : 'It has no artboards yet.');
  const { BrowserWindow } = require('electron');
  const out = [];
  for (const b of list) {
    // The page's own scripts don't run (its CSP says so). It's shown in a window the size of a
    // screen (a phone's for a narrow artboard), so sections sized to the screen look as they would,
    // and pictured a screen at a time down the page: pictures a model can read, not one very tall
    // one. A fixed height (b.h) is one picture of that height.
    const vh = b.h || (b.w <= 500 ? 844 : 900);
    const w = new BrowserWindow({ show: false, width: b.w, height: vh, useContentSize: true, webPreferences: { sandbox: true, partition: 'pyl-design-render' } });
    try {
      await loadHtml(w, withCsp(S.shown(item, b.id)));
      await w.webContents.insertCSS('::-webkit-scrollbar { display: none; } html, body { scroll-behavior: auto !important; }');
      const full = b.h || Math.max(200, await w.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)').catch(() => vh));
      const parts = Math.min(12, Math.ceil(full / vh));
      for (let i = 0; i < parts; i++) {
        const y = Math.min(i * vh, Math.max(0, full - vh));
        await w.webContents.executeJavaScript(`window.scrollTo(0, ${y}); 1`).catch(() => 0);
        await new Promise((r) => setTimeout(r, i ? 120 : 250));
        const img = await w.webContents.capturePage({ x: 0, y: 0, width: b.w, height: Math.min(vh, full) });
        const f = shotFile(file('screenshots'), `design-${b.id}-${Date.now()}${parts > 1 ? '-' + (i + 1) : ''}.png`);
        fs.writeFileSync(f, img.getSize().width > b.w ? img.resize({ width: b.w, quality: 'best' }).toPNG() : img.toPNG());
        out.push({ board: b, file: f, part: i + 1, parts, y, h: Math.min(vh, full), full });
      }
    } finally { w.destroy(); }
  }
  return out;
}
// Your calendars as an .ics file (iCalendar), for Apple Calendar, Google Calendar or Outlook. The
// Agents calendar (what runs on a schedule) stays out: it isn't entries.
function calIcs(cal, only) {
  const pad = (n) => String(n).padStart(2, '0');
  const utc = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  const day = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const txt = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  // Lines of at most 75 octets, folded with a space (RFC 5545 3.1).
  const fold = (line) => {
    const out = []; let cur = '', n = 0;
    for (const ch of line) { const b = Buffer.byteLength(ch); if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; n = 0; } cur += ch; n += b; }
    out.push(cur);
    return out.join('\r\n ');
  };
  const RULE = { day: 'FREQ=DAILY', weekday: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', week: 'FREQ=WEEKLY', month: 'FREQ=MONTHLY', year: 'FREQ=YEARLY' };
  const cals = new Map(cal.cals.filter((c) => !c.agents && (!only || c.id === only)).map((c) => [c.id, c]));
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pylon//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${txt(only && cals.get(only) ? cals.get(only).name : 'Pylon')}`];
  const now = utc(new Date());
  for (const e of cal.entries) {
    const c = cals.get(e.cal);
    const start = CAL.parseLocal(e.start);
    if (!c || !start) continue;
    L.push('BEGIN:VEVENT', `UID:${e.id}@pylon`, `DTSTAMP:${now}`, `SUMMARY:${txt(e.title)}`, `CATEGORIES:${txt(c.name)}`);
    if (e.allDay) {
      const last = CAL.parseLocal(e.end) || start;
      const after = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
      L.push(`DTSTART;VALUE=DATE:${day(start)}`, `DTEND;VALUE=DATE:${day(after)}`);
    } else {
      const end = CAL.parseLocal(e.end) || new Date(start.getTime() + 3600000);
      L.push(`DTSTART:${utc(start)}`, `DTEND:${utc(end)}`);
    }
    if (RULE[e.repeat]) L.push(`RRULE:${RULE[e.repeat]}`);
    if (e.notes) L.push(`DESCRIPTION:${txt(e.notes)}`);
    if (e.remind) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${txt(e.title)}`, `TRIGGER:-PT${e.remind}M`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

module.exports = { take,
  agentAsk, filesConn, filesThink, filesLook, filesViewUrl, filesView, filesViewer, filesPath, sheetsConn, sheetPath, sheetUrl,
  sheetTab, openSheet, renameSheet, sheetOp, calUrl, calTab, calDay, calGo, openCalendar, calConn, calState, calAdd, calTick,
  dashboardsConn, dashUrl, dashTab, openDashboard, videosConn, videoUrl, videoTab, videoSavedNow, setVideoSaved, videoGo,
  openVideo, videoWorkNow, videoMain, dashRefresh, dashTick, dashAsk, tileAsk, tileEnd, tileWhy, tileStop, dashView, BOARD_CSP,
  boardResponse, shotDesign, calIcs };
