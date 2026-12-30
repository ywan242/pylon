'use strict';
// Finds the user's own Claude Code and runs it in print mode, with this browser as its only MCP server.
const { Runner: Base } = require('./runner');
const { startAgent, modelOf } = require('./crowd');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const seatbelt = require('./seatbelt');

const SYSTEM = [
  'You are Claude Code, running inside the user\'s web browser. You act on it only through the `browser` MCP tools:',
  'tabs (tabs_list, tab_new, tab_select, tab_close), navigate, read_page, find, get_text, screenshot, click, type, key, scroll,',
  'hover, set_value, wait, javascript, console, network and http_request.',
  'The user sees the same tabs you act on. Each message begins with a line saying which tab they are looking at; work there',
  'unless they ask otherwise, and open a new tab for a different site rather than leaving theirs.',
  'Read with read_page or find, and take a screenshot when the layout matters. Refs like ref_12 come from read_page or find.',
  'The browser is signed in as the user. Never type passwords, payment details or one-time codes yourself.',
  'The user\'s vault holds their sign-ins, cards, addresses and personal details: when a form needs them, use vault_list and',
  'vault_fill, which put the values into the page without showing them to you (the user may be asked first). When the user has',
  'just typed details worth keeping, vault_offer_save asks them whether to save. If nothing in the vault fits, ask the user.',
  'The browser keeps a memory for the user, for everything and per site; it is given to you with each request. When you learn',
  'something durable that would help next time (where things are on a site, the user\'s preferences), save it with memory_add.',
  'Do not send, buy, post, publish or delete anything unless the user asked for exactly that.',
  'Keep replies short: say what you found or did in a few sentences, with numbers and names where they matter.',
].join(' ');

function sh(cmd, args, opts) {
  return new Promise((resolve) => {
    execFile(cmd, args, Object.assign({ timeout: 20000, maxBuffer: 4e6 }, opts || {}), (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err });
    });
  });
}

let found = null;

// The environment a fresh Terminal login would give the user, so Claude Code behaves here as it
// does there, whether the browser was opened from the Dock or from inside some other tool.
// Asked for by several at once (Pylon starting), one shell answers them all.
let asking = null;
function loginEnv() {
  if (!asking) asking = readLogin().finally(() => { asking = null; });
  return asking.then((env) => env && Object.assign({}, env));
}
async function readLogin() {
  const shell = process.env.SHELL || '/bin/zsh';
  const base = ['HOME=' + os.homedir(), 'USER=' + os.userInfo().username, 'LOGNAME=' + os.userInfo().username,
    'SHELL=' + shell, 'TMPDIR=' + os.tmpdir(), 'LANG=' + (process.env.LANG || 'en_US.UTF-8'), 'TERM=xterm-256color'];
  for (const flags of ['-ilc', '-lc']) {
    const r = await sh('/usr/bin/env', ['-i', ...base, shell, flags, "printf '\\n__BROWSER_ENV__\\n'; env -0"], { timeout: lastLogin ? 8000 : 25000 }); // (nothing to stand in yet: a busy Mac gets the time it needs, or agents start without the user's tools)
    const at = r.stdout.lastIndexOf('\n__BROWSER_ENV__\n');
    if (r.code !== 0 || at < 0) {
      // Only the interactive shell reads .zshrc, where nvm and the like put themselves on the PATH:
      // when it fails or is slow (Pylon starting, a busy Mac), the last one that worked stands in.
      if (flags === '-ilc') {
        console.error(`Login shell (${shell} -ilc) failed: ${r.error && r.error.killed ? 'timed out' : 'exit ' + r.code} ${String(r.stderr).trim().split('\n').pop() || ''}`);
        if (lastLogin) return Object.assign({}, lastLogin);
      }
      continue;
    }
    const env = {};
    for (const pair of r.stdout.slice(at + 17).split('\0')) {
      const i = pair.indexOf('=');
      if (i > 0) env[pair.slice(0, i)] = pair.slice(i + 1);
    }
    if (env.PATH) { if (flags === '-ilc') lastLogin = env; return env; }
  }
  return null;
}
let lastLogin = null;

