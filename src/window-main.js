'use strict';
const SCR = require('./screens');
const SHUT = require('./shut');
const ASKQUIT = require('./ask-quit');
const { app, nativeTheme, session, systemPreferences, Menu, BaseWindow, WebContentsView, globalShortcut } = require('electron');
const fs = require('fs');
const { linkBare } = require('./link');
const { LIGHTS } = require('./lights');
const UNSEEN = require('./unseen');
const path = require('path');
const USE = require('./usage');
const COMINGS = require('./comings');
const { PARTITION, TabManager } = require('./tabs');
const { parseLink } = require('./share');
const CHROME = require('./chrome');
const { hang: HANG } = require('./terminal');
// Handed in (main.js, give):
//   asks-main: prompt answer syncCards inCall
//   commands-main: command
//   devices-main: notesAgain
//   farsign-main: needsAll
//   ground: trace isQuitting send AGENT_LABEL allTabs sendNote sendPages pushState file isTask writeJson ROOT cmdScope param
//     RADIUS HOME wsNow prompts isComingBack setGoesAway calling setQuitting signIns
//   instructions-main: shorts shortOff
//   layout-main: sideHidden setSideHidden layout stack farUrl paneNow siteOpened reveal awayWins siteGone placePane
//   made-main: openHome
//   mail-main: mailNow
//   main: devices voice settings guests conns touchID DID stillKid visits apps
//   messages-main: sendNowAt
//   passkeys-main: passkeyCard pylonPasskey
//   projects-main: productsNow
//   run-main: taskRunners
//   saveforms-main: pendingForms checkPending
//   serve-main: designShell
//   share-main: shareNow offerShare connectPage
//   sites-main: allStores readySession learnIcon learnHome
//   state-main: atWork
//   tabs-main: stripTabs selectTab openSettings newTab addConn closeTab holdOver isHeld onShown srcOf keysHere along
//   taskview-main: taskPages
//   terminal-main: terms
//   test-main: shownWin
//   voice-main: voicePhoneNow voiceAtNow setVoiceAt
//   workspaces-main: WS useWs
let devices, trace, shownWin, isQuitting, WS, voicePhoneNow, voiceAtNow, voice, send, settings, atWork, guests, AGENT_LABEL,
  sideHidden, needsAll, allTabs, sendNote, sendPages, pushState, allStores, mailNow, conns, file, prompt, answer, stripTabs,
  selectTab, openSettings, newTab, closeTab, command, setSideHidden, isTask, writeJson, notesAgain, ROOT, designShell, layout,
  stack, farUrl, readySession, cmdScope, paneNow, holdOver, isHeld, onShown, syncCards, learnIcon, touchID, passkeyCard,
  pylonPasskey, pendingForms, checkPending, learnHome, shareNow, offerShare, connectPage, srcOf, siteOpened, param, taskPages,
  reveal, keysHere, along, openHome, awayWins, siteGone, placePane, RADIUS, HOME, useWs, wsNow, setVoiceAt, prompts, inCall,
  isComingBack, setGoesAway, DID, calling, taskRunners, sendNowAt, setQuitting, shorts, shortOff, stillKid, signIns, visits,
  productsNow, terms, addConn, apps;
function take(o) {
  ({ devices = devices, trace = trace, shownWin = shownWin, isQuitting = isQuitting, WS = WS, voicePhoneNow = voicePhoneNow,
    voiceAtNow = voiceAtNow, voice = voice, send = send, settings = settings, atWork = atWork, guests = guests,
    AGENT_LABEL = AGENT_LABEL, sideHidden = sideHidden, needsAll = needsAll, allTabs = allTabs, sendNote = sendNote,
    sendPages = sendPages, pushState = pushState, allStores = allStores, mailNow = mailNow, conns = conns, file = file,
    prompt = prompt, answer = answer, stripTabs = stripTabs, selectTab = selectTab, openSettings = openSettings, newTab = newTab,
    closeTab = closeTab, command = command, setSideHidden = setSideHidden, isTask = isTask, writeJson = writeJson,
    notesAgain = notesAgain, ROOT = ROOT, designShell = designShell, layout = layout, stack = stack, farUrl = farUrl,
    readySession = readySession, cmdScope = cmdScope, paneNow = paneNow, holdOver = holdOver, isHeld = isHeld, onShown = onShown,
    syncCards = syncCards, learnIcon = learnIcon, touchID = touchID, passkeyCard = passkeyCard, pylonPasskey = pylonPasskey,
    pendingForms = pendingForms, checkPending = checkPending, learnHome = learnHome, shareNow = shareNow, offerShare = offerShare,
    connectPage = connectPage, srcOf = srcOf, siteOpened = siteOpened, param = param, taskPages = taskPages, reveal = reveal,
    keysHere = keysHere, along = along, openHome = openHome, awayWins = awayWins, siteGone = siteGone, placePane = placePane,
    RADIUS = RADIUS, HOME = HOME, useWs = useWs, wsNow = wsNow, setVoiceAt = setVoiceAt, prompts = prompts, inCall = inCall,
    isComingBack = isComingBack, setGoesAway = setGoesAway, DID = DID, calling = calling, taskRunners = taskRunners,
    sendNowAt = sendNowAt, setQuitting = setQuitting, shorts = shorts, shortOff = shortOff, stillKid = stillKid,
    signIns = signIns, visits = visits, productsNow = productsNow, terms = terms, addConn = addConn, apps = apps } = o);
}

