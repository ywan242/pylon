'use strict';
const USE = require('./usage');
const M = require('./meter');
const SCR = require('./screens');
const SHUT = require('./shut');
const { app } = require('electron');
const { PARTITION } = require('./tabs');
const PP = require('./phone-page');
const SERVER = require('./on-server');
const { makeKeys } = require('./on-server-keys');
const { makeAi } = require('./home-ai');
const ACCOUNT = require('./account-main');
// Handed in (main.js, give):
//   ai-main: agentStatus installed
//   asks-main: syncCards outside setTouchedAt touched seenTask
//   commands-main: command noteCommand
//   comments-main: commentOver commentOverCommand
//   ground: TEST_COPY wsNow kindOf prompts sendNote file RELAY pushState sendPages RADIUS isTask signIns
//   improve-main: pylonReport pylonRemote
//   layout-main: vbarCommand floatOwner paneSite paneNow round layout stack radii
//   main: devices apps settings mcp workspaces
//   moving-main: moveAnswer movePage
//   notify-main: macIdle
//   operate-main: uiAsked
//   pages-commands: pageCommand
//   passkeys-main: mayUse
//   phone-main: forPhones
//   serve-main: designCss internal watchDesign
//   share-main: linkJoin
//   shelf-main: shelfStale
//   sites-main: sealer
//   state-main: stateSaid
//   tabs-main: connOfTab setKeysFrom giveKeys wentIn closeTab openPage
//   test-main: testCommand
//   window-main: usedThere buildMenu toast leaveHere shutWindow pageBg openScreen closeScreen
//   workspaces-main: pageWs useWs
let TEST_COPY, testCommand, devices, linkJoin, usedThere, uiAsked, apps, stateSaid, command, noteCommand, vbarCommand,
  commentOver, commentOverCommand, floatOwner, pageWs, wsNow, pageCommand, useWs, kindOf, prompts, sendNote, syncCards, file,
  sealer, settings, RELAY, pushState, sendPages, mcp, buildMenu, toast, forPhones, leaveHere, shutWindow, outside, pageBg,
  designCss, paneSite, connOfTab, macIdle, paneNow, round, RADIUS, layout, stack, radii, internal, setKeysFrom, workspaces,
  openScreen, watchDesign, giveKeys, closeScreen, wentIn, setTouchedAt, touched, seenTask, shelfStale, pylonReport, pylonRemote,
  closeTab, isTask, agentStatus, installed, signIns, openPage, moveAnswer, movePage, mayUse;
function take(o) {
  ({ TEST_COPY = TEST_COPY, testCommand = testCommand, devices = devices, linkJoin = linkJoin, usedThere = usedThere,
    uiAsked = uiAsked, apps = apps, stateSaid = stateSaid, command = command, noteCommand = noteCommand,
    vbarCommand = vbarCommand, commentOver = commentOver, commentOverCommand = commentOverCommand, floatOwner = floatOwner,
    pageWs = pageWs, wsNow = wsNow, pageCommand = pageCommand, useWs = useWs, kindOf = kindOf, prompts = prompts,
    sendNote = sendNote, syncCards = syncCards, file = file, sealer = sealer, settings = settings, RELAY = RELAY,
    pushState = pushState, sendPages = sendPages, mcp = mcp, buildMenu = buildMenu, toast = toast, forPhones = forPhones,
    leaveHere = leaveHere, shutWindow = shutWindow, outside = outside, pageBg = pageBg, designCss = designCss,
    paneSite = paneSite, connOfTab = connOfTab, macIdle = macIdle, paneNow = paneNow, round = round, RADIUS = RADIUS,
    layout = layout, stack = stack, radii = radii, internal = internal, setKeysFrom = setKeysFrom, workspaces = workspaces,
    openScreen = openScreen, watchDesign = watchDesign, giveKeys = giveKeys, closeScreen = closeScreen, wentIn = wentIn,
    setTouchedAt = setTouchedAt, touched = touched, seenTask = seenTask, shelfStale = shelfStale, pylonReport = pylonReport,
    pylonRemote = pylonRemote, closeTab = closeTab, isTask = isTask, agentStatus = agentStatus, installed = installed,
    signIns = signIns, openPage = openPage, moveAnswer = moveAnswer,
    movePage = movePage, mayUse = mayUse } = o);
}