// Version managers' bins, for when the shell that sets them up wasn't read: nvm's default Node
// (its alias, else the newest installed), Volta, asdf, mise, fnm.
function managerBins() {
  const home = os.homedir();
  const out = [];
  try {
    const root = path.join(process.env.NVM_DIR || path.join(home, '.nvm'), 'versions/node');
    const vs = fs.readdirSync(root).filter((v) => /^v\d/.test(v));
    const num = (v) => v.slice(1).split('.').map(Number);
    vs.sort((a, b) => { const x = num(a), y = num(b); return (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]); });
    // default → lts/* → lts/iron → v20: aliases name aliases, a few hops at most.
    let want = 'default';
    for (let i = 0; i < 5 && !/^v?\d/.test(want); i++) {
      try { want = fs.readFileSync(path.join(root, '../../alias', want), 'utf8').trim(); } catch (e) { want = ''; break; }
    }
    want = want.replace(/^v?/, 'v');
    const v = (/^v\d/.test(want) && vs.find((x) => x === want || x.startsWith(want + '.'))) || vs[0];
    if (v) out.push(path.join(root, v, 'bin'));
  } catch (e) { /* no nvm */ }
  for (const d of ['.volta/bin', '.asdf/shims', '.local/share/mise/shims', '.fnm/aliases/default/bin', 'Library/Application Support/fnm/aliases/default/bin']) {
    const p = path.join(home, d);
    if (fs.existsSync(p)) out.push(p);
  }
  return out;
}

function cleanEnv(login) {
  const env = Object.assign({}, login || process.env);
  // Never pass on another Claude Code session's settings.
  for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_') || k.startsWith('CLAUDE_AGENT_SDK') || k === 'ELECTRON_RUN_AS_NODE') delete env[k];
  if (!login) delete env.ANTHROPIC_BASE_URL;
  const parts = [env.PATH, path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', ...managerBins()]
    .filter(Boolean).join(':').split(':');
  env.PATH = require('./git').withGit(Array.from(new Set(parts.filter(Boolean))).join(':')); // Pylon's own git, where the Mac has none
  return env;
}

async function findClaude(force) {
  if (found && !force) return found;
  const env = cleanEnv(await loginEnv());
  const candidates = [process.env.CLAUDE_PATH];
  const w = await sh('/usr/bin/which', ['claude'], { env });
  if (w.code === 0) candidates.push(w.stdout.trim());
  candidates.push(path.join(os.homedir(), '.local/bin/claude'), path.join(os.homedir(), '.claude/local/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude');
  for (const c of candidates) {
    if (!c) continue;
    try { fs.accessSync(c, fs.constants.X_OK); } catch (e) { continue; }
    const v = await sh(c, ['--version'], { env, timeout: 15000 });
    if (v.code === 0) { found = { ok: true, path: c, version: v.stdout.trim().split(/\s+/)[0], env }; return found; }
  }
  found = { ok: false, env };
  return found;
}

async function authStatus() {
  const c = await findClaude();
  if (!c.ok) return { signedIn: false };
  const r = await sh(c.path, ['auth', 'status'], { env: c.env, cwd: os.homedir(), timeout: 15000 });
  try {
    const j = JSON.parse(r.stdout);
    return { signedIn: !!j.loggedIn || (j.authMethod && j.authMethod !== 'none'), method: j.authMethod || '' };
  } catch (e) { return { signedIn: true, unknown: true }; } // older CLIs: let a run say so
}

async function connection(url) {
  const c = await findClaude();
  if (!c.ok) return { added: false };
  const r = await sh(c.path, ['mcp', 'get', 'browser'], { env: c.env, cwd: os.homedir(), timeout: 20000 });
  if (r.code !== 0) return { added: false };
  const out = r.stdout + r.stderr;
  return { added: true, current: out.includes(url), connected: /connected|✓/i.test(out) && !/failed|✗/i.test(out), detail: out.trim() };
}

async function addToClaude(url, token) {
  const c = await findClaude();
  if (!c.ok) return { ok: false, message: 'Claude Code was not found on this Mac.' };
  const opts = { env: c.env, cwd: os.homedir(), timeout: 20000 };
  await sh(c.path, ['mcp', 'remove', 'browser', '--scope', 'user'], opts);
  const r = await sh(c.path, ['mcp', 'add', '--scope', 'user', '--transport', 'http', 'browser', url, '--header', `Authorization: Bearer ${token}`], opts);
  return r.code === 0 ? { ok: true } : { ok: false, message: (r.stderr || r.stdout || 'claude mcp add failed').trim() };
}

function addCommand(url, token) {
  return `claude mcp add --scope user --transport http browser ${url} --header "Authorization: Bearer ${token}"`;
}

// One conversation at a time. Its items for the task (main.js, wireTask) say when messages handed over
// mid-turn were read: 'got' (what it was told arrived), 'goes' (the agent itself begins to think again,
// with all that had come by then). A step isn't that: it may be of a reply begun before.
// Follow-ups resume the same Claude Code session.
// Tools for the agent's own plan: drawn as the task's plan, not as steps.
const PLAN_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'ToolSearch']);