// The note: a card in the top right of the page (approvals, sign-ins, saving to the vault).
const NOTE_W = 320, NOTE_ASK_W = 440, NOTE_PAD = 16, NOTE_INSET = 12;
// The device whose screen this is (screens.js); none: this Mac's own.
const usedThere = () => SCR.now().seat;
// The window's size as Pylon lays it out: a device's, for its screen.
const winSize = () => (usedThere() ? usedThere().size : win && !win.isDestroyed() ? win.getContentSize() : [0, 0]);

// This Pylon to the front: in place of another Mac's shown here; used from another Mac, it's there already.
function bringUp() { if (usedThere()) return; if (devices && devices.there) { devices.showHere().catch((e) => console.error('Devices:', e.message)); return; } if (devices) devices.notShown(); openUp(win); }
function openUp(w) { if (SHUT.is) { SHUT.seen(win); trace('window', 'open again'); } w.show(); w.focus(); }
// Closed (src/shut.js): only hidden, and Pylon goes on. What needs the user here ends as it did when closing was quitting:
// the call, the other Mac's Pylon shown in it (it's free again for whoever is there), a video that would go on unseen.
function shutWindow() {
  const w = shownWin();
  // (Hidden in full screen, macOS leaves its space there, black.)
  if (w.isFullScreen()) { w.once('leave-full-screen', () => setImmediate(() => { if (!w.isDestroyed() && !isQuitting()) shutWindow(); })); w.setFullScreen(false); return; }
  SHUT.set(true);
  trace('window', 'closed');
  w.hide();
  saysItStays();
  leaveHere().catch((e) => console.error('Closing the window:', e.message));
  for (const B of WS.values()) if (B.sheets && B.sheets.unsaved().length) B.sheets.saveAll().catch((e) => console.error('Saving the sheets:', e.message));
  for (const t of SCR.here.tabs.all()) if (!t.away && !t.far && !t.wc.isDestroyed() && t.wc.isCurrentlyAudible()) pauseMedia(t.wc);
  if (devices.there) devices.leave().catch((e) => console.error('Devices:', e.message));
}
function pauseMedia(wc) { for (const f of wc.mainFrame.framesInSubtree) f.executeJavaScript("document.querySelectorAll('video, audio').forEach((m) => m.pause())").catch(() => { /* gone meanwhile */ }); }
// What's typed here is saved, the call ends.
async function leaveHere() {
  await SCR.here.run(async () => {
    if (!voicePhoneNow() && voiceAtNow() === SCR.here) { if (voice) voice.stop(); send('voice-toggle', { stop: true }); }
    await Promise.all(tabs.all().filter((t) => t.unsaved).map((t) => tabs.leave(t)));
  });
}
// The first time ever: that it goes on, and where.
function saysItStays() {
  if (settings.get('closedOnce')) return;
  settings.set('closedOnce', true);
  try {
    const n = require('./notify').notify({ title: 'Pylon is still running', body: atWork() ? 'Your agents go on. Pylon is in the menu bar.' : 'Pylon is in the menu bar.' });
    n.on('click', openAgain);
    n.show();
    stillSaid = n; // (one nobody holds on to loses its click)
  } catch (e) { console.error('A notification:', e.message); }
}
let stillSaid = null;
// ⌘Q and the menu bar's Quit. Every other way (an update, macOS logging out or shutting down, its Dock menu, which macOS
// tells apart from those in no sure way) quits without a question: none of them may be held up.
async function askQuit() {
  const w = ASKQUIT.words(atWork(), guests ? guests.here() : []);
  if (w && !(await (testQuit ? testQuit(w) : ASKQUIT.ask(w)))) { if (!SHUT.is) shutWindow(); return; }
  app.quit();
}
let testQuit = null; // a test's answer, in place of the alert
const setTestQuit = (v) => { testQuit = v; };
// Opened again, as it was: on the other Mac's Pylon when it showed that.
function openAgain() {
  if (!win || win.isDestroyed()) return;
  if (devices && devices.began && devices.reopen()) return;
  const w = shownWin();
  if (w.isMinimized()) w.restore();
  openUp(w);
}

