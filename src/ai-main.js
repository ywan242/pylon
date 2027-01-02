'use strict';
const path = require('path');
const { app, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const { cleanEnv, findClaude, authStatus, ITSELF } = require('./claude');
const OWN = require('./own-start');
const { forgetModels: forgetCodexModels, findCodex, codexAuth } = require('./codex');
const AGY = require('./antigravity');
const USE = require('./usage');
const TROUBLE = require('./trouble');
const FAR = require('./signin-far');
const OUT = require('./ai-out');
// Handed in (main.js, give):
//   cli-main: checkSetup
//   ground: trace sendPages TEST_COPY findAgy agyAuth signIns signInTabs pushState
//   main: tools setup conns settings mcp voice conf
//   messages-main: sendQueued
//   run-main: taskRunners lastTurn runTask
let tools, trace, sendPages, setup, TEST_COPY, taskRunners, conns, findAgy, settings, mcp, agyAuth, voice, signIns, conf,
  signInTabs, checkSetup, pushState, sendQueued, lastTurn, runTask;
function take(o) {
  ({ tools = tools, trace = trace, sendPages = sendPages, setup = setup, TEST_COPY = TEST_COPY, taskRunners = taskRunners,
    conns = conns, findAgy = findAgy, settings = settings, mcp = mcp, agyAuth = agyAuth, voice = voice, signIns = signIns,
    conf = conf, signInTabs = signInTabs, checkSetup = checkSetup, pushState = pushState, sendQueued = sendQueued,
    lastTurn = lastTurn, runTask = runTask } = o);
}

/* ---------- Agents ---------- */
const AGENT_NAMES = [[/claude/i, 'Claude Code'], [/codex/i, 'Codex'], [/antigravity|\bagy\b/i, 'Antigravity'], [/cursor/i, 'Cursor'], [/visual studio code|vscode|copilot/i, 'VS Code'],
  [/windsurf|codeium/i, 'Windsurf'], [/gemini/i, 'Gemini CLI'], [/opencode/i, 'opencode'], [/cline/i, 'Cline'], [/goose/i, 'Goose']];
const agentName = (who) => { for (const [re, n] of AGENT_NAMES) if (re.test(who || '')) return n; return who || 'An agent'; };

function friendly(name, a) {
  a = a || {};
  const short = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/^www\./, '').slice(0, 48);
  switch (name) {
    case 'navigate': return a.url === 'back' ? 'Going back' : a.url === 'forward' ? 'Going forward' : a.url === 'reload' ? 'Reloading' : 'Opening ' + short(a.url);
    case 'read_page': return 'Reading the page';
    case 'get_text': return 'Reading the text';
    case 'find': return `Looking for “${String(a.query || '').slice(0, 40)}”`;
    case 'screenshot': return 'Taking a screenshot';
    case 'click': return 'Clicking';
    case 'type': return `Typing “${String(a.text || '').slice(0, 40)}”`;
    case 'key': return 'Pressing ' + a.keys;
    case 'scroll': return 'Scrolling ' + (a.direction || 'down');
    case 'set_value': return 'Setting a field';
    case 'wait': return 'Waiting';
    case 'vault_fill': return 'Filling from the vault';
    default: return name.replace(/_/g, ' ');
  }
}
function onToolCall(name, args, source, result) {
  if (result) return;
  const t = tools.tabOf(args);
  if (t) tabs.touch(t);
}

