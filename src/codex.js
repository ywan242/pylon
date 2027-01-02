'use strict';
// Codex as the agent behind the browser's own requests: `codex exec --json`, with this browser as an MCP server over HTTP.
// Built to the event format Codex prints with --json (thread.started, item.started/completed with
// mcp_tool_call and agent_message items, turn.completed, turn.failed, error).
const { Runner: Base } = require('./runner');
const { startAgent } = require('./crowd');
const { spawn } = require('child_process');
const fs = require('fs');
const seatbelt = require('./seatbelt');
const LEAN = require('./lean');
const PLACE = require('./maker-place');
const os = require('os');
const path = require('path');
const { loginEnv, cleanEnv, sh, explain } = require('./claude');
const OWN = require('./own-start');

let found = null;
async function findCodex(force) {
  if (found && !force) return found;
  const env = cleanEnv(await loginEnv());
  const candidates = [process.env.CODEX_PATH];
  const w = await sh('/usr/bin/which', ['codex'], { env });
  if (w.code === 0) candidates.push(w.stdout.trim());
  candidates.push(path.join(os.homedir(), '.local/bin/codex'), '/opt/homebrew/bin/codex', '/usr/local/bin/codex', path.join(os.homedir(), '.npm-global/bin/codex'));
  for (const c of candidates) {
    if (!c) continue;
    try { fs.accessSync(c, fs.constants.X_OK); } catch (e) { continue; }
    const v = await sh(c, ['--version'], { env, timeout: 15000 });
    if (v.code === 0) { found = { ok: true, path: c, version: (v.stdout.match(/\d+\.\d+\.\d+\S*/) || [v.stdout.trim()])[0], env }; return found; }
  }
  found = { ok: false, env };
  return found;
}

const codexEnv = () => (found || {}).env || process.env; // (as last looked)

async function codexAuth() {
  const c = await findCodex();
  if (!c.ok) return { signedIn: false };
  const r = await sh(c.path, ['login', 'status'], { env: c.env, cwd: OWN.where(), timeout: 15000 });
  const out = (r.stdout + r.stderr).trim();
  return { signedIn: r.code === 0 && !/not logged in/i.test(out), method: /chatgpt/i.test(out) ? 'ChatGPT' : /api key/i.test(out) ? 'API key' : '', detail: out.split('\n').pop() };
}

// The model to ask for, when the person didn't pick one in Pylon: always the newest Codex offers
// (codex debug models: the first listed), not whatever ~/.codex/config.toml was set to once, which
// goes out of date (and fails when the sign-in can't use it).
let offered = null; // { at, models: [{ id, name }] }
async function codexModels(c) {
  if (offered && Date.now() - offered.at < 6 * 3600 * 1000) return offered.models;
  const r = await sh(c.path, ['debug', 'models'], { env: c.env, cwd: OWN.where(), timeout: 10000 });
  try {
    const list = JSON.parse(r.stdout).models.filter((m) => m.visibility !== 'hide').sort((a, b) => (a.priority || 99) - (b.priority || 99));
    offered = { at: Date.now(), models: list.map((m) => ({ id: m.slug, name: m.display_name || m.slug })) };
  } catch (e) { return (offered && offered.models) || []; }
  return offered.models;
}
// The newest model Codex offers ('' when it can't say: then its own default). In a test copy the newest Sol, not the
// dearest, which is listed first (as crowd.js, modelOf, for Claude).
async function liveModel(c) {
  const list = await codexModels(c).catch(() => []);
  const sol = process.env.PYLON_TEST_COPY === '1' && list.find((m) => /\bsol\b/i.test(m.id));
  if (sol) return sol.id;
  return list.length ? list[0].id : '';
}
// After Codex updates: its list may have new models.
function forgetModels() { offered = null; }
const textOf = (result) => {
  if (!result) return '';
  if (typeof result === 'string') return result;
  const content = result.content || (result.Ok && result.Ok.content) || [];
  return (Array.isArray(content) ? content : []).filter((p) => p.type === 'text').map((p) => p.text).join('\n');
};
const imageOf = (result) => {
  const content = (result && (result.content || (result.Ok && result.Ok.content))) || [];
  const img = Array.isArray(content) && content.find((p) => p.type === 'image');
  return img && img.data ? `data:${img.mimeType || img.mime_type || 'image/png'};base64,${img.data}` : null;
};

