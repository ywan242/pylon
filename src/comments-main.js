'use strict';
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const { nativeImage, WebContentsView } = require('electron');
const COMMENTS = require('./comments');
const { PARTITION } = require('./tabs');
// Handed in (main.js, give):
//   agents-main: agentsLive
//   asks-main: prompt
//   attach-main: attachedDir
//   connections-main: openConn
//   ground: kindOf param wsNow wsOfTask taskName shq sendPages allTabs pushState isTask send
//   layout-main: setBounds beside
//   made-main: wsAgents designsConn openDesign openNote appConn
//   main: settings conns apps workspaces devices
//   messages-main: replyTask
//   oldchanges-main: sendAsks
//   run-main: taskFilePath taskRunners fileUrl
//   serve-main: showDesignPage
//   shelf-main: shelfUrl openFiles
//   tabs-main: agentBeside openTask
//   taskview-main: cleanFrame fileView fileKey
//   things-main: tileEnd tileWhy dashRefresh openDashboard openVideo openSheet
//   window-main: usedThere
//   workspaces-main: bundle pageWs assistant switchWs
let settings, conns, kindOf, param, bundle, pageWs, wsNow, apps, wsOfTask, assistant, wsAgents, taskName, shq, taskFilePath,
  replyTask, agentsLive, workspaces, sendPages, sendAsks, allTabs, agentBeside, usedThere, devices, setBounds, prompt,
  cleanFrame, pushState, switchWs, openTask, isTask, send, attachedDir, designsConn, tileEnd, taskRunners, tileWhy, dashRefresh,
  openDesign, openDashboard, openVideo, openNote, openSheet, fileView, fileUrl, shelfUrl, fileKey, beside, showDesignPage,
  openFiles, appConn, openConn;
function take(o) {
  ({ settings = settings, conns = conns, kindOf = kindOf, param = param, bundle = bundle, pageWs = pageWs, wsNow = wsNow,
    apps = apps, wsOfTask = wsOfTask, assistant = assistant, wsAgents = wsAgents, taskName = taskName, shq = shq,
    taskFilePath = taskFilePath, replyTask = replyTask, agentsLive = agentsLive, workspaces = workspaces, sendPages = sendPages,
    sendAsks = sendAsks, allTabs = allTabs, agentBeside = agentBeside, usedThere = usedThere, devices = devices,
    setBounds = setBounds, prompt = prompt, cleanFrame = cleanFrame, pushState = pushState, switchWs = switchWs,
    openTask = openTask, isTask = isTask, send = send, attachedDir = attachedDir, designsConn = designsConn, tileEnd = tileEnd,
    taskRunners = taskRunners, tileWhy = tileWhy, dashRefresh = dashRefresh, openDesign = openDesign,
    openDashboard = openDashboard, openVideo = openVideo, openNote = openNote, openSheet = openSheet, fileView = fileView,
    fileUrl = fileUrl, shelfUrl = shelfUrl, fileKey = fileKey, beside = beside, showDesignPage = showDesignPage,
    openFiles = openFiles, appConn = appConn, openConn = openConn } = o);
}

const me = () => settings.get('yourName') || 'You';

