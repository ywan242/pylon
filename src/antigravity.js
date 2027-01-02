'use strict';
// Antigravity (Google's coding agent, its command-line `agy`) as a task's agent, like Claude Code
// and Codex: `agy -p <prompt> --output-format stream-json`, in Pylon's workspace, with only
// the pyl command allowed. Built to the stream-json events Antigravity documents (init, step_update
// with step_type agent_response / tool, result with conversation_id and status).
//
// What differs from the others, and how it's handled:
// - No flag for extra instructions: they go in GEMINI.md in the workspace, which agy reads by
//   itself (Codex doesn't, so it isn't told twice).
// - Permissions: on a Mac it runs in Pylon's own sandbox with its prompts off for the run (no
//   change to agy's saved settings); elsewhere rules for the usual commands go in its settings.
// - A known agy bug where print mode never says the turn is over: once the answer is complete
//   and nothing more comes, the turn is ended here.
const { Runner: Base } = require('./runner');
const { startAgent } = require('./crowd');
const fs = require('fs');
const os = require('os');
const path = require('path');
const seatbelt = require('./seatbelt');
const LEAN = require('./lean');
const { loginEnv, cleanEnv, sh, explain } = require('./claude');
const OWN = require('./own-start');
const PROJECT = require('./agy-project');

const SETTINGS = process.env.AGY_SETTINGS || path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json');
// The commands a task may run (run-main.js gives the list; these if it doesn't).
let PYL_RULES = ['command(pyl)', 'command(node)', 'command(python3)', 'command(jq)', 'command(ls)', 'command(head)', 'command(wc)'];

let found = null;
async function findAgy(force) {
  if (found && !force) return found;
  const env = cleanEnv(await loginEnv());
  const candidates = [process.env.AGY_PATH];
  const w = await sh('/usr/bin/which', ['agy'], { env });
  if (w.code === 0) candidates.push(w.stdout.trim());
  candidates.push(path.join(os.homedir(), '.local/bin/agy'), '/opt/homebrew/bin/agy', '/usr/local/bin/agy');
  for (const c of candidates) {
    if (!c) continue;
    try { fs.accessSync(c, fs.constants.X_OK); } catch (e) { continue; }
    const v = await sh(c, ['--version'], { env, timeout: 15000 });
    const ver = ((v.stdout + v.stderr).match(/\d+\.\d+\.\d+\S*/) || [''])[0];
    // --no-server: alone in its own process, so inside Pylon's sandbox whatever else of it runs on this Mac.
    const h = await sh(c, ['--help'], { env, timeout: 15000 });
    found = { ok: true, path: c, version: ver || '?', env, alone: /--no-server\b/.test(h.stdout + h.stderr), usage: /^\s+usage\s/m.test(h.stdout + h.stderr) };
    return found;
  }
  found = { ok: false, env };
  return found;
}

// Signed in? `agy login --status` says (exit 0); then its models, which need a signed-in session.
async function agyAuth() {
  const c = await findAgy();
  if (!c.ok) return { signedIn: false };
  const st = await sh(c.path, ['login', '--status'], { env: c.env, cwd: OWN.where(), timeout: 15000 });
  if (st.code !== 0) return { signedIn: false, detail: (st.stdout + st.stderr).trim().split('\n').pop() };
  const r = await sh(c.path, ['models'], { env: c.env, cwd: OWN.where(), timeout: 20000 });
  return { signedIn: true, method: 'Google', models: r.code === 0 ? modelsFrom(r.stdout) : [] };
}
// agy models: one per line, "<slug><tab><name>" ("gemini-4-neon-high	Gemini 4 Neon (High)").
function modelsFrom(text) {
  const out = [];
  for (const l of String(text || '').split('\n')) {
    const m = l.trim().match(/^([a-z][a-z0-9.\-]+[a-z0-9])(?:\t+|\s{2,})(.+)$/) || l.trim().match(/^([a-z][a-z0-9.\-]+[a-z0-9])$/);
    if (m && /\d|gemini|claude|gpt/.test(m[1]) && !out.some((x) => x.id === m[1])) out.push({ id: m[1], name: (m[2] || m[1]).trim() });
  }
  return out;
}

