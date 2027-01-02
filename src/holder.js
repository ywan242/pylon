'use strict';
// Keeps an agent at work while Pylon isn't there: an update, a crash, the watchdog (still.js). Each agent's program runs
// under a small process of its own, its holder: this very file, started beside Pylon, so it outlives it. The holder keeps
// the program's input open and writes what it prints to a file (the program couldn't itself: its sandbox closes Pylon's
// folder to it). Pylon reads that file as it grows; one that comes back reads it
// from the start and goes on where it was, each line counted once (runner.js, lines).
//
// Pylon's data folder/runs/<run>/, which no agent can read or write:
//   meta.json   whose it is, and its key for pyl (Pylon writes it, before anything starts)
//   in.log      what Pylon tells the holder, a line each: { w: words for the program } { end: its input is over }
//               { kill: a signal, on: it goes on with a message } { here: Pylon's process, which reads it now }
//   out.log     what the program printed; the holder's last line says how it ended (EXIT)
//   err.log     what it printed as errors
//   held.json   the holder's process, once it's there; void: Pylon came back before that, and it isn't to start
//   times.log   while no Pylon is there: when out.log had grown to where
//   hold.log    what the holder did, and why it went
//   did.log     the pyl commands of this run that Pylon has done (did.js)
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, execFileSync } = require('child_process');
const { EventEmitter } = require('events');
const ORDER = require('./memory-order');

const num = (k, d) => Number(process.env[k]) || d; // (shorter, in a test)
const ALONE = num('PYLON_HOLD_ALONE', 24 * 3600000); // no Pylon for this long: its agent ends
const OTHER = num('PYLON_HOLD_OTHER', 5000);         // a Pylon that's there and doesn't take it up: one from before holders
const HARD = 3000;                                   // stopped, and still there: ended
const EXIT = (run) => `{"pylon_exit":${JSON.stringify(run)}`;