// The user's messages reach a Codex agent between its steps, as they do Claude Code's: a hook after each
// tool, and before the next one (not while one runs: Codex has no hook then). Codex runs only hooks
// it was told to trust, by their hash: it's asked for those of these two, once for each version, and no
// others are trusted. An older Codex, or no answer: none, and messages wait for the end of the turn.
// It says only by a hook that it shortens its conversation in the middle of a turn, too (COMPACTS: before and after; one that
// has no such hooks gets the others alone).
const hookOf = (e) => ['-c', `hooks.${e}=[{matcher="",hooks=[{type="command",command="pyl tasks inbox --hook ${e}",timeout=${/Compact/.test(e) ? 10 : 130}}]}]`];
const MESSAGES = ['PostToolUse', 'PreToolUse'], COMPACTS = ['PreCompact', 'PostCompact'];
let hooked = null;
function hookArgs(c) {
  if (hooked && hooked.of === c.version) return hooked.args;
  const args = trusted(c, MESSAGES.concat(COMPACTS)).then((l) => (l.length ? l : trusted(c, MESSAGES)));
  hooked = { of: c.version, args };
  return args;
}
function trusted(c, events) {
  const HOOKS = events.flatMap(hookOf);
  return new Promise((resolve) => {
    let buf = '', p;
    const end = (list) => { clearTimeout(timer); try { p.kill(); } catch (e) { /* gone */ } resolve(list); };
    const timer = setTimeout(() => end([]), 10000);
    try { p = spawn(c.path, ['app-server', ...HOOKS], { cwd: OWN.where(), env: c.env, stdio: ['pipe', 'pipe', 'ignore'] }); } catch (e) { end([]); return; }
    p.on('error', () => end([])); p.on('close', () => end([])); p.stdin.on('error', () => {});
    p.stdout.on('data', (d) => {
      buf += d;
      for (const l of buf.split('\n').slice(0, -1)) {
        let m; try { m = JSON.parse(l); } catch (e) { continue; }
        if (m.id !== 2) continue;
        const ours = ((((m.result || {}).data || [])[0] || {}).hooks || []).filter((h) => h.source === 'sessionFlags' && /^pyl tasks inbox --hook \w+$/.test(h.command || '') && h.key && h.currentHash);
        end(ours.length === events.length ? [...HOOKS, '-c', `hooks.state={${ours.map((h) => `${JSON.stringify(h.key)}={trusted_hash=${JSON.stringify(h.currentHash)}}`).join(',')}}`] : []);
        return;
      }
      buf = buf.slice(buf.lastIndexOf('\n') + 1);
    });
    for (const m of [{ id: 1, method: 'initialize', params: { clientInfo: { name: 'pylon', version: '1' }, capabilities: { experimentalApi: true } } }, { method: 'initialized' }, { id: 2, method: 'hooks/list', params: { cwds: [OWN.where()] } }]) p.stdin.write(JSON.stringify(m) + '\n');
  });
}

class CodexRunner extends Base {
  constructor({ cwd, pyl }) {
    super();
    Object.assign(this, { cwd, pyl });
    this.threadId = null;
  }

  reset() { if (!this.proc) this.threadId = null; }

