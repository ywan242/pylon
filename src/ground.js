'use strict';
const AGY = require('./antigravity');
const path = require('path');
const { app } = require('electron');
const KEEP = require('./keep');
const fs = require('fs');
const SCR = require('./screens');
const M = require('./meter');
const os = require('os');
const { nameTask } = require('./claude');
// Handed in (main.js, give):
//   asks-main: needsMoved
//   layout-main: layout
//   main: devices guests workspaces conns
//   state-main: dockDot pylState sendState
//   tabs-main: pagesHere
//   things-main: BOARD_CSP
//   voice-main: voiceScreen
//   window-main: usedThere
//   workspaces-main: wsHome
let usedThere, pagesHere, devices, guests, workspaces, conns, wsHome, dockDot, pylState, sendState, layout, voiceScreen,
  needsMoved, BOARD_CSP;
function take(o) {
  ({ usedThere = usedThere, pagesHere = pagesHere, devices = devices, guests = guests, workspaces = workspaces, conns = conns,
    wsHome = wsHome, dockDot = dockDot, pylState = pylState, sendState = sendState, layout = layout, voiceScreen = voiceScreen,
    needsMoved = needsMoved, BOARD_CSP = BOARD_CSP } = o);
}

const JOBS = require('./jobs'), { askers } = JOBS;
const { AntigravityRunner, findAgy, agyAuth } = AGY;
// What went wrong in Pylon lately (the errors it printed): pyl pylon errors.
const RECENT_ERRORS = [];
const REMOTE = require('./remote'), REPORT = require('./report'), LOG = new REPORT.Log(), STARTED = Date.now(); // the same, in a file; and the report on it for a connected Mac
// What Pylon did lately, step by step, where things can go wrong out of sight (signing in with
// Chrome, waiting for a sign-in): pyl pylon log. Never a value: names, hosts, counts, addresses.
const TRACE = [];
function trace(what, ...a) {
  try { TRACE.push(`${new Date().toISOString().slice(5, 19).replace('T', ' ')}  [${what}] ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}`.slice(0, 2000)); LOG.add('did', TRACE[TRACE.length - 1].slice(16)); if (TRACE.length > 500) TRACE.shift(); } catch (e) { /* */ }
}
const RELAY = 'https://relay.pylonapp.dev'; // Pylon's own relay (relay/server.js on Pylon's server)
// Pylon's apps that have a page of their own (browser://<app>/?id=…), pinned like a connection's.
const APP_PAGES = new Set(['notes', 'calendar', 'files', 'sheets', 'designs', 'dashboards', 'videos', 'cards']);

// The panel on the left, the tab strip, and the toolbar (website tabs only). Pages sit in a card
// with rounded corners, GAP from the window's right and bottom edges.
const SIDE = 224, STRIP = 52, BAR = 52, GAP = 0, RADIUS = 0;
const DEFAULT_PORT = 47821;
const DEV = process.env.PYLON_DEV === '1';
const ROOT = path.join(__dirname, '..');
const PAGES = path.join(ROOT, 'ui', 'pages');
const PYL_BIN = path.join(ROOT, 'bin');
const AGENT_LABEL = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const HOME = 'browser://home/';
const signIns = {};
// A task's own model and effort, as a page sent them: names only ('' is the default).
const taskHow = (a) => ({ model: /^[\w.:\[\]\/ ()-]{0,80}$/.test(String(a.model || '')) ? String(a.model || '') : '', effort: ['', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(String(a.effort || '')) ? String(a.effort || '') : '' });
const signInTabs = {}; // agent id → { url }: its sign-in page, opened in the user's browser
// In front of the user, here or there.
const inFront = () => (usedThere() ? usedThere().focused && usedThere().link.isOpen : !!win && !win.isDestroyed() && win.isFocused());

const file = (name) => path.join(app.getPath('userData'), name);
const wcUrl = (wc) => { try { return wc.getURL(); } catch (e) { return ''; } };
function readJson(name, fallback) { return KEEP.readJson(file(name), fallback); }
function writeJson(name, value) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  KEEP.writeJson(file(name), value, { mode: 0o600 });
}
function send(channel, data) { if (ui && !ui.webContents.isDestroyed()) ui.webContents.send(channel, data); }
function sendNote(channel, data) { if (note && !note.webContents.isDestroyed()) note.webContents.send(channel, data); }
// Every tab, on every screen. (One closes with its own: t.mgr.close.)
const allTabs = () => SCR.all().flatMap((s) => (s.tabs ? s.tabs.all().slice() : []));
// Whether some screen shows this workspace.
const wsShown = (id) => SCR.open().some((s) => s.tabs && s.run(wsNow) === id);
// To Pylon's own pages open in tabs, on every screen: a device's go over once, for all it has (home.js).
function sendPages(channel, data) {
  M.time('send ' + channel, () => SCR.each(() => pagesHere(channel, data)));
  if (devices && (channel === 'tasks' || channel === 'tasklive')) devices.phones.tell();
  if (guests && ['tasks', 'tasklive', 'project'].includes(channel)) guests.tell();
  if (channel === 'ai-usage' && devices) devices.phones.limits();
  if (channel === 'tasksay') { if (devices) devices.phones.saying(data.id, data.text); if (guests) guests.saying(data.id, data.text); }
}
// The pages that read what the left panel shows; the others are only told that something changed.
const PYL_PAGES = new Set(['home', 'connection', 'settings', 'term']);