// What Pylon's pages ask: its own layer ('ui'), its pages ('page'), apps ('app'). From another Mac's
// Pylon shown here it goes to that Mac; from this one's copies while it's used there, nowhere (home.js).
function asked(ch, e, cmd, arg) {
  if (TEST_COPY && /^test-/.test(cmd)) return testCommand(cmd, arg);
  const T = devices && devices.there;
  if (T && ch === 'page' && /^site-/.test(cmd)) return T.site(e.sender, cmd, arg);
  const away = T && e.sender === T.over.webContents;
  if (T && T.owns(e.sender)) {
    if (/^away-/.test(cmd)) return awayCommand(e.sender, cmd);
    if (away) return null;
    if (ch === 'ui' && cmd === 'devices-menu') return devices.menu({ x: Number(arg && arg.x) || 0, y: Number(arg && arg.y) || 0 }, () => T.ask(e.sender, 'ui', 'devices-open').catch(() => {}));
    if (ch === 'ui' && cmd === 'device-join') return devices.join(String(arg || ''), () => e.sender.send('devices', { wait: true }));
    if (ch === 'ui' && cmd === 'device-join-end') return devices.joinEnd();
    if (ch === 'ui' && cmd === 'device-link-join') return linkJoin(arg);
    return T.ask(e.sender, ch, cmd, arg);
  }
  if (!e.there && devices && devices.home.asleep(e.sender)) return devices.home.unanswered();
  const bad = (err) => { USE.threw(err, Object.assign({ step: String(cmd).split('-').pop() }, ch === 'app' ? { area: 'apps' } : {})); throw err; };
  let r;
  try { r = M.time('ask ' + cmd, () => (screenOf(e.sender) || SCR.here).run(() => askedHere(ch, e, cmd, arg))); } catch (err) { return bad(err); }
  return r && typeof r.then === 'function' ? r.then(null, bad) : r;
}
// The screen a page of Pylon's is on.
function screenOf(wc) {
  const s = devices && devices.home.whose.get(wc.id);
  return s && s.screen ? s.screen : SCR.here;
}
const MOVES = /^move(s$|-)/; // (moving to another Pylon: moving-main.js)
function askedHere(ch, e, cmd, arg, judged) {
  const P = usedThere();
  if (P && P.agent && !judged) return uiAsked(P, ch, e, cmd, arg);
  if (ch === 'app') return apps ? apps.ipc(e, cmd, arg) : null;
  if (ch === 'ui') stateSaid.delete(e.sender);
  if (ch === 'ui' && MOVES.test(cmd)) return e.sender === ui.webContents ? movePage(cmd, arg) : null;
  if (ch === 'ui') return e.sender === ui.webContents ? command(cmd, arg) : e.sender === note.webContents ? noteCommand(cmd, arg) : vbar && e.sender === vbar.webContents ? vbarCommand(cmd, arg) : null;
  return pageAsked(e, cmd, arg);
}
// The page that says whose Pylon is shown where (ui/pages/away.html).
function awayCommand(wc, cmd) {
  const T = devices.there, over = T && wc === T.over.webContents;
  if (cmd === 'away-here' && over) T.again().catch((e) => console.error('Devices:', e.message)); // (a Pylon from before it could be used from several at once)
  else if (cmd === 'away-local' && over) devices.showHere();
  else if (cmd === 'away-back' && T) { const f = T.of(wc); if (f) T.tell('webback', { v: f.v }); }
  return true;
}
// Pylon's own pages, and only them: the request has to come from a tab showing browser://.
async function pageAsked(e, cmd, arg) {
  // The view a comment is written in speaks for the app's page it's laid over (commentWrite).
  const over = [...commentOver.values()].find((x) => x.wc === e.sender);
  if (over && e.senderFrame && !e.senderFrame.parent && /^browser:\/\/comment\//.test(e.senderFrame.url)) return commentOverCommand(over, cmd, arg);
  // The floating conversation speaks for the task page it floats over.
  const t = tabs.all().find((x) => x.wc === e.sender) || [...tabs.leaving].find((x) => x.wc === e.sender) || (floatView && e.sender === floatView.webContents ? floatOwner() : null);
  if (!t || !e.senderFrame || e.senderFrame.parent || !/^browser:\/\//.test(e.senderFrame.url)) throw new Error('Not allowed');
  if (MOVES.test(cmd)) return movePage(cmd, arg);
  // A page of another workspace: its apps for the part of the command that runs now.
  const w = pageWs(t);
  if (!w || w === wsNow()) return pageCommand(t, cmd, arg);
  useWs(w);
  try { return pageCommand(t, cmd, arg); } finally { useWs(wsNow()); }
}
// What devices.js needs of Pylon.
const shellFile = (wc) => (wc === ui.webContents ? 'index.html' : wc === note.webContents ? 'note.html' : 'voicebar.html');
const mineViews = (s) => s.run(viewsHere);
function viewsHere() {
  if (!ui) return [];
  const out = [ui, note, vbar].filter((v) => v && !v.webContents.isDestroyed()).map((v) => ({ wc: v.webContents, view: v, kind: 'shell', file: shellFile(v.webContents) }));
  if (tabs) for (const t of [...tabs.all(), ...tabs.leaving]) if (!t.away && !t.wc.isDestroyed() && kindOf(t) !== 'web') out.push({ wc: t.wc, view: t.view, kind: 'page' });
  if (floatView && !floatView.webContents.isDestroyed()) out.push({ wc: floatView.webContents, view: floatView, kind: 'page' });
  for (const O of commentOver.values()) if (!O.wc.isDestroyed() && tabs && tabs.get(O.t.id)) out.push({ wc: O.wc, view: O.view, kind: 'page' });
  return out;
}
// The cards a page of its own shows come back with it when it loads again.
const notesAgain = () => { inNote.clear(); for (const p of prompts.values()) if (p.said && (!p.of || p.of === SCR.now())) sendNote('prompt', p.said); syncCards(); };
function makeDevices() {
  const D = require('./devices'), keys = SERVER.on ? makeKeys({ dir: app.getPath('userData'), root: process.env.PYLON_SERVER }) : null;
  const all = new D.Devices({
    file: file('devices.json'), safe: sealer(), settings,
    relay: () => process.env.PYLON_RELAY || settings.get('shareRelay') || RELAY, win: () => SCR.here.win, cloud: SERVER.on, putBack: () => SERVER.putBack(app.getPath('userData')), changed: () => { if (devices) devices.pylons.tell(); pushState(); sendPages('devices', null); if (mcp) buildMenu(); },
    say: (text) => toast(text), phone: forPhones(),
    // Before another Mac's Pylon takes this window's place: what's typed is saved, the call ends.
    leave: leaveHere, shut: () => SHUT.is, opened: () => { if (SHUT.is) SHUT.seen(SCR.here.win); },
    close: () => (SHUT.on ? shutWindow() : app.quit()),
    outside, waitsDir: file('waits'), cloud: () => ACCOUNT.cloudSide(), page: (url) => openPage(url), there: { partition: PARTITION, bg: pageBg, files: forPhones().files },
    home: {
      views: mineViews, name: () => devices.name(), theme: () => settings.get('theme'), css: () => designCss(),
      sites: (s) => s.run(() => { const x = paneSite(); if (!x) return []; const c = connOfTab(x.t), b = x.b; return [{ wc: x.t.wc, over: tabs.active.view, b: [b.x, b.y, b.width, b.height], what: c ? c.name : '', url: x.t.url }]; }),
      // Websites shown on a device: drawn in a window of their own meanwhile (site-far.js).
      far: {
        tab: (id) => { const t = SCR.here.tabs.all().find((x) => x.wc.id === id); return t && kindOf(t) === 'web' ? t : null; },
        shown: (t, phone) => !!t.away || (!(phone && macIdle() > 20000) && SCR.here.run(() => (tabs.active === t || paneNow() === t) && !SHUT.is && win.isVisible() && !win.isMinimized())),
        take: (t) => { clearTimeout(t.behindTimer); SCR.here.win.contentView.removeChildView(t.view); round(t, 0); },
        back: (t) => { if (!t.away && SCR.here.tabs.get(t.id)) SCR.here.run(() => { win.contentView.addChildView(t.view, 0); t.view.setVisible(tabs.active === t); round(t, RADIUS); layout(); stack(); }); },
        here: (fn) => SCR.here.run(fn),
        shows: (t, at) => PP.shows(t, at), noFile: (t) => { t.phoneSays = `Choose the file on ${devices.name()}.`; },
      },
      radius: (v) => (v === floatView ? (v.getBounds().height <= 44 ? Math.floor(v.getBounds().height / 2) : 8) : radii.has(v) ? radii.get(v) : tabs.all().some((t) => t.view === v) ? RADIUS : 0),
      invoke: (ch, e, cmd, arg) => asked(ch, e, cmd, arg),
      get: (scheme, req) => (scheme === 'app' ? (apps ? apps.serve(req) : new Response('', { status: 404 })) : internal(req)),
      layout: () => { layout(); stack(); },
      // A device's window opened (or came back): the screen it had, or a new one, at home in this Mac's workspace.
      sit: (seat, again) => {
        const s = seat.screen;
        const first = (fn) => { setKeysFrom(-1); try { fn(); } finally { setKeysFrom(0); } }; // (where it was there, if it was in one, stays)
        if (!s) { seat.screen = new SCR.Screen(seat.id, seat); seat.screen.ws = workspaces.current; SCR.others.set(seat.id, seat.screen); first(() => openScreen(seat.screen)); watchDesign(); return; }
        s.run(() => {
          // Its pages load anew there: nothing is open over them, and the cards say themselves when they're to show.
          if (!again) { overlay = false; keysTo = ''; noteBox = Object.assign({}, noteBox, { visible: false }); vbarBox = { visible: false, w: 0, h: 0 }; }
          layout(); stack();
          first(() => giveKeys(tabs.active));
        });
        pushState();
      },
      gone: (seat) => { const s = seat.screen; SCR.others.delete(seat.id); closeScreen(s); watchDesign(); },
      switched: (seat, a) => wentIn(Math.round(Number(a.ms) || 0), { kept: !!a.kept, late: !!a.late }, 0, `on ${seat.name}`),
      fresh: (wc) => { if (note && wc === note.webContents) notesAgain(); else pushState(); },
      touched: () => { setTouchedAt(Date.now()); touched(); },
      focused: (on) => { if (on) { if (keysTo !== 'side') giveKeys(tabs.active); seenTask(); shelfStale('', 'shown'); } },
      open: (url, wc) => { const t = tabs.all().find((x) => x.wc === wc); if (/^(https?|browser|app):/.test(url)) tabs.open(url, t ? { after: t, opener: t } : {}); },
      apart: (url) => (apps ? apps.apart(url) : ''), mayUse: (wc, media) => mayUse(wc, media),
      say: (text) => toast(text), report: (name) => pylonReport(name), remote: (name, argv) => pylonRemote(name, argv), backupKey: (d, a) => (keys ? keys.answer(d, a) : { takes: false }),
      move: (peer, a) => moveAnswer(peer, a),
      ai: makeAi({ signIns, status: () => agentStatus(), installed: (id) => installed(id), outside: (fn) => outside(fn) }),
      // Back, on the page that stands for a website: the panel closes; a tab of its own closes.
      webBack: (wc) => { const a = tabs.active, t = tabs.all().find((x) => x.wc === wc); if (t && a === t) closeTab(t.id); else if (a && isTask(a)) a.wc.send('page:pane', { act: 'hide' }); },
      pageFor: async (url) => {
        if (!/^browser:\/\//.test(url)) return null;
        const at = (u) => String(u).replace(/#.*$/, ''), has = tabs.all().find((t) => !t.wc.isDestroyed() && at(t.wc.getURL()) === at(url));
        if (has) return has.wc;
        const t = tabs.open(url, { activate: false });
        for (let i = 0; i < 50 && !t.wc.isDestroyed() && at(t.wc.getURL()) !== at(url); i++) await new Promise((r) => setTimeout(r, 50));
        setTimeout(() => { if (tabs.get(t.id) && tabs.active !== t && !devices.home.asleep(t.wc)) tabs.close(t.id); }, 15000);
        return t.wc;
      },
    },
  });
  if (keys) all.on('off', (d, again) => { if (!again) keys.off(d); }); // (again: it's here anew, and its key from before may be the one it has)
  return all;
}

module.exports = { take,
  asked, screenOf, askedHere, notesAgain, makeDevices };