  async launch(prompt, o) {
    const c = await findCodex();
    if (!c.ok) { this.fail('Codex isn’t installed. Install it with `npm install -g @openai/codex`, then press Check again in Settings › AI.'); return; }
    fs.mkdirSync(this.cwd, { recursive: true });
    const q = (s) => JSON.stringify(s);
    // A Pylon task: no MCP; pyl reaches Pylon on 127.0.0.1, so the sandbox lets it connect.
    const conf = [`developer_instructions=${q(this.pyl.system)}`, 'sandbox_workspace_write.network_access=true', ...(this.pyl.writable ? [`sandbox_workspace_write.writable_roots=${JSON.stringify(this.pyl.writable)}`] : []), `shell_environment_policy.set=${'{'}${Object.entries(this.pyl.env).filter(([k]) => k !== 'PATH_PREFIX').map(([k, v]) => `${k}=${q(v)}`).join(', ')}${'}'}`];
    // A Pylon task on a Mac runs in Pylon's own sandbox (src/seatbelt.js), the same boundary as the
    // other agents', so Codex's own is off: its workspace-write mode allows no writes outside its
    // roots (package caches, Downloads), and can't keep it from Pylon's data.
    const own = seatbelt.available();
    const box = own && seatbelt.forCodex(); // (on a server: its commands in one more, without its sign-in)
    const args = ['exec', '--json', '--skip-git-repo-check', ...(box || ['--sandbox', own ? 'danger-full-access' : 'workspace-write']), '-C', this.cwd];
    for (const x of conf) args.push('-c', x);
    args.push(...await hookArgs(c));
    args.push('-c', `model_auto_compact_token_limit=${LEAN.other.at}`); // (shortened there: src/lean.js)
    const model = o.model || await liveModel(c);
    if (model) args.push('-m', model);
    if (o.effort) args.push('-c', `model_reasoning_effort="${o.effort}"`);
    if (this.threadId) args.push('resume', this.threadId);
    args.push('-');

    const started = Date.now();
    const env = Object.assign({}, c.env, this.pyl.env, { PATH: this.pyl.env.PATH_PREFIX + ':' + c.env.PATH });
    const [cmd, argv] = own ? seatbelt.wrap(c.path, args, this.pyl, 'codex') : [c.path, args];
    if (this.halted()) return;
    this.from = this.threadId || 'new'; this.model = model;
    const proc = startAgent('codex', c.path, cmd, argv, { cwd: this.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] }, this.start.bind(this));
    this.began(proc);
    this.wire(proc, started);
    proc.stdin.end(prompt);
  }

  wire(proc, started) {
    let err = '', answered = false, failed = false;
    this.open = new Map();
    this.lines(proc, (ev) => {
      const r = this.onEvent(ev, started);
      if (r === 'answer') answered = true;
      if (r === 'failed') failed = true;
    });
    proc.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    proc.on('error', (e) => { err += e.message; });
    proc.on('close', (code) => {
      this.proc = null;
      if (this.stopped) this.emit('item', { kind: 'note', tone: 'meta', text: 'Stopped.' });
      else if (!answered && !failed) {
        const tail = err.trim().split('\n').filter((l) => !/^\s*$/.test(l)).slice(-6).join('\n');
        this.emit('item', { kind: 'note', tone: 'error', text: explainCodex(tail) || `Codex stopped without an answer (exit ${code}).`, why: tail }); // (why: its own words, for ai-out.js)
      }
      this.emit('item', { kind: 'end', ms: Date.now() - started });
    });
  }

  onEvent(ev, started) {
    const item = ev.item || {};
    // It goes on (see claude.js), with what came between its steps: a new step or words, with no step still open.
    // (Its exec holds commands of its own: it reads what came with those only when that's over. Words are its own all the same: it
    // speaks while a command runs on in the background, for minutes maybe. open: since when those do, as what came just before
    // one of them may be held with it.)
    if (/^item\.(started|completed)$/.test(ev.type) && item.type !== 'error') {
      if (!this.open.has(item.id) && (!this.open.size || /^(agent_message|reasoning)$/.test(item.type))) this.emit('item', { kind: 'goes', open: [...this.open.values()] });
      if (ev.type === 'item.started') this.open.set(item.id, Date.now()); else this.open.delete(item.id);
    }
    if (ev.type === 'thread.started' && ev.thread_id) { this.threadId = ev.thread_id; this.emit('item', { kind: 'session', id: ev.thread_id, from: this.from }); }
    else if (item.type === 'todo_list' && Array.isArray(item.items)) {
      // Codex's plan: the whole list each time; the first not done is the one it's on.
      const now = item.items.findIndex((x) => !x.completed);
      this.emit('item', { kind: 'plan', op: 'set', items: item.items.map((x, i) => ({ id: String(i + 1), text: String(x.text || ''), state: x.completed ? 'completed' : i === now && ev.type !== 'item.completed' ? 'in_progress' : 'pending' })) });
    } else if (ev.type === 'item.started' && item.type === 'mcp_tool_call') {
      this.emit('item', { kind: 'tool', id: item.id, name: String(item.tool || ''), input: item.arguments || {} });
    } else if (ev.type === 'item.started' && item.type === 'command_execution') {
      this.emit('item', { kind: 'tool', id: item.id, name: 'shell', input: { command: item.command }, command: String(item.command || '') });
    } else if (ev.type === 'item.completed' && (item.type === 'mcp_tool_call' || item.type === 'command_execution')) {
      const isError = item.status === 'failed' || !!item.error;
      const text = item.type === 'command_execution' ? String(item.aggregated_output || '') : (item.error && item.error.message) || textOf(item.result);
      this.emit('item', { kind: 'result', id: item.id, isError, text: String(text).slice(0, 600), end: String(text).slice(-1000), ...(typeof item.exit_code === 'number' ? { code: item.exit_code } : {}), image: imageOf(item.result) });
    } else if (ev.type === 'item.completed' && item.type === 'agent_message' && String(item.text || '').trim()) {
      this.emit('item', { kind: 'text', text: item.text });
      return 'answer';
    } else if (ev.type === 'item.completed' && item.type === 'error') {
      this.emit('item', { kind: 'note', tone: 'error', text: explainCodex(item.message), why: item.message });
    } else if (ev.type === 'turn.completed') {
      // (The thread's, all since it began; what it read again is part of what went in.)
      const u = ev.usage;
      if (u) this.emit('item', { kind: 'tokens', session: this.threadId, from: this.from, model: this.model, total: { '': { new: (u.input_tokens || 0) - (u.cached_input_tokens || 0), again: u.cached_input_tokens || 0, out: u.output_tokens || 0 } } });
      this.emit('item', { kind: 'done', ms: Date.now() - started, usage: ev.usage });
    } else if (ev.type === 'turn.failed' || ev.type === 'error') {
      const msg = (ev.error && ev.error.message) || ev.message || 'Codex failed.';
      this.emit('item', { kind: 'note', tone: 'error', text: explainCodex(msg), why: msg });
      return 'failed';
    }
    return null;
  }
}