const bridgePath = () => path.join(app.getAppPath(), 'bin', 'pylon-mcp');
// What each coding agent can be set to, from its own setup: its default model and effort (what
// it uses when Settings leaves them empty), and the models and efforts it offers. Claude Code
// takes a model alias (fable, opus, sonnet, haiku) or a full name; Codex lists its models, each
// with the efforts it supports (codex debug models).
let codexModels = null;
// What Claude Code's model names stand for (fable → Fable 5.1), as Claude Code itself says when it
// starts: it's asked once a day per name, and stopped as soon as it has said.
const claudeNames = { file: '', v: null };
function claudeResolved() {
  if (!claudeNames.v) { claudeNames.file = path.join(app.getPath('userData'), 'claude-models.json'); try { claudeNames.v = JSON.parse(fs.readFileSync(claudeNames.file, 'utf8')); } catch (e) { claudeNames.v = {}; } }
  return claudeNames.v;
}
// One name at a time, whoever asks (each starts Claude Code); one it couldn't say (offline, signed
// out) waits 10 minutes, or for another version.
const probing = new Set(), probeLine = [], probeFailed = new Map();
let probeOn = false;
function probeNext() {
  if (probeOn || !probeLine.length) return;
  probeOn = true;
  probeLine.shift()(() => { probeOn = false; probeNext(); });
}
function probeClaude(c, alias) {
  const key = alias || '(default)';
  const have = claudeResolved()[key];
  // Another Claude Code than the one that said it, whoever updated it: asked again.
  if (probing.has(key) || (have && have.by === c.version && Date.now() - have.at < 24 * 3600 * 1000)) return;
  const no = probeFailed.get(key);
  if (no && no.by === c.version && Date.now() - no.at < 10 * 60 * 1000) return;
  probing.add(key);
  probeLine.push((next) => probeRun(c, alias, key, have, next));
  probeNext();
}
function probeRun(c, alias, key, have, next) {
  // (The user's own settings say which model is the default.)
  const args = ['-p', 'ok', '--output-format', 'stream-json', '--verbose', '--max-turns', '1', '--tools', '', ...ITSELF].concat(alias ? ['--model', alias] : []);
  let p, buf = '', done = false;
  const finish = (v) => {
    if (done) return; done = true; probing.delete(key);
    try { p.kill('SIGTERM'); } catch (e) { /* gone */ }
    if (v && v.id) probeFailed.delete(key); else { v = null; probeFailed.set(key, { at: Date.now(), by: c.version }); }
    next();
    if (v && have && have.id && v.id && have.id !== v.id) trace('models', `${key}: ${have.id} → ${v.id}`);
    if (v) { claudeResolved()[key] = Object.assign(v, { at: Date.now(), by: c.version }); try { fs.writeFileSync(claudeNames.file, JSON.stringify(claudeNames.v, null, 2)); } catch (e) { /* next time */ } agentStatus().then((st) => sendPages('status', st)).catch(() => {}); }
  };
  try { p = require('child_process').spawn(c.path, args, { cwd: OWN.where(), env: cleanEnv(c.env), stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { finish(null); return; }
  p.on('error', () => finish(null));
  p.stdout.on('data', (d) => {
    buf += d;
    const line = buf.split('\n').find((l) => /"subtype":"init"/.test(l));
    if (line) { try { const ev = JSON.parse(line); finish({ id: String(ev.model || ''), auto: !!ev.per_turn_effort_active }); } catch (e) { finish(null); } }
  });
  p.on('exit', () => finish(null));
  setTimeout(() => finish(null), 30000);
}
// A dated model pinned in Claude Code's settings (claude-opus-4-1): its family's name, which always
// means the newest of it. '' when the setting is already a name like fable (or empty).
function claudeAlias(model) { const m = /^claude-([a-z]+)-\d/.exec(String(model || '')); return m ? m[1] : ''; }
function claudeDefaultModel() {
  let cs = {};
  try { cs = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude', 'settings.json'), 'utf8')); } catch (e) { return ''; }
  const a = claudeAlias(cs.model);
  return a ? a + (/\[1m\]/i.test(cs.model) ? '[1m]' : '') : '';
}
// Keeps the coding agents current, every hour, when none of its tasks has done anything for 5
// minutes (an update replaces the program a starting task would run): a newer agent offers the
// newest models (an older Claude Code takes "fable" to an older Fable). When Claude Code changed,
// it's asked again what each name means, one name at a time (each ask starts it), so a new model
// shows within the hour. Asking costs a start of Claude Code, so it isn't done otherwise.
async function updateAgents() {
  if (!setup || TEST_COPY) return; // a test copy shares the user's agents: theirs to update
  for (const id of ['claude', 'codex', 'antigravity']) {
    if (Date.now() - setup.lastUpdated(id) < 50 * 60 * 1000) continue;
    if ([...taskRunners.entries()].some(([tid, r]) => r.busy && ((conns.task(tid) || {}).agent || 'claude') === id)) continue;
    if (conns.tasks.some((t) => (t.agent || 'claude') === id && Date.now() - (t.updated || 0) < 5 * 60 * 1000)) continue;
    const r = await setup.update(id).catch(() => null);
    if (r && r.changed) {
      if (id === 'claude') { found4agents(); }
      if (id === 'codex') { codexModels = null; forgetCodexModels(); }
      agentStatus().then((st) => sendPages('status', st)).catch(() => {});
    }
  }
  reprobeClaude();
}
// The names a changed Claude Code (updated here, by itself or by the user) hasn't said yet;
// those it has said aren't asked again.
async function reprobeClaude() {
  const c = await findClaude(true).catch(() => null);
  if (c && c.ok) for (const a of ['', 'fable', 'opus', 'sonnet', 'haiku']) probeClaude(c, a);
}
function found4agents() { Promise.all([findClaude(true), findCodex(true), findAgy(true)]).catch(() => {}); }
// claude-fable-5-1 → Fable 5.1
const prettyModel = (id) => { const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(id || ''); return m ? m[1][0].toUpperCase() + m[1].slice(1) + ' ' + m[2] + (m[3] && m[3].length < 3 ? '.' + m[3] : '') : ''; };
async function agentOptions(c, x) {
  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
  let cs = {};
  try { cs = JSON.parse(read(path.join(os.homedir(), '.claude', 'settings.json')) || '{}'); } catch (e) { cs = {}; }
  const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
  const base = claudeAlias(cs.model) || String(cs.model || '').replace(/\[.*\]$/, '');
  const R = claudeResolved();
  if (c && c.ok) for (const a of ['', 'fable', 'opus', 'sonnet', 'haiku']) probeClaude(c, a);
  const nameOf = (alias) => prettyModel((R[alias || '(default)'] || {}).id) || (alias ? alias[0].toUpperCase() + alias.slice(1) : 'Default');
  const def = R[base || '(default)'] || {};
  const claude = {
    model: String(cs.model || ''), effort: String(cs.effortLevel || ''),
    // What "your default" is: Claude Code's own setting, named as Claude Code resolves it.
    modelName: nameOf(base), modelNote: /\[1m\]/i.test(cs.model || '') ? '1M context' : '',
    effortName: cs.effortLevel ? String(cs.effortLevel) : def.auto !== false ? 'auto' : '',
    models: [['fable', ''], ['opus', ''], ['sonnet', ''], ['haiku', 'Fastest']].map(([id, note]) => ({ id, name: nameOf(id), note, efforts: CLAUDE_EFFORTS })),
    efforts: CLAUDE_EFFORTS,
  };
  const toml = read(path.join(os.homedir(), '.codex', 'config.toml'));
  const top = toml.split(/^\s*\[/m)[0];
  const tv = (k) => { const m = new RegExp(`^\\s*${k}\\s*=\\s*"([^"]*)"`, 'm').exec(top); return m ? m[1] : ''; };
  if (x.ok && !codexModels) {
    codexModels = await new Promise((resolve) => require('child_process').execFile(x.path, ['debug', 'models'], { timeout: 8000, maxBuffer: 8e6, env: x.env || process.env, cwd: OWN.where() }, (err, out) => {
      try { resolve(JSON.parse(out).models.filter((m) => m.visibility !== 'hide').map((m) => ({ id: m.slug, name: m.display_name || m.slug, efforts: (m.supported_reasoning_levels || []).map((l) => l.effort) }))); } catch (e) { resolve(null); }
    }));
  }
  const codex = { model: tv('model'), effort: tv('model_reasoning_effort'), models: codexModels || [], efforts: ['low', 'medium', 'high', 'xhigh', 'max'] };
  // The default is the newest model Codex offers (src/codex.js), whatever its config says.
  const offeredNow = codexModels || [];
  codex.modelName = (offeredNow[0] || {}).name || codex.model.replace(/^gpt/i, 'GPT') || 'Default';
  codex.modelNote = offeredNow.length ? 'Newest' : '';
  codex.effortName = codex.effort || 'auto';
  // Antigravity: its models from agy models (when signed in); efforts as its docs give them.
  const antigravity = { model: '', effort: '', models: (agyModels || []).map((m) => ({ id: m.id, name: m.name, efforts: [] /* the effort is part of the model: "Gemini 4 Neon (High)" */ })), efforts: ['low', 'medium', 'high', 'xhigh', 'max'] };
  // agy models lists its default first; with an effort picked for it, the one of that effort.
  antigravity.model = (agyModels && agyModels[0] && agyModels[0].id) || '';
  const agyIs = AGY.withEffort(agyModels, antigravity.model, settings.get('efforts').antigravity).model;
  antigravity.modelName = ((agyModels || []).find((m) => m.id === agyIs) || {}).name || 'Default';
  antigravity.families = AGY.families(agyModels); // for Settings: a model and its effort, apart
  return { claude, codex, antigravity };
}
let agyModels = null;
const agyModelsNow = () => agyModels;
let testAuth = null; // the test copy only: { claude: false } = shown signed out
const testAuthNow = () => testAuth;
const setTestAuth = (v) => { testAuth = v; };
// (own: as its program says it, also when the AI no longer takes that sign-in.)
async function agentStatus(own) {
  const [c, x, g] = await Promise.all([findClaude(true), findCodex(true), findAgy(true)]);
  const url = `http://127.0.0.1:${mcp.port}/mcp`;
  const [auth, xauth, gauth] = await Promise.all([
    c.ok ? authStatus() : { signedIn: false },
    x.ok ? codexAuth() : { signedIn: false },
    g.ok ? agyAuth() : { signedIn: false },
  ]);
  if (gauth.models && gauth.models.length) agyModels = gauth.models;
  // The test copy may say an AI is signed out (test-fake-ai), to try Welcome and the AI's trouble.
  if (testAuth) for (const [id, a] of [['claude', auth], ['codex', xauth], ['antigravity', gauth]]) if (testAuth[id] === false) a.signedIn = false;
  // …or not installed (test-fake-ai {codex: 'missing'}).
  if (testAuth) for (const [id, f] of [['claude', c], ['codex', x], ['antigravity', g]]) if (testAuth[id] === 'missing') f.ok = false;
  if (own !== true) for (const [id, a] of [['claude', auth], ['codex', xauth]]) if (OUT.refused(aiTrouble.get(id))) a.signedIn = false;
  return {
    agent: settings.get('agent'), models: settings.get('models'), efforts: settings.get('efforts'), options: await agentOptions(c, x), voice: voice ? voice.name() : '',
    claude: { found: c.ok, path: c.path, version: c.version, auth, signingIn: signIns.claude.now(), said: signIns.claude.said || '' },
    codex: { found: x.ok, path: x.path, version: x.version, auth: xauth, signingIn: signIns.codex.now(), said: signIns.codex.said || '' },
    antigravity: { found: g.ok, path: g.path, version: g.version, auth: { signedIn: gauth.signedIn, method: gauth.method }, signingIn: signIns.antigravity.now(), no: FAR.on ? 'Not on a server yet' : '', app: fs.existsSync('/Applications/Antigravity.app') },
    bridge: bridgePath(), url,
    httpSetup: `URL: ${url}\nHeader: Authorization: Bearer ${conf.token}`,
  };
}
// The AIs signed in here. (A failed look throws.)
const signedHere = async () => { const st = await agentStatus(); return Object.keys(AI_NAME).filter((id) => st[id] && st[id].found && st[id].auth && st[id].auth.signedIn); };

// An AI's program, installed when it isn't on this Mac yet (Connect, here and in talk-main.js). → { ok }, or { ok: false, message };
// installing: another press was first, and is signing in already.
async function installed(id) {
  const find = { claude: findClaude, codex: findCodex, antigravity: findAgy }[id];
  if (!find || !signIns[id]) throw new Error('No agent ' + id);
  if ((await find(true)).ok) return { ok: true };
  const r = await setup.install(id), bad = (why) => USE.wrong({ area: 'install', step: 'install', code: USE.why(why) });
  if (!r.ok) { bad(r.message); return r; }
  if (r.started) {
    // Already installing (another press, or For developers › Install): wait for it here too,
    // so the sign-in opens after. A second press that waits finds the first one signing in.
    const until = Date.now() + 20 * 60000;
    while (!(await find(true)).ok && Date.now() < until && ((setup.list().find((x) => x.id === id) || {}).state || '').match(/^(installing|waiting)$/)) await new Promise((ok) => setTimeout(ok, 3000));
    if (signIns[id].busy) return { ok: true, installing: true };
    const was = setup.list().find((x) => x.id === id) || {};
    if (was.state === 'failed') bad(was.message);
    if (was.state === 'failed') return { ok: false, message: was.message || 'It didn’t install.' };
  }
  if (!(await find(true)).ok) return { ok: false, message: 'It installed, but Pylon can’t find it. Try Connect again.' };
  return { ok: true };
}

/* ---------- Signing agents in, in a tab here ---------- */
// An agent's sign-in page opens in the user's own browser: Google and others refuse sign-ins in
// an app's browser, and there the user's passwords and passkeys already are. The agent's command
// line finishes it by itself (its page sends the user back to it on this Mac).
function onSignInOpen(id, url) {
  signInTabs[id] = { url };
  const now = signIns[id].now();
  if (!now.type && !now.quiet && !now.away) shell.openExternal(url).catch(() => {}); // (a code to type there is read first, and a phone or the owner's Mac opens it itself: a button there does)
  sendPages('login', Object.assign({ id, state: 'waiting', url }, now));
}
function onSignInDone(id, r) {
  delete signInTabs[id];
  sendPages('login', Object.assign({ id, state: 'done' }, r));
  USE.signedIn('signin', r.ok ? 'ok' : r.cancelled ? 'left' : 'failed', r.ok ? '' : USE.why(r.message));
  agentStatus().then((st) => sendPages('status', st)).catch(() => {});
  checkSetup();
}
// The model a Claude Code task's own subagents use (Settings › AI): Sonnet unless the user picks
// another, or the task's own ('task'). Codex and Antigravity have none of these.
function subagentEnv(agent) {
  if (agent !== 'claude') return {};
  const m = settings.get('subagentModel') || 'sonnet';
  return m === 'task' ? {} : { CLAUDE_CODE_SUBAGENT_MODEL: m };
}

/* ---------- The AI's trouble ----------
   One state for every agent on an AI (src/trouble.js says what an error means): its account signed
   out, its command gone, its limit used up, no internet, or it crashed. A task that hit it waits
   (status 'waits') instead of failing; a message to an agent on it waits in its queue; and once it's
   over every one goes on by itself: at the limit's reset (or once its numbers say it's lifted), after a wait when offline, when the
   sign-in or install is done (looked at every 20 s), or Try now. One task goes first; when its AI
   answers, the rest follow. A crash is tried again once by itself before it's shown. */
const AI_NAME = { claude: 'Claude', codex: 'ChatGPT', antigravity: 'Gemini' };
const aiTrouble = new Map(); // agent → { kind, until, counted: until is from its numbers, tries, since, tasks: Map(task id → 'turn' | 'queue'), probe, timer }
const aiShown = (t) => (OUT.asks(t) ? OUT.sure(t) : !((t.kind === 'crash' && t.tries < 2) || (t.kind === 'offline' && Date.now() - t.since < 30000)));
function aiView() {
  return [...aiTrouble].filter(([, t]) => aiShown(t)).map(([agent, t]) => Object.assign({ agent, kind: t.kind, until: t.until || 0, name: AI_NAME[agent] || agent }, OUT.asks(t) ? { far: true } : {}, TROUBLE.words(t, AI_NAME[agent] || agent)));
}
// For the gear's dot: what only the user can mend (a sign-in, an install, Start again).
const aiNeeds = () => aiView().filter((v) => v.needs).length;
const aiKey = (task) => (task && task.agent) || 'claude';
const aiOf = (task) => (task && aiTrouble.get(aiKey(task))) || null;
// An agent here that waits for its AI is paused, and its mark says until when ('' for one that isn't).
const aiPaused = (task) => (task && task.status === 'waits' ? TROUBLE.paused((aiView().find((v) => v.agent === aiKey(task)) || {}).until) : '');
function aiChanged() { pushState(); sendPages('tasks', null); if (OUT.here) OUT.emit('moved'); }
// A turn ended on the AI's trouble: the task waits, and the AI's state says why.
function aiHit(agent, tr, id, why) {
  const was = aiTrouble.get(agent);
  const t = was && was.kind === tr.kind ? was : { kind: tr.kind, tries: 0, since: Date.now(), tasks: was ? was.tasks : new Map() };
  const a = aiAnswered.get(agent); // it answered, and soon after that same turn fell to the same: one trouble, so its wait still grows and it's said
  if (a && a.id === id && a.kind === t.kind && a.turn === turnOf(id) && Date.now() - a.at < 5 * 60000) { t.tries = Math.max(t.tries, a.tries); t.since = Math.min(t.since, a.since); }
  t.until = tr.until || 0; t.counted = false; t.tries += 1; t.probe = '';
  if (id) t.tasks.set(id, 'turn');
  aiTrouble.set(agent, t); OUT.hit(t);
  trace('ai ' + agent, `${tr.kind}${t.until ? ' until ' + new Date(t.until).toISOString() : ''} (try ${t.tries}): ${String(why || '').slice(0, 160)}`);
  aiSchedule(agent);
  aiChanged();
  if (OUT.asks(t)) aiSure(agent, t);
  // An offline line shows only after 30 s of trying: drawn again then.
  if (tr.kind === 'offline' && t.tries === 1) setTimeout(aiChanged, 31000);
}
// What the AI's own numbers say of its limit (r: ai-usage.js), each time they're read: when it resets, where the error's words
// didn't say; and that it's lifted before that (credits, a bigger plan), so what waits goes now. signedIn: read after a
// sign-in, maybe another account's, so the numbers go before the error's words too. again: read to see whether it's lifted; when
// they don't say, a turn does.
function aiUntil(agent, r, { signedIn, again }) {
  const t = aiTrouble.get(agent);
  if (!t || t.kind !== 'limit') return;
  if (r.full) {
    if (r.until <= Date.now() || (t.until && !t.counted && !signedIn)) return;
    const same = t.until === r.until;
    t.until = r.until; t.counted = true;
    aiSchedule(agent); if (!same) aiChanged();
  } else if (signedIn ? !['signedout', 'none'].includes(r.why) : t.counted && (again || !r.why || r.why === 'key')) {
    if (aiTrying(t)) return; // that turn says it
    t.until = 0; t.counted = false;
    trace('ai ' + agent, 'its limit is lifted: tried now');
    aiTry(agent); aiChanged();
  }
}
const aiTrying = (t) => { const r = t.probe && taskRunners.get(t.probe); return !!(r && r.busy); };
const DAY = 86400000;
function aiSchedule(agent) {
  const t = aiTrouble.get(agent);
  if (!t) return;
  clearTimeout(t.timer);
  const wait = t.kind === 'limit' ? (t.until ? Math.max(5000, t.until - Date.now() + 30000) : 5 * 60000)
    : t.kind === 'offline' ? TROUBLE.retryIn(t.tries - 1)
    : t.kind === 'crash' ? (t.tries < 2 ? 3000 : 0)
    : OUT.asks(t) ? OUT.wait(t) : 20000; // signed out, or gone: look again whether it's back
  if (!wait) return; // crashed again: Start again
  if (wait > DAY) { t.timer = setTimeout(() => aiSchedule(agent), DAY); return; } // (setTimeout takes 24.8 days at most: more is at once)
  t.timer = setTimeout(() => (['signedout', 'missing'].includes(t.kind) ? aiLook(agent) : aiTry(agent)), wait);
}
// On a server: whether it's so, before anyone is asked to sign in (ai-out.js).
async function aiSure(agent, t) {
  const st = await aiOwn(agent);
  if (!st || aiTrouble.get(agent) !== t) return;
  OUT.look(t, st); aiSchedule(agent); aiChanged(); if (t.sure) aiSaid();
}
// (A Settings page that's open said it was connected: its row offers the sign-in now, or no more.)
const aiSaid = () => agentStatus().then((s) => sendPages('status', s)).catch(() => {});
const aiOwn = (agent) => agentStatus(true).then((s) => { const x = s[agent] || {}; return { found: !!x.found, signedIn: !!(x.auth && x.auth.signedIn) }; }).catch(() => null);
// The same there: one looks at a time, and one goes first, whoever says it's back (a sign-in that ended, the time that's up).
async function aiLookThere(agent, t) {
  if (!aiTrying(t)) {
    const st = await aiOwn(agent);
    if (aiTrouble.get(agent) !== t) return;
    if (st && !aiTrying(t)) {
      if (OUT.back(t, st)) { if (t.sure !== 'refused') OUT.signed(t); aiTry(agent); aiChanged(); return; }
      if (!st.found || !st.signedIn) t.signed = false;
      const was = t.sure;
      OUT.look(t, st); aiChanged(); if (t.sure !== was) aiSaid();
    }
  }
  aiSchedule(agent);
}
// Signed in again, or installed again? Then it goes on; else look again later.
async function aiLook(agent) {
  const t = aiTrouble.get(agent);
  if (!t) return;
  if (OUT.asks(t)) { await aiLookThere(agent, t); return; }
  let ok = false;
  try { const st = (await agentStatus())[agent] || {}; ok = !!(st.found && (t.kind === 'missing' || (st.auth && st.auth.signedIn))); } catch (e) { /* looked again later */ }
  if (aiTrouble.get(agent) !== t) return;
  if (ok) aiTry(agent); else aiSchedule(agent);
}
// One waiting task goes first; the rest when its AI answers. Only queued messages: they go.
function aiTry(agent) {
  const t = aiTrouble.get(agent);
  if (!t) return false;
  clearTimeout(t.timer);
  // Gone, archived, on another AI now, or stopped with nothing queued: it doesn't wait any more.
  for (const [id] of t.tasks) { const x = conns.task(id); if (!x || x.archived || aiKey(x) !== agent || (x.status !== 'waits' && !(x.queue || []).length)) t.tasks.delete(id); }
  const first = [...t.tasks].find(([id]) => conns.task(id).status === 'waits') || [...t.tasks][0];
  if (!first) { aiClear(agent); return true; }
  t.probe = first[0];
  OUT.tried(t);
  aiGo(first[0], first[1]);
  if (OUT.asks(t) && aiTrouble.get(agent) === t) aiSchedule(agent); // (stopped, or ended some other way: the next one goes)
  return true;
}
// The one that went first did a step: its AI answers, so the rest needn't wait for the end of its turn, which can be hours.
// (Not after a crash: one that always crashes after a step would be tried for ever.)
const aiAnswered = new Map(); // agent → { id, turn, kind, tries, since, at }: the trouble that was there, for when it's not over after all
const turnOf = (id) => (conns.task(id) || {}).turnAt || 0;
function aiAnswers(agent, id) {
  const t = aiTrouble.get(agent);
  if (!t || t.probe !== id || t.kind === 'crash') return;
  aiAnswered.set(agent, { id, turn: turnOf(id), kind: t.kind, tries: t.tries, since: t.since, at: Date.now() });
  aiClear(agent);
}
// Over: every task that waited goes on.
function aiClear(agent) {
  const t = aiTrouble.get(agent);
  if (!t) return;
  clearTimeout(t.timer);
  aiTrouble.delete(agent);
  trace('ai ' + agent, 'back');
  if (OUT.here && t.sure) aiSaid();
  for (const [id, k] of t.tasks) if (id !== t.probe) aiGo(id, k);
  aiChanged();
}
// Pylon opened again with tasks that waited on their AI (what it had isn't kept): each AI is tried
// again, its first waiting task first, as after a while offline.
function aiResume() {
  for (const x of conns.tasks) {
    if (x.status !== 'waits' || x.archived) continue;
    const k = aiKey(x);
    if (!aiTrouble.has(k)) aiTrouble.set(k, { kind: 'offline', tries: 1, since: Date.now(), until: 0, tasks: new Map() });
    aiTrouble.get(k).tasks.set(x.id, OUT.here && x.onlyQueue && (x.queue || []).length ? 'queue' : 'turn');
  }
  for (const k of aiTrouble.keys()) aiTry(k);
  if (OUT.here) { OUT.resumed = true; aiChanged(); }
}
// A task that waited on its AI goes on: its turn again (no second "you" step), or its queue.
function aiGo(id, k) {
  const now = conns.task(id), r = taskRunners.get(id);
  if (!now || (r && r.busy)) return;
  if (k === 'queue' || now.status !== 'waits') { if (now.status === 'waits') conns.updateTask(id, { status: 'done', waiting: '' }); if ((now.queue || []).length) sendQueued(id); return; }
  // What it did in that turn before it stopped: it goes on from there, else it's told it again.
  const did = (now.steps || []).some((x) => x.kind !== 'you' && (x.at || 0) >= (now.turnAt || 0));
  const again = lastTurn.get(id);
  const text = did || !again ? `[From Pylon, not the user] ${AI_NAME[aiKey(now)]} wasn't available for a while, and is back. Carry on where you left off.` : again;
  conns.updateTask(id, { status: 'stopped', waiting: '' });
  try { runTask(conns.task(id), text, false, []); } catch (e) { console.error('Going on after the AI came back', id, e.message); }
}

module.exports = { take,
  agentName, friendly, onToolCall, claudeDefaultModel, updateAgents, agentOptions, agyModelsNow, testAuthNow, setTestAuth,
  agentStatus, signedHere, installed, onSignInOpen, onSignInDone, subagentEnv, AI_NAME, aiTrouble, aiView, aiNeeds, aiKey, aiOf, aiHit, aiUntil, aiLook, aiTry, aiAnswers, aiClear, aiPaused,
  aiResume };
