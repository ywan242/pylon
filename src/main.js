'use strict';
// Pylon: coding agents use websites, APIs and SSH hosts through the `pyl` command, and the
// Pylon keeps the sign-ins. One window: connections on the left, tabs on the right (websites,
// a connection's page, tasks, SSH terminals, settings).
// This file starts it and gives its pieces what they need; what each does: docs/MAIN.md. Something new goes in a piece.
const { app, ipcMain, globalShortcut, shell, protocol, net, nativeTheme } = require('electron');
const path = require('path');
const UNSEEN = require('./unseen'); // (before the others: they keep macOS's own menus and dialogs for themselves)
// Opened from its download: it goes to Applications and opens there (src/place.js), and this one ends here, before it has touched anything.
if (require('./place').settle(path.resolve(process.execPath, '..', '..', '..'))) { app.exit(0); return; }
const PACKAGES = require('./packages');
PACKAGES.atStart(path.join(__dirname, '..')); // (before the others: they may ask for a package)
const fs = require('fs');
const GUARD = require('./guard');
GUARD.install(fs); // no link leads Pylon into a closed place
const os = require('os');
const crypto = require('crypto');
const { PARTITION } = require('./tabs');
const { makeTools } = require('./tools');
const { startMcp, INSTRUCTIONS, VERSION } = require('./mcp');
const SV = require('./services');
const OUT = require('./out-of-sight');
const { findClaude, loginEnv, cleanEnv } = require('./claude');
const { findCodex, codexAuth, liveModel: codexLiveModel } = require('./codex');
const { Settings } = require('./settings');
const { Vault } = require('./vault');
const { Cards } = require('./cards');
const MEM = require('./memory');
const { Connections, APPS, inWs, serverAt } = require('./connections');
const { Workspaces, moveIntoFirst, FIRST } = require('./workspaces');
const UPD = require('./updater');
const SERVER = require('./on-server');
const SHUT = require('./shut');
const MENUBAR = require('./menubar');
const SETUP = require('./setup');
const IMAGES = require('./images');
const SOUNDS = require('./sounds');
let updater = null;
const SETTING_UP = require('./settingup'), SETUP_ASKS = require('./setup-asks');
let settingUp = null; // src/settingup.js: who is setting up a connection, and how far it is
let setup = null; // src/setup.js: developer tools and agents to install
let sounds = null; // src/sounds.js: sounds, made through Codex
let images = null; // src/images.js: pictures, made by the coding agents the person signed in to
const { makeImprove } = require('./improve');
let improve = null; // src/improve.js: how an agent of a workspace that changes Pylon does it (its copy, the test copy, an update)
let improveOpts = null; // what it was made with: an agent that changes Pylon gets one of its own the same way
const { logLine } = require('./report');
const USE = require('./usage'); // the daily usage report: what's counted for it, and its sending
{
  const orig = console.error.bind(console);
  console.error = (...a) => {
    try { RECENT_ERRORS.push(logLine(`${new Date().toISOString().slice(5, 19).replace('T', ' ')}  ${a.map((x) => (x && x.stack) || (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}`).slice(0, 3000)); LOG.add('error', RECENT_ERRORS[RECENT_ERRORS.length - 1].slice(16)); if (RECENT_ERRORS.length > 300) RECENT_ERRORS.shift(); } catch (e) { /* */ }
    USE.printed(a, new Error().stack);
    orig(logLine(require('util').format(...a)));
  };
}
const { setupApps } = require('./apps-main');
const DX = require('./design-export');
const DOCK = require('./dock');
const M = require('./meter');
let stillKid = null; // sees to it that Pylon doesn't stand still (still.js)
const WATCH = require('./watch');
const WATCHWAIT = require('./watch-wait');
let watches = null, watchWaits = null; // connections' watches, once Pylon is up, and what they wait for the user for
const CAL = require('./calendar');
const { makePylon } = require('./pylon');
const VOICE = require('./voice');
const SSHKEYS = require('./ssh-keys');
const design = require('./design');
const { makeKeeper } = require('./vault-keep');
const SCR = require('./screens'); // win, ui, note, tabs, pane and the rest are the current screen's: see there

// The name macOS's Keychain knows the key to the vault and to every site's sign-in by ("Browser
// Safe Storage"): changing it would lose them all. Everything else is called Pylon.
app.setName('Browser');
// Its data folder; a separate one (tests, or a second profile) has its own sign-ins, connections and lock.
app.setPath('userData', process.env.PYLON_DATA_DIR || path.join(app.getPath('appData'), 'Pylon'));
if (!app.requestSingleInstanceLock()) app.quit();
// Keep pages drawing and answering input while the window is behind others, so an agent can work
// while the user is in another app.
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// A stuck graphics process is started again (gpu.js). Without this Chromium gives up on the card at
// the third time in an hour or so, and ends Pylon at the sixth; gpu.js keeps count instead.
app.commandLine.appendSwitch('disable-gpu-process-crash-limit');
// No page has names looked up ahead of a click (dns-prefetch): an app's page could send its data out in one (app-out.js).
app.commandLine.appendSwitch('blink-settings', 'dnsPrefetchingEnabled=false');
app.commandLine.appendSwitch('enable-features', 'ConnectionAllowlists'); // (the rule that keeps its page from WebRTC: apps-main.js)
app.disableDomainBlockingFor3DAPIs(); // (else no page gets the card for some minutes after two in a row)
// Pylon's own pages: browser://connection, task, term, settings, home.
// Apps made for Pylon: app://<cmd>/, an origin of their own each (apps-main.js).
protocol.registerSchemesAsPrivileged([{ scheme: 'browser', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
  { scheme: 'made', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true, corsEnabled: true, allowServiceWorkers: true } }]); // (what a project makes: src/products.js)
// The pieces. Only main.js loads them, here: after the data folder is set, as some look in it at once.
const GROUND_ = require('./ground'), { findAgy, agyAuth, RECENT_ERRORS, LOG, trace, RELAY, DEFAULT_PORT, DEV, ROOT, PAGES, PYL_BIN, AGENT_LABEL, signIns, inFront,
  file, wcUrl, readJson, writeJson, send, sendNote, allTabs, sendPages, kindOf, wsNow, wsOfTask, wsFor, taskName, ACTIVE,
  pushState, cmdScope, THUMBS, isQuitting, setComesBack, calling, isGoingAway, withCsp, TEST_COPY } = GROUND_;
const AGENTS_ = require('./agents-main'), { agentsLive, WORKSPACES, AGENTS, pieces, PROJECT_API, agentNewTask } = AGENTS_;
const AI_ = require('./ai-main'), { agentName, friendly, onToolCall, updateAgents, agentStatus, onSignInOpen, onSignInDone, aiResume } = AI_;
const AIUSAGE_ = require('./aiusage-main');
const ASKS_ = require('./asks-main'), { outside, prompt, answer, seenTask, asks, calledOff, lateSaid, openAsks, openPast, closed, cancelAsk, approve, approveWhy,
  inCall, cutOff, othersBusy, quiet, loading, asksLive, askUser } = ASKS_;
const ATTACH_ = require('./attach-main'), { attachSent } = ATTACH_;
const BROWSE_ = require('./browse-main'), { PYLON_API, appWeb, appAI } = BROWSE_;
const CLI_ = require('./cli-main'), { checkPath, setupAtNow, checkSetup, checkTools } = CLI_;
const COMMANDS_ = require('./commands-main'), { pylDo } = COMMANDS_;
const COMMENTS_ = require('./comments-main'), { me, commentOn, commentPins, syncComments } = COMMENTS_;
const CONNECTIONS_ = require('./connections-main'), { connCheck, applyConnInfo, removeConn, setUp, setUpAsks } = CONNECTIONS_;
const DEVICES_ = require('./devices-main'), { asked, makeDevices } = DEVICES_;
const EXPORT_ = require('./export-main'), { exportNote, shotNote } = EXPORT_;
const FARSIGN_ = require('./farsign-main'), { farAi, FAR } = FARSIGN_; // (FAR: signing in to an AI, and the same on a server)
const GUESTS_ = require('./guests-main'), { makeGuests, makeVisits } = GUESTS_;
const HOOKS_ = require('./hooks-main'), { watchOwner, tellWatch } = HOOKS_;
const IMPROVE_ = require('./improve-main'), { improveAfterStart, remoteCmd, pylonCmd } = IMPROVE_;
const INSTRUCTIONS_ = require('./instructions-main'), { memPath, memOf } = INSTRUCTIONS_;
const LAYOUT_ = require('./layout-main'), { layout, paneNow, onStage, showTab, winDrag, stack } = LAYOUT_;
const MADE_ = require('./made-main'), { didThing, showThing, ensureAssistant, setWelcoming, welcomeDue, openHome, madeBy, madeKey, appOpened, openNote, designsConn,
  openDesign, openFor, seenNow } = MADE_;