/* ---------- Comments (docs/COMMENTS.md) ---------- */
// On a design, a dashboard or an app's page the person points at parts and writes (ui/pages/comment.js);
// it goes as one message to the agent that made it, in its own conversation. The store: src/comments.js.
const alive = (id) => { let t = id ? conns.task(id) : null; if (t && t.under) t = conns.task(t.under); return t && !t.archived ? t : null; };
// The page a tab shows, as comments know it: its key, name, workspace and maker.
function designPage(B, item, t) {
  const m = B.designs.meta(item);
  return { key: 'design:' + item, kind: 'design', item, B, t, title: m.title, m, maker: alive(m.task), locked: !!B.designs.lockOf(item) };
}
function commentPage(t) {
  const k = t && !t.wc.isDestroyed() ? kindOf(t) : '';
  if (k === 'design') {
    const item = param(t, 'd'), B = bundle(pageWs(t) || wsNow());
    return B.designs.exists(item) ? designPage(B, item, t) : null;
  }
  if (k === 'dashboard') {
    const item = param(t, 'd'), B = bundle(pageWs(t) || wsNow());
    return B.dashboards.exists(item) ? dashPage(B, item, t) : null;
  }
  if (k === 'app' && apps) {
    const cmd = apps.hostIn(t.wc.getURL() || t.wanted || ''), B = bundle(wsNow()), St = B.apps;
    if (!cmd || !St.exists(cmd)) return null;
    return appPage(B, cmd, [], t);
  }
  return ownPage(t, k);
}
function dashPage(B, item, t) {
  const m = B.dashboards.meta(item);
  return { key: 'dash:' + item, kind: 'dash', item, B, t, title: m.title, m, maker: alive(m.task) || alive((m.tiles.find((x) => alive(x.task)) || {}).task) };
}
// files: of its data, what it's about: whoever works on those comes before whoever works on the app.
function appPage(B, cmd, files, t) {
  const St = B.apps, mine = (id) => { const x = alive(id); return !!x && wsOfTask(x) === B.id; };
  let title = cmd;
  try { title = St.get(cmd).name; } catch (e) { /* has problems */ }
  return { key: 'app:' + cmd, kind: 'app', item: cmd, B, t: t || {}, title, dir: St.folder(cmd), maker: alive(((files || []).length && St.workerOf(cmd, files, mine)) || St.workerOf(cmd, [], mine)) };
}
// Pylon's own apps' pages (a note, a sheet, the lists, Files, Calendar): a comment goes to the agent
// that last changed the thing, else the workspace's first agent (Assistant where it's there).
const OWN_PAGES = {
  notes: { what: 'list of notes', title: 'Notes', how: 'pyl notes help has the commands (list, read, new, edit, delete).' },
  sheets: { what: 'list of sheets', title: 'Sheets', how: 'pyl sheet help has the commands.' },
  designs: { what: 'list of designs', title: 'Designs', how: 'pyl designs help has the commands.' },
  videos: { what: 'list of videos', title: 'Videos', how: 'pyl video help has the commands.' },
  dashboards: { what: 'list of dashboards', title: 'Dashboards', how: 'pyl dashboards help has the commands.' },
  calendar: { what: 'calendar', title: 'Calendar', how: 'pyl calendar help has the commands (list, add, change, remove).' },
  look: { what: 'look', title: 'Pylon’s look', where: 'on the Design page', how: 'pyl look show gives the tokens; then pyl look try "<a short name for the change>" <token> <value> … (with --dark for the dark values too, if they should change), so that the user can preview it on the Design page and apply it there. Change as few tokens as needed, and keep text readable.' },
  files: { what: 'files', title: 'Files', how: 'pyl files help has the commands. The element names a folder or a file on the page.' },
};
const firstIn = (B) => { const a = assistant(); return (a && wsOfTask(a) === B.id ? a : null) || wsAgents(B.id)[0] || null; };
const agentNamed = (B, name) => (name && wsAgents(B.id).find((x) => taskName(x) === name)) || null;
function notePage(B, rel, t) {
  const title = path.basename(rel, '.md');
  return { key: 'note:' + rel, kind: 'note', item: rel, B, t, title, what: 'note', where: 'in the note',
    how: `pyl notes read ${shq(title)} gives it as Markdown; pyl notes edit ${shq(title)} (--section "<heading>" for one part) changes it. The element is a CSS path to the part on the page.`,
    maker: agentNamed(B, B.notes.info(rel).by) || agentNamed(B, B.notes.info(rel).lastAgent) || firstIn(B) }; // typing by you keeps it the agent's
}
function sheetPage(B, f, t) {
  const title = path.basename(f).replace(/\.[^.]+$/, ''), m = (B.sheets && B.sheets.meta && B.sheets.meta.books && B.sheets.meta.books[f]) || {};
  return { key: 'sheet:' + f, kind: 'sheet', item: f, B, t, title, what: 'sheet', where: 'in the sheet',
    how: `pyl sheet read ${shq(title)} shows it; pyl sheet help has the commands to change cells, formulas and sheets. The part is a cell (its address) or a range.`,
    maker: agentNamed(B, m.by) || agentNamed(B, m.lastAgent) || firstIn(B) };
}
function ownPage(t, k) {
  const B = bundle(pageWs(t) || wsNow()), first = () => firstIn(B);
  if (k === 'note') {
    const rel = param(t, 'f');
    if (!rel) return null;
    try { B.notes.full(rel); } catch (e) { return null; }
    return notePage(B, rel, t);
  }
  if (k === 'video') {
    const item = param(t, 'd');
    if (!item || !B.videos.exists(item)) return null;
    const m = B.videos.meta(item), title = m.title;
    return { key: 'video:' + item, kind: 'video', item, B, t, title, what: 'video', where: 'in the video', m,
      how: `Its folder is ${B.videos.full(item)}: edit video.json there, then pyl video check ${shq(title)}, and look at what changed with pyl video look ${shq(title)} <time>. A comment is on a moment (its time) and what plays then.`,
      maker: alive(m.task) || agentNamed(B, m.by) || first() };
  }
  const book = (k === 'file' && param(t, 'sheet')) || (k === 'sheets' && param(t, 'file'));
  if (book) return sheetPage(B, book, t);
  // A file in Files, or one a conversation made: its agent's, else the first agent's.
  if (k === 'file') {
    const rel = param(t, 'f'), id = rel ? '' : param(t, 'task'), name = rel || param(t, 'name');
    if (!name) return null;
    const p = rel ? B.files.abs(rel) : taskFilePath(id, name);
    if (!p) return null;
    return { key: 'file:' + (id ? id + '/' : '') + name, kind: 'file', item: (id ? id + '/' : '') + name, B, t, title: path.basename(name), what: 'file', where: 'in the file',
      how: rel ? `It is Files/${rel}: pyl files read ${shq(rel)} gives its text, pyl files path ${shq(rel)} where it is.` : `It is ${shq(p)}.`, maker: alive(id) || first() };
  }
  const o = OWN_PAGES[k];
  if (!o) return null;
  const of = param(t, 'of');
  return { key: k + ':' + of, kind: k, item: of, B, t, title: o.title + (of ? ` › ${of}` : ''), what: o.what, how: o.how, where: o.where || 'on the page', maker: first() };
}
// Who a comment goes to: who was picked for it, the maker, the conversation beside it, or the one
// picked for this page before. An agent changes only its own workspace's things, so only those.
function commentTo(P) {
  const here = (t) => (t && wsOfTask(t) === P.B.id ? t : null);
  const p = P.B.comments.to[P.key] || {}, picked = here(alive(p.id));
  return (p.once && picked) || here(P.maker) || picked || here(alive(P.t.taskOf)) || null;
}
// Something asked on a page (a new tile, pylon.agent.ask, the look) goes to the maker: one picked for
// the next comment is for that.
const askTo = (P) => (P.maker && wsOfTask(P.maker) === P.B.id ? P.maker : commentTo(P));
// It's a message of one comment, in the agent's own conversation: shown, followed and undone as one.
// o: { text, label, anchor, board, boardTitle, thumb, pic, on, more (for the agent), about, files, tile }
function askSend(P, to, o) {
  const C = P.B.comments, b = C.ask(P.key, Object.assign({}, o, { to: to.id, title: P.title, after: Math.max(0, ...P.B.appAsks.ofApp(P.kind === 'app' ? P.item : P.key).map((x) => x.n || 0)) })), x = b.items[0];
  const shown = { id: b.id, on: o.on || P.title, items: [{ n: x.n, text: x.text, label: commentWhere(P, x), spot: '', thumb: x.thumb }] };
  const full = commentFull(P, b.items, [o.pic || ''], to) + (o.more ? `\n\n[${o.more}]` : '');
  try { replyTask(conns.task(to.id), `On ${shown.on}:\n${x.n}. ${x.text}`, [], { comments: shown, full }); } catch (e) { C.drop(b); throw e; }
  syncComments();
  return b;
}
// With a maker, another agent is for the next message only.
const commentPick = (P, id) => P.B.comments.pick(P.key, id, !!P.maker && wsOfTask(P.maker) === P.B.id);
function commentView(P) {
  const C = P.B.comments, to = commentTo(P), drafts = C.draftsOf(P.key);
  const list = agentsLive().filter((t) => wsOfTask(t) === P.B.id).map((t) => ({ id: t.id, name: taskName(t), about: t.about || '' }));
  if (to && !list.some((x) => x.id === to.id)) list.unshift({ id: to.id, name: taskName(to), about: '' });
  return {
    drafts: drafts.map(({ id, n, board, boardTitle, anchor, label, text }) => ({ id, n, board, boardTitle, anchor, label, text })),
    pins: C.pins(P.key).filter((b) => !b.undone).flatMap((b) => b.items.filter((x) => !x.seen).map((x) => ({ id: `${b.id}:${x.n}`, n: x.n, state: b.state, board: x.board, anchor: x.anchor, text: x.text }))),
    to: to ? { id: to.id, name: taskName(to) } : null, agents: list.length ? [{ name: workspaces.of(P.B.id).name, list }] : [],
    next: Math.max(C.last[P.key] || 0, ...drafts.map((x) => x.n)) + 1, locked: !!P.locked,
  };
}
const commentOf = (id) => { const [b, n] = String(id || '').split(':'); for (const w of workspaces.list()) { const B = bundle(w.id), x = B.comments.get(b); if (x) return { B, b: x, n: Number(n) || 0 }; } return null; };
// To the pages it's on: read it again, or (point) the part a comment in the conversation is about.
function sendComments(B, key, m) {
  if (!tabs) return;
  const msg = Object.assign({ key, ws: B.id }, m || {});
  sendPages('comments', msg);
  if (key.startsWith('app:') && !(m && 'point' in m)) sendAsks(B.id, key.slice(4));
  if (key.startsWith('app:')) for (const t of allTabs()) { const P = kindOf(t) === 'app' && !t.wc.isDestroyed() && commentPage(t); if (P && P.key === key && P.B === B) { t.wc.send('app:comments', msg); const over = commentOver.get(t.id); if (over && !over.wc.isDestroyed()) over.wc.send('page:comments', msg); } }
}
// The part pointed at, as the agent and the conversation see it: the part with some of what's around it.
async function commentPic(P, a) {
  const wc = P.t.wc, z = wc.getZoomFactor() || 1, n = (v) => Number(v) || 0, r = a.rect || {}, vw = n(a.vw) || 4000, vh = n(a.vh) || 4000;
  const w = Math.min(vw, Math.max(n(r.w) + 32, 264)), h = Math.min(vh, Math.max(n(r.h) + 32, 151));
  const x = Math.max(0, Math.min(vw - w, n(r.x) + n(r.w) / 2 - w / 2)), y = Math.max(0, Math.min(vh - h, n(r.y) + n(r.h) / 2 - h / 2));
  let img = await wc.capturePage({ x: Math.round(x * z), y: Math.round(y * z), width: Math.round(w * z), height: Math.round(h * z) });
  if (img.isEmpty()) return null;
  if (img.getSize().width > 1600) img = img.resize({ width: 1600, quality: 'best' });
  const id = crypto.randomBytes(8).toString('hex'), dir = P.B.comments.picDir;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, id + '.png'), img.toPNG());
  return { id };
}
function commentThumb(f) {
  const img = nativeImage.createFromPath(f), { width, height } = img.getSize();
  if (!width) return '';
  // As the card shows it (112 × 64): the width of it, or the left of a tall or wide one.
  const cut = width / height > 1.75 ? { x: 0, y: 0, width: Math.round(height * 1.75), height } : { x: 0, y: 0, width, height: Math.min(height, Math.round(width / 1.75)) };
  return 'data:image/jpeg;base64,' + img.crop(cut).resize({ width: Math.min(336, cut.width), quality: 'best' }).toJPEG(80).toString('base64');
}
function commentWhere(P, x) {
  if (P.kind === 'video' && x.boardTitle) return x.anchor.kind === 'board' ? `At ${x.boardTitle}` : `${x.label || 'A part'}, at ${x.boardTitle}`;
  const on = P.kind === 'design' ? `on the artboard “${x.boardTitle || x.board}”` : P.kind === 'dash' ? 'on the dashboard' : P.where || 'on its page';
  return x.anchor.kind === 'board' ? on.replace(/^on /, 'The whole of ').replace('The whole of its page', 'Its whole page') : `${x.label || 'A part'}, ${on}`;
}
// The message as the agent gets it.
function commentFull(P, items, pics, to, by) {
  const what = P.what || (P.kind === 'design' ? 'design' : P.kind === 'dash' ? 'dashboard' : 'app');
  const its = P.maker && P.maker.id === to.id && !P.how ? `the ${what} you made, “${P.title}”` : `the ${what} “${P.title}”`;
  const lines = items.map((x, i) => {
    const s = COMMENTS.spotOf(x.anchor), tile = P.kind === 'dash' && (x.anchor.path.match(/data-tile="([^"]+)"/) || [])[1];
    return `${x.n}. ${x.text}\n   ${[commentWhere(P, x), tile ? `Tile: ${tile}` : s ? `${x.anchor.kind === 'area' ? 'Area' : 'Element'}: ${s}` : '', pics[i] ? `Picture of it: ${pics[i]}` : ''].filter(Boolean).join('\n   ')}`;
  }).join('\n');
  const how = P.do ? P.do // (asked with the page's own button: what that one is for)
    : P.kind === 'design'
    ? `pyl designs read ${shq(P.title)} "<artboard>" gives an artboard's HTML (the element is a CSS selector in it), pyl designs shot ${shq(P.title)} "<artboard>" shows it, and pyl designs write puts it back. To change what a picture shows: pyl designs picture ${shq(P.title)} --edit pictures/<name> "<the change>". Look at each changed artboard with a shot.`
    : P.kind === 'dash' ? `pyl dashboards read ${shq(P.title)} <tile> shows a tile: what it reads, its script and its last data. Change it with pyl dashboards tile ${shq(P.title)} "<its title>" --id <tile> … (pyl dashboards help). Real data only. The user keeps the changed tile, or not, on the dashboard.`
      : P.how ? P.how
      : `The app is ${P.item}, in ${P.dir}; pyl ${P.item} help has its commands. The element is a CSS selector on its page. Then pyl apps check ${P.item}, and look at it with pyl apps shot ${P.item}.`;
  return `[${by || 'The user'} commented on ${its}:]\n${lines}\n\n[Do ${items.length === 1 ? 'it' : 'all of them'}, touching only what ${items.length === 1 ? 'it asks' : 'they ask'}. ${how} End with a short answer saying what changed. If something has to be decided first, ask with pyl ask.]`;
}
// On an app's page beside an agent: the pins (comment.js, in the world its preload
// has). Its button is in the bar over the page (the panel's); writing is in a view
// of Pylon's own, laid over the app's while it's on: the app could press keys in its own page, but
// never in this one.
let commentCode = '';
const commentOver = new Map(); // app's tab → { t, view, wc }
function commentOn(wc) {
  if (!wc || wc.isDestroyed()) return false;
  if (!agentBeside(wc).on && !tabs.all().some((x) => x.wc === wc && kindOf(x) === 'app')) return false;
  if (!commentCode) commentCode = `(() => {${fs.readFileSync(path.join(__dirname, '..', 'ui', 'pages', 'comment.js'), 'utf8')}\n})()`;
  wc.executeJavaScriptInIsolatedWorld(999, [{ code: commentCode }]).catch(() => {});
  const t = tabs.all().find((x) => x.wc === wc);
  if (t && !commentOver.has(t.id)) commentBar(wc, {});
  return true;
}
// ask: what was asked on the page (agentAsk), when it's only to choose who gets it: { text, send(words), stop() }.
function commentWrite(t, id, ask) {
  const P = commentPage(t);
  if (!P || P.kind !== 'app') return false;
  const on = commentOver.get(t.id);
  if (on) { on.wc.focus(); return true; }
  const view = new WebContentsView({ webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, preload: path.join(__dirname, 'page-preload.js') } });
  const O = { t, view, wc: view.webContents, P, ask };
  if (usedThere()) devices.home.owns(O.wc, usedThere());
  view.setBackgroundColor('#00000000');
  O.fit = () => { const b = t.view.getBounds(); setBounds(view, { x: 0, y: 0, width: b.width, height: b.height }); };
  O.gone = () => commentWriteEnd(t);
  O.wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  O.wc.on('will-navigate', (e) => e.preventDefault());
  O.wc.on('render-process-gone', O.gone);
  O.wc.on('did-finish-load', () => { if (!t.wc.isDestroyed()) { O.wc.setZoomFactor(t.wc.getZoomFactor() || 1); O.wc.focus(); } }); // (a part's place is the same in both)
  // The app's page is covered: the keyboard comes to it only when it loads again, or its tab is picked.
  O.keys = () => { if (!O.wc.isDestroyed()) O.wc.focus(); };
  t.wc.on('focus', O.keys);
  t.view.on('bounds-changed', O.fit);
  t.wc.once('destroyed', O.gone);
  // It's for this app only: when its page goes to another one, what's written is saved with this one
  // and the view goes.
  O.went = () => { if (commentStill(O)) return; if (!O.wc.isDestroyed()) O.wc.send('page:comments', { toggle: true }); setTimeout(() => { if (commentOver.get(t.id) === O) commentWriteEnd(t); }, 1000); };
  t.wc.on('did-navigate', O.went);
  commentOver.set(t.id, O);
  t.view.addChildView(view);
  O.fit();
  O.wc.loadURL(`browser://comment/?t=${encodeURIComponent(t.id)}${id ? `&id=${encodeURIComponent(id)}` : ''}${ask ? '&ask=1' : ''}`).catch(() => {});
  O.wc.focus();
  t.wc.send('app:comments', {}); // its own pins go meanwhile
  return true;
}
const commentStill = (O) => { const P = commentPage(O.t); return !!P && P.key === O.P.key && P.B === O.P.B; };
function commentWriteEnd(t) {
  const O = commentOver.get(t.id);
  if (!O) return;
  commentOver.delete(t.id);
  if (O.ask) O.ask.stop();
  const gone = t.wc.isDestroyed(), had = !O.wc.isDestroyed() && O.wc.isFocused();
  try { t.view.off('bounds-changed', O.fit); t.wc.off('destroyed', O.gone); t.wc.off('focus', O.keys); t.wc.off('did-navigate', O.went); t.view.removeChildView(O.view); } catch (e) { /* the tab went with it */ }
  if (!O.wc.isDestroyed()) O.wc.close();
  if (gone) return;
  if (had) t.wc.focus();
  commentBar(t.wc, {});
  t.wc.send('app:comments', {});
}
function commentToggle(t) {
  const O = commentOver.get(t.id);
  if (O) O.wc.send('page:comments', { toggle: true }); else commentWrite(t);
}
// What the view over an app's page asks for, and nothing else of Pylon's.
async function commentOverCommand(O, cmd, a) {
  const { t } = O;
  if (t.wc.isDestroyed()) throw new Error('That page isn’t there any more.');
  if (cmd !== 'comment-close' && !commentStill(O)) {
    if (cmd === 'comments' && a && a.op === 'draft') return commentCommand(t, a, O.P);
    if (cmd === 'comments' && a && a.op !== 'get' && a.op !== 'seen') throw new Error('The page went to another app. What you wrote is kept with the first one.');
    return null;
  }
  if (cmd === 'comments' && a && (a.op === 'asked' || a.op === 'ask')) {
    if (!O.ask) return null;
    if (a.op === 'asked') return { text: O.ask.text };
    const words = String(a.text || '').trim().slice(0, 4000);
    if (!words) throw new Error('Say what you’d like done.');
    await O.ask.send(words);
    O.ask = null;
    return true;
  }
  if (cmd === 'comments') { const r = await commentCommand(t, a || {}); if (r && r.said) prompt({ type: 'ack', tone: 'done', from: '', state: '', title: r.said, detail: '', buttons: [{ id: 'ok', label: 'OK', primary: true }], fade: true }, () => {}); return r; }
  if (cmd === 'comment-bar') return commentBar(t.wc, a);
  if (cmd === 'comment-close') { setImmediate(() => commentWriteEnd(t)); return true; }
  if (cmd !== 'comment-ask') throw new Error('Not allowed');
  a = a && typeof a === 'object' ? a : {};
  const n = (v) => { v = Number(v); return Number.isFinite(v) ? v : 0; }, box = (r) => (r ? { x: n(r.x), y: n(r.y), w: n(r.w), h: n(r.h) } : null);
  const z = t.wc.getZoomFactor() || 1;
  if (Math.abs(O.wc.getZoomFactor() - z) > 0.001) O.wc.setZoomFactor(z); // zoomed while it's open
  const r = await t.wc.executeJavaScriptInIsolatedWorld(999, [{ code: `pylonPart.ask(${JSON.stringify(a)})` }]).catch(() => null); // null: it's loading
  if (a.wheel) return !!r;
  if (!a.hit) return r ? { sx: n(r.sx), sy: n(r.sy), rects: (Array.isArray(r.rects) ? r.rects : []).map(box) } : null;
  return r && r.anchor ? { anchor: Object.assign({ kind: 'el', path: String(r.anchor.path), sx: n(r.anchor.sx), sy: n(r.anchor.sy) }, box(r.rect)), rect: box(r.rect), label: String(r.label).slice(0, 120) } : null;
}
// What an app's own page may do: show pins, say one was seen, open its conversation or the view to write in.
async function commentPins(wc, a) {
  const t = tabs.all().find((x) => x.wc === wc), op = String(a.op || '');
  if (!t) return null;
  if (op === 'write') return commentWrite(t, String(a.id || ''));
  if (op === 'open' || op === 'seen') return commentCommand(t, { op, id: String(a.id || '') });
  if (op !== 'get') throw new Error('Not allowed');
  const P = commentPage(t);
  if (!P) return null;
  const v = commentView(P), over = commentOver.has(t.id);
  return { drafts: over ? [] : v.drafts.map(({ id, n, anchor }) => ({ id, n, anchor })), pins: over ? [] : v.pins.map(({ id, n, state, anchor }) => ({ id, n, state, anchor })), to: null, agents: [], next: 1 };
}
function commentBar(wc, b) {
  const t = tabs.all().find((x) => x.wc === wc), P = t && commentPage(t);
  if (!P || P.kind !== 'app') return false;
  b = b && typeof b === 'object' ? b : {};
  // No key for it: C may be one of the app's own.
  t.commentBar = { label: String(b.label || 'Comment').slice(0, 40), on: !!b.on, key: b.on ? 'Esc' : '' };
  t.frame = cleanFrame({ title: P.title, meta: 'App', actions: [Object.assign({ id: 'comment', icon: 'comment' }, t.commentBar)] });
  const owner = pane && tabs.get(pane.owner);
  if (owner && !owner.wc.isDestroyed()) owner.wc.send('page:pyl', null);
  if (!t.taskOf) pushState(); // its own tab: Pylon's bar over it says Comment is on
  return true;
}
// A page beside an agent's conversation, with both in front.
function showBeside(t, task, key) {
  const w = wsOfTask(task);
  if (w !== wsNow()) switchWs(w);
  if (key && (task.closedPanes || {})[key]) { task.closedPanes = Object.assign({}, task.closedPanes); delete task.closedPanes[key]; conns.saveTasks(); }
  t.taskOf = task.id;
  const tab = openTask(task.id);
  pushState();
  const go = () => { if (tab && tab.wc && !tab.wc.isDestroyed() && tabs.get(t.id)) tab.wc.send('page:pane', { tab: t.id, open: true }); };
  for (const ms of [300, 1200]) setTimeout(go, ms);
}
const paneKey = (P) => (P.kind === 'design' ? 'design:' : P.kind === 'dash' ? 'dashboard:' : P.kind === 'app' ? 'app:' : P.kind + ':') + P.item;
const talkingTo = (task) => { const a = tabs && tabs.active; return !!a && isTask(a) && param(a, 'id') === task.id; };
const beingBeside = (t) => !!inPane && inPane.id === t.id;
// on: the page it's for, when that's not the one the tab shows now (a draft saved as its app goes).
async function commentCommand(t, a, on) {
  const op = String((a && a.op) || ''), P = on || commentPage(t);
  if (!P && op === 'get') return null; // a tab whose design has been deleted
  if (!P) throw new Error('That page isn’t there any more.');
  const C = P.B.comments;
  if (op === 'get') return commentView(P);
  if (op === 'open') {
    const f = commentOf(a.id), task = f && f.b.key === P.key && alive(f.b.to);
    if (!task) throw new Error('That conversation isn’t there any more.');
    if (f.b.state === 'done' || f.b.state === 'failed') C.edit(f.b.id, (b) => { for (const x of b.items) if (x.n === f.n) x.seen = true; b.seen = b.items.every((x) => x.seen); });
    const there = talkingTo(task);
    if (!there) showBeside(t, task, paneKey(P));
    for (const ms of there ? [0] : [900, 1800]) setTimeout(() => sendPages('commentfocus', { task: task.id, id: a.id }), ms);
    return true;
  }
  if (op === 'seen') { const f = commentOf(a.id); if (f && f.b.key === P.key && !COMMENTS.OPEN.has(f.b.state)) C.edit(f.b.id, (b) => { for (const x of b.items) if (x.n === f.n) x.seen = true; b.seen = b.items.every((x) => x.seen); }); return true; }
  if (P.locked) throw new Error('You can look at this design, but not change it.');
  if (op === 'pic') return commentPic(P, a);
  if (op === 'draft') {
    const id = /^[0-9a-f]{16}$/.test(String(a.pic || '')) ? a.pic : '';
    let thumb = '';
    if (!a.id && id) { try { thumb = commentThumb(path.join(C.picDir, id + '.png')); } catch (e) { /* without one */ } }
    const board = P.kind === 'design' ? P.B.designs.boardOf(P.item, String(a.board || '')) : null;
    if (P.kind === 'design' && !a.id && !board) throw new Error('That artboard isn’t there any more.');
    const x = C.draft(P.key, { id: String(a.id || ''), text: a.text, board: board ? board.id : P.kind === 'video' ? a.board : '', boardTitle: board ? board.title : P.kind === 'video' ? a.boardTitle : '', anchor: a.anchor, label: a.label, pic: id, thumb });
    return x ? { id: x.id, n: x.n } : null;
  }
  if (op === 'to') {
    const x = alive(String(a.id || ''));
    if (!x || wsOfTask(x) !== P.B.id) throw new Error('That agent isn’t in this workspace.');
    commentPick(P, x.id);
    return true;
  }
  if (op === 'new-agent') { send('agent-window', { ws: P.B.id, page: t.id }); return true; }
  if (op === 'send') {
    const to = commentTo(P);
    if (!to) throw new Error('Choose an agent first.');
    if (a.to && a.to !== to.id) throw new Error(`It would go to ${taskName(to)} now. Send again if that’s right.`);
    const dir = attachedDir(to), open = talkingTo(to) || beingBeside(t);
    const b = C.send(P.key, { to: to.id, title: P.title });
    const pics = b.items.map((x) => {
      if (!x.pic) return '';
      const from = path.join(C.picDir, x.pic + '.png');
      let f = path.join(dir, `Comment ${x.n}.png`);
      for (let n = 2; fs.existsSync(f); n++) f = path.join(dir, `Comment ${x.n} (${n}).png`);
      try { fs.renameSync(from, f); return f; } catch (e) { return ''; }
    });
    const boards = [...new Set(b.items.map((x) => x.boardTitle).filter(Boolean))];
    const shown = { id: b.id, on: boards.length === 1 ? boards[0] : P.title, items: b.items.map((x) => ({ n: x.n, text: x.text, label: commentWhere(P, x), spot: COMMENTS.spotOf(x.anchor), thumb: x.thumb })) };
    const text = `On ${shown.on}:\n${b.items.map((x) => `${x.n}. ${x.text}`).join('\n')}`;
    try { replyTask(conns.task(to.id), text, [], { comments: shown, full: commentFull(P, b.items, pics, to) }); } catch (e) { C.unsend(b); throw e; }
    if (P.kind === 'design' && designsConn()) P.B.tell(designsConn().id, 'design.change', { design: P.item, by: me() });
    syncComments();
    // Designs, dashboards, apps and notes open beside the agent; Pylon's lists, Calendar and a sheet's
    // own tab have no place in its panel, so you stay on the page, and it says where it went.
    const stays = !['design', 'dash', 'app', 'note', 'video'].includes(P.kind);
    if (!open && !stays) showBeside(t, conns.task(to.id), paneKey(P));
    else if (talkingTo(to)) sendPages('commentfocus', { task: to.id, sent: true });
    // Beside another conversation: you stay there, and it says where they went.
    return { id: b.id, said: (open && !talkingTo(to)) || (!open && stays) ? `Sent to ${taskName(to)}` : '' };
  }
  throw new Error('Unknown command');
}
// A message's state follows its turn in the agent's conversation: waiting in its queue, worked on,
// needing you, then done or failed. What the turn changed is kept with it, for Undo.
const commentLost = new Map(); // message → when it was first in neither the queue nor the steps
function syncComments() {
  if (!workspaces || !tabs) return;
  for (const w of workspaces.list()) {
    let B;
    try { B = bundle(w.id); } catch (e) { continue; }
    for (const b of B.comments.open()) {
      if (!COMMENTS.OPEN.has(b.state)) continue; // ended while one before it did (a task's change comes back here)
      const t = conns.task(b.to);
      const gone = (why) => { B.comments.edit(b.id, (x) => { x.state = 'failed'; }); if (b.tile) tileEnd(B, b.key.slice(5), b.tile, why); };
      if (!t || t.archived) { gone('Its agent is archived.'); continue; }
      const has = (s) => s.comments && s.comments.id === b.id;
      if ((t.queue || []).some(has)) { if (b.state !== 'waiting') B.comments.edit(b.id, (x) => { x.state = 'waiting'; }); continue; }
      // In neither: between its queue and its turn, or gone (taken out of the queue).
      if (!t.steps.some(has)) {
        if (!commentLost.has(b.id)) { commentLost.set(b.id, Date.now()); setTimeout(syncComments, 60500); } // (also when nothing else goes on)
        if (Date.now() - commentLost.get(b.id) > 60000) gone('It wasn’t sent.');
        continue;
      }
      commentLost.delete(b.id);
      const end = t.status === 'running' && turnEnd(t, t.steps.find(has).at);
      if (end) { if (b.state === 'waiting') commentStart(B, b); commentEnd(B, b, Object.assign({}, t, { status: end })); } else if (t.status === 'running' || t.status === 'needs') {
        const st = t.status === 'needs' ? 'needs' : 'working';
        if (b.state === 'waiting') commentStart(B, b);
        if (b.state !== st) B.comments.edit(b.id, (x) => { x.state = st; });
      } else if (!t.interrupted && t.status !== 'waits') commentEnd(B, b, t); // (waits: its AI has trouble, and the turn goes on after)
    }
  }
}
// Its agent has answered, and only commands or helpers of its own still run in the background (a training, a
// watch: hours): 'done' or 'failed', though the task still says running. Not when one of them was begun since the
// message came (at): it may be for that, and the agent goes on with it after. (aiHit: its AI has trouble, and the turn goes on after.)
function turnEnd(t, at) {
  const r = taskRunners.get(t.id) || {}, l = r.left;
  return l && l.over && !r.aiHit && !l.list.some((x) => x.begun >= at) ? (l.failed ? 'failed' : 'done') : '';
}
// What's there before the work, for Undo. An app's files: only the first message of a turn keeps them.
function commentStart(B, b) {
  b.began = Date.now();
  // Tiles not kept yet: putting one back would take it off the dashboard, so those have no Undo.
  if (b.key.startsWith('dash:') && B.dashboards.exists(b.key.slice(5))) b.had = B.dashboards.meta(b.key.slice(5)).tiles.filter((y) => y.state === 'new').map((y) => y.id);
  if (!b.key.startsWith('app:') || B.comments.open().some((x) => x !== b && x.key === b.key && (x.kept || x.big))) return;
  try {
    const { dir } = commentApp(B, b), root = COMMENTS.rootOf(dir);
    if (!root) return;
    COMMENTS.keepFiles(COMMENTS.appFiles(dir), path.join(B.comments.picDir, b.id, 'before'));
    b.kept = true; b.root = root;
  } catch (e) { if (e.code === 'TOOBIG') { try { b.big = COMMENTS.markOf(commentApp(B, b).dir); } catch (er) { /* gone */ } } }
}
function commentApp(B, b) { const cmd = b.key.slice(4), St = B.apps; return { cmd, St, dir: St.folder(cmd) }; }
function commentEnd(B, b, t) {
  let names = [], also = [], why = ''; // also: changed, and not to be put back
  const done = B.comments.edit(b.id, (x) => {
    x.state = t.status === 'done' ? 'done' : 'failed';
    if (x.key.startsWith('design:')) names = ((x.edits || {}).boards || []).map((y) => y.title);
    else if (x.key.startsWith('dash:')) {
      const item = x.key.slice(5), m = B.dashboards.exists(item) ? B.dashboards.meta(item) : { tiles: [] };
      // Several messages in one turn: a tile goes with the message that points at it, else the first.
      const on = (z, y) => z.items.some((q) => q.anchor.path === `[data-tile="${y.id}"]`);
      const rest = B.comments.list.filter((z) => z !== x && z.key === x.key && z.to === x.to);
      let tiles = m.tiles.filter((y) => y.state === 'new' && y.task === t.id && y.at >= (x.began || x.at)
        && !rest.some((z) => (z.tiles || []).includes(`${y.id}@${y.at}`) || (COMMENTS.OPEN.has(z.state) && z.state !== 'waiting' && on(z, y) && !on(x, y))));
      // A tile asked for and made under another id: not taken by a message beside it while that one lacks its own.
      const making = (z) => !!z.tile && m.tiles.some((y) => y.id === z.tile && y.state === 'making');
      if (rest.some((z) => COMMENTS.OPEN.has(z.state) && z.state !== 'waiting' && making(z))) tiles = making(x) ? tiles.slice(0, 1) : tiles.filter((y) => on(x, y));
      if (making(x)) tileEnd(B, item, x.tile, tiles.length ? '' : tileWhy(t));
      if (tiles.length) x.tiles = tiles.map((y) => `${y.id}@${y.at}`);
      const can = tiles.filter((y) => y.id === x.tile || !(x.had || []).includes(y.id)); // (its place was there before it)
      if (can.length) x.edits = { tiles: can.map((y) => ({ id: y.id, title: y.title, at: y.at })) };
      names = can.map((y) => y.title); also = tiles.filter((y) => !can.includes(y)).map((y) => y.title);
      delete x.had;
    } else if (x.big) {
      try { if (COMMENTS.markOf(commentApp(B, x).dir) !== x.big) { also = [x.title]; why = 'Too big to undo'; } } catch (e) { /* gone */ }
      delete x.big;
    } else if (x.kept) {
      const dir = path.join(B.comments.picDir, x.id);
      delete x.kept;
      try {
        const its = commentApp(B, x).dir;
        if (COMMENTS.rootOf(its) !== x.root) return; // not the folder it was: no Undo
        const now = COMMENTS.appFiles(its);
        if (!COMMENTS.same(now, COMMENTS.appFiles(path.join(dir, 'before')))) { COMMENTS.keepFiles(now, path.join(dir, 'after')); x.edits = { files: true }; names = [x.title]; }
      } catch (e) { /* gone, or too big: no Undo */ }
    }
  });
  const rows = [];
  if (names.length) rows.push({ kind: 'changed', comment: done.id, names, at: Date.now() });
  if (also.length) rows.push(Object.assign({ kind: 'changed', names: also, at: Date.now() }, why ? { why } : {}));
  if (rows.length) conns.updateTask(t.id, { steps: conns.task(t.id).steps.concat(rows) });
}
// An artboard written by an agent with comments on that design in its turn: what it was before.
function commentEdited(B, ev) {
  // Several messages in one turn: it goes with the one on that artboard, else the first.
  const open = B.comments.open().filter((x) => x.to === ev.task && x.key === 'design:' + ev.item && x.state !== 'waiting');
  const b = open.find((x) => x.items.some((y) => y.board === ev.board)) || open[0];
  if (!b) return;
  B.comments.edit(b.id, (x) => {
    const l = (x.edits = x.edits || { boards: [] }).boards, was = l.find((y) => y.id === ev.board);
    if (was) was.after = ev.v; else l.push({ id: ev.board, title: ev.title || (B.designs.boardOf(ev.item, ev.board) || {}).title || ev.board, v: ev.v, after: ev.v });
  });
}
// All a message changed, put back. Changed again since: says what, and does it only when told to (force).
async function commentUndo(id, force) {
  const f = commentOf(id);
  if (!f || !f.b.edits || f.b.undone) throw new Error('There’s nothing to put back.');
  const { B, b } = f, E = b.edits;
  if (B.comments.open().some((x) => x.key === b.key && x.state !== 'waiting')) throw new Error('An agent is changing it now. Undo once it’s done.');
  let later = [], act;
  if (E.boards) {
    const item = b.key.slice(7), S = B.designs;
    if (!S.exists(item)) throw new Error('That design isn’t there any more.');
    if (S.lockOf(item)) throw new Error('You can look at this design, but not change it.');
    let hist = [];
    try { hist = fs.readdirSync(path.join(S.full(item), 'history')); } catch (e) { /* none */ }
    later = E.boards.filter((y) => hist.some((h) => { const m = h.match(/^(.+)\.v(\d+)\.html$/); return m && m[1] === y.id && Number(m[2]) > y.after; })).map((y) => y.title);
    act = () => { for (const y of E.boards) S.restore(item, y.id, y.v, me()); };
  } else if (E.tiles) {
    const item = b.key.slice(5), S = B.dashboards;
    if (!S.exists(item)) throw new Error('That dashboard isn’t there any more.');
    const now = (y) => S.tileOf(item, y.id);
    const kept = E.tiles.filter((y) => { const x = now(y); return x && x.state === 'kept'; });
    if (kept.length) throw new Error(`You kept “${kept[0].title}”, so it stays. Comment on it to change it again.`);
    later = E.tiles.filter((y) => { const x = now(y); return x && x.at !== y.at; }).map((y) => y.title);
    act = () => { for (const y of E.tiles) { if (!now(y)) continue; const back = S.discard(item, y.id, me()); if (back) dashRefresh(B, item, back).catch(() => {}); } };
  } else {
    const { dir } = commentApp(B, b), own = path.join(B.comments.picDir, b.id);
    if (!b.root || COMMENTS.rootOf(dir) !== b.root) throw new Error('The app’s folder was moved or is a link now, so nothing was put back.');
    const before = COMMENTS.appFiles(path.join(own, 'before')), now = COMMENTS.appFiles(dir);
    if (!COMMENTS.same(now, COMMENTS.appFiles(path.join(own, 'after')))) later = [b.title];
    act = () => { COMMENTS.keepFiles(now, path.join(own, 'undone')); COMMENTS.putFiles(dir, before, b.root); };
  }
  if (later.length && !force) return { later };
  act();
  B.comments.edit(b.id, (x) => { x.undone = Date.now(); });
  return { done: true };
}
// For the conversation: how each message's comments stand.
function commentsOfTask(task) {
  const out = {};
  for (const s of task.steps || []) {
    const id = s.kind === 'changed' ? s.comment : '';
    if (!id) continue;
    const f = commentOf(id);
    out[id] = { undo: !!(f && f.b.edits && !f.b.undone), undone: !!(f && f.b.undone) };
  }
  return out;
}
// A comment in the conversation, clicked: its page beside it, at that part.
async function commentShow(task, id) {
  const f = commentOf(id);
  if (!f) throw new Error('That isn’t there any more.');
  const { B, b, n } = f, x = b.items.find((y) => y.n === n) || b.items[0], [kind, item] = [b.key.slice(0, b.key.indexOf(':')), b.key.slice(b.key.indexOf(':') + 1)];
  const o = { task: task.id, ws: B.id }, there = (is, what) => { if (!is) throw new Error(`That ${what} isn’t there any more.`); };
  const again = (key) => { if ((task.closedPanes || {})[key]) { task.closedPanes = Object.assign({}, task.closedPanes); delete task.closedPanes[key]; conns.saveTasks(); } };
  let tab;
  again(`${kind === 'dash' ? 'dashboard' : kind}:${item}`);
  if (kind === 'design') { there(B.designs.exists(item), 'design'); tab = openDesign(item, { ...o, go: x.board && B.designs.boardOf(item, x.board) ? x.board : '' }); }
  else if (kind === 'dash') { there(B.dashboards.exists(item), 'dashboard'); tab = openDashboard(item, o); }
  else if (kind === 'video') { there(B.videos.exists(item), 'video'); tab = openVideo(item, { ...o, go: Number(x.board) || 0 }); }
  else if (kind === 'note') { there(fs.existsSync(B.notes.full(item)), 'note'); tab = openNote(item, o); }
  else if (kind === 'sheet') { there(fs.existsSync(item), 'sheet'); tab = openSheet(item, o); }
  else if (kind === 'file') {
    // One a conversation made, or one in Files (ownPage).
    const by = item.split('/')[0], name = item.slice(by.length + 1), own = !!taskFilePath(by, name), p = own ? '' : B.files.abs(item);
    there(own || (p && fs.existsSync(p)), 'file');
    tab = await fileView(task.id, own ? fileUrl(by, name) : shelfUrl({ kind: 'doc', item, name: path.basename(item), ws: B.id }, task.id));
    again(fileKey(tab));
    pushState();
    setTimeout(() => beside(tab, task.id), 300);
  } else if (kind === 'look') showDesignPage();
  else if (OWN_PAGES[kind]) { // an app's own page: it opens as itself
    if (kind === 'files') openFiles(B.id, item);
    else { const c = appConn(kind); there(c, 'page'); if (B.id !== wsNow()) switchWs(B.id); openConn(c.id); }
  } else { there(B.apps.exists(item), 'app'); tab = apps.openApp(item, { task: task.id, quiet: true, claim: true }); }
  return { tab: tab ? tab.id : '' };
}

module.exports = { take,
  me, alive, designPage, commentPage, dashPage, appPage, notePage, sheetPage, ownPage, askTo, askSend, commentPick, commentOf,
  sendComments, commentWhere, commentFull, commentOver, commentOn, commentWrite, commentToggle, commentOverCommand, commentPins,
  showBeside, paneKey, commentCommand, syncComments, commentEdited, commentUndo, commentsOfTask, commentShow };