// Shortens a conversation where it is, by Codex's own app-server (thread/compact/start; exec can't). OpenAI writes the summary: it
// can't be told what for, but what the person and others wrote stays word for word. The new beginning has the instructions
// given here. Says 'compact' once it's done; killed before, the conversation is as it was.
class CodexShort extends Base {
  constructor({ cwd, pyl, thread }) { super(); Object.assign(this, { cwd, pyl, thread }); }

  // (All of it at once: npm's codex is a program that starts another, which would write on.)
  began(proc) {
    proc.kill = (how) => { try { process.kill(-proc.pid, how || 'SIGTERM'); return true; } catch (e) { return false; } };
    super.began(proc);
  }

  async launch(prompt, o) {
    const c = await findCodex();
    if (!c.ok) { this.fail('Codex isn’t installed.'); return; }
    const own = seatbelt.available(), model = o.model || await liveModel(c), args = ['app-server', '-c', 'sandbox_workspace_write.network_access=true'];
    if (o.effort) args.push('-c', `model_reasoning_effort="${o.effort}"`);
    const [cmd, argv] = own ? seatbelt.wrap(c.path, args, this.pyl, 'codex') : [c.path, args];
    if (this.halted()) return;
    const proc = startAgent('codex', c.path, cmd, argv, { cwd: this.cwd, env: Object.assign({}, c.env, this.pyl.env, { PATH: this.pyl.env.PATH_PREFIX + ':' + c.env.PATH }), stdio: ['pipe', 'pipe', 'pipe'], detached: true }, this.start.bind(this));
    this.began(proc);
    const send = (m) => proc.stdin.write(JSON.stringify(m) + '\n'), threadId = this.thread, late = setTimeout(() => proc.kill('SIGKILL'), 180000);
    const over = (why) => { if (why) this.emit('item', { kind: 'note', tone: 'error', text: explainCodex(why), why }); proc.stdin.end(); setTimeout(() => { if (this.proc === proc) proc.kill('SIGKILL'); }, 2000); };
    let short = false;
    proc.stderr.on('data', () => { /* its log */ });
    this.lines(proc, (m) => {
      const p = m.params || {};
      if (m.error) over(m.error.message);
      else if (m.id === 1) { send({ method: 'initialized' }); send({ id: 2, method: 'thread/resume', params: Object.assign({ threadId, excludeTurns: true, cwd: this.cwd, developerInstructions: this.pyl.system, approvalPolicy: 'never', sandbox: own ? 'danger-full-access' : 'workspace-write' }, model ? { model } : {}) }); }
      else if (m.id === 2) send({ id: 3, method: 'thread/compact/start', params: { threadId } });
      else if (m.method === 'item/completed' && (p.item || {}).type === 'contextCompaction') short = true;
      else if (m.method === 'turn/completed') {
        if (short && (p.turn || {}).status === 'completed' && !this.stopped) this.emit('item', { kind: 'compact', model });
        over(((p.turn || {}).error || {}).message);
      }
    });
    proc.on('error', () => { /* its close says so */ });
    proc.on('close', () => { clearTimeout(late); this.proc = null; this.emit('item', { kind: 'end' }); });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'pylon', version: '1' }, capabilities: { experimentalApi: true } } });
  }
}

