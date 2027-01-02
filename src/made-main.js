'use strict';
const KN = require('./kinds');
const path = require('path');
const { FIRST } = require('./workspaces');
const USE = require('./usage');
const { inWs } = require('./connections');
const { app } = require('electron');
const SHELF = require('./shelf');
const SCR = require('./screens');
const FAR = require('./signin-far');
// Handed in (main.js, give):
//   agents-main: agentsLive agentAdd
//   ai-main: agentStatus
//   cli-main: checkSetup
//   comments-main: alive
//   ground: wsFor sendPages pushState send wsOfTask wsNow taskName kindOf param isTask
//   instructions-main: ASSISTANT_ABOUT
//   layout-main: layout beside
//   main: conns pylon settings workspaces apps
//   messages-main: thingKey THINGS openTo
//   projects-main: projectOf projects projectFile
//   share-main: catalogNow
//   shelf-main: shelf shelfUrl openFiles
//   sites-main: look
//   tabs-main: openTask startPage openPage
//   taskview-main: fileView
//   things-main: openSheet openDashboard openVideo openCalendar
//   window-main: prefs
//   workspaces-main: bundle assistant wsq sameWs switchWs
let conns, bundle, wsFor, pylon, thingKey, sendPages, THINGS, projectOf, projects, projectFile, openTo, settings, workspaces,
  agentsLive, agentAdd, ASSISTANT_ABOUT, layout, pushState, send, prefs, agentStatus, checkSetup, assistant, openTask, wsOfTask,
  wsNow, startPage, apps, alive, taskName, look, catalogNow, wsq, kindOf, param, sameWs, beside, openSheet, openDashboard,
  openVideo, openCalendar, switchWs, shelf, openPage, shelfUrl, openFiles, fileView, isTask;
function take(o) {
  ({ conns = conns, bundle = bundle, wsFor = wsFor, pylon = pylon, thingKey = thingKey, sendPages = sendPages, THINGS = THINGS,
    projectOf = projectOf, projects = projects, projectFile = projectFile, openTo = openTo, settings = settings,
    workspaces = workspaces, agentsLive = agentsLive, agentAdd = agentAdd, ASSISTANT_ABOUT = ASSISTANT_ABOUT, layout = layout,
    pushState = pushState, send = send, prefs = prefs, agentStatus = agentStatus, checkSetup = checkSetup, assistant = assistant,
    openTask = openTask, wsOfTask = wsOfTask, wsNow = wsNow, startPage = startPage, apps = apps, alive = alive,
    taskName = taskName, look = look, catalogNow = catalogNow, wsq = wsq, kindOf = kindOf, param = param, sameWs = sameWs,
    beside = beside, openSheet = openSheet, openDashboard = openDashboard, openVideo = openVideo, openCalendar = openCalendar,
    switchWs = switchWs, shelf = shelf, openPage = openPage, shelfUrl = shelfUrl, openFiles = openFiles, fileView = fileView,
    isTask = isTask } = o);
}

/* ---------- Cards for what an agent makes, changes or opens (kinds.js) ----------
   There at once, where the conversation is, so what's in the works can be opened while it's made; under the answer
   once the turn is over, with a picture of how it is then. */