/* ---------- What a tab is ---------- */
// A website, or one of Pylon's pages: home, connection, task, term, settings.
function kindOf(t) {
  const u = String(t.wc.isDestroyed() ? '' : t.wc.getURL() || t.wanted || '');
  if (/^app:\/\//.test(u)) return 'app';
  const m = u.match(/^browser:\/\/([a-z]+)/);
  return m ? m[1] : 'web';
}
function param(t, k) { try { return new URL(t.wc.getURL() || t.wanted).searchParams.get(k) || ''; } catch (e) { return ''; } }
// A task's page (a start page, of a workspace with no agent yet, has no id).
const isTask = (t) => !!t && kindOf(t) === 'task' && !!param(t, 'id');
const wsNow = () => { const s = SCR.now(); return s !== SCR.here && s.ws && workspaces.get(s.ws) && !workspaces.isHidden(s.ws) ? s.ws : workspaces.current; };
const wsOfTask = (task) => workspaces.of(task && task.ws).id;
function wsFor(ctx) { const t = ctx && ctx.task && conns.task(ctx.task); return t ? ctx.ws || wsHome(t) : wsNow(); }
function wsView() { return { cur: wsNow(), list: workspaces.list().map((w) => ({ id: w.id, name: w.name, folder: workspaces.dir(w.id).replace(os.homedir(), '~') })) }; }

/* ---------- The state the window draws ---------- */
// A task's short name, for the left panel and its tab. Until Claude Code has named it (a few
// seconds, in the background), the start of its prompt.
const naming = new Set();
function taskName(task) {
  if (task.name) return task.name;
  if (!naming.has(task.id) && task.prompt) {
    naming.add(task.id);
    nameTask(task.prompt).then((name) => { if (name && conns.task(task.id)) { conns.updateTask(task.id, { name }); pushState(); } }).catch(() => {});
  }
  const line = task.prompt.split('\n')[0].trim();
  return line.length <= 48 ? line || 'New task' : line.slice(0, 48).replace(/\s+\S*$/, '').replace(/[\s.,;:]+$/, '') + '…';
}
const ACTIVE = new Set(['running', 'needs']);
// Where a connection lives, for the sidebar's grouping: a site's or an API's host; a server's address.
function siteOf(c) {
  if (c.kind === 'ssh') return '';
  try { return new URL(c.kind === 'api' ? c.baseUrl : c.url).hostname.toLowerCase(); } catch (e) { return ''; }
}
let stateTimer = null;
function pushState() {
  if (stateTimer) return;
  stateTimer = setTimeout(() => { stateTimer = null; if (!SCR.here.tabs) return; dockDot(); M.time('pushState', () => { SCR.each(() => { const st = M.time('pylState', pylState); M.time('pushState send', () => { sendState(st); pagesHere('pyl', st); }); layout(); }); voiceScreen(); }); }, 30);
}

/* ---------- The note's prompts: approvals, sign-ins, saving to the vault ---------- */
const prompts = new Map(); // id → { onAnswer, timer }
const cmdScope = new (require('async_hooks').AsyncLocalStorage)();
// A task's open question, so its page can show it with the same buttons as the card.
// An agent may run two commands at once, and both may need the user: each waits in line, the first
// shown until it's answered (one overwriting the other left its command waiting for a card nobody saw).
class Waits {
  constructor() { this.m = new Map(); }
  line(task) { return this.m.get(task) || []; }
  // (One left open, see keepAsk, comes after those a command waits for.)
  get(task) { const l = this.line(task); return l.find((x) => !x.left) || l[0]; }
  has(task) { return this.line(task).length > 0; }
  // The one a command waits for now.
  live(task) { return this.line(task).find((x) => !x.left); }
  // The one a screen says it answers; it may not be the first by now.
  one(task, id) { return id ? this.line(task).find((x) => x.id === id) : this.get(task); }
  // The same card again (a newer one of it, same `key`) takes the place it has.
  set(task, w) { const l = this.line(task).slice(), i = w.key ? l.findIndex((x) => x.key === w.key) : -1; w.at = w.at || (i >= 0 && l[i].at) || Date.now(); if (i >= 0) l[i] = w; else l.push(w); this.m.set(task, l); needsMoved(); }
  drop(task, which) { const l = this.line(task), left = l.filter((x) => x.id !== which && x.key !== which); if (left.length) this.m.set(task, left); else this.m.delete(task); if (left.length < l.length) needsMoved(); return left.length < l.length; }
}
// The card on a connection's tab while Pylon waits for the user to sign in. It goes away by
// itself once they have; "Not now" gives up and tells the agent.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
// A workspace by its id or name (any case); none: null.
const wsByName = (q) => { const k = String(q || '').trim().toLowerCase(); return k ? workspaces.list().find((w) => w.id === k || w.name.toLowerCase() === k) || null : null; };
// Setting up a connection is a task of its own, with instructions of its own (SETUP_SYSTEM) in place of every
// other task's. Its first message says only which connection, and what for.
const isSetup = (task) => !!(conns.task(task.id) || task).setup;
// A small picture of it, '' when it can't be read (src/thumbs.js: made outside Pylon, so nothing waits for it).
const THUMBS = new (require('./thumbs').Thumbs)(path.join(app.getPath('userData'), 'thumbs'));
let quitting = false;
const isQuitting = () => quitting;
const setQuitting = (v) => { quitting = v; };
let comesBack = false; // Pylon closes to open again (an update): the agents at work go on meanwhile
const isComingBack = () => comesBack;
const setComesBack = (v) => { comesBack = v; };
const calling = new Set(); // the calls of agents' scripts at work
let goesAway = false; // and takes no new command of theirs any more
const isGoingAway = () => goesAway;
const setGoesAway = (v) => { goesAway = v; };
// Sonnet, not Haiku: in tests Haiku stopped early and judged results poorly, and Sonnet, taking
// fewer steps, finished sooner. (An app's quick asks ran on it too, 16–30 s a search, until they went to
// the agent responsible, which works on its own model.)
const FAST_MODEL = { claude: { model: 'sonnet', effort: 'low' } };
const cap1 = (x) => x.charAt(0).toUpperCase() + x.slice(1);
const mtimeOf = (f) => { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } };
function withCsp(html) {
  // (First of all: a <head> looked for could be one in a comment, or have a script before it.)
  // After the doctype, or the page is drawn as an old one: comments and white space may stand before it,
  // but only what a browser takes as such (<!--> is a whole comment, and a hard space begins the body).
  html = String(html).replace(/^\uFEFF/, '');
  const type = (/^(?:[ \t\r\n\f]|<!--(?!-?>)(?:(?!--!?>)[^])*-->)*<!doctype[^>]*>/i.exec(html) || [''])[0];
  return `${type}<meta http-equiv="Content-Security-Policy" content="${BOARD_CSP}">${html.slice(type.length)}`;
}
// Export from an app: where to save (Downloads by default), then shown in Finder.
const safeName = (n, fallback) => String(n || '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || fallback;
function dirSize(dir) {
  let n = 0, files = 0;
  try { for (const f of fs.readdirSync(dir)) { const s = fs.statSync(path.join(dir, f)); if (s.isFile()) { n += s.size; files++; } } } catch (e) { /* none */ }
  return { bytes: n, files };
}

// Only in a test copy (one that changes Pylon starts it with a DevTools port, which can do all this and
// more already): what its agent needs to see the whole window and use it as a person does
// (pyl pylon test shot window, click, key).
const TEST_COPY = process.env.PYLON_TEST_COPY === '1' || app.commandLine.hasSwitch('remote-debugging-port');

module.exports = { take,
  JOBS, askers, AntigravityRunner, findAgy, agyAuth, RECENT_ERRORS, REMOTE, REPORT, LOG, STARTED, TRACE, trace, RELAY,
  APP_PAGES, SIDE, STRIP, BAR, GAP, RADIUS, DEFAULT_PORT, DEV, ROOT, PAGES, PYL_BIN, AGENT_LABEL, HOME, signIns, taskHow,
  signInTabs, inFront, file, wcUrl, readJson, writeJson, send, sendNote, allTabs, wsShown, sendPages, PYL_PAGES, kindOf, param,
  isTask, wsNow, wsOfTask, wsFor, wsView, taskName, ACTIVE, siteOf, pushState, prompts, cmdScope, Waits, sleep, shq, wsByName,
  isSetup, THUMBS, isQuitting, setQuitting, isComingBack, setComesBack, calling, isGoingAway, setGoesAway, FAST_MODEL, cap1,
  mtimeOf, withCsp, safeName, dirSize, TEST_COPY };
