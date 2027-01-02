'use strict';
const SCR = require('./screens');
const { hostOf } = require('./vault');
const { wsOf, APPS } = require('./connections');
const SV = require('./services');
const SHARE = require('./shared');
const DOCK = require('./dock');
const MENUBAR = require('./menubar');
const THEIR_AI = require('./their-ai');
const TROUBLE = require('./trouble');
const ORDER = require('./order');
const ACCOUNT = require('./account-main');
// Handed in (main.js, give):
//   ai-main: aiNeeds aiPaused
//   asks-main: cardsWaiting
//   cli-main: settingsNeedsNow pylOnPathNow
//   comments-main: commentPage
//   farsign-main: needsAll farAi
//   ground: kindOf param APP_PAGES wsNow taskName pushState siteOf wsView send
//   guests-main: waitsFor
//   layout-main: farSite bare
//   made-main: inNow
//   pins-main: pinRows pinShown
//   main: pylon apps conns workspaces settingUp visits devices updater settings
//   projects-main: products projects projectOf
//   share-main: catalogNow
//   shelf-main: filesShown
//   sites-main: look
//   tabs-main: connOfTab srcOf stripTabs srcTabs
//   talk-main: talkHere
//   taskview-main: taskList
//   window-main: prefs usedThere
//   workspaces-main: inUse connNeeds ofPylon
let kindOf, connOfTab, cardsWaiting, look, products, pylon, farSite, param, projects, APP_PAGES, apps, catalogNow, wsNow,
  commentPage, taskName, conns, workspaces, inUse, pushState, srcOf, stripTabs, bare, settingUp, connNeeds, inNow, siteOf,
  filesShown, taskList, needsAll, ofPylon, visits, srcTabs, settingsNeedsNow, aiNeeds, prefs, wsView, pylOnPathNow,
  devices, usedThere, updater, settings, waitsFor, projectOf, send, talkHere, aiPaused, pinRows, pinShown, farAi;
function take(o) {
  ({ kindOf = kindOf, connOfTab = connOfTab, cardsWaiting = cardsWaiting, look = look, products = products, pylon = pylon,
    farSite = farSite, param = param, projects = projects, APP_PAGES = APP_PAGES, apps = apps, catalogNow = catalogNow,
    wsNow = wsNow, commentPage = commentPage, taskName = taskName, conns = conns, workspaces = workspaces, inUse = inUse,
    pushState = pushState, srcOf = srcOf, stripTabs = stripTabs, bare = bare, settingUp = settingUp, connNeeds = connNeeds,
    inNow = inNow, siteOf = siteOf, filesShown = filesShown, taskList = taskList, needsAll = needsAll, ofPylon = ofPylon,
    visits = visits, srcTabs = srcTabs, settingsNeedsNow = settingsNeedsNow, aiNeeds = aiNeeds, prefs = prefs,
    wsView = wsView, pylOnPathNow = pylOnPathNow, devices = devices, usedThere = usedThere, updater = updater,
    settings = settings, waitsFor = waitsFor, projectOf = projectOf, send = send, talkHere = talkHere, aiPaused = aiPaused,
    pinRows = pinRows, pinShown = pinShown, farAi = farAi } = o);
}