const ACCOUNT = require('./account-main');
const MAIL_ = require('./mail-main'), { mailNow, emailNamedNow, setEmailNamed, emailNames, makeMail, emailCard, mailCode, signedUp, deviceCard } = MAIL_;
const MEDIA_ = require('./media-main'), { crewOn, crewCmd, imageCmd, soundCmd, toolsCmd } = MEDIA_;
const MESSAGES_ = require('./messages-main'), { handingsNow, takeInbox, agentTools, inboxGot, forTurn, askShow, messageTask, heldEnds, replyTask } = MESSAGES_;
const MOVING_ = require('./moving-main'), { movingStarts, movingCmd } = MOVING_;
const NOTIFY_ = require('./notify-main'), { macIdle, watchTasks } = NOTIFY_;
const OLDCHANGES_ = require('./oldchanges-main'), { askFocus, sendAsks, syncOld } = OLDCHANGES_;
const OPERATE_ = require('./operate-main'), { uiCmd } = OPERATE_;
const PAGES_COMMANDS_ = require('./pages-commands');
const PASSKEYS_ = require('./passkeys-main'), { setUpPasskeys, setUpSiteAsks, setUpPasskeyPicker } = PASSKEYS_;
const PAYKEY_ = require('./paykey-main'), { payOnPage, keyCard } = PAYKEY_;
const PHONE_ = require('./phone-main');
const PINS_ = require('./pins-main');
const PROJECTJOBS_ = require('./projectjobs-main'), { makeJobs, jobsCmd } = PROJECTJOBS_;
const PROJECTS_ = require('./projects-main'), { projects, closedAll, versionsRead, ACCESS_API, team, editedBy } = PROJECTS_;
const RUN_ = require('./run-main'), { taskRunners, taskKeys, resumeInterrupted, takenUp, pagesAnew, takeUp } = RUN_;
const SAVEFORMS_ = require('./saveforms-main'), { offerSave } = SAVEFORMS_;
const SCREEN_ = require('./screen-main'), { screenCmd } = SCREEN_;
const SERVE_ = require('./serve-main'), { designChanged, designCmd, watchDesign, serveInternal } = SERVE_;
const SHARE_ = require('./share-main'), { shareNow, appShareNow, catalogNow, startSharing, linksEarly, linkOpened, connectedNotice, usageNotice } = SHARE_;
const SHELF_ = require('./shelf-main'), { shelfStale, suggestPin } = SHELF_;
const SIGNIN_ = require('./signin-main'), { accountsOf, signInWith, signInCard } = SIGNIN_;
const SITES_ = require('./sites-main'), { eachSession, readySession, learnIcon, sealer, asksSignIn, showsIn, lookAgain, ensureWebTab, pageBeside, followTab } = SITES_;
const STATE_ = require('./state-main'), { thereFrom } = STATE_;
const TABS_ = require('./tabs-main'), { normalize, connOfTab, giveKeys, showSource } = TABS_;
const TALK_ = require('./talk-main'), { talkStart, talkSeen } = TALK_;
const TASKVIEW_ = require('./taskview-main');
const TERMINAL_ = require('./terminal-main'), { openTerminal, terms, adoptKey, sshStill, checkSsh, sshConnect } = TERMINAL_;
const TEST_ = require('./test-main'), { shownWin } = TEST_;
const THINGS_ = require('./things-main'), { agentAsk, filesConn, filesView, sheetsConn, openSheet, calConn, calState, calAdd, calTick, dashboardsConn, openDashboard,
  videosConn, openVideo, videoMain, dashRefresh, dashTick, shotDesign } = THINGS_;
const VOICE_ = require('./voice-main'), { voiceTasks, voicePhoneNow, voiceActs, voiceAtNow, voiceEvent } = VOICE_;
const WINDOW_ = require('./window-main'), { bringUp, shutWindow, askQuit, openAgain, prefs, frameBg, applyAppearance, tabBg, menuActs, menuGo, buildMenu, toast,
  openWindow, leftSavedNow } = WINDOW_;
const WORKSPACES_ = require('./workspaces-main'), { WS, IMPROVE_WS, buildsPylon, pylonAgent, pylonMake, pylonMoved, improverOf, sourcesShut, assistant, reachGone, seesEvery,
  shutTo, usable, closedFor, scriptBox, pickWs, bundle, useWs, startHooks } = WORKSPACES_;
const PARTS = [
  GROUND_,
  AGENTS_,
  AI_,
  AIUSAGE_,
  ASKS_,
  ATTACH_,
  BROWSE_,
  CLI_,
  COMMANDS_,
  COMMENTS_,
  CONNECTIONS_,
  DEVICES_,
  EXPORT_,
  FARSIGN_,
  GUESTS_,
  HOOKS_,
  IMPROVE_,
  INSTRUCTIONS_,
  LAYOUT_,
  MADE_,
  MAIL_,
  MEDIA_,
  MESSAGES_,
  MOVING_,
  NOTIFY_,
  OLDCHANGES_,
  OPERATE_,
  PAGES_COMMANDS_,
  PASSKEYS_,
  PAYKEY_,
  PHONE_,
  PINS_,
  PROJECTJOBS_,
  PROJECTS_,
  RUN_,
  SAVEFORMS_,
  SCREEN_,
  SERVE_,
  SHARE_,
  SHELF_,
  SIGNIN_,
  SITES_,
  STATE_,
  TABS_,
  TALK_,
  TASKVIEW_,
  TERMINAL_,
  TEST_,
  THINGS_,
  VOICE_,
  WINDOW_,
  WORKSPACES_,
];
const give = (o) => { for (const p of PARTS) p.take(o); };

let cards;
let voice = null; // src/voice.js: talking to Pylon (GPT-Live through Codex)
let tools, mcp, conf, settings, vault, memory, conns, pylon, apps;

// This Pylon used from other Macs, and another Mac's Pylon shown here (devices.js).
let devices = null;
let guests = null, projJobs = null; // the guests of its projects (src/guests.js); the projects' jobs (src/project-jobs.js)
let visits = null; // the projects of others it's a guest of (src/visit.js)
// The daily usage report (src/usage.js). A copy (a builder's, a test's, one with data of its own) sends nothing, or to the
// address it's given; on a server there's no Mac to tell of.
{
  const copy = DEV || process.env.PYLON_DATA_DIR || process.env.PYLON_TEST_COPY || app.commandLine.hasSwitch('remote-debugging-port') || /[\\/]\.Builders[\\/]/.test(ROOT);
  try {
    USE.start({ file: file('usage.json'), root: ROOT, version: app.getVersion(), macos: process.getSystemVersion(), chip: process.arch === 'arm64' ? ((os.cpus()[0] || {}).model || '').trim() : 'Intel',
      log: (words) => trace('usage report', words),
      url: () => (copy ? process.env.PYLON_USAGE_URL || '' : process.platform === 'darwin' ? RELAY + '/usage' : ''),
      // (Nothing of the user's goes along: no cookies, no language, no more than its own name.)
      post: (url, body) => net.fetch(url, { method: 'POST', body, credentials: 'omit', cache: 'no-store', headers: { 'content-type': 'application/json', 'user-agent': 'Pylon', 'accept-language': '*' }, signal: AbortSignal.timeout(20000) }).then((r) => r.status) });
  } catch (e) { console.error('The usage report:', e.message); }
}
try { fs.mkdirSync(app.getPath('userData'), { recursive: true }); LOG.open(file('pylon.log')); trace('start', app.getVersion(), process.getSystemVersion()); } catch (e) { /* without the file */ }
// What would only have gone to a terminal: in the log too. (The monitor changes nothing about what happens next.)
process.on('uncaughtExceptionMonitor', (e) => { LOG.add('crash', (e && e.stack) || String(e)); USE.threw(e); USE.save(); });
process.on('unhandledRejection', (e) => { USE.threw(e); console.error('Unhandled:', (e && e.stack) || String(e)); });
for (const ev of ['render-process-gone', 'child-process-gone']) app.on(ev, (...a) => { const d = a[a.length - 1] || {}; if (d.reason !== 'clean-exit' && !isQuitting()) USE.crashed(ev === 'child-process-gone' || /^(browser|file):/.test(wcUrl(a[1])) ? 'window' : 'web', ev === 'render-process-gone' ? 'page-crash' : d.type === 'GPU' ? 'gpu-crash' : 'helper-crash'); if (d.reason !== 'clean-exit') trace(ev, { type: d.type || 'page', name: d.name || '', reason: d.reason, code: d.exitCode }); });
app.on('will-quit', () => trace('quit'));
require('./notify').logTo(trace);

