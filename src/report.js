'use strict';
// What Pylon printed as errors and did lately, kept in a file (it's there after a restart or a crash, too), and
// the report on it that a connected Mac asks for (devices.js, pyl pylon report): what's needed to find out from
// afar why things go wrong here. Of commands that failed
// only their shape and the lines that say what went wrong (shape, wrong): not what people wrote, nor any key.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { KEYLIKE } = require('./tools');

const { logUrls } = require('./log-urls');
const MOST = 1e6; // the file, before it starts anew (the one before is kept as .1)
const time = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

class Log {
  constructor() { this.file = ''; this.held = []; this.size = 0; }
  // Said before Pylon knew where its data is: written now.
  open(file) {
    this.file = file;
    for (const f of [file, file + '.1']) {
      try {
        const old = fs.readFileSync(f, 'utf8'), safe = logUrls(old);
        if (old !== safe) fs.writeFileSync(f, safe);
      } catch (e) { /* missing or read-only: tail also filters on read */ }
    }
    try { this.size = fs.statSync(file).size; } catch (e) { this.size = 0; }
    const l = this.held; this.held = [];
    for (const x of l) this.put(x);
  }
  add(kind, text) { this.put(`${time()} ${kind} ${clean(boundedLine(String(text))).replace(/\n/g, '\n    ').slice(0, 3000)}\n`); }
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
    for (const f of [this.file + '.1', this.file]) try { s += logUrls(fs.readFileSync(f, 'utf8')); } catch (e) { /* none */ }
    return s.length > bytes ? s.slice(-bytes).replace(/^[^\n]*\n/, '') : s;
  }
}