function tabView(t) {
  const k = kindOf(t);
  const c = connOfTab(t);
  const h = t.history();
  const v = { id: t.id, kind: k, conn: c ? c.id : '', connName: c ? c.name : '', loading: t.wc.isLoading(), favicon: t.favicon, url: t.url,
    back: h.canGoBack(), fwd: h.canGoForward(), busy: Date.now() - t.touched < 2500 || !!(t.agentNote && Date.now() - t.agentNote.at < 2500), error: !!t.error, ask: cardsWaiting().tabsOn.has(t.id) };
  Object.assign(v, look(c));
  // What a project makes: its name, never the address only Pylon knows.
  const mine = /^made:\/\/([^/]+)/.exec(t.url || ''), it = mine && products().find(mine[1]);
  if (mine) v.made = it ? [it.x.name, it.v.name].filter(Boolean).join(', ') : 'Gone from its project';
  if (k === 'web') { v.title = !t.url && (t.wanted || 'about:blank') === 'about:blank' ? 'New tab' : t.title || v.made || t.url; v.note = t.agentNote || null; v.manual = !!t.manual; v.handBack = !!(t.manual && c && pylon && pylon.manualWaiting(c.id)); }
  else if (k === 'connection') v.title = c ? c.name : 'Connection';
  // A website on a device's screen: the tab of this Mac it stands for.
  else if (k === 'away') { const s = farSite(t); if (s) return Object.assign(SCR.here.run(() => tabView(s)), { id: t.id }); v.title = hostOf(param(t, 'url')).replace(/^www\./, '') || 'Website'; }
  else if (k === 'term') v.title = 'Terminal';
  else if (k === 'memo') v.title = param(t, 'agent') ? 'Memory' : 'Memo';
  else if (k === 'hooks') v.title = 'Hooks';
  else if (k === 'access') v.title = 'Access';
  else if (k === 'project') v.title = (projects().get(param(t, 'id')) || { name: 'Project' }).name;
  else if (APP_PAGES.has(k)) v.title = c ? c.name : k[0].toUpperCase() + k.slice(1);
  else if (k === 'note') v.title = t.title && !/^browser:/.test(t.title) ? t.title : 'Note';
  else if (k === 'design') v.title = t.title && !/^browser:/.test(t.title) ? t.title : 'Design';
  else if (k === 'dashboard') v.title = t.title && !/^browser:/.test(t.title) ? t.title : 'Dashboard';
  else if (k === 'video') v.title = t.title && !/^browser:/.test(t.title) ? t.title : 'Video';
  else if (k === 'file') v.title = (param(t, 'name') || '').split('/').pop() || (param(t, 'f') || '').split('/').pop() || 'File';
  else if (k === 'theirs') v.title = t.title && !/^browser:/.test(t.title) ? t.title : 'Shared';
  else if (k === 'settings') v.title = 'Settings';
  else if (k === 'cloud') v.title = t.wc.getTitle() || 'Pylon Cloud';
  else if (k === 'look') v.title = 'Design';
  else if (k === 'app') {
    // An app made for Pylon: its name, its letter, and what its page put in the bar (pylon.frame).
    const cmd = apps ? apps.hostOf(t.wc.getURL() || t.wanted || '') : '';
    const a = apps && apps.sidebar().find((x) => x.id === 'app:' + cmd);
    v.title = (a && a.name) || cmd || 'App';
    const cm = catalogNow() ? catalogNow().mark(wsNow(), cmd) : null;
    Object.assign(v, look({ id: 'app:' + cmd, name: v.title, icon: cm && cm.icon }));
    v.frame = t.wc.appFrame || null;
    // Pylon's bar over it: who made it, and Comment (to that agent).
    const P = commentPage(t);
    v.by = P && P.maker ? taskName(P.maker) : '';
    v.commenting = !!(t.commentBar && t.commentBar.on);
  }
  else if (k === 'home') v.title = param(t, 'view') === 'apps' ? 'Apps' : param(t, 'view') === 'needs' ? 'Needs you' : 'Connections';
  else if (k === 'task') {
    const task = conns.task(param(t, 'id'));
    v.title = task ? taskName(task) : workspaces.of(wsNow()).name;
    v.task = task ? task.id : '';
    v.status = task ? (farAi.of(task) ? 'needs' : stOf(task)) : 'new';
    v.paused = task ? pausedNow(task) : '';
  }
  return v;
}
// Pylon's apps that live elsewhere now: Apps (builder) is the Apps page, Cards is in
// Settings. Both still answer pyl and open when asked; they're just not listed as apps.
const OFF_SIDE = new Set(['builder', 'cards']);
// The connections a working task is in now: what its running command uses, or one that began a moment ago.
const USE_MS = 15000;
let useTimer = null;
// A connection's address, as its row says it.
const whereIs = (c) => (c.kind === 'web' ? c.url : c.kind === 'api' ? c.baseUrl : c.kind === 'ssh' ? `${c.user ? c.user + '@' : ''}${c.host || ''}` : '') || '';
// Others' projects, shared with the user, as the left panel and the phone list them.
const theirsLive = () => (visits ? visits.live() : []).map((v) => ({ id: v.id, name: v.name, ws: workspaces.of(v.ws).id, created: v.added, there: { from: v.from, on: visits.seen(v.id), since: visits.since(v.id) } }));
function pylState() {
  const act = tabs.active;
  const cur = act ? tabView(act) : null;
  const activeTask = cur && cur.kind === 'task' ? cur.task : '';
  const working = new Set();
  const waiting = cardsWaiting();
  for (const t of conns.tasks) if (t.status === 'running') for (const id of inUse(t)) working.add(id);
  // The mark goes by itself when its time is up.
  clearTimeout(useTimer);
  if (working.size) useTimer = setTimeout(pushState, USE_MS);
  return {
    src: srcOf(act), tabs: stripTabs(), active: tabs.activeId, cur, activeTask, bare: bare(act),
    // Every connection, in every workspace (here: in the one shown); built-in apps are in all.
    conns: conns.list().filter((c) => !(c.kind === 'app' && OFF_SIDE.has(c.app))).map((c) => Object.assign({ id: c.id, setup: settingUp ? settingUp.view(c) : null, need: connNeeds(c), here: inNow(c), name: c.name, kind: c.kind, where: whereIs(c), state: c.state || '', stateNote: c.stateNote || '', working: working.has(c.id), ask: waiting.connsOn.has(c.id), hosts: c.kind === 'web' ? c.hosts || [] : undefined, own: !!c.partition, ws: c.kind === 'app' ? undefined : wsOf(c), created: c.created || 0, usedAt: c.usedAt || 0, site: siteOf(c), svc: SV.serviceOf(c, conns.list()), about: c.kind === 'app' && APPS[c.app] ? APPS[c.app].blurb || '' : undefined }, look(c)))
      .concat(apps ? apps.sidebar().map((a) => Object.assign(a, { working: false, ask: false, created: 0, usedAt: 0 }, look({ id: a.id, name: a.name, icon: a.icon }))) : []),
    files: { page: filesShown(act) }, pins: { rows: pinRows(), on: pinShown(act) },
    tasks: taskList(activeTask), needs: needsAll().length, projects: projectList(), connsWs: workspaces.get(connsFilter) && !workspaces.isHidden(connsFilter) ? connsFilter : '', looseCount: srcTabs('loose').length, setNeeds: settingsNeedsNow() + aiNeeds() + ACCOUNT.mineNeeds(), prefs: prefs(), ws: wsView(), pylOnPath: pylOnPathNow(),
    devices: devices ? { ...devices.view(usedThere()), cloud: ACCOUNT.cloudSide() } : null, // (cloud: whether one is on offer, and theirs)
    talk: talkHere(),
    update: updater && updater.state().ready ? updater.state().ready : '',
    // A website and its APIs, grouped in the sidebar: site → its name.
    svcs: Object.fromEntries([...SV.services(conns.list(), settings.get('svcNames'))].map(([site, v]) => [site, v.name])),
  };
}
// All of them, in the user's order.
const projectList = () => ORDER.projects(projects().live().map((x) => ({ id: x.id, name: x.name, ws: x.ws, created: x.created, ...(ofPylon(x) ? { pylon: true } : {}), ...((m) => m && { online: m })(ACCOUNT.onlineMark(x.id)) })).concat(theirsLive()));
/* An agent of someone else's project (src/visit.js): a conversation of kind 'there', whose work runs on their Mac. Kept as at
   rest, so nothing here takes it for one of its own at work; what it's at is worked out here, for the screens. */
