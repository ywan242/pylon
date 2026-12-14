'use strict';
// Codex as the agent behind the browser's own requests: `codex exec --json`, with this browser as an MCP server over HTTP.
// Built to the event format Codex prints with --json (thread.started, item.started/completed with
// mcp_tool_call and agent_message items, turn.completed, turn.failed, error).
const { spawn } = require('child_process');
const EventEmitter = require('events');
const fs = require('fs');
const seatbelt = require('./seatbelt');
const os = require('os');
const path = require('path');
const { loginEnv, cleanEnv, sh, explain, SYSTEM } = require('./claude');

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

async function codexAuth() {
  const c = await findCodex();
  if (!c.ok) return { signedIn: false };
  const r = await sh(c.path, ['login', 'status'], { env: c.env, cwd: os.homedir(), timeout: 15000 });
  const out = (r.stdout + r.stderr).trim();
  return { signedIn: r.code === 0 && !/not logged in/i.test(out), method: /chatgpt/i.test(out) ? 'ChatGPT' : /api key/i.test(out) ? 'API key' : '', detail: out.split('\n').pop() };
}

// The model to ask for, when the person didn't pick one in Pylon: always the newest Codex offers
// (codex debug models: the first listed), not whatever ~/.codex/config.toml was set to once, which
// goes out of date (and fails when the sign-in can't use it).
let offered = null; // { at, models: [{ id, name }] }
async function codexModels(c) {
  if (offered && Date.now() - offered.at < 6 * 3600 * 1000) return offered.models;
  const r = await sh(c.path, ['debug', 'models'], { env: c.env, timeout: 10000 });
  try {
    const list = JSON.parse(r.stdout).models.filter((m) => m.visibility !== 'hide').sort((a, b) => (a.priority || 99) - (b.priority || 99));
    offered = { at: Date.now(), models: list.map((m) => ({ id: m.slug, name: m.display_name || m.slug })) };
  } catch (e) { return (offered && offered.models) || []; }
  return offered.models;
}
function configModel() {
  try {
    const top = fs.readFileSync(path.join(os.homedir(), '.codex', 'config.toml'), 'utf8').split(/^\s*\[/m)[0];
    const m = /^\s*model\s*=\s*"([^"]*)"/m.exec(top);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}
// The newest model Codex offers ('' when it can't say: then its own default).
async function liveModel(c) {
  const list = await codexModels(c).catch(() => []);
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

class CodexRunner extends EventEmitter {
  constructor({ mcpUrl, token, cwd, pyl }) {
    super();
    Object.assign(this, { mcpUrl, token, cwd, pyl: pyl || null });
    this.proc = null;
    this.threadId = null;
  }

  get busy() { return !!this.proc; }
  reset() { if (!this.proc) this.threadId = null; }

  async run(prompt, opts) {
    if (this.proc) return;
    const o = opts || {};
    const c = await findCodex();
    if (!c.ok) {
      this.emit('item', { kind: 'note', tone: 'error', text: 'Codex isn’t installed. Install it with `npm install -g @openai/codex`, then press Check again in Settings › Agents.' });
      this.emit('item', { kind: 'end' });
      return;
    }
    fs.mkdirSync(this.cwd, { recursive: true });
    const q = (s) => JSON.stringify(s);
    const conf = [
      `mcp_servers.browser.url=${q(this.mcpUrl)}`,
      'mcp_servers.browser.bearer_token_env_var="PYLON_MCP_TOKEN"',
      'mcp_servers.browser.default_tools_approval_mode="approve"',
      `developer_instructions=${q(SYSTEM.replace(/You are Claude Code/, 'You are Codex'))}`,
    ];
    // A Pylon task: no MCP; pyl reaches Pylon on 127.0.0.1, so the sandbox lets it connect.
    const pylConf = this.pyl ? [`developer_instructions=${q(this.pyl.system)}`, 'sandbox_workspace_write.network_access=true', ...(this.pyl.writable ? [`sandbox_workspace_write.writable_roots=${JSON.stringify(this.pyl.writable)}`] : []), `shell_environment_policy.set=${'{'}${Object.entries(this.pyl.env).filter(([k]) => k !== 'PATH_PREFIX').map(([k, v]) => `${k}=${q(v)}`).join(', ')}${'}'}`] : null;
    // A Pylon task on a Mac runs in Pylon's own sandbox (src/seatbelt.js), the same boundary as the
    // other agents', so Codex's own is off: its workspace-write mode allows no writes outside its
    // roots (package caches, Downloads), and can't keep it from Pylon's data.
    const own = this.pyl && seatbelt.available();
    const args = ['exec', '--json', '--skip-git-repo-check', '--sandbox', own ? 'danger-full-access' : this.pyl ? 'workspace-write' : 'read-only', '-C', this.cwd];
    for (const x of pylConf || conf) args.push('-c', x);
    const model = o.model || await liveModel(c);
    if (model) args.push('-m', model);
    if (o.effort) args.push('-c', `model_reasoning_effort="${o.effort}"`);
    if (this.threadId) args.push('resume', this.threadId);
    args.push('-');

    const started = Date.now();
    const env = this.pyl ? Object.assign({}, c.env, this.pyl.env, { PATH: this.pyl.env.PATH_PREFIX + ':' + c.env.PATH }) : Object.assign({}, c.env, { PYLON_MCP_TOKEN: this.token });
    const [cmd, argv] = own ? seatbelt.wrap(c.path, args, this.pyl) : [c.path, args];
    const proc = spawn(cmd, argv, { cwd: this.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = proc;
    this.stopped = false;
    let buf = '', err = '', answered = false, failed = false;
    proc.stdin.end(prompt);
    proc.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line); } catch (e) { continue; }
        const r = this.onEvent(ev, started);
        if (r === 'answer') answered = true;
        if (r === 'failed') failed = true;
      }
    });
    proc.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    proc.on('error', (e) => { err += e.message; });
    proc.on('close', (code) => {
      this.proc = null;
      if (this.stopped) this.emit('item', { kind: 'note', tone: 'meta', text: 'Stopped.' });
      else if (!answered && !failed) {
        const tail = err.trim().split('\n').filter((l) => !/^\s*$/.test(l)).slice(-6).join('\n');
        this.emit('item', { kind: 'note', tone: 'error', text: explainCodex(tail) || `Codex stopped without an answer (exit ${code}).` });
      }
      this.emit('item', { kind: 'end', ms: Date.now() - started });
    });
  }

  onEvent(ev, started) {
    const item = ev.item || {};
    if (ev.type === 'thread.started' && ev.thread_id) { this.threadId = ev.thread_id; this.emit('item', { kind: 'session', id: ev.thread_id }); }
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
      this.emit('item', { kind: 'result', id: item.id, isError, text: String(text).slice(0, 600), image: imageOf(item.result) });
    } else if (ev.type === 'item.completed' && item.type === 'agent_message' && String(item.text || '').trim()) {
      this.emit('item', { kind: 'text', text: item.text });
      return 'answer';
    } else if (ev.type === 'item.completed' && item.type === 'error') {
      this.emit('item', { kind: 'note', tone: 'error', text: explainCodex(item.message) });
    } else if (ev.type === 'turn.completed') {
      this.emit('item', { kind: 'done', ms: Date.now() - started, usage: ev.usage });
    } else if (ev.type === 'turn.failed' || ev.type === 'error') {
      const msg = (ev.error && ev.error.message) || ev.message || 'Codex failed.';
      this.emit('item', { kind: 'note', tone: 'error', text: explainCodex(msg) });
      return 'failed';
    }
    return null;
  }

  stop() {
    if (!this.proc) return;
    this.stopped = true;
    const p = this.proc;
    p.kill('SIGINT');
    setTimeout(() => { if (this.proc === p) p.kill('SIGKILL'); }, 3000);
  }
}