/* ---------- The holder ---------- */
function hold(dir) {
  const at = (n) => path.join(dir, n), run = path.basename(dir);
  const say = (s) => { try { fs.appendFileSync(at('hold.log'), `${new Date().toISOString()} ${s}\n`, { mode: 0o600 }); } catch (e) { /* its folder is gone, or the disk is full */ } };
  let job;
  // What it's to run comes by its input, not in a file: the environment is the user's own. Pylon gone before it was all there: nothing starts.
  try { job = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (e) { process.exit(0); }
  fs.writeFileSync(at('held.json'), JSON.stringify({ pid: process.pid, at: Date.now() }), { mode: 0o600 });
  if (fs.existsSync(at('void'))) { say('not started: Pylon came back before'); process.exit(0); }
  const out = fs.openSync(at('out.log'), 'a', 0o600), err = fs.openSync(at('err.log'), 'a', 0o600);
  const size = () => { try { return fs.fstatSync(out).size; } catch (e) { return 0; } };
  let kid = null, over = false, pylon = job.pylon, alone = 0, asked = 0, noted = 0, from = 0, rest = Buffer.alloc(0), why = '';

  // A full disk: the program waits (its output isn't read on) until there's room, and nothing is lost.
  const waits = new Map([[out, []], [err, []]]);
  function put(fd, b, from) {
    const l = waits.get(fd);
    l.push(b);
    if (l.length > 1) return;
    const go = () => {
      try { while (l.length) { const n = fs.writeSync(fd, l[0]); if (n < l[0].length) l[0] = l[0].subarray(n); else l.shift(); } } catch (e) {
        if (!put.said) { put.said = true; say(`writing: ${e.message}`); }
        if (from) from.pause();
        setTimeout(go, 1000);
        return;
      }
      if (from && from.isPaused()) from.resume();
    };
    go();
  }
  function ended(code, signal) {
    if (over) return;
    over = true;
    say(`ended: ${signal || code}${why ? ` (${why})` : ''}`);
    try { times(); } catch (e) { /* full */ }
    put(out, Buffer.from(`\n${EXIT(run)},"code":${JSON.stringify(code)},"signal":${JSON.stringify(signal || null)},"why":${JSON.stringify(why)}}\n`));
    const go = () => { if (!waits.get(out).length) process.exit(0); };
    go(); setInterval(go, 200);
  }
  const signal = (s) => { if (kid && !over) try { kid.kill(s); } catch (e) { /* gone */ } };
  const stop = (s, w) => { why = why || w || ''; signal(s); if (s !== 'SIGKILL') setTimeout(() => signal('SIGKILL'), HARD); };
  // When what came while no Pylon was there: only the program's output says it, and that has no time of its own.
  function times() { const n = size(); if (alone && n !== noted) { noted = n; fs.appendFileSync(at('times.log'), `${n} ${Date.now()}\n`, { mode: 0o600 }); } }

  function heed() { // what Pylon wrote since
    let fd;
    try { fd = fs.openSync(at('in.log'), 'r'); } catch (e) { return; }
    try {
      for (;;) { const b = Buffer.alloc(65536), n = fs.readSync(fd, b, 0, b.length, from); if (!n) break; from += n; rest = Buffer.concat([rest, b.subarray(0, n)]); }
    } catch (e) { say(`reading: ${e.message}`); } finally { fs.closeSync(fd); }
    for (let i; (i = rest.indexOf(10)) >= 0;) {
      let x = null;
      try { x = JSON.parse(rest.toString('utf8', 0, i)); } catch (e) { /* cut off as Pylon went: it says it again */ }
      rest = rest.subarray(i + 1);
      if (!x) continue;
      if (x.here) { if (x.here !== pylon) say(`Pylon is back (${x.here})`); pylon = x.here; alone = 0; asked = 0; }
      if (typeof x.w === 'string' && kid && kid.stdin && kid.stdin.writable) kid.stdin.write(x.w);
      if (x.end && kid && kid.stdin) kid.stdin.end();
      if (x.kill) stop(x.kill, 'stopped by Pylon');
    }
  }
  function look() { // is Pylon there?
    if (!fs.existsSync(at('meta.json'))) { stop('SIGINT', 'its folder is gone'); return; }
    let there = true;
    try { process.kill(pylon, 0); } catch (e) { there = e.code !== 'ESRCH'; }
    if (there) return;
    if (!alone) { alone = Date.now(); say('Pylon is gone: going on'); }
    times();
    if (Date.now() - alone > ALONE) { stop('SIGINT', 'no Pylon came back'); return; }
    // One that's there takes up its runs before it answers. One that answers and doesn't is older than holders: it starts
    // this agent's work again by itself, and two would do it.
    const c = net.connect(job.sock);
    c.on('error', () => { asked = 0; });
    c.on('connect', () => { c.destroy(); if (!alone) return; if (!asked) asked = Date.now(); else if (Date.now() - asked > OTHER) { heed(); if (alone) stop('SIGINT', 'the Pylon that’s there doesn’t know of it'); } });
  }
  process.on('SIGHUP', () => {});
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => stop('SIGINT', `the holder got ${s}`));
  process.on('uncaughtException', (e) => say(`trouble: ${e.stack || e.message}`));

  try { kid = ORDER.program(() => spawn(job.cmd, job.args, { cwd: job.cwd, env: job.env, stdio: [job.input ? 'pipe' : 'ignore', 'pipe', 'pipe'] }), say); } catch (e) { try { fs.writeSync(err, e.message + '\n'); } catch (x) { /* full */ } ended(127); return; }
  kid.on('error', (e) => { try { fs.writeSync(err, e.message + '\n'); } catch (x) { /* full */ } if (!kid.pid) ended(127); });
  kid.stdout.on('data', (b) => put(out, b, kid.stdout));
  kid.stderr.on('data', (b) => put(err, b, kid.stderr));
  // (Something it started may hold its output open after it: that isn't waited for long.)
  kid.on('close', ended); kid.on('exit', (code, sig) => setTimeout(() => ended(code, sig), 3000));
  if (kid.stdin) kid.stdin.on('error', () => { /* it ended before it read everything */ });
  say(`holds ${kid.pid || 'nothing'} for ${job.pylon}`);
  heed();
  try { fs.watch(at('in.log'), heed).on('error', () => {}); } catch (e) { setInterval(heed, 200); }
  setInterval(heed, 1000);
  setInterval(look, 1000);
}