const liveCards = new Map(); // a conversation at work → what it works on (thingKey), each card says so
// A command of a conversation's ran (argv: its words after pyl).
function didThing(argv, ctx) {
  const d = KN.didOf(argv), t = d && ctx.task && !ctx.crew && conns.task(ctx.task);
  if (!t || t.under) return false; // (a hidden one works for a conversation that isn't its own)
  const B = bundle(wsFor(ctx)), S = d.k.of(B), items = (S ? [].concat(ctx.did || KN.resolve(d, S, pylon.taskDir(t.id))) : []).filter(Boolean), item = items[0];
  ctx.did = '';
  if (item && d.made && d.k.kind === 'dashboard' && !madeBy().get(madeKey('dashboard', B.id, item))) madeBy().made(madeKey('dashboard', B.id, item), t.id, ctx.who);
  for (const it of items) cardFor(t.id, { kind: d.k.kind, ws: B.id, item: it, title: KN.title(d.k, S, it) || (d.k.kind === 'note' ? (S.list().find((n) => n.rel === it) || {}).title : '') || path.basename(it).replace(/\.(md|xlsx|csv|tsv)$/i, '') });
  return !!item;
}
const ofTurn = (t, s) => (s.at || 0) >= (t.turnAt || 0);
function cardFor(id, x) {
  const t = conns.task(id), key = thingKey(x);
  if (!t) return;
  liveCards.set(id, (liveCards.get(id) || new Set()).add(key));
  // One it suggests pinning has its card already.
  if (t.steps.some((s) => s.kind === 'made' && ofTurn(t, s) && s.things.some((y) => thingKey(y) === key))) { sendPages('tasks', null); return; }
  const one = { kind: x.kind, ws: x.ws, item: x.item, title: x.title, at: Date.now() }, live = t.steps.find((s) => s.kind === 'made' && s.live && ofTurn(t, s));
  conns.updateTask(id, { steps: live ? t.steps.map((s) => (s === live ? Object.assign({}, s, { things: s.things.concat(one) }) : s)) : t.steps.concat([{ kind: 'made', live: true, things: [one], at: one.at }]) });
}
// The turn is over: its cards go under its answer (the step they were in stays, empty: the others keep their number).
async function cardsUnder(id) {
  liveCards.delete(id);
  const t = conns.task(id), was = t && t.steps.filter((s) => s.kind === 'made' && s.live && ofTurn(t, s));
  if (!was || !was.length) return;
  const pins = t.steps.filter((s) => s.kind === 'made' && s.pin && ofTurn(t, s)).flatMap((s) => s.things).map(thingKey), at = Date.now();
  // (Put away, or thrown away, since: no card.)
  const list = was.flatMap((s) => s.things).filter((x) => !pins.includes(thingKey(x)) && !['gone', 'arch'].includes(THINGS.now(x).state)).map((x) => Object.assign({}, x, { at }));
  conns.updateTask(id, { steps: t.steps.map((s) => (was.includes(s) ? { kind: 'made', things: [], at: s.at } : s)).concat(list.length ? [{ kind: 'made', things: list, at }] : []) });
  for (const x of list) {
    try {
      const [r] = await THINGS.ready([THINGS.all(x.ws).find((y) => y.kind === x.kind && y.item === x.item) || Object.assign({ file: '' }, x)], false), now = conns.task(id);
      if (now) conns.updateTask(id, { steps: now.steps.map((s) => (s.kind === 'made' && s.at === at && !s.pin ? Object.assign({}, s, { things: s.things.map((y) => (thingKey(y) === thingKey(x) ? r.thing : y)) }) : s)) });
    } catch (e) { console.error('A card’s picture:', e.message); }
  }
}
// pyl show "<name>": the card of one, whoever made it. → what it's called. On a project, a file is looked for
// as pyl files does: in its Resources, then in Files (Resources/… or Shared/…: only there).
function showThing(name, ctx) {
  const ws = wsFor(ctx), t = conns.task(ctx.task), p = t && projectOf(t), q = String(name || '').trim(), only = /^(resources|shared)\//i.exec(q), bare = p && only ? q.slice(only[0].length) : q;
  let x = null, no = null;
  if (!p || !only || /^s/i.test(only[1])) try { x = THINGS.find(bare, ws); } catch (e) { no = e; }
  if (p && !(only && /^s/i.test(only[1])) && (!x || x.kind === 'doc')) {
    const rel = projects().store(p.id).resolve(bare), f = rel && projectFile(p.id, rel);
    if (f) x = { kind: 'doc', ws, item: `pj:${p.id}/${rel}`, title: path.basename(rel), file: f };
  }
  if (!x) throw no || new Error(`No file “${bare}” in ${p.name}’s Resources.`);
  openTo({ id: ctx.task }, x.file ? [x] : []);
  return { title: x.title, put: () => cardFor(ctx.task, x) };
}
// Made once, in the first workspace (its first start, or the first with a Pylon that has it). The
// user's from then on: renamed, moved or archived, it's never made again.
function ensureAssistant() {
  if (settings.get('assistantMade') || conns.tasks.some((t) => t.assistant)) return;
  const w = workspaces.list().find((x) => x.id === FIRST) || workspaces.list()[0];
  let name = 'Assistant';
  for (let n = 2; agentsLive().some((t) => t.name.toLowerCase() === name.toLowerCase()); n++) name = `Assistant ${n}`;
  const t = agentAdd(w, name, ASSISTANT_ABOUT, '');
  conns.updateTask(t.id, { assistant: true });
  settings.set('assistantMade', true);
}
/* ---------- Welcome: a fresh Pylon's first page ----------
   Before anything else, the whole window (no left panel): connect an AI (Claude or ChatGPT, installed
   and signed in right there), keep the Mac awake, and Start, which makes Assistant and opens it.
   Only a Pylon that has never had an agent: someone who used Pylon before never sees it. It can't
   be closed until an AI is connected; closed after, it's Start. The page: Settings in its welcome
   mode (ui/pages/settings.js renderWelcome), so installing and signing in work as they do there. */