/* ---------- Workspaces ---------- */
// Each workspace has its own Files, Notes, Sheets, Calendar and Triggers (workspaces.js); the
// window shows one at a time. notes, sheets, files, calendar and hooks are the shown one's; a
// task uses its own workspace's, whichever is shown.
let workspaces = null;
setTimeout(() => THUMBS.tidy().catch(() => {}), 60000).unref();
/* An agent at work outlives Pylon (src/holder.js): an update, a crash or the watchdog leaves it going, and the Pylon that
   comes back takes it up where it was. Its task says which run is its (run), and how far what it said is done with (runAt),
   written down together with what came of it. The user's own Quit ends it, as ever. */
let RUNS = null, DID = null;
let TEMP = null; // each agent's folder for temporary files (src/own-temp.js)
const tempClear = () => TEMP.clear({ there: (id) => !!conns.task(id), turnAt: (id) => (conns.task(id) || {}).turnAt || 0, busy: (id) => { const t = conns.task(id), r = taskRunners.get(id); return !!(t && (t.run || ACTIVE.has(t.status))) || !!(r && (r.busy || r.proc)); } }).catch((e) => console.error('Clearing temporary files:', e.message));
if (TEST_COPY && process.platform === 'darwin') app.setActivationPolicy('accessory'); // no icon of its own in the user's Dock
if (TEST_COPY) app.commandLine.appendSwitch('mute-audio'); // and never heard

// A screen's window (screens.js): this Mac's, or a device's, which is never shown here. With Pylon's
// own layer in it (the side panel, the cards, the voice bar), and its tabs.
let touchID = false;

