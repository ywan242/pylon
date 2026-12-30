'use strict';
const SSHCONF = require('./ssh-config');
const SSHKEYS = require('./ssh-keys');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const SAID = require('./suggested');
const { runFor, runBegun } = require('../ui/pages/steps.js');
// Handed in (main.js, give):
//   asks-main: needsMoved
//   ground: sendPages pushState shq isTask param
//   layout-main: showTab paneNow
//   main: vault pylon conns devices
//   messages-main: toQueue
//   notify-main: pingSoon
//   run-main: taskRunners runTask
//   signin-main: signInCard
//   tabs-main: along hushed toKeys
let signInCard, vault, pylon, sendPages, conns, pushState, shq, showTab, taskRunners, toQueue, runTask, needsMoved, devices,
  pingSoon, paneNow, isTask, param, along, hushed, toKeys;
function take(o) {
  ({ signInCard = signInCard, vault = vault, pylon = pylon, sendPages = sendPages, conns = conns, pushState = pushState, shq = shq,
    showTab = showTab, taskRunners = taskRunners, toQueue = toQueue, runTask = runTask, needsMoved = needsMoved,
    devices = devices, pingSoon = pingSoon, paneNow = paneNow, isTask = isTask, param = param, along = along, hushed = hushed,
    toKeys = toKeys } = o);
}

function openTerminal(conn, info) {
  if (info.rests) termTab(conn); else openTermTab(conn, true); // (there for its card, and nothing comes forward)
  return signInCard({ conn, who: info.who, task: info.task, taskId: info.taskId, terminal: true, rests: info.rests, still: info.still });
}