/* ---------- In Pylon ---------- */
const CHUNK = 1 << 20;
// One run, as Pylon sees it: used as the child process it stands for (stdin, stdout, stderr, kill, 'close').
class Held extends EventEmitter {
  constructor(runs, run, meta, back) {
    super();
    Object.assign(this, { runs, run, meta, back: !!back, pid: 0, off: 0, rest: Buffer.alloc(0), over: false, left: false });
    this.dir = path.join(runs.dir, run);
    const text = () => { const e = new EventEmitter(); e.setEncoding = () => {}; return e; };
    this.stdout = text(); this.stderr = text();
    const tell = (x) => fs.appendFileSync(path.join(this.dir, 'in.log'), JSON.stringify(x) + '\n', { mode: 0o600 });
    this.tell = tell;
    const S = this.stdin = new EventEmitter();
    S.writable = true;
    S.write = (s) => { if (!S.writable) return false; try { tell({ w: String(s) }); return true; } catch (e) { S.emit('error', e); return false; } };
    S.end = (s) => { if (s !== undefined) S.write(s); if (!S.writable) return; S.writable = false; try { tell({ end: true }); } catch (e) { S.emit('error', e); } };
    S.on('error', () => {});
  }
  // on: it goes on with a message, so the user didn't stop it.
  kill(sig, on) { if (this.over) return false; try { this.tell(Object.assign({ kill: sig || 'SIGTERM' }, on ? { on: true } : {})); return true; } catch (e) { return false; } }
  // What Pylon had told it before it went: { stopped, on, words: the last it was told }.
  told() {
    const l = lines(path.join(this.dir, 'in.log')), k = l.filter((x) => x.kill).pop(), w = l.filter((x) => typeof x.w === 'string');
    if (l.some((x) => x.end)) this.stdin.writable = false;
    return { stopped: !!k, on: !!(k && k.on), words: w.length > 1 ? w[w.length - 1].w : '' };
  }
  // When the line that ends there was written, as far as that's known; those that came with a Pylon there: 0.
  when(off) { if (!this.times) this.times = readText(path.join(this.dir, 'times.log')).split('\n').map((l) => l.split(' ').map(Number)).filter((x) => x[1]); const x = this.times.find((y) => y[0] >= off); return x ? x[1] : 0; }
  watch() {
    const go = () => this.read();
    try { this.w = fs.watch(path.join(this.dir, 'out.log'), go); this.w.on('error', () => {}); } catch (e) { this.w = null; }
    this.t = setInterval(() => { go(); this.look(); }, this.w ? 1000 : 100);
    setImmediate(go);
  }
  read() {
    if (this.over || this.left || this.reading) return;
    this.reading = true;
    let more = false;
    try {
      if (this.fd === undefined) this.fd = fs.openSync(path.join(this.dir, 'out.log'), 'r');
      const b = Buffer.alloc(Math.min(CHUNK, Math.max(0, fs.fstatSync(this.fd).size - this.off)));
      const n = b.length ? fs.readSync(this.fd, b, 0, b.length, this.off) : 0;
      this.off += n;
      more = n === CHUNK;
      if (n) this.took(b.subarray(0, n));
    } catch (e) { if (e.code !== 'ENOENT') this.runs.trace('holder', `${this.run}: ${e.message}`); }
    this.reading = false;
    if (this.over || this.left) return;
    if (more) setImmediate(() => this.read()); // (what came while Pylon was away may be long: the rest of Pylon goes on between)
    else if (this.back) { this.back = false; this.emit('caught'); }
  }
  took(b) { // whole lines go on; the last may still be being written
    const nl = b.lastIndexOf(10);
    if (nl < 0) { this.rest = Buffer.concat([this.rest, b]); return; }
    let text = Buffer.concat([this.rest, b.subarray(0, nl + 1)]).toString('utf8');
    this.rest = Buffer.from(b.subarray(nl + 1));
    const i = ('\n' + text).lastIndexOf('\n' + EXIT(this.run));
    let end = null;
    if (i >= 0) { try { end = JSON.parse(text.slice(i).split('\n')[0]); } catch (e) { /* not ours */ } if (end) text = text.slice(0, i); }
    if (text) this.stdout.emit('data', text);
    if (end) this.close(end.code, end.signal, end.why);
  }
  // Its holder is gone without a word (ended by force): what's left of the program ends, and that's the end of it.
  look() {
    if (this.over || this.left || !this.pid && !(this.pid = this.runs.pidOf(this.run)) || alive(this.pid, this.run)) { this.goneAt = 0; return; }
    if (!this.goneAt) { this.goneAt = Date.now(); return; } // (its last line may be there now)
    this.runs.trace('holder', `${this.run} is gone without a word`);
    endGroup(this.pid);
    this.close(null, 'SIGKILL', 'its holder is gone');
  }
  close(code, signal, why) {
    if (this.over || this.left) return;
    this.over = true;
    this.shut();
    if (this.back) { this.back = false; this.emit('caught'); }
    if (why && why !== 'stopped by Pylon') this.runs.trace('holder', `${this.run} ended: ${why}`);
    const err = readText(path.join(this.dir, 'err.log')).slice(-20000);
    if (err) this.stderr.emit('data', err);
    this.emit('exit', code, signal); this.emit('close', code, signal);
    this.emit('over');
  }
  shut() { clearInterval(this.t); if (this.w) try { this.w.close(); } catch (e) { /* closed */ } if (this.fd !== undefined) try { fs.closeSync(this.fd); } catch (e) { /* closed */ } }
  // Pylon goes, and it goes on.
  leave() { if (this.over || this.left) return; this.left = true; this.shut(); }
}