async function start() {
  if (!app.hasSingleInstanceLock()) return; // (a second one, on its way out: what follows is the first one's, and setUp would empty its folder)
  conf = readJson('connect.json', {});
  give({ conf });
  if (!conf.token) conf.token = crypto.randomBytes(24).toString('hex');
  if (!conf.port) conf.port = DEFAULT_PORT;
  writeJson('connect.json', conf);
  settings = new Settings(app.getPath('userData'));
  give({ settings });
  vault = new Vault(app.getPath('userData'), sealer()); settings.bare = (s) => vault.bare(s);
  give({ vault });
  cards = new Cards({ vault, dir: app.getPath('userData') });
  give({ cards });
  cards.onChange = () => sendPages('cards', null);
  // Memory is a file in each workspace (src/memory.js); agents over MCP use the shown one's.
  memory = { text: (...x) => memOf(wsNow()).text(...x), forHost: (h) => memOf(wsNow()).forHost(h), sites: () => memOf(wsNow()).sites(), add: (...x) => memOf(wsNow()).add(...x), remove: (id) => memOf(wsNow()).remove(id) };
  // Connections' folders: ~/Pylon/Connections (a test copy keeps its own, beside its data folder).
  TEMP = require('./own-temp').ownTemp(app.getPath('userData'));
  give({ TEMP });
  RUNS = new (require('./holder').Runs)({ dir: file('runs'), sock: () => conf.sock, trace });
  give({ RUNS });
  DID = new (require('./did').Did)({ dir: file('runs'), closing: () => isQuitting() });
  give({ DID });
  conns = new Connections(app.getPath('userData'), path.join(process.env.PYLON_DATA_DIR ? app.getPath('userData') + '-files' : path.join(os.homedir(), 'Pylon'), 'Connections'), (t) => !!RUNS.state(t.run));
  give({ conns });
  { // (one in use before it counted: since when, and what was done in it)
    const had = conns.list().filter((c) => c.kind !== 'app'), l = conns.tasks;
    USE.known({ first: Math.min(...l.map((t) => t.created || Infinity), ...had.map((c) => c.created || Infinity), Date.now()), setup: [had.length && 'connection', l.some((t) => t.status === 'done') && 'job', l.some((t) => (t.steps || []).some((x) => x.kind === 'you' && !x.from && !x.by)) && 'message'].filter(Boolean) });
  }
  settingUp = SETTING_UP({ conns, asks: setUpAsks,
    who: (t) => (t.kind === 'agent' ? taskName(t) : t.setup ? AGENT_LABEL[t.agent] || t.agent : `“${taskName(t)}”`) });
  give({ settingUp });
  const setupAsks = SETUP_ASKS({ conns, settingUp, cardsWait: ASKS_.cardsWait, handsOf: LAYOUT_.handsOf, setUp, taskName, sendPages, pushState }); // (what a setup needs, where it was asked)
  give({ setupAsks });
  // Signed-in websites, looked at quietly soon after start and every half hour after, so the
  // status says when a session has ended rather than what it was hours ago.
  const lookAll = () => { for (const c of conns.list()) if (c.kind === 'web' && c.state === 'ok') lookAgain(c, 20 * 60000); };
  setTimeout(lookAll, 8000);
  setInterval(lookAll, 30 * 60000);
  nativeTheme.themeSource = settings.get('theme');
  serveInternal();

  devices = makeDevices(); // before any view: it follows each one
  give({ devices });
  devices.on('menu', (p) => { const f = Array.isArray(p) && menuActs.get(p.join('/')); if (f) f(); });
  touchID = setUpPasskeys();
  give({ touchID });
  setUpPasskeyPicker(touchID);
  setUpSiteAsks();
  if (UNSEEN.on && readJson('stand-in.json', {}).claude) process.env.CLAUDE_PATH = readJson('stand-in.json', {}).claude;
  SHUT.start(app.getPath('userData'));
  openWindow(SCR.here);
  // Downloads an agent asked for (pyl web … download): Pylon catches the file, in its own
  // folder, and hands it to the keeper; the user's own downloads go as usual.
  const dlWait = { pending: null };
  const downloads = {
    expect(tab, ms) {
      return new Promise((resolve) => {
        const p = { tab, resolve, timer: null };
        p.timer = setTimeout(() => { if (dlWait.pending === p) dlWait.pending = null; resolve(null); }, ms);
        dlWait.pending = p;
      });
    },
    cancel() { const p = dlWait.pending; if (p) { clearTimeout(p.timer); dlWait.pending = null; p.resolve(null); } },
  };
  eachSession((ses) => ses.on('will-download', (e, item, wc) => {
    if (OUT.isOut(wc)) { e.preventDefault(); return; } // from a page nobody sees: nobody asked for it
    // An agent's only when it came from its page, or a window that page opened: what you download
    // meanwhile is yours.
    const from = tabs.all().find((x) => x.wc === wc);
    if (from) from.got = { at: Date.now(), name: item.getFilename() || 'a file', path: '', agent: [from, from.opener].some((x) => x && Date.now() - (x.agentAt || 0) < 60000) }; // told to an agent whose click or address it was
    const p = dlWait.pending && (!from || !dlWait.pending.tab || [from, from.opener].some((x) => x && x.id === dlWait.pending.tab.id)) ? dlWait.pending : null;
    if (!p) {
      // Yours (not an agent's): straight to the Downloads folder, never a "where to save" dialog;
      // a card says where it went.
      const dir = app.getPath('downloads');
      const base = (item.getFilename() || 'download').replace(/[/\\:]+/g, '_');
      let f = path.join(dir, base);
      for (let n = 2; fs.existsSync(f); n++) f = path.join(dir, base.replace(/(\.[^.]*)?$/, ` (${n})$1`));
      item.setSavePath(f);
      const got = from && from.got; if (got) got.path = f;
      loading.add(item);
      item.once('done', (ev, state) => {
        loading.delete(item);
        // Said in the page it came from (a popup that closed itself: the page that opened it).
        const src = tabs.all().find((x) => x.wc === wc);
        const at = src && (src.wc.isDestroyed() || !tabs.get(src.id) ? src.opener : src);
        if (state !== 'completed') {
          // Cancelled by hand needs no word; one that broke off does.
          if (state === 'interrupted') prompt({ tab: at && tabs.get(at.id) ? at.id : '', type: 'ack', tone: 'needs', from: 'Downloads', state: '', title: `Couldn’t download ${path.basename(f)}`, detail: 'The connection broke off, or the disk is full. Try it again.', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {});
          return;
        }
        if (got) { got.done = true; pylon.keyless(got); }
        prompt({ tab: at && tabs.get(at.id) ? at.id : '', type: 'ack', tone: 'done', from: 'Downloads', state: '', title: `Downloaded ${path.basename(f)}`, detail: `In ${require('./where').server ? 'the Downloads folder on your server' : 'your Downloads folder'}.`,
          buttons: [...(require('./where').server ? [] : [{ id: 'show', label: 'Show in Finder', primary: true }]), { id: 'ok', label: 'OK' }], fade: true }, (c) => { if (c === 'show') shell.showItemInFolder(f); });
      });
      return;
    }
    dlWait.pending = null;
    clearTimeout(p.timer);
    const f = path.join(pylon.sshDir, 'dl-' + crypto.randomBytes(6).toString('hex'));
    item.setSavePath(f);
    const name = item.getFilename(), url = item.getURL();
    item.once('done', (ev, state) => {
      let buf = null;
      try { buf = fs.readFileSync(f); } catch (err) { /* none */ }
      try { fs.unlinkSync(f); } catch (err) { /* gone */ }
      p.resolve(state === 'completed' && buf ? { name, url, buf } : { name, url, error: state });
    });
  }));
  const keeperRef = {};
  // Tasks' and connections' folders: ~/Pylon (a test copy keeps its own, in its data folder). Each
  // workspace has a folder in it; what was there before workspaces moves into the first one's.
  const filesRoot = process.env.PYLON_DATA_DIR ? app.getPath('userData') + '-files' : path.join(os.homedir(), 'Pylon');
  fs.mkdirSync(filesRoot, { recursive: true });
  improveOpts = { app, loginEnv, comesBack: () => { setComesBack(true); }, filesRoot, dataDir: app.getPath('userData'), askUser: (q) => askUser(q), running: () => conns.tasks.filter((t) => t.status !== 'needs' && cutOff(t)).length,
    // What a reopen would cut off: the other tasks working, or waiting on the user.
    busyWith: (task) => othersBusy(task) };
  give({ improveOpts });
  improve = makeImprove(improveOpts);
  give({ improve });
  setTimeout(improveAfterStart, 20000);
  // The agent that updated Pylon is told by a note of its own; closed for any other reason, it goes on as the others do.
  const noted = ['MARK', 'FAILED'].map((k) => { try { return (JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), require('./improve')[k]), 'utf8')) || {}).task; } catch (e) { return ''; } }).find(Boolean) || '';
  openAsks();
  // (Told by an older Pylon that another agent waits: nobody is any more.)
  for (const t of conns.tasks) if ((t.queue || []).some((m) => m.wait)) conns.updateTask(t.id, { queue: t.queue.filter((m) => !m.wait) });
  setTimeout(() => resumeInterrupted(noted), 8000);
  setTimeout(heldEnds, 12000);
  setTimeout(() => MESSAGES_.NEWS.start(), 9000);
  setTimeout(aiResume, 10000);
  // App Builder is gone: the conversations it kept out of the task list come back as tasks (not the
  // change threads under them), working on live apps as any task does (no build: no draft), and
  // kept where they were in the list.
  const built = conns.tasks.filter((t) => t.build && !t.under);
  if (built.length) { for (const t of built) Object.assign(t, { build: false, hidden: false }); conns.saveTasks(); }
  for (const m of ['maker-place', 'own-start']) require('./' + m).setUp(app.getPath('userData')); // (where things are made, where Pylon asks its AI; before all who use them, as what was left goes)
  workspaces = new Workspaces(file('workspaces.json'), filesRoot);
  give({ workspaces });
  MEM.moveOld(app.getPath('userData'), workspaces.list().map((w) => memPath(w.id)));
  // Where Improve Pylon's conversation keeps its files; itself, it's archived.
  if (improve.available()) workspaces.addHidden({ id: IMPROVE_WS, name: 'Improve Pylon', folder: '.Improve Pylon' });
  for (const t of conns.tasks) if (t.improve && !t.archived) conns.updateTask(t.id, { archived: Date.now() });
  pylonMoved();
  // A workspace's .pylon/workspace.json edited (its name), or a workspace's folder gone.
  workspaces.on('change', () => { if (tabs) { pushState(); sendPages('ws', null); } });
  watchDesign();
  designChanged();
  try { const moved = moveIntoFirst(filesRoot, workspaces, path.join(os.homedir(), '.claude', 'projects')); if (moved.length) console.log('Moved into', workspaces.dir(FIRST) + ':', moved.join(', ')); } catch (e) { console.error('Moving into the first workspace:', e.message); }
  // Sharing: links from other Pylons (pylon://share in another browser, or opened here).
  if (app.isPackaged && !process.env.PYLON_DATA_DIR) app.setAsDefaultProtocolClient('pylon');
  startSharing();
  setTimeout(versionsRead, 3000);
  tools = makeTools({ tabs, normalize, shotsDir: path.join(app.getPath('userData'), 'screenshots'), vault, memory, settings, approve, offerSave, onStage, mayRead: (f) => pylon.mayTouch(f) });
  give({ tools });
  try { openPast(); } catch (e) { console.error('The history of Needs you:', e); } // (it hides what's secret with the tools)
  GUARD.setZones(() => {
    const d = app.getPath('userData'), home = os.homedir(), at = pylon && pylon.filesRoot;
    return [{ dir: d, but: at ? [at, path.join(d, 'downloads')] : [path.join(d, 'downloads')] }, ...(pylon ? [{ dir: pylon.sshDir }] : []), { dir: path.join(home, '.ssh') }, { dir: path.join(home, 'Library', 'Keychains') }, ...require('./home-closed').places().map((dir) => ({ dir, view: true })),
      ...workspaces.folders().flatMap((dir) => [{ dir }, { dir: path.join(dir, 'Projects') }]), // (a project: only for those on it)
      ...(pylon ? sourcesShut(null) : []).map((x) => ({ dir: x })),
      // What the user turned off for an agent (Access): for links where that agent writes. Links elsewhere are the user's own.
      ...(pylon ? agentsLive().filter((t) => t.access) : []).flatMap((t) => {
        const c = closedFor(t), only = [workspaces.dir(wsOfTask(t)), path.join(at, 'Connections')];
        return c.shut.map((dir) => ({ dir, only })).concat(c.readOnly.map((dir) => ({ dir, only, view: true })));
      })];
  });
  makeMail();
  pylon = makePylon({
    threw: (e) => { const s = cmdScope.getStore(); if (s) s.threw = e; }, // (where a command's error came from: src/usage.js)
    email: Object.assign(mailNow(), { ask: emailCard, code: mailCode, signedUp, box: (ws, ctx) => scriptBox([ws], ctx, [ctx.task]) }),
    // The other workspaces' folders, closed to a task's agent (one that changes Pylon reads them all).
    shutTo,
    signedInLate: (id, name) => lateSaid(id, `Signed in to ${name}`, `[The user signed in to ${name}, from the card that stayed open.]\n\n[From Pylon: carry on with what needed it.]`),
    connOfTab, conns, vault, settings, approve, approveWhy, askUser, askShow, signInWith, cancelAsk, askWhom: MESSAGES_.askWhom, askStands: MESSAGES_.askStands, askLead: MESSAGES_.askLead, askBack: MESSAGES_.askBack, leadCard: MESSAGES_.leadCard, calledOff, keepRun: (id, x) => { const run = (conns.task(id) || {}).run; if (run) DID.script(run, x); }, runOver: (id, key) => { const run = (conns.task(id) || {}).run; if (run) DID.scriptOver(run, key); }, asking: (id) => { const q = asks.get(id); return q && q.type === 'question' ? q.ask : ''; }, closed, trace, takeInbox, folderNear: INSTRUCTIONS_.folderNear, inboxGot, codexCompacts: RUN_.codexCompacts, handings: () => handingsNow(), ensureWebTab, pageBeside, followTab, signInCard, openTerminal, dataDir: app.getPath('userData'),
    newTask: agentNewTask, agentTools, forTurn, thereFrom, connectTask: setupAsks.connectTask, replyTask: (task, text, sent) => replyTask(task, text, attachSent(task, sent), task.assistant ? { reach: wsOfTask(task) } : undefined), messageTask, // (to Assistant, from a terminal: who it is isn't known)
    didThing, inFront: seenNow, showThing, openThing: openFor,
    madeDesign: (item, ctx) => { if (ctx && ctx.task) { const B = bundle(wsFor(ctx)); madeBy().made(madeKey('design', B.id, item), ctx.task, ctx.who); } },
    usable, access: ACCESS_API, pickWs, seesEvery: (ctx) => seesEvery(ctx.task && conns.task(ctx.task)), teamFile: { path: (ctx) => team().file(wsFor(ctx)), heard: (ctx, sure) => { const l = team().heard(wsFor(ctx)); editedBy(wsFor(ctx), ctx.task, sure); return l; } }, wsIds: () => workspaces.list().map((w) => w.id), agents: AGENTS, workspaces: WORKSPACES, project: PROJECT_API, jobsCmd, homes: () => (devices ? devices.data.homes.map((h) => ({ name: h.name, last: h.last })) : []), devices: () => (devices ? devices.data.devices.map((d) => ({ name: d.name, kind: d.kind, last: d.last })) : []), deviceCard,
    buildsPylon: (t) => buildsPylon(t), reachGone, pylonAgent, pylonMake,
    accounts: { choose: (url, o) => accountsOf().choose(url, o) },
    proxyBase: () => `http://127.0.0.1:${mcp ? mcp.port : conf.port}`,
    // Each command uses its workspace's apps (its task's, else the one shown). What it opens is
    // that workspace's, beside its task even while another workspace is shown.
    notes: (ctx) => bundle(wsFor(ctx)).notes, hooks: (ctx) => { const t = ctx && ctx.task && conns.task(ctx.task); return bundle(t && t.assistant ? wsOfTask(t) : wsFor(ctx)).hooks; }, watches: () => watches, watchChanged: (c) => sendPages('hooks', c.id), browser: PYLON_API,
    sheets: (ctx) => { const B = bundle(wsFor(ctx)), here = B.id === wsNow(); return sheetsConn() ? { store: B.sheets, conn: sheetsConn(),
      open: (p, c) => openSheet(p, { task: c.task || '', ws: B.id, asked: c.front }),
      // Changed or made in a task: shown beside it (its panel finds it from the command).
      shown: (p, c) => { B.sheets.remember(p, { opened: Date.now() }); if (c.task && here) pushState(); },
      made: (p, c) => { B.sheets.remember(p, { opened: Date.now() }); if (c && c.task && path.dirname(p) === B.sheets.dir) { madeBy().made(madeKey('sheet', B.id, path.basename(p)), c.task, c.who); shelfStale(B.id, 'sheet'); } }, seen: (p) => B.sheets.remember(p, { opened: Date.now() }) } : null; },
    files: (ctx) => { if (ctx.resources) return { store: projects().store(ctx.resources), conn: filesConn(), suggest: suggestPin, open: () => {} }; const B = bundle(wsFor(ctx)), here = B.id === wsNow(); return filesConn() ? { store: B.files, conn: filesConn(), suggest: suggestPin, open: (rel, loc) => { const owner = here && tabs.all().find((x) => kindOf(x) === 'files'); return owner ? filesView(owner, rel, loc) : null; } } : null; },
    calendar: (ctx) => { const B = bundle(wsFor(ctx)); return calConn() ? { store: B.calendar, state: (from, to) => calState({ from: CAL.stamp(from), to: CAL.stamp(to) }, B), parse: (t, timed) => CAL.parseText(t, undefined, timed), add: (f) => calAdd(f, B) } : null; },
    designs: (ctx) => { const B = bundle(wsFor(ctx)); return designsConn() ? { store: B.designs, conn: designsConn(), open: (item, c, go) => openDesign(item, { task: c.task || '', ws: B.id, go, asked: c.front }), shot: (item, id) => shotDesign(item, id, B.designs),
      exportTo: (item, o) => DX.exportDesign(B.designs, item, Object.assign({ csp: withCsp }, o)),
      image: (prompt, out, o) => images.make(prompt, out, o) } : null; },
    dashboards: (ctx) => { const B = bundle(wsFor(ctx)); return dashboardsConn() ? { store: B.dashboards, conn: dashboardsConn(), open: (item, c) => openDashboard(item, { task: c.task || '', ws: B.id, asked: c.front }),
      run: (item, t, who, c) => dashRefresh(B, item, t, { who, ctx: c, quiet: false }) } : null; },
    video: (ctx) => { const B = bundle(wsFor(ctx)), V = videoMain(); return videosConn() ? { store: B.videos, conn: videosConn(), open: (item) => openVideo(item, { task: ctx.task || '', ws: B.id, asked: ctx.front }),
      look: (item, a) => V.look(B.id, item, a), make: (item, out, a) => V.make(B.id, item, out, a), hear: (item, f, a) => V.hear(B.id, item, f, a), convert: (item, f) => V.convert(B.id, item, f) } : null; },
    notesUi: { open: (rel, ctx) => openNote(rel, { task: ctx.task || '', quiet: !ctx.task, ws: wsFor(ctx), asked: ctx.front }), shot: shotNote, exportTo: exportNote },
    // A workspace's apps, for pyl check-edits; and an app's own check of its data.
    appsStores: (ctx) => { const B = bundle(wsFor(ctx)); return [{ store: B.apps, sp: B.id }]; },
    appsCheckData: (sp, cmd, files) => (apps ? apps.checkData(sp, cmd, files) : []),
    appsCmd: (...a) => apps.appsCmd(...a), designCmd: (...a) => designCmd(...a), screenCmd: (...a) => screenCmd(...a), uiCmd: (...a) => uiCmd(...a), remoteCmd: (...a) => remoteCmd(...a), movingCmd: (...a) => movingCmd(...a), toolsCmd: (...a) => toolsCmd(...a), imageCmd: (...a) => imageCmd(...a), soundCmd: (...a) => soundCmd(...a), cloud: ACCOUNT, crewCmd: (...a) => crewCmd(...a), pylonCmd: (...a) => pylonCmd(...a), isUserApp: (v, c) => !!apps && apps.isUserApp(v, c), userAppCmd: (...a) => apps.userAppCmd(...a), userApps: (ctx) => (apps ? apps.userApps(ctx) : []),
    filesRoot, wsOf: wsFor, wsDir: (id) => workspaces.dir(workspaces.of(id).id), wsName: (id) => workspaces.of(id).name, wsCount: () => workspaces.list().length,
    tools: {
      call: (name, args, ctx) => {
        const t = tabs.get(args.tab_id);
        if (t) { t.agentNote = { who: agentName(ctx.who), label: friendly(name, args), task: ctx.task || '', at: Date.now() }; pushState(); setTimeout(pushState, 2600); }
        return tools.call(name, args, Object.assign({ gate: true }, ctx));
      },
      labelOf: (t, ref) => tools.labelOf(t, ref),
      docNow: (t, ref) => tools.docNow(t, ref),
      docRead: (t, ref) => tools.docRead(t, ref),
      enterPresses: (t, ref) => tools.enterPresses(t, ref),
    },
    showTab,
    // pyl add, once the user approved it: like Just add it, without opening the connection's page,
    // so an agent adding several doesn't pull the window around.
    settingUp,
    seen: () => { seenTask(); pushState(); sendPages('tasks', null); }, // a setup said how it goes
    addConn: (spec) => {
      const keyNote = spec.kind === 'ssh' && serverAt(spec) ? adoptKey(spec) : '';
      // Gmail added by an agent has a sign-in of its own: the one the user signed in to for their email isn't one of those.
      const c = conns.add(spec.kind === 'web' && mailNow().isMail(spec.url) ? Object.assign({ own: true }, spec) : spec);
      pushState();
      if (c.kind !== 'ssh') learnIcon(c, '').catch(() => {});
      if (c.kind !== 'ssh') connCheck(c).catch(() => {});
      return { conn: c, keyNote };
    },
    checkSsh,
    sshConnect,
    asksSignIn, showsIn,
    sshWhy: (c) => (terms.get(c.id) || {}).why || null,
    // An agent's command on a host whose terminal is open: shown there as it runs, in the agent's
    // color, so the user sees what's being done on their server. (Its output goes to the agent.)
    removeConn: (id, by, slip) => removeConn(id, undefined, by, slip),
    keyWait: (o) => keyCard(o),
    pay: (o) => payOnPage(o),
    cardsList: () => cards.forUser(),
    onAgentSsh: (c, who, cmd, code, seen) => {
      const one = cmd.replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 300);
      // You said Run it, outside a task (a task's page shows it already): only a failure says so, as
      // a toast. Running and done show in the terminal; you may not be looking at it when it fails.
      if (seen && seen.asked && !seen.task && code) {
        const short = seen.label || (one.length > 140 ? one.slice(0, 140) + '…' : one);
        const last = String(seen.output || '').trim().split('\n').slice(-3).join('\n').slice(-300);
        prompt({ type: 'ack', tone: 'needs', from: '', state: '', title: `Failed on ${c.name}`, detail: last || short, buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {});
      }
      const tm = terms.get(c.id);
      if (!tm || !tm.proc) return;
      if (code === null) tm.say(`\r\n\x1b[38;2;232;87;43m▶ ${agentName(who)}\x1b[0m \x1b[1m${one}\x1b[0m\r\n`);
      else tm.say(`\x1b[2m${code ? `  exit ${code}` : '  done'} · output went to the agent\x1b[0m\r\n`);
    },
    keeper: keeperRef,
    downloads,
    readSecret: (tab, ref) => tools.readSecret(tab, ref),
  });
  give({ pylon });
  ACCOUNT.setUp({ move: MOVING_.movePage, signed: AI_.signedHere, copy: (t) => require('electron').clipboard.writeText(t), side: () => { pushState(); devices.placed(); devices.phones.cloud(); }, settings, safe: sealer(), reach: (f, writing, ctx) => pylon.reach(f, writing, ctx), tell: () => { sendPages('account', null); MAIL_.told(); devices.phones.cloud(); }, mine: () => { sendPages('cloud-mine', null); pushState(); devices.phones.cloud(); }, log: (how) => trace('account', how), toast, wake: HOOKS_.wake, hears: HOOKS_.hears, devices, vault, conns, projects: PROJECTS_, wsOf: (task) => wsFor({ task }), sendPages, reply: replyTask, open: (id) => TABS_.openTask(id), busy: (t) => RUN_.isBusy(t), ofPylon: WORKSPACES_.ofPylon, newAgent: (p) => send('agent-window', { ws: p.ws, project: p.id }), card: { signWaits: ASKS_.signWaits, prompt, answer, approvalWait: ASKS_.approvalWait, lateSaid, calledOff, sendPages, idle: macIdle, mac: () => (SCR.now().seat ? require('./link').deviceName() : '') } });
  try { crewOn().fresh(); } catch (e) { console.error('Crews:', e.message); }
  voice = VOICE.setUp({ findCodex, log: (...x) => console.error(...x), trace: (...x) => trace('voice', ...x), onEvent: voiceEvent, acts: voiceActs(),
    run: (argv) => pylon.command(argv, { who: 'Pylon voice', onWait() {}, onResume() {} }) });
  give({ voice });
  apps = setupApps({
    trace,
    note: (o) => devices.home.note(o),
    bundle, wsNow, wsFor, tabs: () => tabs, conns: () => conns, pylon: () => pylon, me, pushState, PAGES, ROOT, designCss: (id) => design.css(workspaces.dir(workspaces.of(id || wsNow()).id)),
    taskDir: (id) => pylon.taskDir(id), commentOn, commentPins, agentAsk, sendAsks, askFocus, filesRoot: () => filesRoot,
    toast: (text) => prompt({ type: 'ack', tone: 'done', from: '', state: '', title: text, detail: '', buttons: [{ id: 'ok', label: 'OK', primary: true }], fade: true }, () => {}),
    shareMark: (ws, cmd) => (appShareNow() ? appShareNow().mark(ws, cmd) : null), catalogMark: (ws, cmd) => (catalogNow() ? catalogNow().mark(ws, cmd) : null), madeHere: SHARE_.madeHere, seller: ACCOUNT.seller, prompt,
    readySession, wsName: (id) => workspaces.of(id).name, openThing: openFor,
    onOpen: (ws, cmd, byYou) => { if (byYou) appOpened(ws, cmd, Date.now()); if (appShareNow() && shareNow()) appShareNow().offerUpdate(ws, cmd); if (catalogNow()) catalogNow().offerUpdate(ws, cmd); },
    web: appWeb,
    ai: appAI,
    image: (prompt, out, o) => images.make(prompt, out, o),
  });
  give({ apps });
  // A new app folder (made by hand or by an agent) is watched once it has an app.json.
  setInterval(() => M.time('apps watch', () => { for (const B of WS.values()) { if (B.apps) B.apps.watch(); } }), 4000);
  // Downloads agents take outside a task: in ~/Pylon/Downloads, where agents may read them (the
  // pylon's data folder is closed to them). Ones from before move there.
  const dlDir = path.join(workspaces.dir(FIRST), 'Downloads'), oldDl = path.join(app.getPath('userData'), 'downloads');
  try {
    for (const f of fs.readdirSync(oldDl)) {
      fs.mkdirSync(dlDir, { recursive: true });
      let to = path.join(dlDir, f);
      for (let n = 2; fs.existsSync(to); n++) to = path.join(dlDir, f.replace(/(\.[^.]*)?$/, ` (${n})$1`));
      try { fs.renameSync(path.join(oldDl, f), to); } catch (err) { /* left */ }
    }
    fs.rmdirSync(oldDl);
  } catch (err) { /* none */ }
  Object.assign(keeperRef, makeKeeper({ vault, conns, approve: approveWhy, sshDir: pylon.sshDir, downloadsDir: () => path.join(workspaces.dir(wsNow()), 'Downloads'), checkSsh, onVault: () => sendPages('vault', vault.forUser()) }));
  conns.on('change', pushState);
  // Settings › You goes by the connections that share the email's sign-in: added, renamed, removed or signed out.
  conns.on('change', () => { if (emailNames() !== emailNamedNow()) { setEmailNamed(emailNames()); sendPages('google-id', null); } });
  conns.on('tasks', () => M.time('on tasks', () => { M.time('voiceTasks', voiceTasks); M.time('watchTasks', watchTasks); M.time('syncOld', syncOld); M.time('syncComments', syncComments); heldEnds(); team().changed(); pushState(); sendPages('tasks', null); }));
  setInterval(() => M.time('dashTick', () => SCR.each(dashTick)), 20000); // (what each screen shows)
  // Test copies still open from before Pylon started anew: nobody is using them, so they close.
  // (Also of a builder that's archived since: its folder is still there.)
  setTimeout(async () => {
    if (!improve.available()) return;
    const all = path.join(pylon.filesRoot, '.Builders');
    let ids = []; try { ids = fs.readdirSync(all).filter((n) => /^t[a-f0-9]+$/.test(n)); } catch (e) { /* none */ }
    for (const id of ids) try { await (improverOf(conns.task(id)) || makeImprove(Object.assign({}, improveOpts, { base: path.join(all, id), key: id }))).sweep(); } catch (e) { console.error('Test copies:', e.message); }
  }, 5000);
  // Saving tasks: how long, and how much is written (tasks.json and the steps files).
  const flush = conns.flushTasks.bind(conns);
  let savedSteps = 0; // how much of it is steps; the rest is tasks.json
  conns.flushTasks = () => { const t0 = performance.now(); conns.wrote = conns.wroteSteps = 0; try { flush(); } finally { M.add('saveTasks', performance.now() - t0, conns.wrote); savedSteps += conns.wroteSteps || 0; } };
  // Once a minute, where Pylon's own time went: pyl pylon log --grep perf.
  setInterval(() => { const cpu = M.cpu(), l = M.take(); if (l) { trace('perf', `cpu ${cpu}% · ` + (savedSteps ? `steps ${Math.round(savedSteps / 1024)} KB · ` : '') + l); savedSteps = 0; if (TEST_COPY) console.log('[perf]', `cpu ${cpu}% · ` + l); } }, 60000).unref();
  watchTasks();
  // SSH connections from before keys were kept in the vault: their key file, or the one the user's
  // SSH config gives the address, moves in. And no key copy is left from a run that ended badly.
  SSHKEYS.dropAll(pylon.sshDir);
  for (const c of conns.list()) if (c.kind !== 'ssh' && !c.icon) learnIcon(c, '').catch(() => {});
  for (const c of conns.list()) {
    if (c.kind !== 'ssh' || c.keyId) continue;
    try { const s = { host: c.host, user: c.user, keyPath: c.keyPath }; if (adoptKey(s) && s.keyId) conns.update(c.id, { keyId: s.keyId, keyPath: '', user: c.user || s.user }); } catch (e) { console.error('SSH key for', c.id + ':', e.message); }
  }
  // Hosts never checked (from before checks, or just moved over): once, so their state is true.
  for (const c of conns.list()) if (c.kind === 'ssh' && !c.checkedAt) checkSsh(c).catch((e) => console.error('SSH check:', e.message)); else sshStill(c);
  conns.on('memo', (id) => sendPages('memo', id));
  // Keys kept for an API added without a name were titled "undefined token": named after it now.
  if (vault.available()) {
    for (const c of conns.list()) {
      if (c.kind !== 'api' || !c.secretId) continue;
      try { const it = vault.get(c.secretId); if (/^undefined\b/.test(it.title || '')) vault.update(it.id, { title: String(it.title).replace(/^undefined/, c.name) }); } catch (e) { /* gone */ }
    }
  }
  // A connection's connection.json, edited (by an agent, or the user): its name, about, workspaces.
  conns.on('info', (id, d) => applyConnInfo(id, d));
  for (const c of conns.list()) { const d = c.kind === 'app' ? null : conns.readInfo(c.id); if (d) applyConnInfo(c.id, d); }
  conns.writeInfos();
  team().writeAll();
  // Each workspace's apps (bundle), the shown one's as notes, sheets, files, calendar, hooks.
  for (const w of workspaces.list()) bundle(w.id);
  useWs(wsNow());
  if (welcomeDue()) setWelcoming(true);
  if (FAR.on || !welcomeDue()) try { ensureAssistant(); } catch (e) { console.error('Assistant:', e); }
  // A website signing out can set off hooks in any workspace that has it.
  conns.on('state', (c, was) => { if (c.kind === 'web' && was === 'ok' && c.state === 'needs') for (const B of WS.values()) B.hooks.event(c.id, 'signed_out', { name: c.name, note: c.stateNote || '' }); });
  // Connections' watches (src/watch.js): what's new on them, as events for agents' hooks.
  watches = WATCH.makeWatches({
    conns, run: (c, label) => pylon.tileRun([c.id], label, 'Watch', {}, true),
    // (Its function lies where any agent in the connection's workspaces may write it: what's off for one of them is off here.)
    box: (c) => { const wss = workspaces.list().map((w) => w.id).filter((w) => inWs(c, w)); return scriptBox(wss, {}, agentsLive().filter((t) => t.access && wss.includes(wsOfTask(t))).map((t) => t.id)); },
    fnFile: (c, fn) => { const f = pylon.fnList(c).find((x) => x.name === fn); return f ? f.file : ''; },
    emit: (c, event, data) => { for (const B of WS.values()) B.hooks.event(c.id, event, data); },
    changed: (c) => sendPages('hooks', c.id), waits: () => watchWaits,
  });
  watchWaits = WATCHWAIT.makeWatchWaits({
    conns, owner: watchOwner, tell: tellWatch, run: (c, why) => watches.run(c, why).catch((e) => console.error('Watch:', e.message)),
    wait: (c, kind, w) => outside(() => pylon.waitForWatch(c, kind, { task: w.agent ? w.agent.id : '', title: w.agent ? taskName(w.agent) : '', signal: w.signal, still: w.still, asked: w.asked,
      busy: (t) => !!t.far || (inFront() && macIdle() < 60000 && (tabs.active === t || paneNow() === t)) })), // (far: on another Mac)
  });
  give({ watchWaits });
  // In at a website: another connection to the same site, with the same cookies, may be too. Its wait looks, and its watch.
  const besides = (c) => (c.kind === 'web' ? conns.list().filter((x) => x.id !== c.id && x.kind === 'web' && (x.partition || '') === (c.partition || '') && x.state === 'needs' && SV.siteOf(x.url) === SV.siteOf(c.url)) : []);
  conns.on('state', (c, was) => { if (c.state === 'ok' && was !== 'ok') for (const x of [c, ...besides(c)]) { pylon.maybeIn(x.id); watchWaits.signedIn(x); } });
  watches.start();
  watchWaits.start();
  updater = SERVER.on ? SERVER.setUp({ dir: app.getPath('userData'), devices, changed: () => pushState(),
    busy: () => inCall() || devices.home.using().length > 0 || devices.phones.using().length > 0 || [...taskRunners.values()].some((r) => r.busy) })
    : UPD.setUp({ tried: file('update-tried.json'), prompt, comesBack: () => { setComesBack(true); }, changed: () => pushState(), loginEnv: () => loginEnv(), unseen: () => SHUT.is, quiet });
  give({ updater });
  // Setup (Settings › Tools and the agents' Install): a tool installed changes what agents find.
  let agentsWere = '';
  setTimeout(() => { updateAgents(); setInterval(updateAgents, 3600 * 1000); }, 60 * 1000);
  sounds = SOUNDS.setUp({ findCodex, codexAuth, liveModel: codexLiveModel });
  give({ sounds });
  images = IMAGES.setUp({ findCodex, codexAuth, liveModel: codexLiveModel, findAgy, agyAuth, settings });
  give({ images });
  setup = SETUP.setUp({ dataDir: app.getPath('userData'), closed: () => closedAll(), env: async () => cleanEnv(await loginEnv()), changed: () => {
    const l = setup.list();
    sendPages('setup', l);
    checkSetup();
    const now = l.filter((t) => t.kind === 'agent').map((t) => t.id + t.ok).join();
    if (now !== agentsWere) { agentsWere = now; agentStatus().then((st) => sendPages('status', st)).catch(() => {}); }
  } });
  give({ setup });
  setTimeout(() => checkTools(true), 5000);
  setTimeout(() => { tempClear(); setInterval(tempClear, 6 * 3600 * 1000); }, 3 * 60 * 1000);
  // Pylon's essential apps are always there: nothing for the user to add, and agents know them.
  for (const [id, x] of Object.entries(APPS)) if (x.essential) { try { conns.add({ kind: 'app', app: id }); } catch (e) { /* later */ } }
  setInterval(() => M.time('calTick', calTick), 30000);
  setInterval(() => M.time('pieces', () => { if (!isQuitting()) pieces.look(); }), 60000);

  // pyl's way in from a task's sandbox, which allows this one socket and no other local port.
  // Outside the data folder (the sandbox can't read that) and short enough for a socket path.
  const sock = path.join(os.homedir(), 'Library', 'Caches', 'Pylon', 'pyl-' + crypto.createHash('sha256').update(app.getPath('userData')).digest('hex').slice(0, 10) + '.sock');
  projJobs = makeJobs();
  give({ projJobs }); movingStarts(); takeUp(); startHooks();
  mcp = await startMcp({ port: conf.port, sock, tokens: { [conf.token]: 'terminal' }, taskOf: (k) => taskKeys.get(k) || '', tools, onCall: onToolCall,
    // Each command runs in its own scope, so the cards it opens can be withdrawn if its caller
    // goes away: a card nobody is waiting on any more only gets in the way.
    pyl: async (body, src, signal, note) => {
      if (src === 'task' && !conns.task(body.task)) return { out: 'This task isn’t there any more.', code: 77 };
      if (isGoingAway() && src === 'task') return { out: 'Pylon is restarting.', code: 75, again: true }; // it asks again, once Pylon is back
      if (takenUp.has(body.task)) await takenUp.get(body.task);
      const run = src === 'task' && typeof body.n === 'string' && /^[\w-]{8,40}$/.test(body.n) ? conns.task(body.task).run : '';
      if (!run) return pylDo(body, signal, note);
      return DID.once(run, body.n, Array.isArray(body.argv) ? body.argv.map(String) : [], (waits) => pylDo(body, signal, note, waits)).then((r) => {
        if (!pagesAnew.has(body.task) || (body.argv || [])[0] !== 'web') return r;
        pagesAnew.delete(body.task);
        return Object.assign({}, r, { skill: ['[Pylon restarted while you worked. The websites’ pages were opened anew: what was typed or opened on one before may be gone, so look at it before you go on.]', r.skill].filter(Boolean).join('\n\n') });
      });
    },
    // A script's call under pyl run (see pylon.proxy).
    // (Its script gone, a card it opened is one nobody waits for: it stays, as a command's does.)
    proxy: (key, conn, rq) => {
      const waits = !!rq.headers['x-pyl-waits']; // an agent's script, whose pyl asks again once Pylon is back (bin/pyl.js, callsOf)
      const n = String(rq.headers['x-pyl-call'] || '');
      delete rq.headers['x-pyl-waits']; delete rq.headers['x-pyl-call'];
      if (isGoingAway() && waits) return { status: 503, headers: { 'x-pyl-again': '1' }, body: Buffer.alloc(0) };
      const run = waits && /^[\w-]{8,40}$/.test(n) ? (conns.task(pylon.taskOfRun(key)) || {}).run : '';
      if (run && !DID.call(run, n)) return { status: 409, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ error: 'Pylon restarted in the middle of this call. It may or may not have been done: look before you make it again.' })) };
      const scope = { prompts: new Set(), signal: rq.signal };
      if (rq.signal) rq.signal.addEventListener('abort', () => { for (const id of scope.prompts) answer(id, asksLive(id) ? 'gone' : null); });
      const p = cmdScope.run(scope, () => pylon.proxy(key, conn, rq));
      if (waits) { calling.add(p); const over = () => calling.delete(p); p.then(over, over); }
      return p;
    } });
  give({ mcp });
  // For pyl and the stdio bridge: where Pylon is listening, and its tools for when it's closed.
  conf.livePort = mcp.port; conf.sock = mcp.sock;
  writeJson('connect.json', conf);
  writeJson('tools.json', { version: VERSION, instructions: INSTRUCTIONS, tools: tools.list });
  const signIn = (id, name, args, find) => { signIns[id] = FAR.make({ id, name, args, find, openScript: path.join(app.getAppPath(), 'bin', 'pylon-open'), dir: app.getPath('userData') }); };
  signIn('claude', 'Claude Code', ['auth', 'login'], findClaude); signIn('codex', 'Codex', ['login'], findCodex); signIn('antigravity', 'Antigravity', ['login'], findAgy);
  for (const [id, s] of Object.entries(signIns)) {
    s.on('open', (url) => onSignInOpen(id, url));
    s.on('note', (n) => sendPages('login', Object.assign({ id, state: 'waiting', url: s.url }, s.now(), { note: n })));
    s.on('done', (r) => onSignInDone(id, r));
  }
  farAi.watch();

  ipcMain.handle('app', (e, op, arg) => asked('app', e, op, arg));
  ipcMain.handle('ui', (e, cmd, arg) => asked('ui', e, cmd, arg));
  ipcMain.handle('page', (e, cmd, arg) => asked('page', e, cmd, arg));
  // A file dropped on another Mac's Pylon is on this Mac (there.js).
  ipcMain.on('dropped', (e, p) => { if (devices && devices.there) devices.there.dropped(e.sender, p); });
  ipcMain.on('win-drag', (e, what) => winDrag(e.sender, String(what || '')));
  settings.on('change', (key) => {
    if (['theme', 'uiText'].includes(key)) applyAppearance();
    else sendPages('settings', settings.all);
    if (key === 'keepAwake') { devices.awake(); sendPages('devices', null); }
    // Assistant, until it's first used, is as a new agent would be: Set up may have changed which one.
    const a = key === 'agent' && assistant();
    if (a && !a.steps.length) conns.updateTask(a.id, { agent: settings.get('agent') });
    if (key === 'pageZoom') for (const t of SCR.here.tabs.all()) if (!t.isInternal()) t.wc.setZoomFactor(settings.get('pageZoom') / 100);
  });
  nativeTheme.on('updated', () => { if (win.isDestroyed()) return; win.setBackgroundColor(frameBg()); for (const t of allTabs()) t.view.setBackgroundColor(tabBg(t.wc.getURL())); SCR.each(() => { send('prefs', prefs()); sendNote('prefs', prefs()); }); });

  const saved = readJson('session.json', null);
  const urls = process.argv.filter((a) => /^https?:\/\//.test(a));
  if (urls.length) urls.forEach((u) => tabs.open(u));
  else if (settings.get('restoreTabs') && saved && saved.v === 2 && saved.tabs.length) {
    // A page that asked for a password isn't brought back:
    // opening it can send a code nobody asked for (GoDaddy does). Its connection says to sign in.
    // Welcome isn't brought back: it opens again by itself while it's still needed. Nor is Set up, a page Pylon had.
    for (const x of saved.tabs.filter((y) => !/^browser:\/\/(build(er)?\/|task\/(?!\?(.*&)?id=)|settings\/\?welcome=1|home\/(?!\?))/.test(y.url) && !y.asks)) {
      const t = tabs.open(x.url, { later: true, src: conns.get(x.src) ? x.src : conns.partitionOf(x.conn) ? x.conn : '' });
      t.before = true; // (whose workspace it was used in isn't known: goneTo)
      if (x.conn && conns.get(x.conn)) { t.conn = x.conn; t.agentTab = true; }
    }
    // Their pages load once the agent's has drawn (taskDrawn), or soon anyway.
    setTimeout(() => SCR.here.tabs.loadLater(), 3000);
    // The tabs come back behind; Pylon opens to an agent, never to the page last on show (Settings).
    openHome();
  } else {
    // Nothing to bring back: where Assistant is.
    const a = assistant();
    if (a && wsOfTask(a) !== wsNow()) { workspaces.setCurrent(wsOfTask(a)); useWs(wsNow()); }
    openHome();
  }

  stillKid = require('./still').start({ dir: app.getPath('userData'), args: process.argv.slice(1), gpu: require('./gpu').pid, trace, told: (t) => setTimeout(() => toast(t), 4000) });
  give({ stillKid });
  devices.on('link', (x) => SCR.each(() => send('devices', { link: x })));
  devices.on('notice', connectedNotice);
  // It stopped using Pylon: what it said aloud ends with it.
  devices.home.on('change', (seat) => { if (seat && !seat.on && voice && !voicePhoneNow() && voiceAtNow() === seat.screen) voice.stop(); });
  require('./comings').start(trace); devices.start();
  visits = makeVisits(); visits.start();
  give({ visits });
  guests = makeGuests(); guests.start();
  give({ guests });
  devices.began = true;
  connectedNotice();
  usageNotice();
  for (const u of linksEarly.splice(0)) linkOpened(u);
  win.on('resize', layout);
  win.on('focus', () => { USE.used(); talkSeen(); if (keysTo !== 'side') giveKeys(tabs && tabs.active); /* (a name being typed in the side panel) */ shelfStale('', 'shown'); /* one may have been deleted in Finder */ checkPath().catch(() => {}); if (Date.now() - setupAtNow() > 60000) checkSetup(); checkTools(); seenTask(); });
  // What blocks agents shows as a number on the gear (settingsNeeds): nothing opens by itself.
  setTimeout(() => checkSetup(), 3000);
  talkStart();
  checkPath().catch(() => {});
  if (SHUT.on) win.on('close', (e) => { if (!isQuitting()) { e.preventDefault(); shutWindow(); } });
  else win.on('close', (e) => { if (!leftSavedNow() && tabs && (inCall() || devices.home.seated().length || allTabs().some((t) => t.unsaved))) { e.preventDefault(); app.quit(); } });
  win.on('closed', () => app.quit());
  layout();
  stack();
  buildMenu();
  MENUBAR.start({ needs: () => { bringUp(); SCR.here.run(() => showSource('needs')); }, open: openAgain, quit: askQuit });
  // Once Welcome is done, so it's never the first thing Pylon does.
  const atLoginOnce = () => { if (!settings.get('welcomed') || settings.get('loginAsked') || !SHUT.on) return; settings.set('loginAsked', true); if (!SHUT.atLogin().off) SHUT.setLogin(true); };
  settings.on('change', (key) => { if (key === 'welcomed') atLoginOnce(); });
  atLoginOnce();
  pushState();
  if (SERVER.on) { updater.up(); setComesBack(true); } // (closed on a server, it's always to open again: its service sees to that)
  console.log(`Pylon at http://127.0.0.1:${mcp.port} (pyl: ${path.join(PYL_BIN, 'pyl')})`);
}

