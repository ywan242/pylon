'use strict';
// What Pylon printed as errors and did lately, kept in a file (it's there after a restart or a crash, too), and
// the report on it that a connected Mac asks for (devices.js, pyl pylon report): what's needed to find out from
// afar why things go wrong here. What people wrote to agents and what those
// answered isn't in it, nor any key; commands that failed are, with what they printed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { KEYLIKE } = require('./tools');

const MOST = 1e6; // the file, before it starts anew (the one before is kept as .1)
const time = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

class Log {
  constructor() { this.file = ''; this.held = []; this.size = 0; }
  // Said before Pylon knew where its data is: written now.
  open(file) {
    this.file = file;
    try { this.size = fs.statSync(file).size; } catch (e) { this.size = 0; }
    const l = this.held; this.held = [];
    for (const x of l) this.put(x);
  }
  add(kind, text) { this.put(`${time()} ${kind} ${clean(text).replace(/\n/g, '\n    ').slice(0, 3000)}\n`); }
  put(s) {
    if (!this.file) { if (this.held.length < 500) this.held.push(s); return; }
    try {
      if (this.size > MOST) { fs.renameSync(this.file, this.file + '.1'); this.size = 0; }
      fs.appendFileSync(this.file, s, { mode: 0o600 });
      this.size += Buffer.byteLength(s);
    } catch (e) { /* a full disk: Pylon goes on */ }
  }
  // The end of it. → text
  tail(bytes) {
    let s = '';
    for (const f of [this.file + '.1', this.file]) try { s += fs.readFileSync(f, 'utf8'); } catch (e) { /* none */ }
    return s.length > bytes ? s.slice(-bytes).replace(/^[^\n]*\n/, '') : s;
  }
}

// Without keys, passwords, what an address carries after its ?, and the home folder's name.
function clean(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(KEYLIKE, '(a key)')
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 (hidden)')
    .replace(/((?:pass(?:word|wd)?|secret|token|api[-_ ]?key|authorization|cookie)["']?\s*[=:]\s*)("[^"\n]*"|'[^'\n]*'|[^\s,;&"']+)/gi, '$1(hidden)')
    .replace(/(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/g, '$1?…')
    .replace(/(https?:\/\/)[^\s/@"']+@/g, '$1')
    .split(os.homedir()).join('~');
}

// What went wrong in the tasks: each command that failed, alike ones together, the most often first.
// tasks: [{ id, name, agent, status, error, steps }] → lines
function failures(tasks, since) {
  const by = new Map(), out = [];
  for (const t of tasks) {
    if (t.error && (t.updated || t.created || 0) >= since) out.push(`  ${t.id} (${t.agent}) ${t.status}: ${clean(t.error).slice(0, 600)}`);
    for (const s of t.steps || []) {
      if (s.state !== 'error' || !(s.at >= since)) continue;
      const cmd = clean(s.kind === 'cmd' ? s.cmd : s.title || s.kind).replace(/\s+/g, ' ').slice(0, 300), said = clean(s.out).trim().slice(-700);
      const key = `${cmd.split(' ')[0]}|${said.replace(/\d+/g, '#').slice(0, 200)}`, x = by.get(key) || { n: 0, tasks: new Set() };
      Object.assign(x, { n: x.n + 1, at: s.at, cmd, said }); x.tasks.add(t.id);
      by.set(key, x);
    }
  }
  const l = [...by.values()].sort((a, b) => b.n - a.n || b.at - a.at);
  for (const x of l.slice(0, 60)) out.push(`  ${x.n}×, last ${new Date(x.at).toISOString().slice(0, 16).replace('T', ' ')}, in ${[...x.tasks].slice(0, 5).join(', ')}\n    $ ${x.cmd}\n      ${(x.said || '(it said nothing)').replace(/\n/g, '\n      ')}`);
  if (l.length > 60) out.push(`  … and ${l.length - 60} other kinds`);
  return out;
}

const run = (cmd, args, env) => new Promise((res) => execFile(cmd, args, { timeout: 8000, env: env || process.env }, (e, out, err) => res(e && !out ? `no (${String(err || e.message).trim().split('\n')[0].slice(0, 160)})` : String(out).trim())));

// o: { log, state() (Pylon's own overview), agents() → { name: { found, version, path, signedIn } }, env() (what agents run with), tasks(), version, started }
async function report(o) {
  const out = [], part = async (name, fn) => {
    let l;
    // One part that fails or hangs doesn't take the rest with it.
    try { l = await Promise.race([fn(), new Promise((r, no) => setTimeout(() => no(new Error('no answer in 15 s')), 15000))]); } catch (e) { l = `(couldn't be read: ${e.message})`; }
    out.push(`== ${name}`, Array.isArray(l) ? l.join('\n') || '  none' : String(l), '');
  };
  const env = await Promise.resolve().then(o.env).catch(() => process.env);
  await part('This Mac', async () => {
    const [sw, chip, disk] = await Promise.all([run('/usr/bin/sw_vers', ['-productVersion']), run('/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string']), run('/bin/df', ['-h', os.homedir()])]);
    return `macOS ${sw} · ${chip} · ${Math.round(os.totalmem() / 2 ** 30)} GB memory · free disk ${(disk.split('\n')[1] || '').split(/\s+/)[3] || '?'}\nPylon ${o.version}, running since ${new Date(o.started).toISOString().slice(0, 16).replace('T', ' ')} (times are UTC; now ${time()})`;
  });
  await part('Its agents’ programs', async () => Object.entries(await o.agents()).map(([k, a]) => `  ${k}: ${a.found ? `${a.version || 'found'} · ${clean(a.path || '')} · ${a.signedIn ? 'signed in' : 'NOT signed in'}` : 'not installed'}`));
  await part('Commands agents use', async () => Promise.all(['pyl', 'git', 'node', 'npm', 'python3', 'pip3', 'uv', 'rg', 'jq', 'brew', 'curl'].map(async (c) => {
    const at = await run('/bin/sh', ['-c', `command -v ${c}`], env);
    return `  ${c}: ${/^no \(/.test(at) || !at ? 'MISSING' : clean(at)}`;
  })).then(async (l) => l.concat(`  Xcode's command line tools (git and python3 in /usr/bin need them): ${await run('/usr/bin/xcode-select', ['-p'])}`, `  PATH: ${clean((env || {}).PATH || '')}`)));
  await part('Pylon', async () => clean(o.state()));
  await part('What failed in tasks, last 7 days', async () => failures(o.tasks(), Date.now() - 7 * 86400000));
  await part('Crash reports', async () => {
    const d = path.join(os.homedir(), 'Library', 'Logs', 'DiagnosticReports');
    return fs.readdirSync(d).filter((f) => /^(Pylon|Electron|claude|codex)/i.test(f)).sort().slice(-20).map((f) => '  ' + f);
  });
  await part('Pylon’s log, the end of it', async () => o.log.tail(150000));
  return out.join('\n');
}

module.exports = { Log, clean, failures, report };
