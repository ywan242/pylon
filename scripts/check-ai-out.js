'use strict';
// An AI that's signed out (src/ai-out.js with ai-main, farsign-main and notify-main as they are), with a made-up AI and made-up
// agents: on a server the person is asked once and every agent goes on once; a network's fault, a limit or a slip asks for nothing;
// on a Mac it's as it always was. Both on any machine: what differs is the platform it's told.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { EventEmitter } = require('events');
const Module = require('module');

const there = process.argv[2] || '';
if (!there) {
  for (const p of ['linux', 'darwin']) process.stdout.write(execFileSync(process.execPath, [__filename, p], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
  process.exit(0);
}
Object.defineProperty(process, 'platform', { value: there });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-ai-out-'));

/* ---------- The world ---------- */
const AI = { found: true, signedIn: true, says: '' }; // says: the error each turn ends on, '' when it works
const noted = [], pinged = [], runs = {}, given = {};
const { explain } = require('../src/claude');
const load = Module._load, src = path.join(__dirname, '..', 'src');
let status = null, away = true, using = [], idle = 1e7;
Module._load = function (name, from) {
  if (name === 'electron') return { app: { getPath: () => dir, getAppPath: () => dir }, shell: {}, powerMonitor: { getSystemIdleTime: () => idle / 1000 }, Notification: class { static isSupported() { return true; } } };
  if (from && from.filename.startsWith(src)) {
    if (name === './claude') return { ITSELF: [], cleanEnv: () => ({}), findClaude: async () => ({ ok: AI.found, path: '/bin/false', version: '1', env: {} }), authStatus: async () => ({ signedIn: AI.signedIn }) };
    if (name === './codex') return { forgetModels() {}, findCodex: async () => ({ ok: false }), codexAuth: async () => ({ signedIn: false }) };
    if (name === './screens') return { open: () => [{ seat: null, run: () => away }], here: { run: (f) => f() } };
  }
  return load.apply(this, arguments);
};
global.setInterval = () => ({ unref() {} }); // (notify-main's: told by hand below)
const OUT = require('../src/ai-out'), A = require('../src/ai-main'), F = require('../src/farsign-main'), N = require('../src/notify-main');
OUT.soon = 40; OUT.later = 400;
const TASKS = [], runners = new Map(), lastTurn = new Map(), conns = { tasks: TASKS, task: (id) => TASKS.find((t) => t.id === id), updateTask: (id, x) => Object.assign(conns.task(id), x) };
// A turn, as run-main.js ends one.
function runTask(t, text) {
  (given[t.id] = given[t.id] || []).push(text || '');
  const r = { busy: true }; runners.set(t.id, r); runs[t.id] = (runs[t.id] || 0) + 1; t.status = 'running';
  r.end = () => {
    if (!r.busy) return;
    r.busy = false;
    const it = { text: explain(AI.says), why: AI.says }, tr = AI.says && OUT.meant(it);
    if (tr) { t.status = 'waits'; A.aiHit('claude', tr, t.id, it.text); } else { t.status = 'done'; if (A.aiTrouble.has('claude')) A.aiClear('claude'); }
  };
  if (!t.slow) setTimeout(r.end, 5);
}
const sign = { claude: Object.assign(new EventEmitter(), { now: () => null }), codex: Object.assign(new EventEmitter(), { now: () => null }), antigravity: { now: () => null } };
const devices = { home: { using: () => [], seated: () => [], note: (x) => { noted.push(x); return { on() {}, show() {}, close() {} }; } }, phones: { tell() {}, wants: () => true, using: () => using, ping: (x) => pinged.push(x) } };
const ws = { of: () => ({ name: 'Personal' }) }, one = { q: 'x', task: 'z', at: 1 }, needsList = () => [one];
A.take({ trace() {}, sendPages: (what, v) => { if (what === 'status') status = v.claude.auth.signedIn; }, pushState() {}, TEST_COPY: true, taskRunners: runners, conns, findAgy: async () => ({ ok: false }), agyAuth: async () => ({}), settings: { get: (k) => ({ agent: 'claude', models: {}, efforts: {} }[k]) }, mcp: { port: 1 }, signIns: sign, conf: { token: '' }, signInTabs: {}, checkSetup() {}, lastTurn, runTask, sendQueued: (id) => { const t = conns.task(id); const q = t.queue; t.queue = []; runTask(t, q.join()); } });
F.take({ aiTrouble: A.aiTrouble, aiKey: A.aiKey, aiLook: A.aiLook, agentStatus: A.agentStatus, signIns: sign, taskName: (t) => t.name, sendPages() {}, devices, needsList, file: (n) => path.join(dir, n), conns, workspaces: ws, wsOfTask: () => 'personal' });
N.take({ usedThere: () => null, inFront: () => false, conns, devices, needsNow: () => false, waitsFor: () => null, runAsk: () => null, openNow: () => false });
global.win = null;
F.farAi.watch(); OUT.resumed = true;

/* ---------- What's seen ---------- */
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (f, what) => { for (let i = 0; i < 300; i++) { if (f()) return; await wait(5); } throw new Error('Never: ' + what); };
const rows = () => F.needsAll().filter((c) => c.ai), job = (id, x) => { const t = Object.assign({ id, name: id, status: 'stopped', steps: [], agent: 'claude' }, x); TASKS.push(t); return t; };
const signIn = () => { AI.signedIn = true; AI.found = true; AI.says = ''; sign.claude.emit('done', { ok: true }); };
function anew(x) {
  for (const t of A.aiTrouble.values()) clearTimeout(t.timer);
  A.aiTrouble.clear(); runners.clear(); TASKS.length = 0; noted.length = 0; pinged.length = 0; OUT.forget('claude');
  for (const o of [runs, given]) for (const k of Object.keys(o)) delete o[k];
  Object.assign(AI, { found: true, signedIn: true, says: '' }, x); away = true; using = []; idle = 1e7;
}
const SAYS = 'Failed to authenticate. API Error: 401 {"error":{"type":"authentication_error","message":"OAuth token has been revoked"}}';

async function server() {
  // Signed out: three agents and a job that started by itself. One row, one notification, one on the phone; then each goes on, once.
  anew({ signedIn: false, says: 'Not logged in · Please run /login' });
  for (const id of ['Travel', 'Orders', 'Shop']) runTask(job(id));
  runTask(job('h', { hidden: true, under: 'Orders' }));
  await until(() => rows().length && conns.task('h').status === 'waits' && rows()[0].detail.includes('2 more'), 'a row');
  await wait(150);
  assert.deepEqual([rows().length, rows()[0].title, rows()[0].detail, rows()[0].go], [1, 'Sign in to Claude', 'Travel and 2 more wait', 'Sign in']);
  assert.equal(F.needsAll()[1], one);
  assert.deepEqual([noted.length, pinged.length], [1, 1], 'told once');
  assert.deepEqual([pinged[0].name, pinged[0].id], ['Sign in to Claude', 'Travel']);
  assert.ok(!/https?:|code/i.test(JSON.stringify([rows(), noted, pinged])));
  assert.equal(F.farAi.of(conns.task('Shop')), 'claude'); assert.equal(F.farAi.of(job('Other')), '');
  assert.ok(A.aiView()[0].needs && A.aiView()[0].far);
  const before = Object.assign({}, runs);
  signIn(); A.aiLook('claude'); A.aiLook('claude'); // (the clock looks too, at the same moment)
  assert.equal(rows().length, 0, 'asked no more once signed in');
  await until(() => ['Travel', 'Orders', 'Shop', 'h'].every((id) => conns.task(id).status === 'done'), 'all go on');
  await wait(100);
  for (const id of ['Travel', 'Orders', 'Shop', 'h']) assert.equal(runs[id] - before[id], 1, `${id} went on ${runs[id] - before[id]} times`);
  assert.deepEqual(OUT.told, {}); assert.equal(noted.length, 1);

  // Refused, while its program says it's signed in: tried again first, then asked; signing in is offered, and only that (or time) tries again.
  anew({ says: SAYS }); runTask(job('Travel'));
  await until(() => conns.task('Travel').status === 'waits', 'waits'); await wait(10);
  assert.deepEqual([rows().length, noted.length, A.aiView().length], [0, 0, 0], 'not at the first');
  await until(() => rows().length, 'asked at the second');
  assert.equal(runs.Travel, 2);
  assert.equal((await A.agentStatus()).claude.auth.signedIn, false); assert.equal((await A.agentStatus(true)).claude.auth.signedIn, true);
  await wait(150); assert.equal(runs.Travel, 2, 'not every 20 s'); assert.equal(status, false, 'an open Settings page hears it');
  signIn(); await until(() => conns.task('Travel').status === 'done', 'goes on'); assert.deepEqual([runs.Travel, noted.length], [3, 1]); await until(() => status === true, 'and that it works');
  // …signed in, and refused all the same: asked again, told no more.
  anew({ says: SAYS }); runTask(job('Travel')); await until(() => rows().length, 'asked');
  signIn(); AI.says = SAYS; await until(() => runs.Travel === 3 && conns.task('Travel').status === 'waits' && rows().length, 'asked again'); assert.equal(noted.length, 1);
  // …and with nobody signing in, mended by itself: tried after a while.
  AI.says = ''; await until(() => conns.task('Travel').status === 'done', 'by itself'); assert.equal(rows().length, 0);

  // No sign-in mends these: nothing is asked and nobody told.
  for (const says of ['Failed to authenticate: getaddrinfo ENOTFOUND api.anthropic.com', 'Authentication check failed: 529 overloaded', 'API Error: Connection error.', 'Claude AI usage limit reached|4102444800', '429 authentication rate limit', 'OAuth token refresh timed out']) {
    anew({ says }); runTask(job('Travel')); await wait(120);
    assert.deepEqual([rows().length, noted.length, pinged.length, F.farAi.of(conns.task('Travel'))], [0, 0, 0, ''], says);
  }
  // One slip: the second time it works.
  anew({ says: SAYS }); runTask(job('Travel')); await until(() => conns.task('Travel').status === 'waits', 'waits'); AI.says = '';
  await until(() => conns.task('Travel').status === 'done', 'goes on'); assert.deepEqual([rows().length, noted.length, pinged.length], [0, 0, 0]);

  // Not there at all; installed, but not signed in yet; then signed in.
  anew({ found: false, signedIn: false, says: 'Claude Code isn’t installed.' }); runTask(job('Travel'));
  await until(() => rows().length, 'asked'); AI.found = true; await wait(120);
  assert.deepEqual([rows().length, A.aiView()[0].kind, runs.Travel, noted.length], [1, 'signedout', 1, 1]);
  signIn(); await until(() => conns.task('Travel').status === 'done', 'goes on'); assert.equal(runs.Travel, 2);

  // Over a restart: not told again. Who waited was stopped: no row, and the next time is another.
  anew({ signedIn: false, says: 'Not logged in' }); runTask(job('Travel')); await until(() => pinged.length, 'told');
  for (const t of A.aiTrouble.values()) clearTimeout(t.timer);
  A.aiTrouble.clear(); OUT.resumed = false; OUT.keep(path.join(dir, 'ai-out.json')); A.aiResume();
  await until(() => rows().length, 'asked'); await wait(60); assert.deepEqual([noted.length, pinged.length], [1, 1], 'told once over a restart');
  conns.task('Travel').status = 'stopped'; assert.equal(rows().length, 0); await until(() => !OUT.told.claude, 'forgotten');
  runTask(job('Orders')); await until(() => noted.length === 2, 'told anew');

  // …and one whose message waits, no turn of it cut: it gets that, and no "carry on" before it.
  anew({ signedIn: false, says: 'Not logged in' }); job('Travel', { status: 'waits', ...OUT.only(false) }); job('Orders', { status: 'waits', queue: ['Add up'], ...OUT.only(true) }); A.aiResume();
  await until(() => rows().length && rows()[0].detail.includes('1 more'), 'asked'); signIn(); await until(() => conns.task('Orders').status === 'done', 'goes on'); assert.deepEqual([given.Orders, given.Travel.length], [['Add up'], 2]);

  // Whoever goes first is stopped by the person: the next one goes, and the rest.
  anew({ signedIn: false, says: 'Not logged in' }); runTask(job('Travel')); runTask(job('Orders')); await until(() => rows().length && rows()[0].detail.includes('1 more'), 'asked');
  conns.task('Travel').slow = true; signIn(); await until(() => runs.Travel === 2, 'first'); runners.get('Travel').busy = false; conns.task('Travel').status = 'stopped';
  await until(() => conns.task('Orders').status === 'done', 'the next'); assert.deepEqual([runs.Travel, runs.Orders], [2, 2]);

  // At the screen: the row says it there. On the phone once they've left.
  anew({ signedIn: false, says: 'Not logged in' }); away = false; idle = 0; runTask(job('Travel')); await until(() => rows().length, 'asked'); await wait(60);
  assert.deepEqual([noted.length, pinged.length], [0, 0]);
  away = true; idle = 1e7; OUT.emit('moved'); await wait(10); assert.deepEqual([noted.length, pinged.length], [1, 1]);
}
// As it was: shown at once, no row, nobody told, nothing tried twice.
async function mac() {
  anew({ signedIn: false, says: 'Not logged in' }); runTask(job('Travel')); await until(() => conns.task('Travel').status === 'waits', 'waits');
  assert.deepEqual([A.aiView()[0].kind, A.aiView()[0].far, F.needsAll().length, F.farAi.of(conns.task('Travel'))], ['signedout', undefined, 1, '']);
  await wait(100); assert.deepEqual([noted.length, pinged.length, runs.Travel, fs.existsSync(path.join(dir, 'ai-out.json'))], [0, 0, 1, false]);
  AI.says = ''; AI.signedIn = true; A.aiLook('claude'); await until(() => conns.task('Travel').status === 'done', 'goes on'); assert.equal(runs.Travel, 2);
}
// Several wait: the rest go at the first one's answer, not at the end of its turn. After a crash they wait for that end.
async function first() {
  for (const [kind, n] of [['offline', 1], ['limit', 1], ['crash', 0]]) {
    anew(); for (const id of ['Travel', 'Orders', 'News']) { job(id, { status: 'waits', slow: id === 'Travel' }); A.aiHit('claude', { kind }, id, ''); }
    A.aiTry('claude'); assert.deepEqual([runs.Travel, runs.Orders, runs.News], [1, undefined, undefined], kind);
    A.aiAnswers('claude', 'Orders'); assert.equal(runs.Orders, undefined, 'another agent’s step says nothing');
    A.aiAnswers('claude', 'Travel'); assert.deepEqual([runs.Travel, runs.Orders || 0, runs.News || 0], [1, n, n], kind);
    runners.get('Travel').end(); await until(() => TASKS.every((t) => t.status === 'done'), 'all done'); assert.deepEqual([runs.Travel, runs.Orders, runs.News], [1, 1, 1], kind);
  }
  // One that always does a step and then fails: still one trouble, its tries counted on. In a later turn it's another.
  anew(); job('Travel', { status: 'waits', turnAt: 1, slow: true }); A.aiHit('claude', { kind: 'offline' }, 'Travel', ''); const since = A.aiTrouble.get('claude').since;
  for (const n of [2, 3, 4]) { A.aiTry('claude'); A.aiAnswers('claude', 'Travel'); assert.ok(!A.aiTrouble.has('claude')); await wait(3); A.aiHit('claude', { kind: 'offline' }, 'Travel', ''); runners.get('Travel').busy = false; conns.task('Travel').status = 'waits'; assert.deepEqual([A.aiTrouble.get('claude').tries, A.aiTrouble.get('claude').since], [n, since]); }
  A.aiTry('claude'); A.aiAnswers('claude', 'Travel'); conns.task('Travel').turnAt = 2; A.aiHit('claude', { kind: 'offline' }, 'Travel', ''); assert.equal(A.aiTrouble.get('claude').tries, 1);
}
(there === 'linux' ? server() : mac()).then(first).then(() => { console.log(`An AI that's signed out, ${there === 'linux' ? 'on a server' : 'on a Mac'}: all right.`); process.exit(0); }, (e) => { console.error(e); process.exit(1); })
  .finally(() => { /* exits above */ });
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