const thereOn = (t) => !!visits && visits.seen(t.there.v);
const thereFrom = (t) => ((visits && visits.get(t.there.v)) || { from: 'Someone' }).from;
const thereDid = (t, q) => (t.there.out || []).some((m) => m.q === q.id && !m.no && !m.why); // (its answer is on its way)
const thereRaw = (t) => (t.there.ask ? (thereDid(t, t.there.ask) ? 'running' : 'needs') : t.there.waits ? 'running' : t.there.status || 'done');
const stOf = (t) => { if (!t.there) return t.status; const s = thereRaw(t); return !thereOn(t) ? (['running', 'needs', 'waits'].includes(s) ? 'done' : s) : s; };
// Its question, as its page and a phone show it: also while that Mac is off, when an answer waits for it. needs: only as one that
// needs the user, so while it's there and nothing answers it yet.
const thereAsk = (t, needs) => { const q = (!t.archived && t.there.ask) || null; return q && needs && (!thereOn(t) || thereDid(t, q)) ? null : q; };
// Paused: what its mark says, '' when it isn't. (By its owner's Mac, for one of someone else's.)
const pausedNow = (t) => (stOf(t) !== 'waits' ? '' : t.there ? TROUBLE.paused((t.there.ai || {}).until) : aiPaused(t));
function thereView(t) {
  const on = thereOn(t), st = stOf(t), H = t.there, mine = !!H.mine;
  const wrote = (H.out || []).some((m) => !m.no && !m.why) || (H.queue || []).some((m) => !m.who && !m.from && !m.by); // (a message of the user's waits there)
  return { kind: 'agent', status: st, waiting: st === 'needs' ? 'question' : '', working: st === 'running', ...(!on && H.status === 'running' && !H.ask ? { midway: true } : {}), compacting: (st === 'running' && H.compacting) || 0, ask: H.ask && thereDid(t, H.ask) ? null : thereAsk(t), agentName: '', hookCount: 0, turnOf: mine ? null : H.turn || { id: 'o', name: thereFrom(t) }, nostop: !mine || !!H.nostop,
    waitsFor: st === 'running' ? H.waits || '' : '', ai: st === 'waits' ? THEIR_AI.words(H.ai, thereFrom(t), wrote) : null, paused: pausedNow(t),
    there: { from: thereFrom(t), on, over: !!t.archived, since: visits ? visits.since(t.there.v) : 0 },
    queue: (H.queue || []).map((m) => Object.assign({}, m, on ? {} : { fixed: true })).concat((H.out || []).map((m) => ({ id: m.id, text: m.text, files: m.files, out: m.sent || (on && !m.no && !m.why) ? 'going' : 'waits', no: m.no || '', why: m.why || (m.no ? 'other' : ''), box: m.box || '', ...(m.q ? { q: m.q, skip: m.choice === 'skip' } : {}), ...(m.comments ? { comments: m.comments } : {}) }))) };
}
// The same of an agent here that waits for a guest's answer: it's at work, for whom it says.
const forThem = (t) => { const g = waitsFor(t); return g ? { status: 'running', waiting: '', paused: '', nostop: true, waitsFor: SHARE.short(projectOf(t), g) } : {}; };
// The window's own page gets it only when it isn't what it was told last. One that asked something since (state as it opens or
// loads again; what it did by itself meanwhile: askedHere) is told in any case, and so is another Mac's.
const stateSaid = new WeakMap(); // the page → the last state it was sent, as text
function sendState(st) {
  if (!ui || ui.webContents.isDestroyed()) return;
  const text = usedThere() ? '' : JSON.stringify(st);
  if (text && stateSaid.get(ui.webContents) === text) return;
  stateSaid.set(ui.webContents, text);
  send('pyl', st);
}

// The number on the Dock's icon: how many the list Needs you has (dock.js), also on a Mac that shows this Pylon.
// How many agents are at work here: a job under one is that one's; a guest's Pylon has its own.
const atWork = () => new Set(conns.tasks.filter((t) => t.status === 'running' && !t.there && !t.archived).map((t) => (t.under && conns.task(t.under) ? t.under : t.id))).size;
function dockDot() {
  const n = needsAll().length;
  DOCK.count('here', n);
  MENUBAR.show(n, atWork());
  if (devices) devices.home.needs(n);
  if (devices) for (const s of devices.home.seated()) if (s.badge !== n) { s.badge = n; s.out('badge', { n }); }
}

module.exports = { take,
  tabView, USE_MS, pylState, thereOn, thereFrom, thereRaw, stOf, thereAsk, projectList, thereView, forThem, stateSaid, sendState, atWork,
  dockDot };