let welcoming = false;
const inWelcome = () => welcoming;
const setWelcoming = (v) => { welcoming = v; };
// (On a server Assistant is there before it, for who has only a phone: Welcome goes on until someone has written to it.)
const welcomeDue = () => !settings.get('welcomed') && (FAR.on || !settings.get('assistantMade')) && !conns.tasks.some((t) => t.kind === 'agent' && !(FAR.on && t.assistant && !(t.steps || []).length));
const WELCOME_URL = 'browser://settings/?welcome=1';
// By where it is or, not loaded yet (a tab brought back at start), where it's going.
const welcomeTab = () => tabs.all().find((t) => !t.wc.isDestroyed() && /^browser:\/\/settings\/\?welcome=1/.test(t.wc.getURL() || t.wanted || ''));
function openWelcome() {
  welcoming = true;
  const t = welcomeTab();
  if (t) tabs.select(t.id); else tabs.open(WELCOME_URL);
  layout(); pushState(); send('prefs', prefs());
}
// Which AI is ready (installed and signed in): the default one first.
async function welcomeReady() {
  const st = await agentStatus(), ok = (id) => !!(st[id] && st[id].found && st[id].auth && st[id].auth.signedIn);
  return [settings.get('agent'), 'claude', 'codex', 'antigravity'].find(ok) || '';
}
// Start: that AI thinks for agents, Assistant is made and opened (its first page: firstOf).
async function welcomeStart() {
  if (!welcoming) return { ok: true };
  const agent = await welcomeReady();
  if (!agent) throw new Error('Connect your AI first.');
  settings.set('agent', agent);
  settings.set('welcomed', true);
  welcoming = false;
  USE.tell(); // (its row was on that page)
  checkSetup();
  ensureAssistant();
  const a = assistant();
  if (a && !(a.steps || []).length) conns.updateTask(a.id, { agent });
  const ws = tabs.all().filter((t) => /^browser:\/\/settings\/\?welcome=1/.test(t.wc.getURL() || t.wanted || t.url || ''));
  if (a) openTask(a.id); else openHome();
  prevSrc = 'home'; // (closing a conversation goes back to where you were: never to Welcome, which is over)
  for (const w of ws) tabs.close(w.id);
  layout(); pushState(); send('prefs', prefs());
  return { ok: true };
}
// With nothing else open: Assistant, in the workspace it's in; in the others the agent looked at last there (else the
// first in the list); with no agent yet, the page that says how to start.
const wsAgents = (id) => conns.tasks.filter((t) => t.kind === 'agent' && !t.archived && wsOfTask(t) === id).sort((x, y) => (y.openedAt || 0) - (x.openedAt || 0) || !!x.parent - !!y.parent || (x.created || 0) - (y.created || 0));
function openHome() { if (welcoming) { openWelcome(); return; } const a = assistant(), t = a && wsOfTask(a) === wsNow() ? a : wsAgents(wsNow())[0]; if (t) openTask(t.id); else startPage(); }
const inNow = (c) => inWs(c, wsNow());
let madeList = null;
const madeBy = () => madeList || (madeList = new (require('./made').Made)(path.join(app.getPath('userData'), 'made.json')));
const madeKey = (kind, ws, item) => `${kind}|${ws}|${item}`;
// Your apps, in every workspace: this one's first, then the latest used.
const appKey = (ws, cmd) => `${ws}/${cmd}`;
function appOpened(ws, cmd, at) { settings.set('appsOpened', Object.assign({}, settings.get('appsOpened'), { [appKey(ws, cmd)]: at })); }
function appsMine() {
  const now = wsNow(), opened = settings.get('appsOpened') || {}, many = workspaces.list().length > 1;
  const mine = !apps ? [] : workspaces.list().flatMap((w) => apps.rows(w.id).map((a) => {
    const was = opened[appKey(w.id, a.cmd)], maker = !a.got && !a.shared ? alive(bundle(w.id).apps.workerOf(a.cmd, [], (id) => !!alive(id))) : null;
    return Object.assign(a, { at: Math.max(a.at || 0, was || 0), fresh: was === 0 && !a.tool, where: w.id === now ? '' : w.name, by: maker ? taskName(maker) : '' }, look({ id: 'app:' + a.cmd, name: a.name, icon: a.icon }));
  }));
  mine.sort((x, y) => (x.where ? 1 : 0) - (y.where ? 1 : 0) || y.at - x.at);
  return { ws: many ? workspaces.of(now).name : '', mine, more: catalogNow() ? catalogNow().available().map((a) => Object.assign(a, look({ id: 'app:' + a.id, name: a.name, icon: a.icon }))) : [] };
}

