'use strict';
const SCR = require('./screens');
const { WebContentsView, BaseWindow, app, systemPreferences } = require('electron');
const { PARTITION } = require('./tabs');
const path = require('path');
const SHUT = require('./shut');
const OUT = require('./out-of-sight');
// Handed in (main.js, give):
//   asks-main: signWaits syncCards
//   connections-main: openConn
//   devices-main: screenOf
//   ground: SIDE sendPages pushState send kindOf STRIP BAR GAP isTask param RADIUS cmdScope prompts
//   made-main: inWelcome
//   main: pylon conns settings devices setupAsks
//   paykey-main: payWaits
//   run-main: taskFilePath
//   sites-main: ensureWebTab
//   tabs-main: srcTabs srcOf isHeld along keysHere connOfTab quietly showWeb openTask
//   taskview-main: fileAt fileView taskPages
//   terminal-main: termFor
//   voice-main: call
//   window-main: prefs winSize usedThere pageBg toast NOTE_INSET NOTE_ASK_W NOTE_W NOTE_PAD
let pylon, signWaits, payWaits, conns, ensureWebTab, fileAt, fileView, taskPages, taskFilePath, inWelcome, settings, SIDE, prefs,
  sendPages, pushState, send, kindOf, srcTabs, srcOf, winSize, STRIP, BAR, GAP, isHeld, isTask, usedThere, param, along,
  keysHere, connOfTab, quietly, devices, RADIUS, syncCards, pageBg, toast, cmdScope, screenOf, showWeb, termFor, openConn,
  NOTE_INSET, NOTE_ASK_W, NOTE_W, NOTE_PAD, prompts, call, openTask, setupAsks;
function take(o) {
  ({ pylon = pylon, signWaits = signWaits, payWaits = payWaits, conns = conns, ensureWebTab = ensureWebTab, fileAt = fileAt,
    fileView = fileView, taskPages = taskPages, taskFilePath = taskFilePath, inWelcome = inWelcome, settings = settings,
    SIDE = SIDE, prefs = prefs, sendPages = sendPages, pushState = pushState, send = send, kindOf = kindOf, srcTabs = srcTabs,
    srcOf = srcOf, winSize = winSize, STRIP = STRIP, BAR = BAR, GAP = GAP, isHeld = isHeld, isTask = isTask,
    usedThere = usedThere, param = param, along = along, keysHere = keysHere, connOfTab = connOfTab, quietly = quietly,
    devices = devices, RADIUS = RADIUS, syncCards = syncCards, pageBg = pageBg, toast = toast, cmdScope = cmdScope,
    screenOf = screenOf, showWeb = showWeb, termFor = termFor, openConn = openConn, NOTE_INSET = NOTE_INSET,
    NOTE_ASK_W = NOTE_ASK_W, NOTE_W = NOTE_W, NOTE_PAD = NOTE_PAD, prompts = prompts, call = call, openTask = openTask,
    setupAsks = setupAsks } = o);
}