function explainCodex(s) {
  s = String(s || '').trim();
  if (/not logged in|login|unauthori[sz]ed|401/i.test(s)) return 'Codex isn’t signed in. Sign in from Settings › Agents, then try again.';
  if (/model.*(not supported|does not exist|not available)|unsupported model/i.test(s)) return 'Codex says: ' + s + '\nPick another model in Settings › Agents.';
  return explain(s);
}

// One answer, no tools (see claude.js think): codex exec, read-only, its last message.
async function codexThink(system, input, o) {
  o = o || {};
  const c = await findCodex();
  if (!c || !c.ok) throw new Error('Codex isn’t set up. Go to Settings › Agents.');
  const out = path.join(os.tmpdir(), `pyl-think-${process.pid}-${Date.now()}.txt`);
  // o.images: pictures attached to the prompt, in order.
  const args = ['exec'];
  for (const im of o.images || []) args.push('-i', im);
  args.push('--skip-git-repo-check', '--sandbox', 'read-only', '-C', os.tmpdir(), '-o', out);
  const model = o.model || await liveModel(c);
  if (model) args.push('-m', model);
  args.push('-');
  return new Promise((resolve, reject) => {
    let err = '';
    let proc;
    try { proc = spawn(c.path, args, { cwd: os.tmpdir(), env: c.env, stdio: ['pipe', 'ignore', 'pipe'] }); } catch (e) { reject(e); return; }
    const timer = setTimeout(() => { try { proc.kill(); } catch (e) { /* gone */ } }, o.ms || 300000);
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('error', (e) => { clearTimeout(timer); reject(e); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      let text = '';
      try { text = fs.readFileSync(out, 'utf8'); fs.unlinkSync(out); } catch (e) { /* none */ }
      if (code === 0 && text.trim()) resolve(text.trim());
      else reject(new Error((err.trim().split('\n').pop() || 'Codex didn’t answer.').slice(0, 300)));
    });
    proc.stdin.end(`${system}\n\n---\n\n${input}`);
  });
}

function codexLook(system, input, images, o) {
  return codexThink(system, `${input}\n\nThe ${images.length} images attached, in order, are 1 to ${images.length}.`, Object.assign({}, o, { images }));
}

module.exports = { CodexRunner, findCodex, codexAuth, codexThink, codexLook, liveModel, configModel, forgetModels };