function explainCodex(s) {
  s = String(s || '').trim();
  if (/not logged in|login|unauthori[sz]ed|401/i.test(s)) return 'Codex isn’t signed in. Sign in from Settings › AI, then try again.';
  if (/model.*(not supported|does not exist|not available)|unsupported model/i.test(s)) return 'Codex says: ' + s + '\nPick another model in Settings › AI.';
  return explain(s).replace(/^Claude Code says: /, 'Codex says: ');
}

// One answer, no tools (see claude.js think): codex exec, read-only, its last message.
async function codexThink(system, input, o) {
  o = o || {};
  const c = await findCodex();
  if (!c || !c.ok) throw new Error('Codex isn’t set up. Go to Settings › AI.');
  const dir = PLACE.folder('pyl-think-'), out = path.join(dir, 'answer.txt'); // (on a server where no agent reaches: one could answer for it)
  // o.images: pictures attached to the prompt, in order.
  const args = ['exec'];
  for (const im of o.images || []) args.push('-i', im);
  args.push('--skip-git-repo-check', ...(seatbelt.forCodex(true) || ['--sandbox', 'read-only']), '-C', OWN.where(), '-o', out);
  const model = o.model || await liveModel(c);
  if (model) args.push('-m', model);
  args.push('-');
  return new Promise((resolve, reject) => {
    let err = '';
    let proc;
    try { proc = spawn(c.path, args, { cwd: OWN.where(), env: c.env, stdio: ['pipe', 'ignore', 'pipe'] }); } catch (e) { PLACE.gone(dir); reject(e); return; }
    const timer = setTimeout(() => { try { proc.kill(); } catch (e) { /* gone */ } }, o.ms || 300000);
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('error', (e) => { clearTimeout(timer); PLACE.gone(dir); reject(e); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      let text = '';
      try { text = fs.readFileSync(out, 'utf8'); } catch (e) { /* none */ }
      PLACE.gone(dir);
      if (code === 0 && text.trim()) resolve(text.trim());
      else reject(new Error((err.trim().split('\n').pop() || 'Codex didn’t answer.').slice(0, 300)));
    });
    proc.stdin.on('error', () => { /* it ended before it read everything: its close says why */ });
    proc.stdin.end(`${system}\n\n---\n\n${input}`);
  });
}

function codexLook(system, input, images, o) {
  return codexThink(system, `${input}\n\nThe ${images.length} images attached, in order, are 1 to ${images.length}.`, Object.assign({}, o, { images }));
}

module.exports = { CodexRunner, CodexShort, findCodex, codexEnv, codexAuth, codexThink, codexLook, liveModel, forgetModels };