const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const lines = (f) => readText(f).split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch (e) { return []; } });
// Whether that process is there and is this run's holder: a number is given out again. Not known (ps doesn't say) counts as
// there: a second agent on the same work is worse than a wait.
function alive(pid, run) {
  try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') return false; }
  if (!run) return true;
  const was = checked.get(run);
  if (was && Date.now() - was < 600000) return true; // (asked of ps now and then: it's a program to start)
  let cmd;
  try { cmd = execFileSync('/bin/ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return e.status !== 1; }
  if (!cmd.includes(run)) return false;
  checked.set(run, Date.now());
  return true;
}
const checked = new Map();
// What a holder left when it was ended by force: all it started is in its group, whose number isn't given out while one of them is there.
function endGroup(pid) { try { process.kill(pid, 0); return; } catch (e) { if (e.code !== 'ESRCH') return; } try { process.kill(-pid, 'SIGKILL'); } catch (e) { /* none left */ } }

class Runs {
  // o: { dir, sock() → where pyl reaches Pylon, trace }
  constructor(o) { Object.assign(this, { dir: o.dir, sock: o.sock, trace: o.trace }); fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); try { fs.chmodSync(this.dir, 0o700); } catch (e) { /* as it is */ } }
  names() { try { return fs.readdirSync(this.dir).filter((n) => /^[a-f0-9]{12}$/.test(n)); } catch (e) { return []; } }
  meta(run) { return /^[a-f0-9]{12}$/.test(String(run || '')) ? readJson(path.join(this.dir, run, 'meta.json')) : null; }
  pidOf(run) { return (readJson(path.join(this.dir, run, 'held.json')) || {}).pid || 0; }
  // meta: what Pylon needs when it takes it up again. ready(run): its task is written down, before anything starts.
  start(cmd, args, opts, meta, ready) {
    const run = require('crypto').randomBytes(6).toString('hex'), dir = path.join(this.dir, run);
    fs.mkdirSync(dir, { mode: 0o700 });
    let kid;
    try {
      const m = Object.assign({ v: 1, at: Date.now() }, meta);
      fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(m), { mode: 0o600 });
      for (const n of ['in.log', 'out.log']) fs.writeFileSync(path.join(dir, n), '', { mode: 0o600 });
      ready(run);
      const env = { ELECTRON_RUN_AS_NODE: '1' };
      for (const k of ['HOME', 'USER', 'PATH', 'TMPDIR', 'LANG', 'PYLON_HOLD_ALONE', 'PYLON_HOLD_OTHER']) if (process.env[k]) env[k] = process.env[k];
      kid = spawn(process.execPath, [__filename, dir], { env, cwd: '/', detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
      if (!kid.pid) { kid.on('error', () => {}); throw new Error('its holder didn’t start'); }
      kid.on('error', (e) => this.trace('holder', `${run}: ${e.message}`));
      kid.stdin.on('error', () => { /* it's gone: look() sees it */ });
      ORDER.tell(this.trace);
      kid.stdin.end(JSON.stringify({ cmd, args, cwd: opts.cwd, env: ORDER.env(opts.env), input: opts.stdio[0] === 'pipe', sock: this.sock(), pylon: process.pid }));
      kid.unref();
      const h = new Held(this, run, m);
      h.pid = kid.pid;
      h.watch();
      return h;
    } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  }
  // Whether a run a Pylon left goes on: 'on' (its holder is there), 'over' (it ended meanwhile, and says how), '' (neither: cut off).
  state(run) {
    if (!this.meta(run)) return '';
    const dir = path.join(this.dir, run), pid = this.pidOf(run);
    if (!pid) { // Pylon went as it was being started: it may come yet, and isn't to
      fs.writeFileSync(path.join(dir, 'void'), '');
      if (!this.pidOf(run)) return '';
    }
    if (fs.existsSync(path.join(dir, 'void'))) return '';
    if (this.ended(run)) return 'over';
    if (alive(pid, run)) return 'on';
    if (this.ended(run)) return 'over';
    endGroup(pid);
    return '';
  }
  ended(run) { // how it ended, as its holder's last line says; null: it hasn't
    const f = path.join(this.dir, run, 'out.log');
    let s = '';
    try { const fd = fs.openSync(f, 'r'); try { const n = fs.fstatSync(fd).size, b = Buffer.alloc(Math.min(n, 4096)); fs.readSync(fd, b, 0, b.length, n - b.length); s = b.toString('utf8'); } finally { fs.closeSync(fd); } } catch (e) { return null; }
    const i = s.lastIndexOf('\n' + EXIT(run));
    if (i < 0) return null;
    try { return JSON.parse(s.slice(i + 1).split('\n')[0]); } catch (e) { return {}; }
  }
  // The computer ended it, as it restarted or shut down: it, its holder or both were told to end, and not by Pylon.
  cut(run) { const x = this.ended(run); return !!x && (/^the holder got /.test(x.why) || (!x.why && (x.signal === 'SIGTERM' || x.code === 143))); }
  take(run) { // again, after a restart
    const h = new Held(this, run, this.meta(run), true);
    h.pid = this.pidOf(run);
    h.cut = this.cut(run);
    h.tell({ here: process.pid });
    return h;
  }
  // What it leaves is of no use any more. One that still runs ends first (Pylon was quit, or its task is gone).
  drop(run) {
    const dir = path.join(this.dir, run), pid = this.pidOf(run), gone = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { this.trace('holder', `${run}: ${e.message}`); } };
    checked.delete(run);
    if (!pid || this.ended(run) || !alive(pid, run)) { if (pid) endGroup(pid); gone(); return; }
    try { fs.appendFileSync(path.join(dir, 'in.log'), JSON.stringify({ here: process.pid }) + '\n' + JSON.stringify({ kill: 'SIGINT' }) + '\n'); } catch (e) { /* the disk is full: its folder goes, which ends it */ }
    let n = 0;
    const t = setInterval(() => { if (!this.ended(run) && alive(pid, run) && ++n < 40) return; clearInterval(t); gone(); }, 250);
  }
}

if (require.main === module) hold(process.argv[2]);
module.exports = { Runs, Held, alive, file: __filename };