/* ---------- SSH terminals ---------- */
// The user signs in to an SSH host once, in a terminal tab; that ssh is the "master" of a
// connection socket Pylon keeps, and agents' commands go over it. No native modules:
// macOS's `script` gives ssh a terminal.
const terms = new Map(); // conn id → { proc, buf }
// The key for a host: the connection's own, else the one the user's SSH config gives its address.
// SSH keys live in the vault (ssh-keys.js); a connection names its key by the vault item (keyId).
function sshKey(c) {
  if (!c.keyId) return null;
  try { const i = vault.get(c.keyId); return { id: i.id, title: i.title, fingerprint: i.fields.fingerprint, from: i.fields.from, passphrase: !!i.fields.passphrase }; } catch (e) { return null; }
}
// An SSH connection's password, kept in the vault as a sign-in (its user, its password).
function sshPassword(c) {
  if (!c.passwordId) return null;
  try { const i = vault.get(c.passwordId); return { id: i.id, title: i.title, user: i.fields.username, password: i.fields.password }; } catch (e) { return null; }
}
// The key for a new (or older) SSH connection, kept in the vault: the file given, else the one the
// user's SSH config gives its address (where hosts are named by alias). Sets spec.keyId; says what it did.
function adoptKey(spec) {
  // A key already in the vault: --key vault:<id>.
  const m = /^vault:(\S+)$/.exec(String(spec.keyPath || ''));
  if (m) {
    let item;
    try { item = vault.get(m[1]); } catch (e) { throw new Error(`No vault item ${m[1]}. See pyl vault list.`); }
    if (item.kind !== 'sshkey') throw new Error(`${m[1]} isn't an SSH key.`);
    spec.keyId = item.id; spec.keyPath = '';
    return `Its key is “${item.title}” (${item.fields.fingerprint}) from the vault.`;
  }
  let file = spec.keyPath, alias = '';
  if (!file) {
    const f = SSHCONF.lookup(spec.host, spec.user);
    if (f && f.key) { file = f.key; alias = f.alias; if (!spec.user && f.user) spec.user = f.user; }
  }
  if (!file) return '';
  const item = SSHKEYS.importKey(vault, file, pylon.sshDir, path.basename(String(file)).replace(/\.(pem|key)$/i, ''));
  spec.keyId = item.id;
  spec.keyPath = '';
  sendPages('vault', vault.forUser());
  return `Its key (${item.fields.fingerprint}) is kept in Pylon's vault, from ${alias ? `the user's SSH config (Host ${alias}): ` : ''}${String(file).replace(os.homedir(), '~')}.`;
}
// Can Pylon sign in to it? Signs in with the key and runs `true`; the state says what it found.
// "Session open" is true only while it is: a Mac that restarted, or a session that dropped, ended it.
async function sshStill(c) {
  if (!c || c.kind !== 'ssh' || c.state !== 'ok' || await pylon.sessionOpen(c)) return;
  const now = conns.get(c.id);
  if (now && now.state === 'ok') { conns.setState(c.id, { state: '', note: 'Signed out' }); pushState(); }
}
async function checkSsh(c) {
  const k = sshKey(c);
  const kf = k ? SSHKEYS.keyFile(vault, c.keyId, pylon.sshDir, c.id + '-check') : '';
  const pw = sshPassword(c);
  let r;
  try { r = await SSHKEYS.check({ host: c.host, user: c.user, port: c.port, keyPath: kf, passphrase: k && k.passphrase, password: pw ? pw.password : '', dir: pylon.sshDir }); } finally { SSHKEYS.dropKeyFile(kf); }
  const bad = ['refused', 'unreachable', 'error'].includes(r.result);
  conns.update(c.id, { checkedAt: Date.now() });
  if (!(await pylon.sessionOpen(c))) conns.setState(c.id, { state: bad ? 'needs' : '', note: r.result === 'ok' ? 'Ready' : r.note });
  pushState();
  return r;
}
function sshArgs(c, keyFile) {
  // A host never seen before is trusted the first time (as answering "yes" would); a known host
  // whose key changed is still refused.
  const a = ['-M', '-S', pylon.sockOf(c), '-o', 'ControlPersist=yes', '-o', 'ServerAliveInterval=30', '-o', 'StrictHostKeyChecking=accept-new', '-p', String(c.port || 22)];
  if (keyFile) a.push('-o', 'IdentitiesOnly=yes', '-i', keyFile);
  for (const o of Array.isArray(c.sshOpts) ? c.sshOpts : []) a.push('-o', String(o)); // extra options, set in connections.json
  a.push('-o', 'ConnectTimeout=10'); // (macOS waits 75 s for a machine that isn't there; ssh goes by the first it's given, so theirs holds)
  return a.concat([pylon.target(c)]);
}
function termStart(c, cols, rows) {
  const have = terms.get(c.id);
  if (have && have.proc) return have;
  // The key, in a private copy for this sign-in only: removed once the session is open, or ssh ends.
  const keyFile = c.keyId ? SSHKEYS.keyFile(vault, c.keyId, pylon.sshDir, c.id) : '';
  const cmd = `stty cols ${Math.max(20, cols | 0) || 100} rows ${Math.max(5, rows | 0) || 30} 2>/dev/null; exec /usr/bin/ssh ${sshArgs(c, keyFile).map(shq).join(' ')}`;
  // script wants its input to be a terminal or a plain pipe; Node's is a socket (and so is a named
  // pipe on macOS), so cat hands it over through a pipe.
  const proc = spawn('/bin/bash', ['-c', `exec /usr/bin/script -q /dev/null /bin/sh -c ${shq(cmd)} < <(exec /bin/cat 2>/dev/null)`],
    { env: Object.assign({}, process.env, { TERM: 'xterm-256color' }), stdio: ['pipe', 'pipe', 'pipe'] });
  const tm = { proc, buf: have ? have.buf : '', write: (d) => { if (!proc.stdin.destroyed) proc.stdin.write(String(d)); } };
  // Pylon's own line in the terminal, kept with its output (a terminal opened later shows it).
  tm.say = (text) => { tm.buf = (tm.buf + text).slice(-200000); sendPages('term', { id: c.id, data: text }); };
  if (keyFile) {
    const started = Date.now();
    tm.keyTimer = setInterval(async () => {
      if (Date.now() - started > 10 * 60 * 1000 || await pylon.sessionOpen(c)) { clearInterval(tm.keyTimer); SSHKEYS.dropKeyFile(keyFile); }
    }, 1500);
  }
  const out = (d) => {
    const s = d.toString('utf8');
    tm.buf = (tm.buf + s).slice(-200000);
    sendPages('term', { id: c.id, data: s });
    // A password prompt, and the connection has a password in the vault: Pylon types it, once
    // (a second prompt means it was wrong: that one is for the user). Codes are always the user's.
    tm.recent = ((tm.recent || '') + s).slice(-300); // this sign-in's own output, not an earlier one's
    const pw = !tm.pwTyped && sshPassword(c);
    if (pw && pw.password && /(^|\n)[^\n]*password[^\n:]*:\s*$/i.test(tm.recent.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, ''))) {
      tm.pwTyped = true;
      tm.pwAt = Date.now();
      tm.write(pw.password + '\r');
      tm.say('\x1b[2m(typed by Pylon from the vault)\x1b[0m');
    }
    if (/(password|passphrase|code|token|verification|otp)[^\n]*[:?]\s*$/i.test(tm.recent.replace(ANSI, ''))) tm.asked = true;
    // Refused, said once: what was typed wasn't right, or it wants a key: where to set one.
    if (!tm.keyHint && /Permission denied \([^)]*(publickey|password|keyboard-interactive)/.test(tm.recent)) {
      tm.keyHint = true;
      const k = sshKey(c);
      if (tm.asked) tm.say(`\r\n\x1b[33mPylon: ${c.host} didn’t accept what was typed. Press Sign in to try again.\x1b[0m\r\n`);
      else if (/publickey/.test(tm.recent)) tm.say(`\r\n\x1b[33mPylon: ${c.host} wants a key it accepts${k ? `, and “${k.title}” (${k.fingerprint}) isn’t it` : ', and this connection has none'}. Choose the key file on this connection’s page (Key), then sign in again.\x1b[0m\r\n`);
    }
  };
  proc.stdout.setEncoding('utf8'); proc.stderr.setEncoding('utf8');
  proc.stdout.on('data', out);
  proc.stderr.on('data', out);
  proc.stdin.on('error', () => {});
  proc.on('exit', (code) => {
    tm.proc = null;
    // Why it gave up, when it never got in (what a session printed isn't about signing in).
    const was = conns.get(c.id);
    tm.why = was && was.state !== 'ok' && code ? SSHKEYS.whyNot(tm.recent, c.host, !!c.keyId) : null;
    clearInterval(tm.keyTimer);
    SSHKEYS.dropKeyFile(keyFile);
    proc.stdin.end(); // and cat goes too
    sendPages('term', { id: c.id, exit: code });
    pylon.sessionOpen(c).then((open) => { conns.setState(c.id, open ? { state: 'ok', note: 'Session open' } : tm.why ? { state: 'needs', note: tm.why.note } : { state: '', note: 'Signed out' }); pushState(); });
  });
  terms.set(c.id, tm);
  return tm;
}
// quiet: for an agent, which shows it beside its task when that's open.
// Signs in to an SSH host without anyone, when nothing needs typing (a key that works, or the
// password from the vault): the session starts in the background. 'open' once it's up; else
// 'needs' (it waits for a code, a passphrase or a password it doesn't have) or 'failed' (ssh
// gave up): then its terminal shows what happened.
const ANSI = /\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g;
async function sshConnect(c) {
  const isOpen = async () => { if (await pylon.sessionOpen(c)) { conns.setState(c.id, { state: 'ok', note: 'Session open' }); pushState(); return true; } return false; };
  if (await isOpen()) return 'open';
  const tm = termStart(c, 120, 32);
  const until = Date.now() + 25000; // (longer than ssh tries for)
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 400));
    if (await isOpen()) return 'open';
    if (!tm.proc) return 'failed';
    const tail = String(tm.recent || '').replace(ANSI, '');
    const asks = /(password|passphrase|code|token|verification|otp|\(yes\/no[^)]*\))[^\n]*[:?]\s*$/i.exec(tail);
    // The password Pylon just typed in answer doesn't count as asking.
    if (asks && !(tm.pwTyped && /password/i.test(asks[0]) && Date.now() - tm.pwAt < 6000)) return 'needs';
  }
  return 'needs';
}
function termTab(conn) {
  const url = `browser://term/?id=${encodeURIComponent(conn.id)}`;
  return tabs.all().find((x) => (x.wc.getURL() || x.wanted) === url) || tabs.open(url, { activate: false });
}
function openTermTab(conn, quiet) {
  const t = termTab(conn);
  if (quiet) showTab(t); else tabs.select(t.id);
}