/* ---------- Appearance ---------- */
const dark = () => nativeTheme.shouldUseDarkColors;
const pageBg = () => (dark() ? '#131316' : '#FFFFFF');
function prefs() { return { svcOpen: settings.get('svcOpen') || {}, uiText: settings.get('uiText'), dark: dark(), agent: settings.get('agent'), agentName: AGENT_LABEL[settings.get('agent')], panelHidden: sideHidden(), needs: needsAll().length }; }
// Behind the window's layer: the panel's color, so the edges around the page card match it.
const frameBg = () => (dark() ? '#121215' : '#F1F1EE');
function applyAppearance() {
  if (!devices || !devices.there) nativeTheme.themeSource = settings.get('theme');
  if (devices) for (const s of devices.home.seated()) s.out('theme', { t: settings.get('theme') });
  if (SCR.here.win) SCR.here.win.setBackgroundColor(frameBg());
  for (const t of allTabs()) t.view.setBackgroundColor(tabBg(t.wc.getURL()));
  SCR.each(() => { send('prefs', prefs()); sendNote('prefs', prefs()); });
  sendPages('settings', settings.all);
  pushState();
}
const tabBg = (url) => (/^browser:/.test(String(url || '')) ? pageBg() : '#FFFFFF');

async function clearData(what) {
  const stores = allStores().map((p) => session.fromPartition(p));
  if (what === 'cache') { for (const ses of stores) await ses.clearCache(); return 'Cleared the cache.'; }
  if (what === 'cookies') { await mailNow().everyOut(async () => { for (const ses of stores) await ses.clearStorageData({ storages: ['cookies'] }); }); for (const c of conns.list()) if (c.kind === 'web') conns.setState(c.id, { state: '', note: 'Signed out' }); pushState(); return 'Signed out of every website.'; }
  if (what === 'storage') { for (const ses of stores) await ses.clearStorageData({ storages: ['localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'websql'] }); return `Cleared what sites keep on ${require('./where').HERE}.`; }
  // Settings › Privacy: two at once.
  if (what === 'browsing') { await clearData('storage'); await clearData('cache'); return 'Cleared browsing data.'; }
  if (what === 'seen') { await clearData('shots'); await clearData('activity'); return 'Cleared what agents saw.'; }
  if (what === 'shots') { fs.rmSync(file('screenshots'), { recursive: true, force: true }); return 'Deleted the screenshots agents took.'; }
  if (what === 'activity') { fs.rmSync(file('activity.jsonl'), { force: true }); return 'Cleared the activity log.'; }
  throw new Error('Nothing called ' + what);
}
// Touch ID is on the Mac that has everything. Used from another one, a card there says so, with a way out.
async function touchId(reason, tab) {
  if (!usedThere()) { await systemPreferences.promptTouchID(reason); return true; }
  let close = () => {};
  const not = new Promise((res) => { const id = prompt({ tab: tab || '', type: 'approve', tone: 'needs', from: 'Touch ID', state: '', title: `${reason[0].toUpperCase() + reason.slice(1)} needs Touch ID on ${devices.name()}.`, detail: 'The request waits there.', buttons: [{ id: 'no', label: 'Not now' }] }, () => res(false)); close = () => answer(id, null); });
  try { return await Promise.race([systemPreferences.promptTouchID(reason).then(() => true, () => false), not]); } finally { close(); }
}
// Showing a saved secret asks for Touch ID (or the Mac's password) first, where the Mac can.
async function confirmOwner(reason) {
  if (process.platform !== 'darwin') throw new Error('This Pylon runs on a server, which can’t check that it’s you. So saved secrets can’t be shown or copied here yet.');
  try { if (systemPreferences.canPromptTouchID()) return await touchId(reason); } catch (e) { return false; }
  return true;
}

// The menu bar's commands are for the Pylon that's shown: another Mac's gets them over the connection.
const menuActs = new Map(); // 'File/New Tab' → what it does here
function menuGo(menu, label) { if (devices && devices.there) devices.there.tell('menu', { path: [menu, label] }); else { const f = menuActs.get(menu + '/' + label); if (f) f(); } }
function buildMenu() {
  const tabAt = (i) => () => { const list = stripTabs(); const v = list[i === 9 ? list.length - 1 : i - 1]; if (v) selectTab(v.id); };
  const zoomBy = (d) => () => { const t = tabs.active; if (t && !t.isInternal()) t.wc.setZoomLevel(t.wc.getZoomLevel() + d); };
  const template = [
    { label: app.name, submenu: [
      { role: 'about' }, { type: 'separator' },
      { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => openSettings('') },
      { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { label: 'Quit Pylon', accelerator: 'CmdOrCtrl+Q', here: true, click: askQuit },
    ] },
    { label: 'File', submenu: [
      { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: newTab },
      { label: 'Add Connection…', accelerator: 'Shift+CmdOrCtrl+N', click: addConn },
      { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => tabs.active && closeTab(tabs.active.id) },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      { label: 'Go to an Address', accelerator: 'CmdOrCtrl+L', click: () => { ui.webContents.focus(); send('focus-address'); } },
      { type: 'separator' },
      { label: 'Back', accelerator: 'CmdOrCtrl+[', click: () => command('back') },
      { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: () => command('forward') },
      { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => command('reload') },
      { type: 'separator' },
      { label: 'Hide or Show Side Panel', accelerator: 'CmdOrCtrl+\\', click: () => setSideHidden(!sideHidden()) },
      { label: 'Talk to Pylon', id: 'talk', accelerator: 'Alt+Space', registerAccelerator: false, click: () => send('voice-toggle', {}) },
      { label: 'Expand Panel', accelerator: 'Shift+CmdOrCtrl+\\', click: () => { const a = tabs.active; if (a && isTask(a) && !a.wc.isDestroyed()) a.wc.send('page:pane', { act: 'expand' }); } },
      { type: 'separator' },
      { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: zoomBy(0.5) },
      { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: zoomBy(-0.5) },
      { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => { const t = tabs.active; if (t && !t.isInternal()) t.wc.setZoomFactor(settings.get('pageZoom') / 100); } },
      { type: 'separator' },
      { label: 'Developer Tools for This Tab', accelerator: 'Alt+CmdOrCtrl+I', click: () => tabs.active && tabs.active.wc.toggleDevTools() },
      { label: 'Developer Tools for the Window', accelerator: 'Alt+Shift+CmdOrCtrl+I', click: () => ui.webContents.openDevTools({ mode: 'detach' }) },
    ] },
    { label: 'Window', submenu: [
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ label: i === 9 ? 'Last Tab' : `Tab ${i}`, accelerator: `CmdOrCtrl+${i}`, click: tabAt(i) })),
      { type: 'separator' }, { role: 'minimize' }, { role: 'zoom' },
      ...(devices && devices.data.homes.length ? [{ type: 'separator' }, ...devices.data.homes.map((h) => ({ label: `Use ${h.name}’s Pylon`, here: true, type: 'radio', checked: !!devices.there && devices.there.home.id === h.id, click: () => devices.show(h.id) })),
        { label: 'Use This Mac’s Pylon', here: true, type: 'radio', checked: !devices.there, click: () => devices.showHere() }] : []),
    ] },
  ];
  menuActs.clear();
  for (const m of template) for (const it of m.submenu || []) {
    if (!it.click || it.here) continue;
    const name = m.label, label = it.label;
    // (Pylon's menus are there without its window too: what they do shows in it. Closing a tab unseen does nothing.)
    const act = it.click;
    it.click = () => { if (SHUT.is && !usedThere()) { if (label === 'Close Tab') return; openAgain(); if (SHUT.is) return; } act(); };
    menuActs.set(name + '/' + label, it.click);
    if (!/^Developer Tools/.test(label)) it.click = () => menuGo(name, label);
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  talkKeys();
}
// ⌥Space, from anywhere on the Mac: talk to Pylon, or stop. While they can't talk (no ChatGPT), other apps have it and the
// menu's is gray. Another Mac's Pylon shown here says itself whether it can. can: left out, as it was.
let canTalk = false, spaceOn = false;
function talkKeys(can) {
  if (can !== undefined) canTalk = can;
  const on = canTalk || !!(devices && devices.there) || !!voice && voice.state() !== 'off', m = Menu.getApplicationMenu(), it = m && m.getMenuItemById('talk');
  if (it) it.enabled = on;
  try {
    if (on && !spaceOn) spaceOn = globalShortcut.register('Alt+Space', () => menuGo('View', 'Talk to Pylon')); // (false: another app has it)
    else if (!on && spaceOn) { globalShortcut.unregister('Alt+Space'); spaceOn = false; }
  } catch (e) { /* taken */ }
}

let saveTimer = null;
function saveSession() {
  if (SCR.now() !== SCR.here) return; // a device's tabs last as long as Pylon runs
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const at = (t) => settings.bare(linkBare(t.wc.getURL() || t.wanted || '')); // (no address of its own until its page answers)
    const list = tabs.all().map((t) => ({ url: at(t), conn: t.agentTab ? t.conn || '' : '', src: t.src || '', ...(t.asks || t.private ? { asks: true } : {}) }))
      .filter((x) => x.url && !x.url.startsWith('data:') && x.url !== 'about:blank' && !/^browser:\/\/(task|file|hooks|access|theirs)\//.test(x.url) && !/^browser:\/\/memo\/\?agent=|^browser:\/\/files\/.*[?&]of=/.test(x.url));
    const active = Math.max(0, list.findIndex((x) => tabs.active && x.url === at(tabs.active)));
    writeJson('session.json', { v: 2, tabs: list, active });
  }, 500);
}
const toast = (text) => prompt({ type: 'ack', tone: 'done', from: '', state: '', title: text, detail: '', buttons: [{ id: 'ok', label: 'OK', primary: true }], fade: true }, () => {});
const openWindow = (S) => S.run(() => windowIn(S));
function windowIn(S) {
  const seat = S.seat;
  win = new BaseWindow({
    width: 1440, height: 900, minWidth: 960, minHeight: 600, title: 'Pylon',
    backgroundColor: frameBg(), titleBarStyle: 'hiddenInset', trafficLightPosition: LIGHTS, show: !seat && !UNSEEN.on && !SHUT.is,
  });
  if (!seat && UNSEEN.on && !SHUT.is) win.show();
  // Pylon's own panel, cards and voice bar: one that crashes opens again, or it'd be gone until Pylon restarts.
  const whose = seat ? { query: { device: seat.id } } : {}; // (tells its copies from this Mac's own)
  const layer = (partition) => {
    const v = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, ...(partition ? { partition } : {}) } });
    if (seat) devices.home.owns(v.webContents, seat);
    v.webContents.on('render-process-gone', (e, d) => {
      if (d.reason === 'clean-exit') return;
      console.error(`Pylon's own page crashed (${d.reason}):`, path.basename(v.webContents.getURL()));
      // The cards it had on show come back with it.
      if (v === S.note) v.webContents.once('did-finish-load', () => S.run(notesAgain));
      setTimeout(() => { if (!v.webContents.isDestroyed()) { if (v.webContents.getURL()) v.webContents.reload(); else if (v.load) v.load(); } }, 500);
    });
    // What goes wrong in it is in the log too: from afar (pyl remote) there's no other way to know.
    v.webContents.on('console-message', (e, level, text, line, src) => { if (level >= 3) USE.inPage(src || v.webContents.getURL(), line, text); if (level >= 3) console.error(`Pylon's own page ${path.basename(String(src || v.webContents.getURL()).split('?')[0])}:${line}: ${String(text).slice(0, 1000)}`); });
    return v;
  };
  // One of them that never arrives left Pylon with an empty side panel until it was opened again (seen after an
  // update, on a Mac where every other page loaded): not here in 5 s, it's loaded again, then in a new process, then
  // anew where Pylon's other pages are (anew: in their session, by their way, internal's shell).
  const loads = (v, name, anew) => {
    const wc = v.webContents, at = Date.now();
    let here = false, tries = 0, timer = null;
    v.load = () => { if (!wc.isDestroyed()) (anew ? wc.loadFile(path.join(ROOT, 'ui', name), whose) : wc.loadURL(`browser://shell/${name}${seat ? `?device=${encodeURIComponent(seat.id)}` : ''}`)).catch((e) => { if (!here && !/ERR_ABORTED/.test(e.message)) console.error(`Pylon's own page ${name}:`, e.message); }); };
    const look = () => {
      if (here || wc.isDestroyed() || isQuitting()) return;
      USE.crashed('window', 'page-stuck');
      if (++tries > 3) { console.error(`Pylon's own page ${name} doesn't load: given up after ${tries - 1} tries`); return; }
      let p = null; try { const pid = wc.getOSProcessId(); p = pid ? app.getAppMetrics().find((x) => x.pid === pid) : null; } catch (e) { /* none */ }
      console.error(`Pylon's own page ${name} hasn't loaded after ${Math.round((Date.now() - at) / 1000)} s (${p ? `its process runs, cpu ${Math.round(p.cpu.percentCPUUsage)}%` : 'it has no process'}, ${wc.isLoading() ? 'loading' : 'not loading'}): ${tries === 1 ? 'loading it again' : tries === 3 && anew ? 'made anew' : 'again, in a new process'}`);
      wc.stop();
      if (tries === 3 && anew) { anew(); return; }
      if (tries > 1 && p) wc.forcefullyCrashRenderer(); // (loaded again once that's gone, above)
      else v.load();
      timer = setTimeout(look, 3000);
    };
    wc.on('dom-ready', () => { if (!here && tries) trace('own page', name, `here at try ${tries + 1}`); if (!here && !anew) trace('own page', name, 'here, made anew'); here = true; clearTimeout(timer); });
    v.load();
    timer = setTimeout(look, 5000);
  };
  // (What a view's own events do is this screen's too: they come from outside any.)
  const styled = (v) => v.webContents.on('dom-ready', () => S.run(() => designShell(v.webContents)));
  const own = (name, put, ready) => {
    const make = (partition, anew) => {
      const v = layer(partition);
      v.setBackgroundColor('#00000000');
      v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      v.webContents.on('will-navigate', (e) => e.preventDefault());
      styled(v); ready(v); put(v);
      loads(v, name, anew);
      return v;
    };
    const v = make('', () => S.run(() => {
      const at = win.contentView.children.indexOf(v), n = make(PARTITION);
      n.setBounds(v.getBounds()); n.setVisible(v.getVisible());
      if (at >= 0) { win.contentView.removeChildView(v); win.contentView.addChildView(n, at); }
      v.webContents.close();
      layout(); stack(); pushState();
    }));
  };
  own('index.html', (v) => { ui = v; }, (v) => v.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) S.run(() => tabs.open(url)); return { action: 'deny' }; }));
  win.contentView.addChildView(ui);
  own('note.html', (v) => { v.webContents.once('did-finish-load', () => S.run(notesAgain)); note = v; }, () => {}); // (with the cards said before it was there: at the start, and made anew)
  own('voicebar.html', (v) => { vbar = v; }, (v) => v.setBounds({ x: 0, y: 0, width: 900, height: 120 })); // room to measure itself before it shows

  const opts = {
    prefix: seat ? `d${seat.id}-` : 't',
    made: (wc) => { if (seat) devices.home.owns(wc, seat); },
    webAs: seat ? (url, t) => farUrl(url, (t.src && conns.get(t.src)) || conns.forUrl(url)) : null,
    partitionOf: (id) => conns.partitionOf(id),
    storeOf: (url) => (apps && /^app:/i.test(String(url)) ? S.run(() => apps.storeOf(url, seat ? seat.id : '')) : ''),
    onSession: readySession,
    // An agent's command for a task (pyl) never changes the tab on show, whatever it opens: its
    // pages land beside its task. Only the user does (or Pylon, when the one on show closes).
    mayShow: (t) => { const s = cmdScope.getStore(); if (!s || !s.task) return true; trace('stay ' + s.task, 'kept the screen as it was', t ? t.url || t.wc.getURL() : ''); return false; },
    onScreen: (t) => t.away || tabs.active === t || paneNow() === t,
    onChange: () => pushState(),
    onSelect: (t, was) => holdOver(t, was),
    stays: (t) => isHeld(t),
    onActivate: () => { onShown(); syncCards(); layout(); stack(); pushState(); },
    onNavigate: () => { saveSession(); layout(); },
    onFavicon: (url, fav) => { settings.favicon(url, fav); const c = conns.forUrl(url); if (c) learnIcon(c, url).catch(() => {}); },
    onPasskey: (t, m) => (touchID ? passkeyCard(t, m.kind) : pylonPasskey(t, m).catch((e) => console.error('Passkey:', e))),
    onLoaded: (t) => { if (pendingForms.has(t.id)) setTimeout(() => checkPending(t, false), 600); learnHome(t); if (shareNow() && parseLink(t.wc.getURL())) offerShare(t.wc.getURL()); else if (devices && devices.began) connectPage(t, t.wc.getURL()); },
    onVisit: (url, title) => {
      settings.visit(url, title);
      if (title === undefined && /^https?:/.test(url)) for (const t of tabs.all()) if (t.wc.getURL() === url && t.wc.getZoomLevel() === 0) t.wc.setZoomFactor(settings.get('pageZoom') / 100);
    },
    background: (url) => tabBg(url),
    inherit: (opener) => { const s = srcOf(opener); return conns.get(s) ? s : ''; },
    // A popup or new tab from a page beside the open task (a "Continue with Google" sign-in, a
    // link that opens a new tab) stays beside the task, as another of its pages.
    place: (t, opener) => {
      if (!seat) siteOpened(t, opener);
      const a = tabs.active;
      if (!a || !isTask(a) || !pane || !pane.open || pane.owner !== a.id) return false;
      const task = conns.task(param(a, 'id'));
      const root = opener.paneOf ? tabs.get(opener.paneOf) : opener;
      if (!task || !root || !taskPages(task).pages.some((p) => p.tab === root.id)) return false;
      t.paneOf = root.id;
      return true;
    },
    // (From a click of theirs in that page, the keyboard goes along; and back again when it closes, below.)
    onPlaced: (t) => { const o = tabs.get(t.openedBy), along = o && lastFocus === o.wc && !o.byAgent(); reveal(t); pushState(); if (along) keysHere(t); },
    // A page that crashed loads again, and Chromium gives it the keyboard for that: back to where it was.
    onBack: (t) => { const was = lastFocus; return () => { if (was === t.wc) keysHere(t); else if (lastFocus === t.wc && was && !was.isDestroyed()) was.focus(); }; },
    along: (t, fn) => along(t, fn),
    onEmpty: () => openHome(),
    // One of those closed (a sign-in popup closes itself when it's done): back to its page.
    onAway: (t) => { const w = awayWins.get(t.id); if (w && !w.isVisible()) w.showInactive(); },
    onClosed: (t) => {
      const aw = awayWins.get(t.id);
      if (aw) { awayWins.delete(t.id); aw.destroy(); }
      if (!seat) siteGone(t);
      else { const h = t.site && SCR.here.tabs.get(t.site); if (h && h.forTab === t.id && !h.agentTab) SCR.here.run(() => tabs.close(h.id)); }
      setImmediate(syncCards);
      if (!pane || pane.tab !== t.id || !t.paneOf || !tabs.get(t.paneOf)) return;
      const a = tabs.get(pane.owner), back = lastFocus === t.wc;
      pane.tab = t.paneOf;
      if (a && !a.wc.isDestroyed()) a.wc.send('page:pane', { tab: t.paneOf });
      setImmediate(() => { placePane(); stack(); if (back) keysHere(paneNow()); });
    },
    radius: RADIUS,
    home: HOME,
  };
  // Each is called from a page's events, or whatever used the tabs: always in this screen.
  for (const [k, f] of Object.entries(opts)) if (typeof f === 'function') opts[k] = (...a) => S.run(() => f(...a));
  tabs = new TabManager(Object.assign(opts, { win, touchID }));
}
// A device's, when it first uses this Pylon: at home, in the workspace this Mac shows.
function openScreen(S) {
  openWindow(S);
  S.run(() => { useWs(wsNow()); openHome(); layout(); stack(); });
  pushState();
}
// Disconnected: its pages close.
function closeScreen(S) {
  if (voice && voiceAtNow() === S) { if (!voicePhoneNow()) voice.stop(); setVoiceAt(SCR.here); }
  for (const [id, e] of [...prompts]) if (e.of === S) S.run(() => answer(id, null));
  S.run(() => {
    const own = [ui, note, vbar, floatView].filter(Boolean), l = tabs.all().slice();
    for (const t of l) { try { if (t.wc.debugger.isAttached()) t.wc.debugger.detach(); } catch (e) { /* ignore */ } if (!t.wc.isDestroyed()) t.wc.close(); }
    for (const v of own) if (!v.webContents.isDestroyed()) v.webContents.close();
    if (!win.isDestroyed()) win.destroy();
  });
}
// Logging out, a restart or shutting down: macOS waits for every app, so what's typed is saved, and nothing else waited for.
let goingOff = false;
app.whenReady().then(() => require('electron').powerMonitor.on('shutdown', () => { goingOff = true; }));
app.on('window-all-closed', () => app.quit());
let leftSaved = false;
const leftSavedNow = () => leftSaved;
process.on('exit', () => { if (conns) try { conns.closeTasks(); } catch (e) { /* as it was */ } });
app.on('before-quit', (e) => {
  // Something typed and not saved yet: saved first, then Pylon quits.
  const T = devices && !leftSaved ? devices.there : null;
  const used = !!devices && !leftSaved && devices.home.seated().length > 0;
  const un = tabs && !leftSaved ? tabs.all().filter((t) => t.unsaved).concat([...tabs.leaving]) : [];
  const books = leftSaved ? [] : [...WS.values()].map((B) => B.sheets).filter((s) => s && s.unsaved().length);
  const talks = !leftSaved && inCall();
  // The agents go on without it: what they have Pylon do at this moment is done first (one that waits for the user isn't: it asks again).
  if (isComingBack()) setGoesAway(true);
  const doing = isComingBack() && !leftSaved && DID && (DID.busy() || calling.size) ? [new Promise((ok) => { const from = Date.now(), t = setInterval(() => { if ((DID.busy() || calling.size) && Date.now() - from < 14000) return; clearInterval(t); setTimeout(ok, 100); }, 50); })] : [];
  const near = !leftSaved && !!devices && COMINGS.any(); // (whoever is connected hears that it goes)
  if (un.length || books.length || T || used || talks || doing.length || near) {
    e.preventDefault();
    leftSaved = true;
    // A call ends first, and the phone hears so: its sound goes past Pylon, and would go on without it.
    const hung = talks ? [Promise.race([voice.stop('quit'), new Promise((r) => setTimeout(r, 1500))]).then(() => new Promise((r) => setTimeout(r, voicePhoneNow() ? 700 : 0)))] : [];
    Promise.race([Promise.all(hung.concat(doing, un.map((t) => tabs.leave(t)), books.map((s) => s.saveAll()), T ? [T.end()] : [], used ? [devices.home.quit().then(() => Promise.all([...WS.values()].map((B) => B.sheets && B.sheets.unsaved().length && B.sheets.saveAll())))] : [])), new Promise((r) => setTimeout(r, goingOff ? 3000 : 15000))]).finally(() => COMINGS.quit().finally(() => app.quit()));
    return;
  }
  SHUT.quits(isComingBack());
  ASKQUIT.gone();
  if (voice) voice.quit();
  try { globalShortcut.unregisterAll(); } catch (e) { /* not ready */ }
  // Stopped by the user a moment ago: it stays stopped, though its agent hasn't ended yet.
  for (const [id, r] of taskRunners) if (r.busy && r.stopped && !sendNowAt.has(id)) conns.updateTask(id, { status: 'stopped' });
  setQuitting(true);
  for (const id of [...shorts.keys()]) shortOff(id);
  if (stillKid) stillKid.stop();
  for (const B of WS.values()) try { B.hooks.flush(); } catch (e) { console.error('Hooks:', e.message); }
  for (const [id, r] of taskRunners) {
    if (isComingBack() && r.proc && r.proc.leave && !r.stopped) { r.proc.leave(); continue; }
    r.stop();
    if ((conns.task(id) || {}).run) conns.updateTask(id, { run: '' }); // (cut off, as the next start finds it)
  }
  if (conns) try { conns.closeTasks(); } catch (e) { console.error('Saving tasks:', e.message); }
  USE.save();
  for (const s of Object.values(signIns)) s.quit();
  if (guests) guests.quit();
  if (visits) visits.quit();
  if (productsNow()) productsNow().stopAll();
  CHROME.doneAll();
  for (const tm of terms.values()) if (tm.proc) tm.proc.kill(HANG);
});

module.exports = { take,
  NOTE_W, NOTE_ASK_W, NOTE_PAD, NOTE_INSET, usedThere, winSize, bringUp, shutWindow, leaveHere, askQuit, setTestQuit, openAgain,
  pageBg, prefs, frameBg, applyAppearance, tabBg, clearData, touchId, confirmOwner, menuActs, menuGo, buildMenu, talkKeys, toast,
  openWindow, openScreen, closeScreen, leftSavedNow };