// agy has an effort in a model's name ("Gemini Neon (High)", gemini-4-neon-high): its models without it, each with the
// efforts it comes in. In agy's order; at: the one it lists first, for a model picked without an effort.
const LEVEL = /-(none|minimal|low|medium|high|xhigh|max)$/;
function families(models) {
  const out = [];
  for (const m of models || []) {
    const l = (LEVEL.exec(m.id) || [])[1], bare = l ? m.name.replace(/\s*\([^()]*\)$/, '') : m.name, id = l ? m.id.slice(0, -l.length - 1) : m.id;
    let f = out.find((x) => x.id === id);
    if (!f) out.push(f = { id, name: bare, at: m.id, efforts: {} });
    if (l) f.efforts[l] = m.id;
  }
  const order = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
  for (const f of out) f.efforts = Object.fromEntries(order.filter((l) => f.efforts[l]).map((l) => [l, f.efforts[l]]));
  return out;
}
// The model to run for a model (agy's own default: '') and an effort: { model, effort }, the effort in the model where it comes in it.
function withEffort(models, model, effort) {
  const f = effort && models && models.length && families(models).find((x) => x.id === (model || models[0].id) || x.at === (model || models[0].id) || Object.values(x.efforts).includes(model || models[0].id));
  return f && f.efforts[effort] ? { model: f.efforts[effort], effort: '' } : { model, effort };
}

// In a test copy with no model picked: Hydrogen at low effort, half the price of agy's own default, Neon (as crowd.js's
// modelOf for Claude, liveModel for Codex). '' when agy doesn't offer it, or anywhere else.
let cheap = null;
async function testModel(c) {
  if (process.env.PYLON_TEST_COPY !== '1') return '';
  if (cheap === null) {
    const r = await sh(c.path, ['models'], { env: c.env, cwd: OWN.where(), timeout: 20000 });
    if (r.code !== 0) return '';
    cheap = (modelsFrom(r.stdout).find((m) => /hydrogen-low$/.test(m.id)) || { id: '' }).id;
  }
  return cheap;
}

// agy's settings: the one rule that lets it run pyl, added if it isn't there.
function allowPyl() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch (e) { if (fs.existsSync(SETTINGS)) return false; /* unreadable: leave it alone */ }
  s.permissions = s.permissions || {};
  const allow = Array.isArray(s.permissions.allow) ? s.permissions.allow : [];
  const missing = PYL_RULES.filter((r) => !allow.includes(r));
  if (!missing.length) return true;
  s.permissions.allow = allow.concat(missing);
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2));
  return true;
}

// The user's messages reach it between its steps, as they do the others: a hook of agy's, before each
// time it thinks, in the task's folder (beside any hooks there already; not in a folder that's code).
function hookIn(cwd) {
  try {
    if (fs.existsSync(path.join(cwd, '.git'))) return;
    const dir = path.join(cwd, '.agents'), f = path.join(dir, 'hooks.json');
    const have = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
    const ours = { PreInvocation: [{ type: 'command', command: 'pyl tasks inbox --hook PreInvocation', timeout: 130 }] };
    if (JSON.stringify(have.pylon) === JSON.stringify(ours)) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(f, JSON.stringify(Object.assign({}, have, { pylon: ours }), null, 2) + '\n');
  } catch (e) { /* without: messages wait for the end of its turn */ }
}

class AntigravityRunner extends Base {
  constructor({ cwd, pyl }) {
    super();
    Object.assign(this, { cwd, pyl });
    this.conversationId = null;
  }

  reset() { if (!this.proc) this.conversationId = null; }