/* ---------- A task's own terminal ---------- */
// A command the agent suggested, run by the person with the Run button on its card: in a terminal of
// the task's own (the user's login shell, in the task's folder) beside the task. When it finishes,
// the agent gets the exit code and output in a new turn. The shell's prompt hook prints a marker
// with the last exit code (OSC 7770), so Pylon knows when a command is done.
const localTermId = (taskId) => 'local:' + taskId;
const localTermUrl = (taskId) => `browser://term/?id=${encodeURIComponent(localTermId(taskId))}`;
// Its marks carry a word of their own, so nothing a command prints passes for one.
const doneMark = (tm) => new RegExp(`\\x1b\\]7770;${tm.word};(\\d+)\\x07`);
function localTermStart(taskId, cols, rows) {
  const id = localTermId(taskId);
  const have = terms.get(id) || { buf: '', queue: [], taskId };
  if (have.proc) return have;
  const tm = have;
  tm.cols = Math.max(20, cols | 0) || tm.cols || 100;
  tm.rows = Math.max(5, rows | 0) || tm.rows || 30;
  tm.word = crypto.randomBytes(9).toString('hex');
  let sh = process.env.SHELL || (os.userInfo().shell) || '/bin/zsh';
  if (!/\/(zsh|bash)$/.test(sh)) sh = '/bin/zsh';
  const hook = /zsh$/.test(sh)
    ? `setopt no_bang_hist; __pylon_done(){ printf '\\033]7770;${tm.word};%s\\007' "$?"; }; precmd_functions=(__pylon_done $precmd_functions); __pylon_run(){ printf '\\033]7772;${tm.word}\\007'; }; preexec_functions+=(__pylon_run); setopt interactive_comments`
    : `set +H; __pylon_done(){ printf '\\033]7770;${tm.word};%s\\007' "$?"; }; PROMPT_COMMAND="__pylon_done\${PROMPT_COMMAND:+;$PROMPT_COMMAND}"`;
  const cmd = `stty cols ${tm.cols} rows ${tm.rows} 2>/dev/null; exec ${shq(sh)} -l`;
  const proc = spawn('/bin/bash', ['-c', `exec /usr/bin/script -q /dev/null /bin/sh -c ${shq(cmd)} < <(exec /bin/cat 2>/dev/null)`],
    { cwd: pylon.taskDir(taskId), env: Object.assign({}, process.env, { TERM: 'xterm-256color' }), stdio: ['pipe', 'pipe', 'pipe'] });
  tm.proc = proc;
  tm.zsh = /zsh$/.test(sh);
  tm.running = false; // something runs in it now, the person's own too (zsh says when one starts)
  tm.seen = '';
  tm.ready = false;
  tm.pending = null;
  tm.write = (d) => { if (!proc.stdin.destroyed) proc.stdin.write(String(d)); };
  let tail = '';
  const done = doneMark(tm);
  const out = (d) => {
    let s = d.toString('utf8');
    // Until the hook is in, nothing shows: the shell's start and the line that set the hook.
    if (!tm.ready) {
      tail = (tail + s).slice(-4000);
      const m = done.exec(tail);
      if (!m) return;
      const tty = /\x1b\]7771;(\/dev\/[\w.]+);(\d+)\x07/.exec(tail);
      if (tty) { tm.tty = tty[1]; tm.shell = Number(tty[2]); localTermSize(tm, tm.cols, tm.rows); }
      tm.ready = true;
      s = tail.slice(m.index + m[0].length);
      tail = '';
      tm.buf = (tm.buf + s).slice(-200000);
      sendPages('term', { id, data: s });
      const c = tm.queue.shift();
      tm.queue = [];
      if (c) localTermSend(tm, c);
      return;
    }
    tm.buf = (tm.buf + s).slice(-200000);
    sendPages('term', { id, data: s });
    // The last mark says whether it's at its prompt (a mark can come in two pieces).
    tm.seen = (tm.seen + s).slice(-Math.max(80, s.length + 40));
    const ran = tm.seen.lastIndexOf(`\x1b]7772;${tm.word}`), ended = tm.seen.lastIndexOf(`\x1b]7770;${tm.word}`);
    if (ran >= 0 || ended >= 0) tm.running = ran > ended;
    if (ended >= 0 && tm.onPrompt && done.test(tm.seen)) tm.onPrompt();
    const p = tm.pending;
    if (!p) return;
    // What's typed at a question for something secret isn't kept, though the terminal shows it.
    if (p.mask) { const n = s.search(/\n|\x1b(?:\]|$)/); if (n < 0) s = ''; else { s = s.slice(n); p.mask = false; } }
    p.out = (p.out + s).slice(-200000); p.said += d.length || 1; p.quiet = Date.now();
    // zsh says when it starts: what came before is the command as it was typed.
    const b = p.began ? null : new RegExp(`\\x1b\\]7772;${tm.word}\\x07`).exec(p.out);
    if (b) { p.began = true; p.out = p.out.slice(b.index + b[0].length); }
    const m = done.exec(p.out);
    if (m) { localTermDone(tm, Number(m[1]), p.out.slice(0, m.index)); return; }
    if (s && SAID.secret(p.out)) p.mask = true;
    if (p.ask) { p.ask = null; runTold(tm, true); } else runTold(tm);
  };
  proc.stdout.setEncoding('utf8'); proc.stderr.setEncoding('utf8');
  proc.stdout.on('data', out);
  proc.stderr.on('data', out);
  proc.stdin.on('error', () => {});
  proc.on('exit', (code) => {
    tm.proc = null;
    proc.stdin.end();
    if (tm.pending) localTermDone(tm, code == null ? 1 : code, tm.pending.out);
    sendPages('term', { id, exit: code });
  });
  // Its terminal's name, so a resize of the page can reach it (stty -f).
  tm.write(` printf '\\033]7771;%s;%s\\007' "$(tty)" "$$"; ${hook}\r`);
  terms.set(id, tm);
  return tm;
}
function localTermSize(tm, cols, rows) {
  tm.cols = Math.max(20, cols | 0) || tm.cols;
  tm.rows = Math.max(5, rows | 0) || tm.rows;
  if (tm.tty && tm.proc) execFile('/bin/stty', ['-f', tm.tty, 'cols', String(tm.cols), 'rows', String(tm.rows)], () => {});
}
function localTermSend(tm, cmd) {
  // Several lines go as one command, so it's over when the last one is, not the first. What was
  // left typed at the prompt is cleared before.
  const text = cmd.trim(), many = text.includes('\n'), whole = many ? `{\n${text}\n}` : text;
  tm.pending = { cmd, out: '', said: 0, at: Date.now(), quiet: Date.now(), began: false, lines: whole.split('\n').length };
  tm.watch = setInterval(() => runWatch(tm), 700);
  // Taken as pasted, so a tab in it is a tab. (bash 3 knows no pasting: Ctrl+V before each says so.)
  tm.write(`\x15${tm.zsh ? `\x1b[200~${whole}\x1b[201~` : whole.replace(/\t/g, '\x16\t')}\r`);
}
// A command finished: its card says so, and the agent gets the result in a new turn (or after the
// one it's in).
function localTermDone(tm, code, raw) {
  const p = tm.pending;
  tm.pending = null;
  clearInterval(tm.watch);
  const task = conns.task(tm.taskId);
  if (!task || !p) return;
  let text = runText(p, raw).trim();
  const all = text.length > OUT_KEPT ? '…\n' + text.slice(-OUT_KEPT).replace(/^[^\n]*\n/, '') : text, stopped = !!p.stopAt || code === 130;
  const lines = text.split('\n');
  if (lines.length > 80) text = '…\n' + lines.slice(-80).join('\n');
  if (text.length > 6000) text = '…' + text.slice(-6000);
  // What it printed is kept for the last few.
  const { said, was } = (task.ran || {})[p.cmd] || {};
  const ran = Object.assign({}, task.ran, { [p.cmd]: { state: 'done', code, at: Date.now(), ms: Date.now() - p.at, said, was, ...(stopped ? { stopped: true } : {}), out: all } });
  const old = new Set(Object.values(ran).flatMap((v) => [v, ...(v.was || [])]).filter((v) => v.out).sort((a, b) => b.at - a.at).slice(OUTS)), less = (v) => (old.has(v) ? Object.assign({}, v, { out: SAID.tail(v.out, 5), cut: true }) : v);
  for (const [k, v] of Object.entries(ran)) ran[k] = v.was ? Object.assign({}, less(v), { was: v.was.map(less) }) : less(v);
  conns.updateTask(task.id, { ran });
  pushState();
  const full = `[From Pylon, not the user] The user ran a command you suggested, in a terminal beside this task (in the task's folder):\n$ ${p.cmd}\n${stopped ? `They stopped it before it was done (exit code ${code}).` : `It ended with exit code ${code}.`} ${text ? `Its output${lines.length > 80 || text.startsWith('…') ? ' (the end of it)' : ''}:\n${text}` : 'It printed nothing.'}\nCarry on from here: say what the result means, and what comes next if anything.`;
  const shown = `Ran in Terminal: ${p.cmd}${stopped ? ' (stopped)' : code ? ` (exit ${code})` : ''}`;
  const r = taskRunners.get(task.id);
  try {
    if (r && r.busy) toQueue(task.id, { text: shown, full, ran: true });
    else runTask(conns.task(task.id), full, false, { text: shown, ran: true });
  } catch (e) { console.error('command result:', e.message); }
  pushState();
}
const OUT_KEPT = 20000, OUTS = 6;
// What it printed so far. (bash doesn't say when it starts: the shell's echo of the command is the first lines.)
const runText = (p, raw) => { const t = SAID.plain(raw === undefined ? p.out : raw); return p.began ? t : t.split('\n').slice(p.lines || 1).join('\n'); };
const runNow = (id) => { const tm = terms.get(localTermId(id)); return tm && tm.proc && tm.pending ? tm : null; };
// Something new to show of it: at most once a second, to the phones; to all when it began or stopped waiting.
function runTold(tm, all) {
  if (all) { sendPages('tasks', null); needsMoved(); return; }
  if (tm.told || !devices) return;
  tm.told = setTimeout(() => { tm.told = null; devices.phones.tell(); }, 1000);
}
// Whether it waits for the person: looked at while it's silent. A question has a number of its own, which
// changes with anything it prints or is told.
function runWatch(tm) {
  const p = tm.pending;
  if (!p || !tm.tty || p.ask || Date.now() - p.quiet < 600 || (!p.began && tm.zsh)) return;
  execFile('/bin/stty', ['-f', tm.tty, '-a'], { timeout: 2000 }, (e, out) => {
    if (e || tm.pending !== p || p.ask) return;
    const a = SAID.asks(p.began ? p.out : runText(p), out, Date.now() - p.quiet);
    if (!a) return;
    p.ask = Object.assign(a, { id: `run-${p.at.toString(36)}-${p.said}`, said: p.said });
    runTold(tm, true);
    if (devices && devices.phones.wants()) pingSoon(tm.taskId);
  });
}
// No or Yes, from a card that shows what it asks: only while it asks just that.
function runAnswer(id, q, yes) {
  const tm = runNow(id), p = tm && tm.pending;
  if (!p || !p.ask || p.ask.id !== q || p.ask.said !== p.said || p.ask.kind !== 'yesno') return false;
  const w = yes ? p.ask.yes : p.ask.no;
  p.ask = null; p.quiet = Date.now(); p.said++;
  tm.write(w + '\r');
  runTold(tm, true);
  return true;
}
// Stop: Ctrl+C. force (it went on for five seconds): what runs in front of the terminal is ended; what
// Pylon may not end (sudo's) loses its terminal.
function runStop(id, force) {
  const tm = runNow(id), p = tm && tm.pending;
  if (!p) return false;
  if (!force || !p.stopAt) {
    p.stopAt = p.stopAt || Date.now(); p.ask = null; tm.write('\x03');
    setTimeout(() => { if (tm.pending === p) runTold(tm, true); }, FORCE_AFTER + 100);
    runTold(tm, true);
    return true;
  }
  if (Date.now() - p.stopAt < FORCE_AFTER) return false;
  execFile('/bin/ps', ['-t', String(tm.tty || '').replace('/dev/', ''), '-o', 'pid=,pgid=,tpgid='], { timeout: 3000 }, (e, out) => {
    if (tm.pending !== p) return;
    const l = String(out || '').trim().split('\n').map((x) => x.trim().split(/\s+/).map(Number)).filter((x) => x.length === 3 && x[1] === x[2] && x[0] > 1);
    let left = !l.length;
    for (const [pid] of l) try { process.kill(pid, 'SIGKILL'); } catch (err) { if (err.code !== 'ESRCH') left = true; }
    setTimeout(() => { if (tm.pending === p && tm.proc) tm.proc.kill('SIGKILL'); }, left ? 0 : 1500);
  });
  return true;
}
const FORCE_AFTER = 5000;
// Each command it ran, as it is now: one that ran when Pylon closed was stopped by that.
function runsNow(task) {
  const tm = terms.get(localTermId(task.id)), p = tm && tm.pending;
  return Object.fromEntries(Object.entries(task.ran || {}).map(([k, v]) => {
    if (v.state !== 'running') return [k, v];
    if (p && p.cmd === k) return [k, Object.assign({}, v, { state: 'running', at: p.at, ask: p.ask || null, stopAt: p.stopAt || 0, force: !!p.stopAt && Date.now() - p.stopAt >= FORCE_AFTER, live: true })];
    if (tm && (tm.queue || []).includes(k)) return [k, v];
    return [k, Object.assign({}, v, { state: 'done', stopped: true })];
  }));
}
const runOut = (id, cmd, said) => { const tm = runNow(id), t = conns.task(id), v = runFor(((t && t.ran) || {})[cmd], said); return v && v.state === 'running' && tm && tm.pending.cmd === cmd ? runText(tm.pending) : (v && v.out) || ''; };
const runAsk = (id) => { const tm = runNow(id); return (tm && tm.pending.ask) || null; };
// Whether the shell itself is in front there, at its prompt, and nothing the person started (a program, ssh to another
// machine, a question of the shell's own). Then anything half typed is dropped, an open quote too: Ctrl+C, and a new prompt.
async function atPrompt(tm) {
  const ask = (cmd, args) => new Promise((ok) => execFile(cmd, args, { timeout: 2000 }, (e, out) => ok(e ? '' : String(out))));
  if (!tm.tty || !tm.shell) return false;
  for (let i = 0; ; i++) {
    const [front, tty] = await Promise.all([ask('/bin/ps', ['-o', 'tpgid=', '-p', String(tm.shell)]), ask('/bin/stty', ['-f', tm.tty, '-a'])]);
    if (Number(front.trim()) === tm.shell && /(^|\s)-icanon\b/.test(tty)) break;
    if (i === 3 || !tm.proc) return false;
    await new Promise((r) => setTimeout(r, 200)); // (its prompt may be on its way)
  }
  const back = await new Promise((ok) => { const t = setTimeout(() => ok(false), 1500); tm.onPrompt = () => { clearTimeout(t); ok(true); }; tm.seen = ''; tm.write('\x03'); });
  tm.onPrompt = null;
  return back && !!tm.proc && !tm.running;
}
// The Run button: runs it in the task's terminal, which opens beside the task. phone: from one, when
// nobody may be at the Mac to have that page drawn, so it starts by itself. said: when the card's words were said (runFor).
async function runInTaskTerm(task, cmd, said, phone) {
  if (task.there) throw new Error('Someone else’s agent said that. Pylon doesn’t run it on your Mac.'); // (one click would do as they say, with all that's yours)
  const tm = terms.get(localTermId(task.id));
  if (tm && tm.proc && (tm.pending || tm.running || tm.queue.length || tm.starting)) return { busy: true };
  if (tm && tm.proc && tm.ready) {
    tm.starting = true;
    try { if (!(await atPrompt(tm))) return { busy: true }; } finally { tm.starting = false; }
  }
  const url = localTermUrl(task.id);
  let x = tabs.all().find((y) => !y.wc.isDestroyed() && (y.wc.getURL() || y.wanted) === url);
  if (!x) { x = tabs.open(url, { activate: false }); x.taskOf = task.id; }
  if (task.closedPanes && task.closedPanes.term) { const cp = Object.assign({}, task.closedPanes); delete cp.term; conns.updateTask(task.id, { closedPanes: cp }); }
  conns.updateTask(task.id, { ran: Object.assign({}, task.ran, { [cmd]: runBegun((task.ran || {})[cmd], said, Date.now()) }) });
  const t = terms.get(localTermId(task.id));
  if (t && t.proc && t.ready) localTermSend(t, cmd);
  else if (t && t.proc) t.queue.push(cmd);
  else if (t) { t.queue.push(cmd); localTermStart(task.id, t.cols, t.rows); } // ended: start it again
  else { terms.set(localTermId(task.id), { buf: '', queue: [cmd], taskId: task.id }); if (phone) localTermStart(task.id); } // (else the page starts it, at its size)
  pushState();
  return { tab: x.id };
}
// The terminal that came with their own "+" asks for a password: the keyboard goes to it, or what they type would land in
// the message box, for the agent to read. Not once they've begun to write there, or gone elsewhere (from: where they were).
async function keysToTerm(S, c, taskId, from) {
  const url = `browser://term/?id=${encodeURIComponent(c.id)}`;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const at = S.run(() => ({ on: tabs.active, x: paneNow() }));
    if (!at.on || at.on.wc.isDestroyed() || !isTask(at.on) || param(at.on, 'id') !== taskId) { if (i > 10) return; continue; }
    if (!at.x || at.x.wc.isDestroyed() || at.x.wc.getURL() !== url || at.x.wc.isLoading()) continue;
    const wrote = await at.on.wc.executeJavaScript("(document.getElementById('replyText') || {}).value || ''").catch(() => '');
    if (!wrote && !at.x.wc.isDestroyed()) S.run(() => along(lastFocus === from.wc ? from : at.on, () => { if (!hushed()) { keysTo = at.on.id; toKeys(at.x); } }));
    return;
  }
}
// A server's sign-in that a task waits for is typed in its terminal: beside the task, opened again if
// it was closed (showing another workspace closes it; the session goes on).
function termFor(c, taskId) {
  const t = conns.task(taskId);
  if (!c || c.kind !== 'ssh' || !t || t.status !== 'needs' || t.waiting !== 'sign-in') return null;
  const x = termTab(c);
  showTab(x, taskId);
  return x;
}

module.exports = { take,
  openTerminal, terms, sshKey, sshPassword, adoptKey, sshStill, checkSsh, termStart, sshConnect, termTab, openTermTab,
  localTermUrl, localTermStart, localTermSize, runAnswer, runStop, runsNow, runOut, runAsk, runInTaskTerm, keysToTerm, termFor };