// Without keys, passwords, what an address carries, and the home folder's name. Rather too much gone than too little.
const NAMED = String.raw`(?:pass(?:word|wd|phrase|code)?|pwd|secret|token|api[-_ ]?key|access[-_ ]?key|private[-_ ]?key|credential|authorization|cookie)[\w.-]{0,40}`;
const HOST_ONLY = /\b(https?:\/\/)([^\s/?#"'<>]{1,200})[^\s"'<>]*/g;
const RULES = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, '(a private key)'],
  [/\b(authorization|(?:set-)?cookie)(\\?["']?\s*[:=]).*/gi, '$1$2 (hidden)'], // all of its line
  [new RegExp(`(${NAMED}["']?\\s*:\\s*[{[])[^}\\]]{0,2000}`, 'gi'), '$1 (hidden) '], // JSON, its value on a later line
  [new RegExp(`(${NAMED})(\\\\?["']?\\s*[:=]).*`, 'gi'),
    (all, name, sep) => name.endsWith('.js') && sep === ':' &&
      /^\d{1,6}:\d{1,5}\)?$/.test(all.slice(name.length + 1)) ? all : name + sep + ' (hidden)'],
  [new RegExp(`(--?[\\w-]{0,40}${NAMED})\\s+\\S.*`, 'gi'), '$1 (hidden)'],
  [/\b([\w-]*_key|[A-Z_]*(?:AUTH|PIN)|session_?id)(\\?["']?\s*[:=]).*/g, '$1$2 (hidden)'],
  [/\b([A-Za-z]\w*_KEY|[Ss]ession_?[Ii]d|SESSION_?ID)(\\?["']?\s*[:=]).*/g, '$1$2 (hidden)'],
  [/(["']key\\?["']\s*:).*/gi, '$1 (hidden)'],
  [new RegExp(`(${NAMED}["']?[ ]*[\\t|]).*`, 'gi'), '$1 (hidden)'], // a table
  [/\b(login\s+\S+\s+password)\s+\S+/gi, '$1 (hidden)'], // .netrc
  [/(\s--(?:proxy-)?user)[\s=]+\S+/g, '$1 (hidden)'],
  [/\b(bearer|basic)\s+\S{8,}/gi, '$1 (hidden)'],
  [/\b(mysql\w*|sshpass|curl|wget|psql|redis-cli)\b[^\n]{0,400}?\s-[a-zA-Z]*[puUa][^\n]*/g, '$1 (its arguments hidden)'],
  [/\b([a-z][a-z0-9+.-]{1,20}:\/\/)[^\s/@"']{1,200}@/gi, '$1'],
  [HOST_ONLY, '$1$2/…'],
  [/\bxapp-\S+|\b\d{6,}:[A-Za-z0-9_-]{25,}/g, '(a key)'],
  [/\b(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{32,}={0,2}/g, (m) => (m.includes('/') && !/[A-Za-z0-9+_-]{32,}/.test(m) ? m : '(a long code)')],
];
function clean(s, keepPath = false) {
  let t = String(s === undefined || s === null ? '' : s).replace(KEYLIKE, '(a key)');
  for (const [re, by] of RULES) if (!keepPath || re !== HOST_ONLY) t = t.replace(re, by);
  return t.split(os.homedir()).join('~');
}

// A command as its shape: the program, what it was told to do, the names of its flags, a file's kind. Not what was
// put in them: that may be someone's words, or a password.
const SUBS = /^(pyl|git|npm|npx|pnpm|yarn|brew|pip3?|uv|uvx|gh|claude|codex|docker|cargo|go|node|python3?|xcode-select|xcrun|swift|defaults|launchctl|softwareupdate)$/;
function shape(cmd) {
  const line = String(cmd || '').slice(0, 4000).replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*$/, '<<…').replace(/\\?"(?:[^"\\]|\\.)*"|'[^']*'|“[^”]*”/g, ' … ').split('\n').map((x) => x.trim()).filter((x) => x && !x.startsWith('#')).slice(0, 4).join(' ; ');
  const out = []; let prog = '', words = 0;
  const say = (x) => { if (x !== '…' || out[out.length - 1] !== '…') out.push(x); };
  for (const w of line.split(/\s+|(?<=[;|&()])|(?=[;|&()])/).filter(Boolean)) {
    if (/^[;|&()]+$/.test(w)) { say(w); prog = ''; words = 0; continue; }
    if (!prog) {
      if (/^\w+=/.test(w)) { say(`${w.split('=')[0]}=…`); continue; }
      prog = path.basename(w).replace(/[^\w.+-]/g, '').slice(0, 40) || '…'; say(prog); continue;
    }
    if (/^--?[A-Za-z][\w-]*/.test(w)) { say(/^--[a-z][a-z-]*/.test(w) ? /^--[a-z][a-z-]*/.exec(w)[0] : w.slice(0, 2)); words = 9; continue; }
    const kind = /\.(py|js|mjs|ts|sh|json|csv|md|txt|html|pdf|xlsx|docx|png|jpg|swift|rb|toml|ya?ml)$/i.exec(w);
    if (kind) { say(`….${kind[1].toLowerCase()}`); words = 9; continue; }
    if (words < 3 && SUBS.test(prog) && /^[a-z][a-z0-9-]{0,24}$/.test(w)) { words++; say(w); continue; }
    words = 9; say('…');
  }
  return out.join(' ').slice(0, 300);
}
// Of what a command printed, the lines that say what went wrong; what's quoted there with spaces in it is left out.
const WRONG = /error|fail|not found|no such|denied|not permitted|not allowed|cannot|can['’]t|couldn['’]t|unable|refused|timed? ?out|exit code|traceback|exception|invalid|unknown|unsupported|not installed|xcode|killed|command line|sandbox|no developer tools|signal|quota|limit|expired|offline|unreachable/i;
function wrong(said) {
  const l = String(said || '').slice(-20000).split('\n').map((x) => x.trim()).filter(Boolean), bad = l.filter((x) => WRONG.test(x));
  const show = (x) => clean(x.slice(0, 1000)).replace(/“[^”]*\s[^”]*”|"[^"]*\s[^"]*"|'[^']*\s[^']*'/g, '“…”').slice(0, 240);
  return bad.length ? [...new Set(bad.slice(-8).map(show))] : [l.length ? `(${l.length} lines, none that says what went wrong)` : '(it said nothing)'];
}

// What went wrong in the tasks: each command that failed, alike ones together, the most often first.
// tasks: [{ id, agent, status, error, steps }] → lines
function failures(tasks, since) {
  const by = new Map(), out = [];
  for (const t of tasks) {
    if (t.error && (t.updated || t.created || 0) >= since) out.push(`  ${t.id} (${t.agent}) ${t.status}: ${wrong(t.error).join(' / ')}`);
    for (const s of t.steps || []) {
      if (s.state !== 'error' || !(s.at >= since)) continue;
      const cmd = s.kind === 'cmd' ? shape(s.cmd) : `(${s.kind})`, said = wrong(s.out).join('\n');
      const key = `${cmd.split(' ')[0]}|${said.replace(/\d+/g, '#').slice(0, 200)}`, x = by.get(key) || { n: 0, tasks: new Set() };
      Object.assign(x, { n: x.n + 1, at: s.at, cmd, said }); x.tasks.add(t.id);
      by.set(key, x);
    }
  }
  const l = [...by.values()].sort((a, b) => b.n - a.n || b.at - a.at);
  for (const x of l.slice(0, 60)) out.push(`  ${x.n}×, last ${new Date(x.at).toISOString().slice(0, 16).replace('T', ' ')}, in ${[...x.tasks].slice(0, 5).join(', ')}\n    $ ${x.cmd}\n      ${x.said.replace(/\n/g, '\n      ')}`);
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

// Local diagnostics keep useful routes. Reports shared with another Mac keep only the host.
// A partial key may be too short for the filter to recognize. Discard the
// last word at the limit, including when the caller already clipped the line.
function boundedLine(text) {
  if (text.length < 4000) return logUrls(text);
  let end = 4000;
  while (end && !/\s/.test(text[end - 1])) end--;
  return logUrls(text.slice(0, end)) + '…';
}
const logLine = (text) => clean(boundedLine(text), true);

module.exports = { Log, clean, logLine, shape, wrong, failures, report };