// What's beside a conversation (docs/PANEL.md): `pages`, a tab each, is what's in use now: what the user
// opened, and what the agent worked with since their last message, for a day at most; the one on screen
// stays. `earlier` is the rest of what the conversation used, newest first: no page is opened for it.
// o.tab: the one the user just opened; o.key: the one to open now.
const PANE_DAY = 24 * 3600e3;
const paneKept = (task) => task.panel || (task.panel = {}); // { open, key: shown last, mine: { key: when the user opened it }, no: what needed them when they shut it, fresh }
function paneSaid(task) { // since when it counts as now: the turn of the user's last message
  let at = 0;
  for (const st of task.steps) if (st.kind === 'you' && !st.from && !st.by && !st.answer && (st.at || 0) > at) at = st.at;
  return Math.min(at || task.created || 0, task.turnAt || Infinity);
}
// A page the user has something to do on now: { id, tab }.
const signHeld = new Map(); // task id → its sign-in's wait while Pylon fills it in: no card for a moment, the same page
function handsOf(task) {
  // Handed to them by its agent (pyl web … manual), also once its turn is over: it asked for that in its answer.
  const given = SCR.here.tabs.all().find((x) => x.manual && x.handed && x.handed.task === task.id && !x.wc.isDestroyed());
  if (task.status !== 'needs') return given ? { id: `m${given.id}:${given.handed.at}`, tab: given.id } : null;
  const g = pylon && pylon.guideOf(task.id), w = signWaits.get(task.id) || signHeld.get(task.id), of = (x) => (x && typeof x === 'object' ? x.id : x) || '';
  if (g && !g.end) return { id: 'g' + (g.id || ''), tab: of(g.tab) };
  if (w && w.key && w.key.tab && !w.card.noPage) return { id: 's' + (w.key.at || w.at || ''), tab: of(w.key.tab) };
  if (w && w.key && w.key.term) { // a server's, in its terminal
    const url = `browser://term/?id=${encodeURIComponent(w.key.term)}`, at = (l) => l.find((x) => !x.wc.isDestroyed() && (x.wc.getURL() || x.wanted) === url), x = at(tabs.all()) || at(SCR.here.tabs.all());
    if (x) return { id: 's' + w.key.at, tab: x.id };
  }
  const p = payWaits.live(task.id), pt = p && SCR.here.tabs.all().find((x) => x.conn === p.conn && x.agentTab && !x.wc.isDestroyed());
  if (pt) return { id: 'p' + (p.at || ''), tab: pt.id };
  if (given) return { id: `m${given.id}:${given.handed.at}`, tab: given.id };
  const m = task.waiting === 'manual' && SCR.here.tabs.all().find((x) => x.manual && !x.wc.isDestroyed() && x.usedBy && x.usedBy.task === task.id);
  return m ? { id: 'm' + m.id, tab: m.id } : null;
}
// (Also one of something it has set up: src/setup-asks.js.)
const paneHands = (task) => handsOf(task) || setupAsks.handsFor(task);
// The user opened it: its tab stays a day from now, and after that it's under Earlier. A page that's only a tab (its
// memory, a popup) keeps it itself.
function paneMine(task, key, x) {
  const at = Date.now();
  if (key.startsWith('tab:')) { if (x) x.mineAt = at; return; }
  const K = paneKept(task);
  K.mine = Object.assign({}, K.mine, { [key]: at });
  conns.saveTasks();
}
// One of them opened, by its key: from Earlier, or asked for by voice. → its tab's id
async function paneTab(task, key) {
  if (/^conn:/.test(key)) { const c = conns.get(key.slice(5)); if (c && c.kind === 'web') { const t = await ensureWebTab(c); t.paneFor = task.id; paneMine(task, key, t); return t.id; } }
  if (key.startsWith('file:') && fileAt(key, task.id)) { const x = await fileView(task.id, fileAt(key, task.id)); paneMine(task, key, x); return x.id; }
  const p = taskPages(task, { key }).pages.find((x) => x.key === key);
  if (p) paneMine(task, key, tabs.get(p.tab));
  return p ? p.tab : '';
}
// The newest thing the agent has for the user, not seen yet: the dot on the panel's button, which opens it.
function paneFresh(task, pages, earlier) {
  const F = (task.panel || {}).fresh;
  if (!F || F.at < paneSaid(task)) return null;
  if (F.file) return taskFilePath(task.id, F.file) ? F : null;
  return pages.concat(earlier).some((p) => p.key === F.key) ? F : null;
}