class Runner extends Base {
  // pyl: { system, env } runs it for a Pylon task instead: no MCP, only the pyl command (and Read,
  // for the screenshots pyl saves).
  constructor({ mcpUrl, token, cwd, pyl }) {
    super();
    this.pyl = pyl || null;
    this.mcpUrl = mcpUrl;
    this.token = token;
    this.cwd = cwd;
    this.sessionId = null;
  }


  reset() { if (!this.proc) this.sessionId = null; }

  async launch(prompt, o) {
    const c = await findClaude();
    if (!c.ok) { this.fail('Claude Code isn’t installed. Install it from https://claude.com/claude-code, then press Check again in Settings › AI.'); return; }
    const no = this.pyl ? seatbelt.claudeWhy() : ''; // (on a server: Claude Code itself only says that it failed)
    if (no) { this.fail(no); return; }
    fs.mkdirSync(this.cwd, { recursive: true });
    const config = { mcpServers: { browser: { type: 'http', url: this.mcpUrl, headers: { Authorization: `Bearer ${this.token}` } } } };
    const args = this.pyl
      ? ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--replay-user-messages', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
        '--allowedTools', ...(this.pyl.allow || ['Bash(pyl:*)', 'Bash(pyl *)', 'Read']), ...(this.pyl.deny && this.pyl.deny.length ? ['--disallowedTools', ...this.pyl.deny] : []),
        // default, not dontAsk: that one refuses what Claude Code would ask about without looking at Pylon's hook
        // (PermissionRequest, main.js), so zsh it can't take apart never ran. Anything else it would ask is refused in
        // both, as nobody answers in -p.
        // ~/Pylon (every task's and connection's folder) is part of its workspace: Claude Code
        // otherwise refuses commands that go into a folder outside its working one (cd, ls there).
        ...(this.pyl.writable || []).flatMap((d) => ['--add-dir', d]), '--permission-mode', 'default', ...(this.pyl.settings ? ['--settings', JSON.stringify(this.pyl.settings)] : []), '--append-system-prompt', this.pyl.system]
      : ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        '--mcp-config', JSON.stringify(config), '--strict-mcp-config',
        '--allowedTools', 'mcp__browser', '--permission-mode', 'dontAsk',
        '--append-system-prompt', SYSTEM];
    const model = modelOf(o.model);
    if (model) args.push('--model', model);
    if (o.effort) args.push('--effort', o.effort);
    if (this.sessionId) args.push('--resume', this.sessionId, ...(this.copy ? ['--fork-session'] : [])); // (copy: what it does goes in a copy of the conversation)

    const started = Date.now();
    const env = this.pyl ? Object.assign({}, c.env, this.pyl.env, { PATH: this.pyl.env.PATH_PREFIX + ':' + c.env.PATH }) : c.env;
    if (this.halted()) return;
    this.from = this.sessionId || 'new'; this.first = !this.sessionId;
    const proc = startAgent('claude', c.path, c.path, args, { cwd: this.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] }, this.start.bind(this));
    this.began(proc);
    this.wire(proc, started);
    // For a task it stays open until the turn is over and nothing of its own runs in the background, so
    // it can be asked to step aside, and told more (aside, tell, below).
    if (this.pyl) this.write(prompt);
    else proc.stdin.end(prompt);
  }

  // Again after a restart: what's streamed word by word isn't shown any more (only that it goes on counts).
  skips(text) { return text.startsWith('{"type":"stream_event"') && !text.includes('"message_start"'); }
  toldAgain(line) { try { this.told = JSON.parse(line).message.content; } catch (e) { /* it was something else: aside() */ } }
  wire(proc, started) {
    this.bg = []; this.bgOf = new Map(); this.cmds = new Map(); this.ended = this.said = null; this.spent = 0;
    let err = '', gotResult = false;
    this.fg = new Map();
    proc.stdin.on('error', () => { /* it ended first: its close says why */ });
    this.lines(proc, (ev) => {
      if (ev.type === 'result') gotResult = true;
      this.onEvent(ev);
      if (this.pyl && ev.type === 'result' && !this.bg.length) proc.stdin.end();
      // The last of them ended: it goes on by itself with that. If it doesn't, it's over.
      else if (this.pyl && this.ended && !this.bg.length) { clearTimeout(this.overT); this.overT = setTimeout(() => { if (this.ended && !this.bg.length) proc.stdin.end(); }, 5000); }
      if (!this.catching) this.bgSay();
    });
    proc.once('caught', () => { this.bgSay(); if (this.idle || this.hears) this.emit('idle'); });
    proc.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    proc.on('error', (e) => { err += e.message; });
    proc.on('close', (code) => {
      this.proc = null; this.bgSay();
      // What its last turn said is the end only now: it may have gone on after it by itself, when
      // something in the background finished. Said sooner, the conversation would show Done while it works.
      // (Stopped while it waited for something of its own: that won't come, so it's Stopped, not Done.)
      const last = this.ended || this.said;
      if (last && (!this.stopped || (this.goesOn && this.ended))) this.emit('item', last);
      else if (this.stopped) this.emit('item', { kind: 'note', tone: 'meta', text: 'Stopped.' });
      else if (!gotResult) {
        const tail = err.trim().split('\n').slice(-6).join('\n');
        this.emit('item', { kind: 'note', tone: 'error', text: explain(tail) || `Claude Code stopped without an answer (exit ${code}).` });
      }
      this.emit('item', { kind: 'end', ms: Date.now() - started });
    });
  }

  // The agent's plan (its task list): Claude Code's TaskCreate / TaskUpdate (TodoWrite in older
  // versions). Each change is an item kind 'plan' the task keeps and its page draws.
  planOp(c) {
    const inp = c.input || {};
    if (c.name === 'TodoWrite') {
      this.emit('item', { kind: 'plan', op: 'set', items: (inp.todos || []).map((x, i) => ({ id: String(i + 1), text: String(x.content || ''), state: x.status })) });
    } else if (c.name === 'TaskCreate') {
      (this.planMade = this.planMade || new Map()).set(c.id, String(inp.subject || inp.description || '').slice(0, 200));
    } else if (c.name === 'TaskUpdate' && inp.taskId) {
      this.emit('item', { kind: 'plan', op: 'update', id: String(inp.taskId), state: inp.status, text: inp.subject ? String(inp.subject).slice(0, 200) : undefined });
    }
  }

  // What the agent is doing between steps, as it streams: thinking, writing words, or writing a
  // tool call (a long command, such as a whole artboard's HTML). An item kind 'live' at most every
  // 400 ms: { doing: 'think' | 'text' | 'tool' | '', name, chars, input (a tool's input so far) }.
  onStream(e, parent) {
    if (parent) return; // a subagent's: its step shows it
    const L = this.live || (this.live = { doing: '', chars: 0, input: '', name: '' });
    if (e.type === 'content_block_start') {
      const b = e.content_block || {};
      Object.assign(L, { doing: b.type === 'thinking' || b.type === 'redacted_thinking' ? 'think' : b.type === 'tool_use' ? 'tool' : b.type === 'text' ? 'text' : '', name: b.name || '', chars: 0, input: '', text: String(b.text || ''), since: Date.now() });
      this.liveOut(true);
    } else if (e.type === 'content_block_delta' && e.delta) {
      const d = e.delta;
      if (d.type === 'input_json_delta') { L.input += d.partial_json || ''; L.chars = L.input.length; }
      else if (d.type === 'text_delta') { L.chars += (d.text || '').length; L.text += d.text || ''; this.sayOut(); }
      else if (d.type === 'thinking_delta') L.chars += (d.thinking || '').length;
      this.liveOut(false);
    } else if (e.type === 'message_stop') {
      L.doing = ''; clearTimeout(this.sayT); this.sayT = null; this.liveOut(true);
    }
  }
  // What it's writing, so far: an item kind 'say', { text }, a few times a second.
  sayOut() { if (!this.sayT) this.sayT = setTimeout(() => { this.sayT = null; if (this.live.doing === 'text') this.emit('item', { kind: 'say', text: this.live.text }); }, 80); }
  liveOut(now) {
    const L = this.live;
    const send = () => { this.liveT = null; this.liveAt = Date.now(); this.emit('item', { kind: 'live', doing: L.doing, name: L.name, chars: L.chars, input: L.doing === 'tool' ? L.input : '', since: L.since }); };
    if (now) { clearTimeout(this.liveT); send(); return; }
    if (!this.liveT) this.liveT = setTimeout(send, Math.max(0, 400 - (Date.now() - (this.liveAt || 0))));
  }

  write(text) { this.proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }) + '\n'); }
  // Its turn is over and it only waits for commands or subagents of its own: a message goes straight in, and they go on.
  get hears() { return !!(this.pyl && this.proc && this.ended && this.bg.length && !this.stopped && this.proc.stdin.writable); }
  tell(text) { this.ended = null; this.told = text; this.write(text); }
  // A message came while a command runs: Claude Code moves what its turn waits for to the background
  // (as Ctrl+B does there), so the agent reads the message now. The command goes on, and it hears
  // when it ends. Only one Claude Code says has started (a few seconds in): asked sooner, it does nothing.
  aside() {
    if (!this.pyl || !this.proc || this.stopped || !this.proc.stdin.writable || ![...this.fg.values()].some(Boolean)) return false;
    this.proc.stdin.write(JSON.stringify({ type: 'control_request', request_id: `aside-${Date.now()}`, request: { subtype: 'background_tasks' } }) + '\n');
    return true;
  }

  onEvent(ev) {
    if (ev.session_id) this.sessionId = ev.session_id;
    if (ev.type === 'stream_event' && ev.event) { if (ev.event.type === 'message_start' && !ev.parent_tool_use_id) { this.ended = null; this.emit('item', { kind: 'goes' }); } this.onStream(ev.event, ev.parent_tool_use_id || ''); return; }
    if (ev.type === 'system' && ev.subtype === 'init') {
      const b = (ev.mcp_servers || []).find((s) => s.name === 'browser');
      if (b && b.status !== 'connected') this.emit('item', { kind: 'note', tone: 'error', text: `Claude Code can’t reach Pylon’s tools (${b.status}).` });
      this.emit('item', { kind: 'session', id: ev.session_id, model: ev.model, from: this.from });
    } else if (ev.type === 'system' && ev.subtype === 'compact_boundary') {
      const m = ev.compact_metadata || ev.compactMetadata || {};
      if (!ev.parent_tool_use_id) { const tokens = m.pre_tokens || m.preTokens || this.size || 0; this.size = 0; this.emit('item', { kind: 'compact', tokens }); } // its conversation was shortened, by itself or with /compact (how long it is now, its next answer says)
    } else if (ev.type === 'assistant' && ev.message) {
      if (!ev.parent_tool_use_id) this.ended = null; // it goes on
      if (ev.message.model === '<synthetic>') return; // the CLI's own error stand-in; the result explains it
      const u = !ev.parent_tool_use_id && ev.message.usage; // how long its conversation is now, in tokens
      if (u) this.size = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0);
      if (u && this.first) { this.first = false; this.emit('item', { kind: 'tokens', first: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) }); }
      // parent: the subagent's own tool call (Task) when a subagent said or did this; '' for the agent itself.
      const parent = ev.parent_tool_use_id || '';
      for (const c of ev.message.content || []) {
        if (c.type === 'text' && !parent) { clearTimeout(this.sayT); this.sayT = null; } // it's all here: said again after it, it would be the next one's words
        if (c.type === 'text' && c.text.trim()) this.emit('item', { kind: 'text', text: c.text, parent });
        else if (c.type === 'tool_use' && PLAN_TOOLS.has(c.name)) { if (!parent) this.planOp(c); }
        else if (c.type === 'tool_use') { if (/^(TaskStop|KillShell|KillBash)$/.test(c.name)) this.tookBack = Date.now(); if (!parent && /^(Bash|Task|Agent)$/.test(c.name)) this.fg.set(c.id, false); if (/^(Bash|Task|Agent)$/.test(c.name) && c.input) this.cmds.set(c.id, { cmd: c.name === 'Bash' ? String(c.input.command || '') : '', desc: c.name === 'Bash' ? String(c.input.description || '').slice(0, 140) : '', at: this.at || Date.now() }); this.emit('item', { kind: 'tool', id: c.id, parent, name: String(c.name).replace(/^mcp__browser__/, ''), input: c.input || {}, command: c.name === 'Bash' && c.input ? String(c.input.command || '') : '' }); }
      }
    } else if (ev.type === 'user' && ev.isReplay && this.told && ev.message && ev.message.content === this.told) {
      this.told = ''; this.emit('item', { kind: 'got' });
    } else if (ev.type === 'user' && ev.message && Array.isArray(ev.message.content)) {
      for (const c of ev.message.content) {
        if (c.type !== 'tool_result') continue;
        this.fg.delete(c.tool_use_id);
        // A command left running in the background: where Claude Code writes what it prints.
        const to = ev.tool_use_result;
        if (to && to.backgroundTaskId) this.bgAdd(to.backgroundTaskId, { tool: c.tool_use_id, file: String(to.backgroundOutputPath || '') });
        if (this.planMade && this.planMade.has(c.tool_use_id)) {
          // TaskCreate's answer names the new item's id: "Task #3 created…".
          const m = /#(\S+?)\b/.exec(JSON.stringify(c.content || ''));
          if (m && !c.is_error) this.emit('item', { kind: 'plan', op: 'add', id: m[1], text: this.planMade.get(c.tool_use_id) });
          this.planMade.delete(c.tool_use_id);
          continue;
        }
        const parts = Array.isArray(c.content) ? c.content : [{ type: 'text', text: String(c.content || '') }];
        const textOut = parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
        const img = parts.find((p) => p.type === 'image');
        const image = img && img.source ? `data:${img.source.media_type};base64,${img.source.data}` : null;
        // A subagent's answer is its whole report; other results, the start of what came back.
        this.emit('item', { kind: 'result', id: c.tool_use_id, parent: ev.parent_tool_use_id || '', isError: !!c.is_error, text: textOut.slice(0, 8000), end: textOut.slice(-1000), image });
      }
    } else if (ev.type === 'system' && ev.subtype === 'task_notification' && ev.tool_use_id) {
      this.ended = null; // it's told, and goes on
      // Something running in the background finished: a subagent the agent started (its Task call's
      // id), or a long command. The page marks that subagent done.
      this.emit('item', { kind: 'bg-end', id: ev.tool_use_id, failed: /fail|error|kill|stop/i.test(String(ev.status || '')), summary: String(ev.summary || '') });
    } else if (ev.type === 'system' && ev.subtype === 'background_tasks_changed') {
      this.bg = Array.isArray(ev.tasks) ? ev.tasks : [];
    } else if (ev.type === 'system' && ev.subtype === 'task_started' && ev.task_id) {
      if (ev.tool_use_id) { this.bgAdd(ev.task_id, { tool: ev.tool_use_id }); if (this.fg.has(ev.tool_use_id)) this.fg.set(ev.tool_use_id, true); }
    } else if (ev.type === 'result') {
      this.counted(ev);
      // Stopped by Pylon (Stop, or Pylon quitting for an update): Claude Code calls the cut-short
      // turn error_during_execution. It isn't a failure; the close says Stopped.
      if (this.stopped && ev.is_error) return;
      // Claude Code cleared its old conversation (after a month, say): told, and begun again by the task.
      if (ev.is_error && (ev.startup_failure_reason === 'resume_target_not_found' || /No conversation found/i.test((ev.errors || []).join(' ')))) { this.sessionId = null; this.emit('item', { kind: 'lost' }); return; }
      if (ev.is_error) this.emit('item', { kind: 'note', tone: 'error', text: explain(ev.result || ev.subtype) || String(ev.result || ev.subtype) });
      this.spent += ev.duration_ms || 0;
      if (this.bg.length && !ev.is_error) this.emit('item', { kind: 'told' }); // its answer, though it may go on after
      this.ended = this.said = { kind: 'done', ms: this.spent, cost: ev.total_cost_usd, turns: ev.num_turns, isError: !!ev.is_error };
      if (!this.catching && (this.idle || this.hears)) this.emit('idle');
    }
  }
  // The tokens it says it took (usage.js): the conversation's, all since it began, by model; and this turn's alone.
  counted(ev) {
    const l = Object.entries(ev.modelUsage || {}), u = ev.usage || {};
    if (!l.length) return;
    this.emit('item', { kind: 'tokens', session: ev.session_id, from: this.from, total: Object.fromEntries(l.map(([m, v]) => [m, { new: (v.inputTokens || 0) + (v.cacheCreationInputTokens || 0), again: v.cacheReadInputTokens || 0, out: v.outputTokens || 0 }])),
      turn: { new: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), again: u.cache_read_input_tokens || 0, out: u.output_tokens || 0 } });
  }
  bgAdd(id, x) { this.bgOf.set(id, Object.assign(this.bgOf.get(id) || {}, x)); }
  // What it left running in the background: { over: its turn is over, stops: a message stops them (queueNow),
  // failed: that turn ended in error, list: [{ id, tool: the call that started it, helper, cmd, desc, since,
  // begun: when that call was made, file: what it prints }] }, or null.
  get left() {
    if (!this.proc || !this.bg.length) return null;
    return { over: !!this.ended, failed: !!(this.ended && this.ended.isError), stops: this.idle && !this.hears, list: this.bg.map((x) => {
      const b = this.bgOf.get(x.task_id) || {}, c = this.cmds.get(b.tool) || {};
      return { id: String(x.task_id), tool: b.tool || '', helper: x.task_type !== 'local_bash', cmd: c.cmd || '', desc: c.desc || String(x.description || '').slice(0, 140), since: x.start_time || 0, begun: c.at || x.start_time || 0, file: b.file || '' };
    }) };
  }
  // Told ('left') when that changes.
  bgSay() { const s = JSON.stringify(this.left); if (s !== (this.bgWas || 'null')) { this.bgWas = s; this.emit('left'); } }
  // Its turn is over, and it's there only for commands of its own in the background to end (not for
  // subagents: their work would be lost). A message needn't wait for those.
  get idle() { return !!(this.proc && this.ended && this.bg.length && this.bg.every((x) => x.task_type === 'local_bash')); }
}

