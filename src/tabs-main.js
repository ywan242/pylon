'use strict';
const TELL = require('./page-tell');
const SCR = require('./screens');
const { keepTyped, typedIn } = require('./typed');
const SHUT = require('./shut');
const FAR = require('./signin-far');
// Handed in (main.js, give):
//   asks-main: seenTask
//   connections-main: openConn
//   ground: param isTask PYL_PAGES kindOf APP_PAGES cmdScope inFront wsNow wsOfTask trace STARTED HOME send pushState
//     sendPages AGENT_LABEL
//   layout-main: farSite paneNow paneSite drawnFar outOfPane layout stack awayWins beside
//   made-main: notesConn designsConn wsAgents openHome inWelcome welcomeTab welcomeStart
//   main: conns devices settings apps
//   projects-main: products openProject
//   sites-main: ownStore sharedConn look
//   state-main: tabView
//   terminal-main: openTermTab
//   things-main: dashboardsConn videosConn filesConn
//   window-main: usedThere
//   workspaces-main: pageWs
let conns, param, usedThere, devices, isTask, PYL_PAGES, kindOf, settings, ownStore, sharedConn, APP_PAGES, notesConn,
  designsConn, dashboardsConn, videosConn, apps, products, cmdScope, inFront, farSite, paneNow, paneSite, wsNow, wsAgents,
  wsOfTask, seenTask, drawnFar, outOfPane, layout, stack, trace, STARTED, pageWs, HOME, openHome, openProject, openConn,
  inWelcome, welcomeTab, welcomeStart, tabView, look, awayWins, openTermTab, send, filesConn, pushState, sendPages, beside,
  AGENT_LABEL;
function take(o) {
  ({ conns = conns, param = param, usedThere = usedThere, devices = devices, isTask = isTask, PYL_PAGES = PYL_PAGES,
    kindOf = kindOf, settings = settings, ownStore = ownStore, sharedConn = sharedConn, APP_PAGES = APP_PAGES,
    notesConn = notesConn, designsConn = designsConn, dashboardsConn = dashboardsConn, videosConn = videosConn, apps = apps,
    products = products, cmdScope = cmdScope, inFront = inFront, farSite = farSite, paneNow = paneNow, paneSite = paneSite,
    wsNow = wsNow, wsAgents = wsAgents, wsOfTask = wsOfTask, seenTask = seenTask, drawnFar = drawnFar, outOfPane = outOfPane,
    layout = layout, stack = stack, trace = trace, STARTED = STARTED, pageWs = pageWs, HOME = HOME, openHome = openHome,
    openProject = openProject, openConn = openConn, inWelcome = inWelcome, welcomeTab = welcomeTab, welcomeStart = welcomeStart,
    tabView = tabView, look = look, awayWins = awayWins, openTermTab = openTermTab, send = send, filesConn = filesConn,
    pushState = pushState, sendPages = sendPages, beside = beside, AGENT_LABEL = AGENT_LABEL } = o);
}

// A conversation that isn't on screen isn't drawn again at every step of every agent: only when its own agent did
// something, at most every few seconds. Shown, it's told at once (onShown).
function tellLater(t) {
  const x = conns.task(param(t, 'id'));
  if (t.tellT || (x && x.updated === t.told)) return;
  t.tellT = setTimeout(() => { t.tellT = null; if (tabs.get(t.id) !== t || t.wc.isDestroyed()) return; const y = conns.task(param(t, 'id')); t.told = y && y.updated; t.wc.send('page:tasks', null); }, 4000);
}
// Only to this screen's.
function pagesHere(channel, data) {
  if (!tabs) return;
  const seat = usedThere();
  if (seat && seat.agent && ['login', 'status'].includes(channel)) data = FAR.veil(data);
  if (seat) seat.out('pages', { ch: channel, d: require('./link').pack(data) });
  for (const t of tabs.all()) if (!t.wc.isDestroyed() && t.isInternal() && !(seat && devices.home.asleep(t.wc))) {
    if ((channel === 'tasks' || channel === 'pyl') && isTask(t) && tabs.active !== t && !t.away) tellLater(t);
    else TELL.tell(t, channel, channel !== 'pyl' || PYL_PAGES.has(kindOf(t)) ? data : null);
  }
  if (!seat && floatView && !floatView.webContents.isDestroyed()) floatView.webContents.send('page:' + channel, data);
}