/* ---------- Layout ---------- */
const sideHidden = () => inWelcome() || (SCR.now().sideHidden === null ? !!settings.get('panelHidden') : SCR.now().sideHidden);
const sideX = () => (sideHidden() ? 0 : SIDE);
function setSideHidden(on) {
  if (inWelcome()) return prefs(); // Welcome fills the window
  if (!!on !== sideHidden()) {
    if (SCR.now() === SCR.here) settings.set('panelHidden', !!on); else SCR.now().sideHidden = !!on;
  }
  // (said first, and to a page behind too: a page's header makes room for the window's buttons as it takes its new
  // width, not frames later)
  for (const t of tabs.all()) if (/^browser:/.test(t.wc.getURL())) t.wc.send('page:sidehid', sideHidden() && bare(t));
  sendPages('sidehid', null); // (those drawn on another device, or on another screen, ask for it themselves)
  layout(); pushState(); send('prefs', prefs()); return prefs();
}
// Pages with no tab row above them: those that are one page (Home, a task, Settings…), and a
// connection's own page, or an app's list, while nothing else of it is open (a site, a memo, a
// terminal, a note bring the row).
const BARE = new Set(['home', 'task', 'calendar', 'files', 'sheets', 'settings', 'cloud']);
const BARE_ALONE = new Set(['project', 'connection', 'notes', 'designs', 'dashboards', 'videos']);
const bare = (t) => !!t && (BARE.has(kindOf(t)) || (BARE_ALONE.has(kindOf(t)) && srcTabs(srcOf(t)).length <= 1));
function pageBounds(t) {
  const [w, h] = winSize();
  // Home and tasks have no tab row: each is one page (tasks are picked in the left panel).
  // With the side panel hidden, pages take the whole width; Pylon's own pages (above) leave room on
  // their header for the window's buttons and the show-panel button (page.css, sidehid.js).
  const top = (bare(t) ? 0 : STRIP) + (t && (kindOf(t) === 'web' || kindOf(t) === 'app') ? BAR : 0);
  const x = sideX();
  return { x, y: top, width: Math.max(0, w - x - GAP), height: Math.max(0, h - top - GAP) };
}
function layout() {
  // A page can still navigate while Pylon quits, after its window has gone.
  if (!win || win.isDestroyed()) return;
  const [w, h] = winSize();
  ui.setBounds({ x: 0, y: 0, width: w, height: h });
  // Not the page beside a task: placePane sizes that one. Setting it to the full size here and
  // back there resized the page twice on every refresh, and pages that lay out again on resize
  // (the AWS console, carousels) flashed while an agent worked.
  const p = paneNow();
  for (const t of tabs.all()) if (t !== p && !t.away && !isHeld(t) && !drawnFar(t)) setBounds(t.view, pageBounds(t));
  placePane();
  placeFloat();
  placeNote();
  placeVbar();
}
// A task's page shows the page it works in beside the conversation: the task's page says where
// (its own coordinates) and which tab, and that tab's view is laid over that spot while the task
// is the tab on show.
function paneNow() {
  const a = tabs && tabs.active;
  if (!pane || !pane.open || !pane.rect || !a || a.id !== pane.owner || !(isTask(a) || kindOf(a) === 'files')) return null;
  const p = tabs.get(pane.tab);
  return p && p !== a && !p.away ? p : null;
}
// On a device: the website its panel would show, which is on this Mac; and where. It says so there (home.js, look).
function paneSite() {
  const a = usedThere() && tabs && tabs.active, whole = a && farSite(a);
  if (whole) return { t: whole, b: pageBounds(a) };
  const t = a && pane && pane.open && pane.rect && pane.owner === a.id && SCR.here.tabs.get(pane.tab);
  return t && !t.wc.isDestroyed() ? { t, b: paneRect() } : null;
}
// A device's tab of a website stands for one of this Mac's (its page: ui/pages/away.js, with the site over it): which.
// A link opened there has none yet: it's made, behind, and closes with it.
function farSite(a) {
  if (!a || kindOf(a) !== 'away') return null;
  const has = a.site && SCR.here.tabs.get(a.site);
  if (has || a.site) return has && !has.wc.isDestroyed() ? has : null; // (gone: siteGone closes the tab)
  const url = param(a, 'url');
  if (!/^https?:/i.test(url)) return null;
  const t = SCR.here.run(() => tabs.open(url, { activate: false, src: a.src }));
  a.site = t.id; t.forTab = a.id;
  return t;
}
const farScreens = () => [...SCR.others.values()].filter((s) => s.seat && !s.seat.agent && s.tabs);
// A page opened from one shown on a device (a "Continue with Google" window, a link to a new tab): it shows there too.
function siteOpened(t, opener) {
  for (const S of farScreens()) S.run(() => {
    const a = tabs.active;
    if (!a) return;
    setImmediate(() => S.run(() => along(opener, () => keysHere(t)))); // (once it's among the tabs)
    if (farSite(a) === opener) { const n = tabs.open(farUrl('', connOfTab(opener)), { after: a, src: a.src, activate: false }); n.site = t.id; t.forTab = n.id; n.siteFrom = a.id; quietly(() => tabs.select(n.id)); return; }
    if (!pane || !pane.open || pane.owner !== a.id || pane.tab !== opener.id || !isTask(a)) return;
    t.paneOf = opener.paneOf && SCR.here.tabs.get(opener.paneOf) ? opener.paneOf : opener.id;
    pane.tab = t.id;
    a.wc.send('page:pane', { tab: t.id });
  });
}
// It closed (such a window does by itself when it's done): back to the page it came from.
function siteGone(t) {
  for (const S of farScreens()) S.run(() => {
    for (const x of tabs.all().filter((y) => y.site === t.id)) along(t, () => tabs.close(x.id, x.siteFrom));
    const a = tabs.active;
    if (!a || !pane || pane.owner !== a.id || pane.tab !== t.id || !t.paneOf || !SCR.here.tabs.get(t.paneOf)) return;
    pane.tab = t.paneOf;
    if (!a.wc.isDestroyed()) a.wc.send('page:pane', { tab: t.paneOf });
    along(t, () => keysHere(SCR.here.tabs.get(t.paneOf)));
  });
}
const farUrl = (url, c) => `browser://away/?state=web&back=1&by=${encodeURIComponent(devices.name())}&what=${encodeURIComponent(c ? c.name : '')}&id=${encodeURIComponent(c ? c.id : '')}&url=${encodeURIComponent(url)}`;
// The page's own scale: its width on screen over its width in CSS pixels (its zoom factor can
// say otherwise, and then the page beside it landed off its spot).
function paneRect() {
  // The page around it just got wider or lower (the left panel hidden, the window sized): it stretches with it at once,
  // before that page has said its new place, so it never stands a frame at a size that's neither.
  const b = pageBounds(tabs.active), r = pane.rect, z = pane.z;
  // (col: the column left of it, as its CSS says it: least, share of the page's width, most)
  const c = pane.col, col = (w) => Math.min(c[2], Math.max(c[0], c[1] * w)), was = c ? col(pane.bw / z) : 0;
  const by = c && Math.abs(was - r.x) < 3 ? (col(b.width / z) - was) * z : 0;
  return { x: Math.round(b.x + r.x * z + by), y: Math.round(b.y + r.y * z), width: Math.max(0, Math.round(r.width * z + b.width - pane.bw - by)), height: Math.max(0, Math.round(r.height * z + b.height - pane.bh)) };
}
// Only when something changed: each call can make the page lay itself out again.
const radii = new WeakMap();
const round = (t, r) => { if (typeof t.view.setBorderRadius === 'function' && radii.get(t.view) !== r) { radii.set(t.view, r); t.view.setBorderRadius(r); } };
function setBounds(view, b) {
  const o = view.getBounds();
  if (o.x !== b.x || o.y !== b.y || o.width !== b.width || o.height !== b.height) {
    view.setBounds(b);
    // A page that hasn't been on screen never learns its size: an agent's tab opened in the
    // background was 0×0, so its editors, tables and layout-sized parts drew nothing to read or
    // click. Shown and hidden again at once, it takes the size; nothing flashes.
    if (typeof view.getVisible === 'function' && !view.getVisible() && b.width && b.height) { view.setVisible(true); view.setVisible(false); }
  }
}
// In the unseen window a device looks at it through (site-far.js): that one says its size.
const drawnFar = (t) => !!(t.far && t.far.inside());
// It's as big as a tab of its own again.
function outOfPane(x) { round(x, RADIUS); setBounds(x.view, pageBounds(x)); }
function placePane() {
  const p = paneNow();
  if (isHeld(p)) SCR.now().held.on = SCR.now().held.on.filter((x) => x !== p); // (it's beside the new one as well)
  const stays = isHeld(inPane);
  if (inPane && inPane !== p && !stays && tabs.get(inPane.id) && !inPane.away && !drawnFar(inPane)) { outOfPane(inPane); inPane.view.setVisible(inPane === tabs.active); }
  // The panel's frame draws the page's bar (docs/PANEL.md): a page leaves its own header out while
  // it's in there, and puts it back when it's a tab of its own again.
  if (inPane !== p) {
    if (inPane && !stays && tabs.get(inPane.id) && !inPane.wc.isDestroyed()) inPane.wc.send('page:frame', { framed: false });
    if (p && !p.wc.isDestroyed()) p.wc.send('page:frame', { framed: true });
  }
  if (inPane !== p) setImmediate(() => { syncCards(); placeNote(); pushState(); }); // its cards show with it, or wait on it
  inPane = p;
  if (p && p.wake) p.wake(true);
  if (!p || drawnFar(p)) return;
  setBounds(p.view, paneRect());
  round(p, 0);
  if (!p.view.getVisible()) p.view.setVisible(true);
}
// Expanded (the panel takes the whole task page): the conversation floats over the page, in a view
// of its own laid on top (the page is a view too, so nothing in the task's page can cover it). It's
// the task's page in its float mode: a pill, or a card with the latest words, the plan and the
// reply box; it says what size it wants.
function floatOwner() {
  const a = tabs && tabs.active;
  return pane && pane.expand && pane.rect && a && a.id === pane.owner && isTask(a) ? a : null;
}
function placeFloat() {
  const a = floatOwner();
  if (!a) { if (floatView && !(SCR.now().held || {}).float) floatView.setVisible(false); return; }
  if (!floatView) {
    floatView = new WebContentsView({ webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, preload: path.join(__dirname, 'page-preload.js') } });
    if (usedThere()) devices.home.owns(floatView.webContents, usedThere());
    floatView.setBackgroundColor(pageBg());
  }
  const id = param(a, 'id');
  if (floatFor !== id) { floatFor = id; floatSize = { w: 0, h: 0 }; floatView.webContents.loadURL(`browser://task/?id=${encodeURIComponent(id)}&float=1`); }
  const r = paneRect();
  const w = Math.round(floatSize.w), h = Math.round(floatSize.h);
  if (!w || !h) { floatView.setVisible(false); return; }
  setBounds(floatView, { x: r.x + r.width - w - 14, y: r.y + r.height - h - 14, width: w, height: h });
  if (typeof floatView.setBorderRadius === 'function') floatView.setBorderRadius(h <= 44 ? Math.floor(h / 2) : 8);
  if (!floatView.getVisible()) floatView.setVisible(true);
}
// "Open in new window": a page beside a task goes into a window of its own (a second screen); the
// agent keeps working in it. Closing that window brings it back.
const awayWins = new Map(); // tab id → its window
function sendAway(t) {
  if (!t || t.away || isTask(t)) return false;
  if (usedThere()) { toast(`A window of its own opens only on ${devices.name()}.`); return false; }
  const o = t.view.getBounds();
  const w = new BaseWindow({ width: Math.max(800, o.width || 0), height: Math.max(600, (o.height || 0) + 28), title: t.title || 'Pylon', backgroundColor: pageBg(), show: false });
  t.away = true;
  placePane(); // gives it back from the panel
  win.contentView.removeChildView(t.view);
  round(t, 0);
  w.contentView.addChildView(t.view);
  const fit = () => { if (w.isDestroyed()) return; const [cw, ch] = w.getContentSize(); setBounds(t.view, { x: 0, y: 0, width: cw, height: ch }); };
  fit();
  t.view.setVisible(true);
  w.on('resize', fit);
  const title = () => { if (!w.isDestroyed() && !t.wc.isDestroyed()) w.setTitle(t.wc.getTitle() || 'Pylon'); };
  t.wc.on('page-title-updated', title);
  w.on('closed', () => {
    awayWins.delete(t.id);
    if (!t.wc.isDestroyed()) t.wc.removeListener('page-title-updated', title);
    if (!tabs.get(t.id)) return;
    t.away = false;
    win.contentView.addChildView(t.view);
    t.view.setVisible(false);
    round(t, RADIUS);
    layout();
    stack();
    sendPages('tasks', null);
  });
  awayWins.set(t.id, w);
  w.show();
  stack();
  sendPages('tasks', null);
  return true;
}
// An agent at work in one of the open task's pages: show it beside the task rather than leave it.
function reveal(t) {
  const a = tabs.active;
  if (!t || !a || !isTask(a) || !pane || !pane.open || pane.owner !== a.id) return false;
  const task = conns.task(param(a, 'id'));
  if (!task || !taskPages(task).pages.some((p) => p.tab === t.id)) return false;
  if (pane.tab !== t.id) { pane.tab = t.id; if (!a.wc.isDestroyed()) a.wc.send('page:pane', { tab: t.id }); }
  placePane();
  stack();
  return true;
}
// A page an agent is about to click in or take a picture of: it must be drawn. Beside its task, when
// that's what is on screen; else behind what the user is looking at, where it draws and takes
// clicks unseen. What's on screen never changes for it, nor where the keyboard is.
const commandTask = () => { const s = cmdScope.getStore(); const t = s && s.task ? conns.task(s.task) : null; return t && t.under && conns.task(t.under) ? conns.task(t.under) : t; };
async function onStage(t) {
  const seen = () => t.far || t.away || tabs.active === t || paneNow() === t;
  await SHUT.draws(SCR.here.win);
  if (seen()) return;
  const a = tabs.active, task = commandTask();
  if (a && task && isTask(a) && param(a, 'id') === task.id && !a.wc.isDestroyed() && pane && pane.open && pane.owner === a.id) {
    // Its panel, when it's open, goes to this page.
    if (!reveal(t)) a.wc.send('page:pane', { tab: t.id });
    // (It may be turned to something else: waited for once, not at each of an agent's steps.)
    for (let i = 0; i < 8 && !seen() && t.notBeside !== a.id; i++) await new Promise((r) => setTimeout(r, 50));
    t.notBeside = seen() ? '' : a.id;
    if (seen()) { await new Promise((r) => setTimeout(r, 120)); return; }
  }
  await behind(t);
}
const BEHIND_MS = 4000; // kept drawn this long after its last use: an agent's next step is soon
async function behind(t) {
  if (t.far) return; // drawn where a device looks at it (site-far.js)
  await SHUT.draws(SCR.here.win);
  clearTimeout(t.behindTimer);
  t.behindTimer = setTimeout(() => {
    t.behindTimer = null;
    if (t.wc.isDestroyed() || t.far || t.away || tabs.active === t || paneNow() === t) return;
    t.view.setVisible(false);
  }, BEHIND_MS);
  const cv = win.contentView;
  if (cv.children[0] !== t.view) cv.addChildView(t.view, 0);
  if (!t.view.getVisible()) { t.view.setVisible(true); await new Promise((r) => setTimeout(r, 120)); }
}
// A page that isn't on screen never keeps the keyboard (loading one, or an agent's click in it, takes
// it): it goes straight back to where the user was typing. Nor one beside a task while an agent is
// at work in it (touched, tabs.js): the user may be writing in the reply box.
app.on('web-contents-created', (e, wc) => wc.on('focus', () => {
  if (OUT.isOut(wc)) return; // never where the user types
  if (SCR.here.tabs && !SCR.here.tabs.all().some((x) => x.wc === wc) && (screenOf(wc) || SCR.here) !== SCR.here) return; // a device's: its keyboard is there
  const t = tabs && tabs.all().find((x) => x.wc === wc);
  if (t && t.opening && lastFocus && lastFocus !== wc && !lastFocus.isDestroyed()) { lastFocus.focus(); return; } // (its first load took it: tabs.js)
  const agents = t && Date.now() - (t.touched || 0) < 2500;
  if (!t || t.away || tabs.active === t || (paneNow() === t && !agents)) { lastFocus = wc; if (t || (floatView && wc === floatView.webContents)) lastPage = wc; return; }
  const a = tabs.active, w = lastFocus && !lastFocus.isDestroyed() && lastFocus !== wc ? lastFocus : a && a.wc;
  if (w && !w.isDestroyed()) w.focus();
}));
// A page an agent needs the user on (a sign-in): for a task, beside that task (the panel opening),
// never a tab somewhere else; the task's own card points to it when another page is on screen.
function showTab(t, taskId) {
  if (taskId && conns.task(taskId)) {
    t.paneFor = taskId;
    t.paneAt = Date.now();
    pushState();
    beside(t, taskId, true);
    for (const x of setupAsks.askersOf(conns.task(taskId))) beside(t, x.id, true); // (and beside the conversation that asked for a setup)
    return;
  }
  if (!reveal(t)) showWeb(t);
}
// Something a task uses, shown because the user asked (its icon in a row of steps): its page beside
// the task, opened again if it was closed; what has no page there (an API) opens as its own.
const USE_KEYS = { notes: 'note:', sheets: 'sheet:', designs: 'design:', dashboards: 'dashboard:', videos: 'video:', calendar: 'cal', files: 'files' };
async function showUse(task, use) {
  const c = conns.get(use);
  const term = termFor(c, task.id);
  if (term) return { tab: term.id };
  if (!c) return null;
  const key = c.kind === 'app' ? USE_KEYS[c.app] || 'app:' + c.app : 'conn:' + c.id;
  const its = (k) => k === key || (key.endsWith(':') && k.startsWith(key));
  const { pages, earlier, focus } = taskPages(task), l = pages.filter((p) => its(p.key)), p = l.find((x) => x.tab === focus) || l[l.length - 1] || earlier.find((x) => its(x.key));
  const tab = p ? p.tab || await paneTab(task, p.key) : c.kind === 'web' ? await paneTab(task, key) : '';
  if (tab) return { tab };
  openConn(c.id);
  return { opened: true };
}
// Something for a task (a design, a sheet, a note, a dashboard, a site): beside it, while that task is what's on
// screen. The panel opens for what the user clicked, and for a page they have something to do on (hands).
// What an agent opened shows in a panel that's open; else it's the dot on the panel's button (fresh).
// On every screen that shows the task: each has a page of its own for it (a website is this Mac's).
// What a person opened themselves shows on their screen only.
// asked: the user told the agent to open it, so it comes in front as if they had clicked; are they elsewhere now,
// it's there when they come back to the conversation: in its page behind the others, and kept for one not open yet.
function beside(t, taskId, hands, asked) {
  const by = SCR.asked();
  if (!by && !hands) paneNew(taskId, t);
  if (asked && !by) paneAsked(taskId, t);
  SCR.each(() => {
    const its = (x) => isTask(x) && param(x, 'id') === taskId;
    const a = !tabs ? null : asked && !(tabs.active && its(tabs.active)) ? tabs.all().find(its) : tabs.active;
    if (!a || !isTask(a) || param(a, 'id') !== taskId || a.wc.isDestroyed()) return;
    const x = ownOf(t, taskId);
    if (by || asked) a.wc.send('page:pane', { tab: x.id, open: true });
    else reveal(x); // (a page that needs them: paneHands)
  }, by ? [by] : undefined);
}
// (Its tab is given, so it's found also when no step names it, as in a script, or the user closed it before.)
function paneAsked(taskId, t) {
  const task = conns.task(taskId), { pages, earlier } = task ? taskPages(task, { tab: t.id }) : { pages: [], earlier: [] }, p = pages.concat(earlier).find((x) => x.tab === t.id);
  if (!p) return;
  Object.assign(paneKept(task), { open: true, key: p.key, at: Date.now(), no: '' });
  conns.saveTasks();
}
// An agent has something new to show: a page (t), or a file it shows under its answer.
function paneNew(taskId, t, file) {
  const task = conns.task(taskId), p = !task ? null : file ? { key: '' } : (({ pages, earlier }) => pages.concat(earlier).find((x) => x.tab === t.id))(taskPages(task, { tab: '' }));
  if (!p || (t && paneNow() === t)) return;
  paneKept(task).fresh = file ? { file, at: Date.now() } : { key: p.key, at: Date.now() };
  conns.saveTasks();
  sendPages('tasks', null);
}
function ownOf(t, taskId) {
  if (tabs.get(t.id) || kindOf(t) === 'web') return t;
  const url = t.wc.getURL() || t.wanted;
  let x = tabs.all().find((y) => !y.wc.isDestroyed() && (y.wc.getURL() || y.wanted) === url);
  if (!x) { x = tabs.open(url, { activate: false }); x.taskOf = taskId; }
  return x;
}
// App-level cards (nothing a task asks: those wait on the task's own page). One that needs an
// answer is the same card as a task's, at the bottom in the middle of the page, nothing dimmed;
// one that only says how it went (Downloaded), or offers to save a password, is a toast there too.
function placeNote() {
  if (!win || win.isDestroyed() || !note) return;
  const [w, h] = winSize();
  const nh = Math.min(noteBox.height, h - NOTE_INSET * 4);
  const bw = (noteBox.mode === 'modal' ? NOTE_ASK_W : NOTE_W) + NOTE_PAD * 2, bh = Math.max(0, nh) + NOTE_PAD * 2;
  if (noteBox.mode === 'modal') {
    const b = tabs && tabs.active ? pageBounds(tabs.active) : { x: 0, y: 0, width: w, height: h };
    note.setBounds({ x: Math.round(b.x + Math.max(0, (b.width - bw) / 2)), y: Math.max(0, b.y + b.height - bh - 8), width: Math.min(bw, w), height: bh });
    return;
  }
  // An app's card sits in its page: one that asks in the top right, under the address bar; one
  // that says how it went, at the bottom in the middle.
  if ((noteBox.mode === 'corner' || noteBox.mode === 'line') && tabs.active) {
    // A card of the page beside a task sits in that page.
    const pv = paneNow();
    if (pv && [...inNote].some((id) => { const e = prompts.get(id); return e && e.card && e.card.tab === pv.id; })) {
      const b = pv.view.getBounds();
      if (noteBox.mode === 'corner') note.setBounds({ x: b.x + b.width - bw + 4, y: b.y + 4, width: bw, height: Math.min(bh, b.height - 4) });
      else note.setBounds({ x: Math.round(b.x + (b.width - bw) / 2), y: b.y + b.height - bh - 6, width: bw, height: bh });
      return;
    }
    const b = pageBounds(tabs.active);
    // Pylon's own pages have their header at the top (no address bar): below it.
    const top = b.y < STRIP ? b.y + 40 : b.y - 8;
    if (noteBox.mode === 'corner') note.setBounds({ x: b.x + b.width - bw + 4, y: top, width: bw, height: Math.min(bh, b.y + b.height - top) });
    else note.setBounds({ x: Math.round(b.x + (b.width - bw) / 2), y: b.y + b.height - bh - 6, width: bw, height: bh });
    return;
  }
  note.setBounds({ x: Math.round((w - bw) / 2), y: h - bh - 8, width: bw, height: bh });
}
// The conversation under the voice bar has room at its end, so its last line stops above it.
let barOver = null;
function barRoom() {
  const a = tabs && tabs.active, t = vbar && vbarBox.visible && a && isTask(a) ? a : null;
  if (t === barOver) return;
  if (barOver && !barOver.wc.isDestroyed()) barOver.wc.send('page:barover', false);
  barOver = t;
  if (t) t.wc.send('page:barover', true);
}
// The voice bar: at the bottom of the page in the middle, right over a conversation's message box.
function placeVbar() {
  barRoom();
  if (!vbar || !win || win.isDestroyed() || !vbarBox.visible) return;
  const a = tabs && tabs.active;
  const [w, h] = winSize();
  const b = a ? pageBounds(a) : { x: 0, y: 0, width: w, height: h };
  // A task with a page open beside it: over the conversation, not across both.
  if (a && isTask(a) && pane && pane.open && pane.owner === a.id && pane.rect) {
    const col = Math.round(pane.rect.x * pane.z);
    if (col > 260) b.width = col; // (its words give way; too narrow for even those: across both)
  }
  // (10px over the box: its own room for its shadow, 16 under it, and the dock's under the box are counted in both.)
  const high = a && isTask(a) ? (a.dockHigh === undefined ? 98 : a.dockHigh) : 0, bw = Math.min(vbarBox.w, b.width - (high ? 50 : 24)), // (never wider than the box)
    lift = high ? Math.min(high * (a.wc.getZoomFactor() || 1), b.height - 148) - 6 : 24;
  const front = a && isTask(a) ? param(a, 'id') : '';
  if (front !== vbarBox.front) { vbarBox.front = front; sendVbar('voice', { type: 'front', id: front }); }
  setBounds(vbar, { x: Math.round(b.x + (b.width - bw) / 2), y: Math.max(b.y, b.y + b.height - vbarBox.h - lift), width: bw, height: vbarBox.h });
}
function sendVbar(channel, data) { if (vbar && !vbar.webContents.isDestroyed()) vbar.webContents.send(channel, data); }
async function vbarCommand(cmd, arg) {
  switch (cmd) {
    case 'vbar-size':
      vbarBox = { front: vbarBox.front, visible: !!(arg && arg.w > 0 && arg.h > 0), w: Math.round(Number(arg && arg.w) || 0), h: Math.round(Number(arg && arg.h) || 0) };
      placeVbar(); stack(); return true;
    case 'voice-stop': send('voice-toggle', { stop: true }); return true;
    case 'voice-take': call.take(true, true); return true;
    case 'open-task': openTask(String(arg)); return true;
    case 'prefs': return prefs();
    default: return null;
  }
}
// Moving the window by a header. A drag region (-webkit-app-region: drag) in a page's own view
// doesn't always move the window on macOS, so Pylon's pages say when one is pressed (page-preload)
// and the window follows the pointer until it's let go. A double-click does what macOS is set to.
let winDragging = null;
function winDrag(wc, what) {
  if (!win || win.isDestroyed() || !/^browser:/.test(wc.getURL())) return;
  if (what === 'stop') { if (winDragging) { clearInterval(winDragging.timer); winDragging = null; } return; }
  if (win.isFullScreen()) return;
  if (what === 'double') {
    let act = 'Maximize';
    try { act = systemPreferences.getUserDefault('AppleActionOnDoubleClick', 'string') || 'Maximize'; } catch (e) { /* the usual */ }
    if (act === 'Minimize') win.minimize();
    else if (act !== 'None') { if (win.isMaximized()) win.unmaximize(); else win.maximize(); }
    return;
  }
  if (what !== 'start') return;
  if (winDragging) clearInterval(winDragging.timer);
  const { screen } = require('electron');
  const c = screen.getCursorScreenPoint(), [x, y] = win.getPosition();
  const d = { dx: c.x - x, dy: c.y - y, at: Date.now(), timer: null };
  d.timer = setInterval(() => {
    // Let go outside any page (the mouseup never came): stop after a minute regardless.
    if (!win || win.isDestroyed() || Date.now() - d.at > 60000) { clearInterval(d.timer); winDragging = null; return; }
    const p = screen.getCursorScreenPoint();
    const [nx, ny] = [p.x - d.dx, p.y - d.dy], [ox, oy] = win.getPosition();
    if (nx !== ox || ny !== oy) win.setPosition(nx, ny);
  }, 8);
  winDragging = d;
}
// The window's own layer sits under the page, except while something is open over it (adding a
// connection). The note, when it shows, is always on top.
function stack() {
  placeFloat(); // shown only over its own task page, expanded
  placeVbar();
  const cv = win.contentView, act = tabs.active, pv = paneNow();
  const h = SCR.now().held, fv = floatOwner() && floatView;
  const held = ((h || {}).on || []).filter(isHeld).map((x) => x.view);
  if (h && h.float && !fv && floatView) held.push(floatView);
  const want = (overlay ? [act && act.view, pv && pv.view, fv, ...held, ui] : [ui, act && act.view, pv && pv.view, fv, ...held]).filter(Boolean);
  if (vbarBox.visible && vbar) want.push(vbar);
  else if (vbar && cv.children.includes(vbar)) cv.removeChildView(vbar);
  if (noteBox.visible) want.push(note);
  else if (cv.children.includes(note)) cv.removeChildView(note);
  // Re-adding a view moves it to the top and repaints it: only do it when the order is wrong.
  const kids = cv.children.filter((v) => want.includes(v));
  if (kids.length === want.length && kids.every((v, i) => v === want[i])) return;
  for (const v of want) cv.addChildView(v);
}

module.exports = { take,
  PANE_DAY, paneKept, paneSaid, signHeld, handsOf, paneHands, paneMine, paneTab, paneFresh, sideHidden, setSideHidden, bare, pageBounds,
  layout, paneNow, paneSite, farSite, siteOpened, siteGone, farUrl, radii, round, setBounds, drawnFar, outOfPane, placePane,
  floatOwner, placeFloat, awayWins, sendAway, reveal, onStage, behind, showTab, showUse, beside, paneNew, placeNote, placeVbar,
  sendVbar, vbarCommand, winDrag, stack };