/* ---------- Notes, Pylon's first app ---------- */
// Notes are Markdown files (notes.js); the list is the app's own page (browser://notes, pinned like a
// connection's), and each note opens in a tab of its own (browser://note/?f=<path>). A note an
// agent writes in a task is shown beside that task.
const notesConn = () => conns.list().find((c) => c.kind === 'app' && c.app === 'notes') || null;
const noteUrl = (rel, ws) => `browser://note/?f=${encodeURIComponent(rel)}${wsq(ws)}`;
const noteTab = (rel, ws) => thingTab('note', rel, ws);
const openNote = (rel, o) => openOne('note', rel, o);
/* ---------- Designs ---------- */
// A design opens in a tab of its own (browser://design/?d=<folder>); its artboards are served at
// browser://design/board?d=…&b=… with no scripts and nothing from the network.
const designsConn = () => conns.list().find((c) => c.kind === 'app' && c.app === 'designs') || null;
const designUrl = (item, ws) => `browser://design/?d=${encodeURIComponent(item)}${wsq(ws)}`;
const designTab = (item, ws) => thingTab('design', item, ws);
// An artboard to go to once the design's page is up: pyl designs open <design> "<artboard>", or a
// link to it in an agent's words. The page takes it with the design (design-get),
// once. Kept by the page's tab: two workspaces can each have a design of that name.
const designGo = new Map();
const openDesign = (item, o) => openOne('design', item, o, (t) => { if (o && o.go && t) { designGo.set(t.id, o.go); sendPages('designs', { item }); } });
/* ---------- Opening one of anything (kinds.js) ----------
   o: { task: beside that conversation (else a tab of its own), ws, asked: the user asked for it, so it comes in front, quiet, go: where in it } */