// Typed text → address. Phrases become a search.
function normalize(input) {
  const s = String(input || '').trim();
  if (!s) return 'about:blank';
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^:/\s]+:\d/.test(s)) return s;
  if (/^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
  if (/^[^\s/]+\.(localhost|test|local|internal)(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
  if (!/\s/.test(s) && /^[^\s/:]+:\d+(\/.*)?$/.test(s)) return 'http://' + s;
  if (!/\s/.test(s) && /^[^\s/]+\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(s)) return 'https://' + s;
  return settings ? settings.searchUrl(s) : 'https://www.google.com/search?q=' + encodeURIComponent(s);
}
function connOfTab(t) {
  const k = kindOf(t);
  if (k === 'web') return (t.conn && conns.get(t.conn)) || (t.src && conns.get(t.src)) || ownStore(t) || sharedConn(t.url);
  if (k === 'connection' || k === 'term' || k === 'memo' || APP_PAGES.has(k)) return conns.get(param(t, 'id'));
  if (k === 'away') return conns.get(param(t, 'id')); // a website, on a device's screen
  if (k === 'note') return notesConn();
  if (k === 'design') return designsConn();
  if (k === 'dashboard') return dashboardsConn();
  if (k === 'video') return videosConn();
  if (k === 'task') return isTask(t) ? null : conns.get(param(t, 'conn'));
  return null;
}

/* ---------- Where a tab belongs ---------- */
// Every tab belongs to a source: a connection, Home, Settings, Tasks, or 'loose' (pages of no
// connection). The left panel picks the source and the strip shows only its tabs, the source's own
// page pinned first. Tasks belong to no connection: a task's page is the only tab while it's open.
const PINNED = new Set(['home', 'project', 'connection', 'settings', 'notes', 'calendar', 'files', 'sheets', 'designs', 'dashboards', 'videos', 'cards', 'cloud']);
const pinned = (t) => PINNED.has(kindOf(t)) || isTask(t);
function srcOf(t) {
  if (!t) return 'home';
  const k = kindOf(t);
  if (k === 'home') return param(t, 'view') === 'apps' ? 'allapps' : param(t, 'view') === 'needs' ? 'needs' : 'allconns'; // Needs you, All apps and Connections are views of Home
  if (k === 'settings' || k === 'look' || k === 'cloud') return 'settings';
  if (k === 'project' || (k === 'file' && param(t, 'pj'))) return 'project:' + param(t, k === 'file' ? 'pj' : 'id'); // and a file of its Resources
  if (k === 'app') return 'app:' + (apps ? apps.hostOf(t.wc.getURL() || t.wanted || '') : '');
  if (k === 'task') { const c = connOfTab(t); return c ? c.id : 'tasks'; }
  if (k === 'connection' || k === 'term' || k === 'memo' || APP_PAGES.has(k)) {
    const id = param(t, 'id');
    if (conns.get(id)) return id;
    // An app's page opened by its address alone is still that app's.
    if (APP_PAGES.has(k)) { const c = conns.list().find((x) => x.kind === 'app' && x.app === k); return c ? c.id : 'allapps'; }
    return k === 'connection' ? 'allconns' : 'home';
  }
  if (k === 'note') { const c = notesConn(); return c ? c.id : 'home'; }
  if (k === 'design') { const c = designsConn(); return c ? c.id : 'home'; }
  if (k === 'dashboard') { const c = dashboardsConn(); return c ? c.id : 'home'; }
  if (k === 'video') { const c = videosConn(); return c ? c.id : 'home'; }
  const c = connOfTab(t);
  if (c) return c.id;
  // A page opened from an app (a result's link) stays beside it, in the app's tabs.
  const by = t.openedBy && tabs.get(t.openedBy);
  if (by && kindOf(by) === 'app') return srcOf(by);
  // What a project makes, opened from its page.
  const made = /^made:\/\/([^/]+)/.exec(t.wc.isDestroyed() ? '' : t.wc.getURL() || t.wanted || ''), of = made && products().find(made[1]);
  if (of) return 'project:' + of.p.id;
  if (/^project:/.test(t.src || '')) return t.src;
  return 'loose';
}
function srcTabs(src) {
  const list = tabs.all().filter((t) => !isTask(t) && (kindOf(t) !== 'file' || param(t, 'pj')) && !param(t, 'for') && !String(param(t, 'id') || '').startsWith('local:') && srcOf(t) === src);
  return list.filter((t) => PINNED.has(kindOf(t))).concat(list.filter((t) => !PINNED.has(kindOf(t))));
}
// The page just opened gets the keyboard, so typing goes into it without a click
// first. Once for each page shown: not when the same one is drawn again, never for an agent's
// command, and not from under a card that asks.
const keysFree = () => !cmdScope.getStore() && !!win && !win.isDestroyed() && inFront() && !overlay && !(noteBox.visible && noteBox.mode === 'modal');
function giveKeys(t) {
  if (!t || t.id === keysTo || t.wc.isDestroyed()) return;
  if (hush) { keysTo = t.id; return; } // (nor later, as the window comes in front again)
  if (!keysFree()) return;
  keysTo = t.id;
  toKeys(t);
}
// (A website used on a device: its picture there.)
function toKeys(t) {
  const seat = usedThere(), s = seat && (SCR.here.tabs.get(t.id) === t ? t : farSite(t));
  t.opening = false;
  if (s || (seat && keysFrom)) seat.out('focus', { v: (s || t).wc.id, ...(keysFrom ? { from: keysFrom } : {}) }); else t.wc.focus();
}
// What comes on screen by itself (a window a page opened, one that closed itself, an agent's click): the keyboard goes
// along only if it was in t, the page it comes from. In doubt nobody gets it: one more click is better than the rest
// of a password in another page. Where it is on a device only that knows: it's told which page to ask for (hand, there.js).
let hush = false, keysFrom = 0;
const hushed = () => hush;
const setKeysFrom = (v) => { keysFrom = v; };
function along(t, fn) {
  const was = [hush, keysFrom], seat = usedThere();
  hush = t.byAgent() || (!seat && lastFocus !== t.wc); // (in this screen: one page can close on two)
  if (seat) keysFrom = t.wcId;
  try { return fn(); } finally { [hush, keysFrom] = was; }
}
function quietly(fn) { const was = hush; hush = true; try { return fn(); } finally { hush = was; } }
// A dialog closed: back to the page they were in before it, or to one it opened. Not known which of two: nobody gets it.
function dialogShut() {
  const a = tabs.active, was = overFrom || {}, seat = usedThere(), p = paneNow();
  overFrom = null;
  if (!a) return;
  if (was.tab && was.tab !== a.id) toKeys(a);
  else if (seat) seat.out('focus', { v: (farSite(a) || a).wc.id, back: true });
  else if (p && was.wc === p.wc) p.wc.focus();
  else if (floatView && floatView.getVisible() && was.wc === floatView.webContents) was.wc.focus();
  else if (!p || was.wc === a.wc) a.wc.focus();
}
// A card has been answered: back to the page the keyboard was in (was.wc), or to one the answer opened.
function keysBack(was) {
  const a = tabs && tabs.active, wc = was && was.wc;
  if (!was || !a || !keysFree()) return;
  if (a.id !== was.tab && (a.shownAt || 0) >= was.done) { keysHere(a); return; }
  if (!wc || wc.isDestroyed()) return;
  const t = tabs.all().find((x) => x.wc === wc);
  if (t) keysHere(t); else if (!floatView || wc !== floatView.webContents || floatView.getVisible()) wc.focus();
}
// The same for a page they were on already, or one beside the conversation, that they sent somewhere themselves (Back,
// Reload, an address): no page takes the keyboard by loading (KEYS_STAY, tabs.js).
function keysHere(t) {
  if (!t || t.wc.isDestroyed() || hush || !keysFree()) return;
  if (tabs.active === t) { keysTo = ''; giveKeys(t); } else if (paneNow() === t || (paneSite() || {}).t === t) toKeys(t);
}
// The workspace a website or an app was last gone to in, for pyl screen (screenWhose): by the user, or when it's
// opened. One that only comes forward, as the page before it closed or the workspace changed, stays as it was.
let turning = false;
const setTurning = (v) => { turning = v; };
const goneTo = (t) => { if (t) t.shownWs = wsNow(); };
let heardIn = null;
// Conversations kept loaded behind the one in front: back to one takes under 10 ms, loading it some 120. Measured, a page
// holds 35 to 50 MB of its own however long its conversation (it has only the end of it), so these are 400 MB at most.
const KEEP_TALKS = 8;
function onShown() {
  const t = tabs.active;
  if (!t) return;
  if (heardIn && heardIn !== t && isTask(heardIn) && !heardIn.wc.isDestroyed()) heardIn.wc.send('page:quiet', null); // a sound played in the one left stops
  heardIn = t;
  const src = srcOf(t);
  if (src !== curSrc) { prevSrc = curSrc; curSrc = src; }
  t.shownAt = Date.now();
  if (!t.shownWs && !turning && !t.before) goneTo(t);
  const ag = isTask(t) && conns.task(param(t, 'id')); // what its workspace opens on next time (openHome)
  if (ag && ag.kind === 'agent' && !(ag.openedAt && wsAgents(wsOfTask(ag))[0] === ag)) { ag.openedAt = t.shownAt; conns.saveTasks(); } // (a look isn't a change: "updated" stays)
  if (isTask(t) && !t.wc.isDestroyed()) t.wc.send('page:shown', null); // what it wasn't told while it was away
  giveKeys(t);
  seenTask();
  if (!isTask(t)) lastTab[src] = t.id;
  // A task's page that loaded while another was in front said where its panel goes too early (only
  // the page in front may): ask it again now. Its panel shut is asked too: it may have opened meanwhile.
  else if ((!pane || pane.owner !== t.id || !pane.open) && !t.wc.isDestroyed()) t.wc.send('page:pane', { again: true });
  // A task's page is opened from the panel each time; keep the last ones open, close the rest.
  const old = tabs.all().filter((x) => x !== t && isTask(x)).sort((a, b) => (b.shownAt || 0) - (a.shownAt || 0)).slice(KEEP_TALKS);
  for (const x of old) tabs.close(x.id);
}
// Another conversation was picked: the one before stays on screen, its panel too, over the new one until that has drawn
// (task-drawn) or HOLD_MS went by. The new one is under it already, and has the keyboard. (On another Mac: there.js.)
const HOLD_MS = 500; // a first draw takes some 100 ms here, several times that on a busy Mac; longer looks as if the click did nothing
function holdOver(t, was) {
  const S = SCR.now(), h = S.held;
  if (h) { clearTimeout(h.timer); S.held = null; }
  if (was && was !== t) S.went = isTask(t) ? { t, at: S.clickAt || Date.now(), kept: !!t.drawn } : null;
  S.clickAt = 0;
  const cold = isTask(t) && !t.drawn && !S.seat && !!win && !win.isDestroyed();
  if (cold) keepTyped(t, t.wc);
  if (h && !cold) h.on.forEach(unheld);
  if (!cold || SHUT.is || !win.isVisible()) return;
  const on = (h ? h.on : was && isTask(was) ? [was, inPane] : []).filter((x) => x && x !== t && tabs.get(x.id) === x && !x.away && !x.wc.isDestroyed());
  if (h) h.on.filter((x) => !on.includes(x)).forEach(unheld);
  const float = h ? h.float : !!floatView && floatView.getVisible(); // (the small conversation over an expanded panel)
  if (on.length) S.held = { t, on, float, timer: setTimeout(() => S.run(() => { if (S.went && S.went.t === t) S.went.late = true; endHold(); }), HOLD_MS) };
}
const isHeld = (x) => { const h = SCR.now().held; return !!h && !!x && h.on.includes(x) && tabs.get(x.id) === x; };
// Off the screen, one from the panel as big as a tab again, as placePane would have done.
function unheld(x) {
  if (tabs.get(x.id) !== x || x.wc.isDestroyed() || x.away || x === tabs.active || x === paneNow() || drawnFar(x)) return;
  x.view.setVisible(false);
  if (!isTask(x)) { outOfPane(x); x.wc.send('page:frame', { framed: false }); }
}
function endHold() {
  const S = SCR.now(), h = S.held;
  if (!h) return;
  clearTimeout(h.timer);
  S.held = null;
  const keys = h.on.some((x) => !x.wc.isDestroyed() && x.wc.isFocused()) || (h.float && floatView.webContents.isFocused());
  h.on.forEach(unheld);
  layout(); stack();
  if (keys && tabs.active === h.t && keysFree()) toKeys(h.t); // clicked in the one before meanwhile
}
// A conversation's page has drawn, the first time or what came while it was away: → what was typed for it meanwhile.
let firstDrawn = false; // since the start
function taskDrawn(t) {
  const S = SCR.now(), w = S.went, n = ((conns.task(param(t, 'id')) || {}).steps || []).length;
  t.drawn = true;
  if (!firstDrawn) { firstDrawn = true; trace('perf', `the first conversation ${Date.now() - STARTED} ms after the start · ${n} steps`); SCR.here.tabs.loadLater(); }
  if (S.held && S.held.t === t) endHold();
  if (w && w.t === t) { S.went = null; if (!S.seat) wentIn(Date.now() - w.at, w, n, 'this Mac'); }
  return { typed: typedIn(t) };
}
// How long a switch took, from the click until it had drawn: pyl pylon log --grep perf.
const wentIn = (ms, w, n, where) => trace('perf', `switch ${ms} ms · ${w.kept ? 'was loaded' : 'loaded now'}${n ? ` · ${n} steps` : ''} · ${where}${w.late ? ` · empty from ${HOLD_MS} ms` : ''}`);
// The tab a source opens on: the one last shown there, else its first page (a website or a
// terminal before the connection's own page), else its own page.
function srcDefault(src, not) {
  // An app's page opened for another workspace's task (…&ws=) isn't what its name opens here.
  const here = (x) => !pageWs(x) || pageWs(x) === wsNow();
  const app = conns.get(src) && conns.get(src).kind === 'app';
  const last = tabs.get(lastTab[src]);
  if (last && last !== not && srcOf(last) === src && !isTask(last) && (!app || here(last))) return last;
  const list = srcTabs(src).filter((x) => x !== not && (!app || here(x)));
  return list.find((x) => !PINNED.has(kindOf(x))) || list[0] || null;
}
function showSource(src) {
  // Apps (builder: its old name) is the Apps page, and Cards a section of Settings.
  const ac = conns.get(src);
  if (ac && ac.kind === 'app' && ac.app === 'cards') { openSettings('cards'); return; }
  if (ac && ac.kind === 'app' && ac.app === 'builder') { openPage(HOME + '?view=apps'); return; }
  const t = srcDefault(src);
  if (t) tabs.select(t.id);
  else if (src === 'home') openHome();
  else if (src === 'allapps') openPage(HOME + '?view=apps');
  else if (src === 'allconns') openPage(HOME + '?view=conns');
  else if (src === 'needs') openPage(HOME + '?view=needs');
  else if (src === 'settings') openSettings('');
  else if (src === 'tasks') openHome();
  else if (/^app:/.test(src) && apps) apps.openApp(src.slice(4));
  else if (/^project:/.test(src)) openProject(src.slice(8));
  else if (conns.get(src)) openConn(src);
}
// Closing shows the next tab of the same source; the last tab of an app or connection goes Home;
// the last page that isn't connected goes back to where you were before. Closing a connection's own page, or Settings, goes
// Home (the connection's other tabs keep running; its name in the panel brings them back); closing
// a task's page goes back to where you were. Home itself stays.
function closeTab(id) {
  if (/^pin:/.test(String(id))) { showSource('home'); return; } // a stand-in for a page not open
  const t = tabs.get(id);
  if (!t || kindOf(t) === 'home') return;
  // Welcome stays until an AI is connected; closed after, it's Start.
  if (inWelcome() && t === welcomeTab()) { welcomeStart().catch(() => {}); return; }
  if (pinned(t)) {
    const back = isTask(t) && prevSrc && prevSrc !== srcOf(t) ? prevSrc : 'home';
    if (tabs.active !== t) { tabs.close(id); return; }
    const next = srcDefault(back, t);
    tabs.close(id, next ? next.id : undefined);
    if (!next) showSource(back);
    return;
  }
  const src = srcOf(t);
  if (tabs.active !== t) { tabs.close(id); return; }
  const list = srcTabs(src);
  const i = list.indexOf(t);
  let next = list[i + 1] || list[i - 1] || null;
  const away = src === 'loose' || src === 'tasks';
  const back = away ? (prevSrc !== src ? prevSrc : 'home') : src;
  if (!next) next = srcDefault(back, t);
  tabs.close(id, next ? next.id : undefined);
  // Nothing of its own left open (an app's last tab, a website's): Home, not the same page again.
  if (!next) showSource(back === src ? 'home' : back);
}
// The strip: the current source's tabs, its own page first (a stand-in until it's open). While a
// task is open, only that task.
function stripTabs() {
  const act = tabs.active;
  const src = srcOf(act);
  if (src === 'tasks') { const v = tabView(act); v.pinned = isTask(act); return [v]; }
  const list = srcTabs(src).map(tabView);
  const c = conns.get(src);
  if (c && !list.some((v) => v.kind === 'connection' || APP_PAGES.has(v.kind))) list.unshift(Object.assign({ id: 'pin:' + c.id, kind: 'connection', title: c.name, conn: c.id }, look(c)));
  for (const v of list) v.pinned = PINNED.has(v.kind);
  return list;
}
function selectTab(id) {
  const s = String(id || '');
  if (s.startsWith('pin:')) openConn(s.slice(4));
  else if (awayWins.has(s)) awayWins.get(s).focus();
  else { tabs.select(s); if (tabs.active && tabs.active.id === s) goneTo(tabs.active); }
}
// ⌘T, and the strip's + (there only among websites' pages): on a website's pages, another tab of it at its signed-in page (where you land once signed
// in; its public address until a sign-in has been seen); on a server's, its terminal; anywhere
// else (an API, Home, a task), a blank tab with the address ready to type.
// Add a connection: not over Welcome, which has no left panel.
function addConn() { if (inWelcome()) return; ui.webContents.focus(); send('add-conn', {}); }
function newTab() {
  if (inWelcome()) { openHome(); return; } // (Welcome fills the window: a page over it had no panel and no way back)
  const c = conns.get(srcOf(tabs.active));
  if (c && c.kind === 'web') tabs.open(c.home || c.url, { src: c.id, after: tabs.active || undefined });
  else if (c && c.kind === 'ssh') openTermTab(c);
  else { tabs.open('about:blank'); ui.webContents.focus(); send('focus-address'); }
}
// An agent's memory, hooks or files (what) as a tab in the panel beside its conversation, opened there.
const OWN_TABS = { memory: (x) => `browser://memo/?agent=${encodeURIComponent(x.id)}`, hooks: (x) => `browser://hooks/?for=${encodeURIComponent(x.id)}`, access: (x) => `browser://access/?for=${encodeURIComponent(x.id)}`,
  made: (x) => { const c = filesConn() || conns.add({ kind: 'app', app: 'files' }); return `browser://files/?id=${encodeURIComponent(c.id)}&for=${encodeURIComponent(x.id)}&of=${encodeURIComponent(x.id)}`; } };
function ownBeside(x, what, open) {
  const url = OWN_TABS[what](x) + (open ? `&open=${encodeURIComponent(open)}` : ''); // a hook to open, from its message
  let t = tabs.all().find((y) => !y.wc.isDestroyed() && y.ownOf === x.id && y.ownWhat === what);
  if (!t) { t = tabs.open(url, { activate: false }); t.ownOf = x.id; t.ownWhat = what; } else if (open) t.go(url);
  t.taskOf = x.id;
  pushState();
  sendPages('tasks', null);
  setTimeout(() => beside(t, x.id), 300);
  return t;
}

/* ---------- Pylon's pages ---------- */
function openPage(url, opts) {
  const t = tabs.all().find((x) => (x.wc.getURL() || x.wanted) === url);
  if (t) { tabs.select(t.id); return t; }
  return tabs.open(url, opts || {});
}
function openSettings(section) {
  const existing = tabs.all().find((t) => /^browser:\/\/settings/.test(t.wc.getURL()));
  if (existing) {
    tabs.select(existing.id);
    // (left open before a restart, it loads only now: told once it's there)
    if (section) existing.waitLoad().then(() => { if (!existing.wc.isDestroyed()) existing.wc.send('page:focus', { section }); });
    return;
  }
  tabs.open('browser://settings/' + (section ? '#' + section : ''));
}
function agentBeside(wc) {
  const t = tabs && tabs.all().find((x) => x.wc === wc);
  const task = t && t.taskOf && conns.task(t.taskOf);
  return task ? { on: true, agent: AGENT_LABEL[task.agent] || 'The agent' } : { on: false };
}
const openMemo = (id) => openPage(`browser://memo/?id=${encodeURIComponent(id)}`);
const openTask = (id) => {
  const t = openPage(`browser://task/?id=${encodeURIComponent(id)}`);
  for (const x of tabs.all().slice()) if (x !== t && kindOf(x) === 'task' && !param(x, 'id')) setImmediate(() => { if (tabs.get(x.id) && tabs.active !== x) tabs.close(x.id); }); // a start page is done with
  return t;
};
const startPage = () => openPage('browser://task/'); // a workspace with no agent yet: how to start
// On a device, a page that says where it is.
function showWeb(t) {
  if (!usedThere()) { tabs.select(t.id); return; }
  const c = connOfTab(t), has = tabs.all().find((x) => x.site === t.id);
  if (has) { tabs.select(has.id); return; }
  tabs.open(t.url || t.wanted, { src: c ? c.id : '' }).site = t.id;
}

module.exports = { take,
  pagesHere, normalize, connOfTab, srcOf, srcTabs, giveKeys, toKeys, hushed, setKeysFrom, along, quietly, dialogShut, keysBack,
  keysHere, setTurning, goneTo, onShown, holdOver, isHeld, taskDrawn, wentIn, showSource, closeTab, stripTabs, selectTab,
  newTab, addConn, ownBeside, openPage, openSettings, agentBeside, openMemo, openTask, startPage, showWeb };