function explain(s) {
  s = String(s || '');
  if (/login|log in|authenticat|api key|unauthori[sz]ed|not signed/i.test(s)) {
    return 'Claude Code isn’t signed in. Sign in from Settings › AI, then try again.';
  }
  if (/credit|quota|rate limit|usage limit/i.test(s)) return 'Claude Code says: ' + s.trim();
  return s.trim();
}

// A short name for a task (for the left panel and its tab), from a small model with no tools.
async function nameTask(text) {
  const c = await findClaude();
  if (!c.ok) return '';
  const system = 'You name tasks. The user message holds, in <task> tags, a task someone gave an agent; do not do it or answer it. Your whole reply is a short name for it: 2 to 5 words, sentence case, no label, no quotes, no full stop. Examples of whole replies: Unread Gmail summary / Restart staging server.';
  const args = ['-p', '--model', 'haiku', '--output-format', 'text', '--no-session-persistence', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--system-prompt', system];
  return new Promise((resolve) => {
    let out = '';
    let proc;
    try { proc = spawn(c.path, args, { cwd: os.homedir(), env: c.env, stdio: ['pipe', 'pipe', 'ignore'] }); } catch (e) { resolve(''); return; }
    const timer = setTimeout(() => { try { proc.kill(); } catch (e) { /* gone */ } }, 60000);
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => { out += d; });
    proc.on('error', () => { clearTimeout(timer); resolve(''); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      const name = cleanName(out);
      resolve(code === 0 && name ? name : '');
    });
    proc.stdin.on('error', () => { /* it ended before it read everything: its close says why */ });
    proc.stdin.end(`<task>\n${String(text).slice(0, 4000)}\n</task>`);
  });
}
// The name in a small model's reply: its last line, without a label ("Naming task: …", "Name:"),
// quotes, markdown or a full stop. Nothing when what's left doesn't look like a name.
function cleanName(out) {
  let n = String(out || '').trim().split('\n').map((l) => l.trim()).filter(Boolean).pop() || '';
  n = n.replace(/[*_`#]/g, '').replace(/^[\w ]{0,30}\b(name|naming|title|task)\b[\w ]{0,20}:\s*(?=\S)/i, '');
  n = n.replace(/["“”'‘’]/g, (q, i) => (/\w/.test(n[i - 1] || '') && /\w/.test(n[i + 1] || '') ? q : '')).replace(/\s+/g, ' ').replace(/[.:]+$/, '').trim();
  return n && n.length <= 60 && n.split(' ').length <= 8 ? n : '';
}

// One answer, no tools: a system prompt and the input, for an app's own work (Files sorting and
// answering). The model the user picked for tasks, unless one is given.
async function think(system, input, o) {
  o = o || {};
  const c = await findClaude();
  if (!c.ok) throw new Error('Claude Code isn’t set up. Go to Settings › AI.');
  // o.tools: tools it may use (only 'Read', to look at images in o.cwd); none by default.
  // o.images: pictures sent with the input ({ label, data: base64, type: 'image/png' …}), looked at
  // directly: no tools, one turn.
  const pics = (o.images || []).filter((x) => x && x.data);
  // o.pyl: a full agent with a task's access (its sandbox settings, allowed and denied tools, pyl on
  // its PATH), Claude Code's own prompt with this one added: a crew member that works.
  const P = o.pyl;
  const args = P
    // P.session: a conversation it goes on with (resume) or starts and keeps; else none is kept.
    ? ['-p', '--output-format', 'text', ...(P.session ? [P.resume ? '--resume' : '--session-id', P.session] : ['--no-session-persistence']), '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--allowedTools', ...P.allow, ...(P.deny.length ? ['--disallowedTools', ...P.deny] : []), ...(P.writable || []).flatMap((d) => ['--add-dir', d]),
      '--permission-mode', 'default', '--settings', JSON.stringify(P.settings), '--append-system-prompt', system]
    : ['-p', '--output-format', pics.length ? 'stream-json' : 'text', '--no-session-persistence', '--tools', o.tools || '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--system-prompt', system];
  if (pics.length) args.push('--input-format', 'stream-json', '--verbose');
  // o.allow: narrower permissions than the tools themselves (Read(//some/folder/**)).
  if (o.tools && !P) args.push('--allowedTools', o.allow || o.tools);
  const model = modelOf(o.model);
  if (model) args.push('--model', model);
  if (o.effort) args.push('--effort', o.effort);
  const stdin = pics.length
    ? JSON.stringify({ type: 'user', message: { role: 'user', content: [
      ...pics.flatMap((x) => [...(x.label ? [{ type: 'text', text: String(x.label) }] : []), { type: 'image', source: { type: 'base64', media_type: x.type || 'image/jpeg', data: x.data } }]),
      { type: 'text', text: String(input) }] } }) + '\n'
    : String(input);
  // stream-json: the answer is the result line's text.
  const answer = (out) => {
    if (!pics.length) return out.trim();
    let r = '';
    for (const l of out.split('\n')) { try { const e = JSON.parse(l); if (e.type === 'result') r = e.is_error ? '' : String(e.result || ''); } catch (e) { /* not a line of it */ } }
    return r.trim();
  };
  return new Promise((resolve, reject) => {
    let out = '', err = '';
    let proc;
    const env = P ? Object.assign({}, c.env, P.env, { PATH: P.env.PATH_PREFIX + ':' + c.env.PATH }) : c.env;
    const how = { cwd: (P && P.cwd) || o.cwd || os.homedir(), env, stdio: ['pipe', 'pipe', 'pipe'] };
    try { proc = P ? startAgent('claude', c.path, c.path, args, how) : spawn(c.path, args, how); } catch (e) { reject(e); return; }
    let late = false;
    // o.signal: whoever asked stopped waiting (Stop): so does this.
    const quit = () => { try { proc.kill(); } catch (e) { /* gone */ } };
    if (o.signal) { if (o.signal.aborted) quit(); else o.signal.addEventListener('abort', quit, { once: true }); }
    const timer = setTimeout(() => { late = true; try { proc.kill(); } catch (e) { /* gone */ } }, o.ms || 300000);
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => { out += d; });
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('error', (e) => { clearTimeout(timer); reject(e); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (o.signal) o.signal.removeEventListener('abort', quit);
      if (o.signal && o.signal.aborted) { reject(Object.assign(new Error('Stopped.'), { stopped: true })); return; }
      const a = answer(out);
      if (code === 0 && a) resolve(a);
      else reject(Object.assign(new Error(late ? 'It ran out of time.' : explain(err || (pics.length ? '' : out)) || 'Claude Code didn’t answer.'), { late }));
    });
    proc.stdin.on('error', () => { /* it ended before it read everything: its close says why */ });
    proc.stdin.end(stdin);
  });
}

// Looking at images (paths, all in one folder): the agent reads each with its Read tool.
function look(system, input, images, o) {
  const list = images.map((p, i) => `${i + 1}. ${p}`).join('\n');
  return think(system, `${input}\n\nOpen each image with your Read tool, in this order:\n${list}`, Object.assign({}, o, { tools: 'Read', cwd: path.dirname(images[0]) }));
}

module.exports = { Runner, findClaude, nameTask, cleanName, think, look, authStatus, connection, addToClaude, addCommand, loginEnv, cleanEnv, sh, explain, SYSTEM };