const appConn = (a) => conns.list().find((c) => c.kind === 'app' && c.app === a) || null;
const thingUrl = (kind, item, ws) => { const k = KN.kindOf(kind); return `browser://${k.page}/?${k.arg}=${encodeURIComponent(item)}${wsq(ws)}`; };
const thingTab = (kind, item, ws) => { const k = KN.kindOf(kind); return tabs.all().find((x) => !x.wc.isDestroyed() && kindOf(x) === k.page && param(x, k.arg) === item && sameWs(x, ws)); };
// Whose panel it's in: a change's run, hidden under a conversation, shows its page beside that one.
const besideOf = (id) => { const t = id && conns.task(id); return (t && t.under) || id || ''; };
function openOne(kind, item, o, go) {
  o = o || {};
  const had = thingTab(kind, item, o.ws), task = besideOf(o.task), t = had || tabs.open(thingUrl(kind, item, o.ws), { activate: !o.quiet && !task });
  if (had && !o.quiet && !task) tabs.select(t.id);
  if (go) go(t);
  if (task) {
    t.taskOf = task;
    pushState();
    if (task === o.task || !had || o.asked) setTimeout(() => beside(t, task, false, o.asked), 300);
  }
  return t;
}
// item: as a card names it (a sheet by its file's name). A file comes as a promise.
function openThing(kind, item, o) {
  o = o || {};
  if (kind === 'sheet') return openSheet(path.join(bundle(o.ws || wsNow()).sheets.dir, path.basename(item)), o);
  if (kind === 'dashboard') return openDashboard(item, o);
  if (kind === 'video') return openVideo(item, o);
  if (kind === 'design') return openDesign(item, o);
  if (kind === 'event') return openCalendar(item, o);
  if (kind === 'doc') return openDoc(item, o);
  if (kind === 'app') {
    if (o.ws && o.ws !== wsNow()) { if (o.task) throw new Error(`It’s in ${workspaces.of(o.ws).name}. Open that workspace to use it.`); switchWs(o.ws); }
    const task = besideOf(o.task), t = apps.openApp(item, { quiet: !!task, task, claim: true });
    if (task) setTimeout(() => beside(t, task, false, o.asked), 300);
    return t;
  }
  return openOne(kind, item, o);
}
// As a command of an agent's opens it (ctx: the command's).
const openFor = (kind, item, ctx) => openThing(kind, item, { task: ctx.task || '', ws: wsFor(ctx), asked: ctx.front });
async function openDoc(item, o) {
  const x = shelf().get(SHELF.keyOf('doc', o.ws || wsNow(), item)), task = besideOf(o.task);
  if (!x) throw new Error('That isn’t there any more.');
  if (!task) return KN.inProject(x.item) ? openPage(shelfUrl(x)) : openFiles(x.ws, '', x.key);
  const f = await fileView(task, shelfUrl(x, task));
  pushState();
  setTimeout(() => beside(f, task, false, o.asked), 300);
  return f;
}
// Whether that conversation is in front of the user on some screen: what it was asked to open shows there.
const seenNow = (id) => { const task = besideOf(id); return !!task && SCR.all().some((s) => { const a = s.tabs && s.tabs.active; return !!a && isTask(a) && param(a, 'id') === task; }); };

module.exports = { take,
  liveCards, didThing, cardsUnder, showThing, ensureAssistant, inWelcome, setWelcoming, welcomeDue, welcomeTab, welcomeStart,
  wsAgents, openHome, inNow, madeBy, madeKey, appOpened, appsMine, notesConn, noteUrl, noteTab, openNote, designsConn,
  designUrl, designTab, designGo, openDesign, appConn, thingUrl, thingTab, besideOf, openOne, openThing, openFor, seenNow };