app.on('second-instance', () => { if (SHUT.is) openAgain(); else if (win) shownWin().focus(); });
app.on('activate', () => { if (SHUT.is) openAgain(); }); // its icon in the Dock, or opened once more
// What pages are told the browser is (src/says-who.js): Chrome, and to Google's sign-in what it is, Electron.
function plainUserAgent() {
  const WHO = require('./says-who'), own = WHO.bare(app.userAgentFallback);
  app.userAgentFallback = WHO.toSites(own);
  eachSession((ses) => { ses.setUserAgent(app.userAgentFallback); WHO.tellGoogle(ses, own); });
  eachSession(keepSignIns);
  readySession(PARTITION);
}
// Sign-ins outlive a restart, as in a browser that opens where it left off: a cookie meant to last
// until the browser closes (no expiry: GoDaddy's, many others') is kept for 30 days instead. The
// site still ends the session when it says so. Without this every restart signed out of those
// sites, and signing in again sent a code each time.
const KEEP_DAYS = 30;
function keepSignIns(ses) {
  ses.cookies.on('changed', (e, c, cause, removed) => {
    if (removed || !c.session || !c.domain) return;
    const host = c.domain.replace(/^\./, '');
    const o = { url: `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expirationDate: Math.floor(Date.now() / 1000) + KEEP_DAYS * 86400 };
    if (!c.hostOnly) o.domain = c.domain;
    ses.cookies.set(o).catch(() => {});
  });
}
// Everything is there now: each piece gets what the others and main.js have. The stores follow in start, as they're made.
for (const p of PARTS) give(p);
app.whenReady().then(() => DOCK.start(TEST_COPY)).then(plainUserAgent).then(start).catch((e) => { console.error(e); app.quit(); });