  async launch(prompt, o) {
    const c = await findAgy();
    if (!c.ok) { this.fail('Antigravity’s command line (agy) isn’t installed. Install it with: curl -fsSL https://antigravity.google/cli/install.sh | bash — then run agy once in Terminal to sign in, and press Check again in Settings › AI.'); return; }
    fs.mkdirSync(this.cwd, { recursive: true });
    // Pylon's instructions, where agy looks for them.
    fs.writeFileSync(path.join(this.cwd, 'GEMINI.md'), '# Working through Pylon\n\n' + this.pyl.system + '\n');
    hookIn(this.cwd);
    // On a Mac, agy runs in Pylon's own sandbox (src/seatbelt.js), the boundary every agent has:
    // so its own prompts are off for this run only (--settings, never saved), and it may read,
    // write and run anything there. Without it: only the usual commands, added to its settings.
    const own = seatbelt.available();
    if (!own && this.pyl.cmds) PYL_RULES = this.pyl.cmds.map((c) => `command(${c})`);
    if (!own) allowPyl();
    // accept-edits: allowed commands (pyl) run straight away. In agy's default mode for print runs
    // ("auto") they're tried in its terminal sandbox first, where pyl can't run, so each first try
    // failed.
    const args = ['-p', prompt, '--output-format', 'stream-json', '--print-timeout', '60m', '--disable-slash-commands', '--mode', 'accept-edits'];
    if (own && c.alone) args.push('--no-server');
    if (own) args.push('--settings', JSON.stringify({ toolPermission: 'always-proceed', allowNonWorkspaceAccess: true, enableTerminalSandbox: false,
      permissions: { allow: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)'], deny: ['command(ssh)', 'command(scp)', 'command(sftp)', 'command(security)'] } }));
    const model = o.model || await testModel(c);
    if (model) args.push('--model', model);
    if (o.effort) args.push('--effort', o.effort);
    if (this.conversationId) args.push('--conversation', this.conversationId);
    // The task's folder first: agy runs its commands in a workspace folder, not where it started.
    for (const d of [this.cwd].concat(this.pyl.writable || [])) args.push('--add-dir', d);

    if (own) await PROJECT.make(() => sh(c.path, ['models'], { env: c.env, cwd: OWN.where(), timeout: 20000 }));
    const started = Date.now();
    const env = Object.assign({}, c.env, { AGY_CLI_AUTO_COMPACT_OVERRIDE: String(LEAN.other.at) }, this.pyl.env, { // (shortened there: src/lean.js)
      PATH: this.pyl.env.PATH_PREFIX + ':' + c.env.PATH });
    const [cmd, argv] = own ? seatbelt.wrap(c.path, args, this.pyl, 'antigravity') : [c.path, args];
    if (this.halted()) return;
    this.from = this.conversationId || 'new'; this.model = model;
    const proc = startAgent('antigravity', c.path, cmd, argv, { cwd: this.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }, this.start.bind(this));
    this.began(proc);
    this.wire(proc, started, o.quietMs);
  }

  wire(proc, started, quietMs) {
    const S = { quietMs, err: '', answered: false, failed: false, texts: new Map(), tools: new Map(), on: new Set(), finished: false, quiet: null };
    this.S = S;
    // agy can stay running after its answer is complete (its print mode doesn't notice the turn
    // ended): when the answer is in and no tool is running, a few quiet seconds end the turn.
    const settle = () => {
      clearTimeout(S.quiet);
      // Only right after a finished answer (not after a command: the agent may be thinking about
      // its next step), and only after a long quiet.
      if (!S.lastAnswer || S.tools.size || S.finished) return;
      S.quiet = setTimeout(() => { if (this.proc === proc && !S.finished) { S.ended = true; proc.kill('SIGTERM'); setTimeout(() => { if (this.proc === proc) proc.kill('SIGKILL'); }, 3000); } }, S.quietMs || 90000);
    };
    this.lines(proc, (ev) => {
      S.lastAnswer = false;
      this.onEvent(ev, started);
      settle();
    });
    proc.stderr.on('data', (d) => { S.err += d; if (S.err.length > 20000) S.err = S.err.slice(-20000); });
    proc.on('error', (e) => { S.err += e.message; });
    proc.on('close', (code) => {
      clearTimeout(S.quiet);
      this.proc = null;
      if (this.stopped) this.emit('item', { kind: 'note', tone: 'meta', text: 'Stopped.' });
      else if (!S.answered && !S.failed) {
        const tail = S.err.trim().split('\n').filter((l) => l.trim()).slice(-6).join('\n');
        this.emit('item', { kind: 'note', tone: 'error', text: explainAgy(tail) || `Antigravity stopped without an answer (exit ${code}).` });
      }
      if (!this.stopped && !this.cut && !S.finished && S.answered) this.emit('item', { kind: 'done', ms: Date.now() - started });
      this.emit('item', { kind: 'end', ms: Date.now() - started });
    });
  }

  onEvent(ev, started) {
    const S = this.S;
    const conv = (ev.init && ev.init.conversation_id) || ev.conversation_id || (ev.step_update && ev.step_update.conversation_id) || (ev.result && ev.result.conversation_id);
    if (conv && conv !== this.conversationId) { this.conversationId = conv; this.emit('item', { kind: 'session', id: conv, from: this.from }); }
    if (ev.event === 'step_update' && ev.step_update) {
      const u = ev.step_update;
      const key = `${u.conversation_id || ''}:${u.step_index}`;
      // It goes on (see claude.js): a new step or words, with no step still open.
      if ((u.step_type === 'agent_response' ? !S.texts.has(key) : u.step_type === 'tool' && u.state !== 'DONE' && !S.on.has(key)) && !S.on.size) this.emit('item', { kind: 'goes' });
      if (u.step_type === 'tool') { if (u.state === 'DONE') S.on.delete(key); else S.on.add(key); }
      if (u.step_type === 'agent_response') {
        S.texts.set(key, (S.texts.get(key) || '') + String(u.text_delta || ''));
        if (u.state === 'DONE') {
          const text = S.texts.get(key).trim();
          S.texts.delete(key);
          if (text) { this.emit('item', { kind: 'text', text }); S.answered = true; S.lastAnswer = true; }
        }
      } else if (u.step_type === 'tool') {
        // Shown: commands, and files it reads (a screenshot). Its own bookkeeping (update_steps,
        // finish, wait…) isn't something the user did or needs to see.
        const tname = String(u.tool_name || (u.tool_info || {}).name || '');
        if (tname !== 'run_command' && tname !== 'view_file') return;
        const info = u.tool_info || {};
        const p = info.parameters || {};
        const command = String(p.CommandLine || p.command || p.Command || '');
        if (!S.tools.has(key)) {
          S.tools.set(key, true);
          const file = tname === 'view_file' ? String(Object.values(p).find((v) => typeof v === 'string' && v.startsWith('/')) || '') : '';
          this.emit('item', tname === 'view_file'
            ? { kind: 'tool', id: key, name: 'Read', input: { file_path: file } }
            : { kind: 'tool', id: key, name: 'shell', input: p, command });
        }
        if (u.state === 'DONE') {
          S.tools.delete(key);
          // A command's output comes after a header: "Created At: … Command exited with code N.
          // Command output:"; the exit code says whether it worked.
          const raw = String(info.output || '');
          const code = (raw.match(/Command exited with code (-?\d+)/) || [])[1];
          const body = raw.includes('Command output:') ? raw.slice(raw.indexOf('Command output:') + 15).replace(/^\s*\n/, '').replace(/\r/g, '') : raw;
          const err = info.error ? `${info.error.message || info.error.type || 'failed'}` : '';
          this.emit('item', { kind: 'result', id: key, isError: !!err || (code !== undefined && code !== '0'), text: String(err || body).slice(0, 600), end: String(err || body).slice(-1000), ...(code !== undefined ? { code: Number(code) } : {}) });
        }
      }
    } else if (ev.event === 'result' && ev.result) {
      const r = ev.result, u = r.usage;
      S.finished = true;
      // (The conversation's, all since it began; what it read again isn't part of what went in.)
      if (u) this.emit('item', { kind: 'tokens', session: this.conversationId, from: this.from, model: this.model, total: { '': { new: u.input_tokens || 0, again: u.cache_read_tokens || 0, out: u.output_tokens || 0 } } });
      if (r.status === 'SUCCESS') {
        if (!S.answered && String(r.response || '').trim()) { this.emit('item', { kind: 'text', text: String(r.response).trim() }); S.answered = true; }
        this.emit('item', { kind: 'done', ms: Date.now() - started, usage: r.usage });
      } else if (r.status !== 'CANCELED' && r.status !== 'INTERRUPTED') {
        S.failed = true;
        this.emit('item', { kind: 'note', tone: 'error', text: explainAgy(r.error || `Antigravity ended with ${r.status}.`) });
      }
    }
  }
}

function explainAgy(s) {
  s = String(s || '').trim();
  if (/authentication required|not (signed|logged) in|unauthori[sz]ed|401/i.test(s)) return 'Antigravity isn’t signed in. Run agy in Terminal to sign in, then try again.';
  if (/unknown model|model .*not (found|available|supported)/i.test(s)) return 'Antigravity says: ' + s + '\nPick another model in Settings › AI.';
  return explain(s);
}

module.exports = { AntigravityRunner, findAgy, agyAuth, modelsFrom, families, withEffort, LEVEL, allowPyl, SETTINGS };
