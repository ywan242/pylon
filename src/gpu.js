// The graphics process that every page shares. A page that has it compile many shaders at once
// (createRenderPipeline, not …Async) holds it up for all: requestAdapter() doesn't answer in any
// page until they're done, which can take minutes.
const path = require('path');
const { execFile } = require('child_process');
const { app, BrowserWindow } = require('electron');

// Every start again takes the 3D of every open page with it, so not more than this; its own crashes
// count too. (Chromium's own limit is off, see main.js.)
const WAIT = 20000, GAP = 2 * 60000, HOUR = 60 * 60000, MOST = 8;
let ends = [], busy = null, trace = () => {};
const last = () => ends[ends.length - 1] || 0;
const tooSoon = () => { const now = Date.now(); ends = ends.filter((t) => now - t < HOUR); return ends.length >= MOST || now - last() < GAP; };
const told = []; // who hears that it ended: every page's 3D is gone with it
app.on('child-process-gone', (e, d) => {
  if (d.type !== 'GPU' || d.reason === 'clean-exit') return;
  if (Date.now() - last() > 1000) ends.push(Date.now()); // (Pylon's own is noted as it's done)
  trace('gpu', `the graphics process ended: ${d.reason} (${d.exitCode})${busy ? ', by Pylon, as WebGPU was stuck' : ''}`);
  for (const f of told) f();
});

const PROBE = "navigator.gpu ? navigator.gpu.requestAdapter().then((a) => (a ? 'ok' : 'none'), () => 'none') : 'none'";
const pidOf = () => (app.getAppMetrics().find((m) => m.type === 'GPU') || {}).pid;

// Settles once the card answers ('ok', or 'none' without WebGPU), however long that takes. Asked in a
// blank page of Pylon's own: a game's page may hang in its first call.
function answer() {
  const w = new BrowserWindow({ show: false, width: 100, height: 100, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const asked = w.loadFile(path.join(__dirname, '..', 'ui', 'blank.html')).then(() => w.webContents.executeJavaScript(PROBE, true)).catch(() => 'none');
  asked.then(() => w.destroy()); // (not before: see close)
  return asked;
}
// Whether WebGPU is held up (none at all isn't: a page falls back or says so itself). Timed here, as
// the page's own clock may be held up with it.
const stuck = async (ms = WAIT) => (await Promise.race([answer(), new Promise((r) => setTimeout(() => r('stuck'), ms))])) === 'stuck';

// Closes a hidden window once the card answers: closing one while it's held up stops all of Pylon
// until it's free.
const close = (w) => answer().then(() => { try { w.destroy(); } catch (e) { /* gone */ } });

// Ends the graphics process; Chromium starts a new one by itself. False when it did that too lately,
// 'free' when the card answered just before.
function restart() {
  if (busy) return busy;
  if (tooSoon()) return Promise.resolve(false);
  const was = pidOf();
  if (!was) return Promise.resolve(false);
  busy = (async () => {
    await why(was);
    if (pidOf() !== was) return true; // (ended by itself meanwhile)
    if (!(await stuck(2000))) return 'free';
    ends.push(Date.now());
    try { process.kill(was, 'SIGKILL'); } catch (e) { return false; }
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const now = pidOf();
      if (now && now !== was) return true;
    }
    return false;
  })().finally(() => { busy = null; });
  return busy;
}

// Whether it ended since then; waits until a restart at work is done.
async function endedSince(at) { if (busy) await busy; return last() >= at; }

// What it was at when it got stuck, for pyl pylon log --grep gpu: its memory, and what its
// threads were doing for a second.
const run = (cmd, args) => new Promise((r) => execFile(cmd, args, { timeout: 8000, maxBuffer: 2e7 }, (e, out) => r(String(out || ''))));
async function why(pid) {
  const [mem, calls] = await Promise.all([run('/usr/bin/footprint', ['-p', String(pid)]), run('/usr/bin/sample', [String(pid), '1', '-mayDie'])]);
  // (Electron's own names there are wrong; macOS's tell: Metal compiling, waiting…)
  const threads = (calls.split('Call graph:')[1] || '').split('Total number in stack')[0].split(/\n {4}(?=\d+ Thread_)/).slice(1);
  const idle = /mach_msg2_trap|kevent|__psynch_cvwait|semaphore_(timed)?wait|__workq_kernreturn|__ulock_wait/;
  const busyIn = (t) => 1 - t.split('\n').filter((l) => idle.test(l)).reduce((n, l) => n + (parseInt(l.replace(/^[\s+!:|]+/, ''), 10) || 0), 0) / (parseInt(t, 10) || 1); // (its part of the second not waiting)
  const lines = (t) => t.split('\n').filter((l) => /\S/.test(l) && !/in Electron/.test(l)).map((l) => l.replace(/^[\s+!:|]+/, '').replace(/ +\[0x.*$/, ''));
  const say = (what, l) => { for (let i = 0; i < l.length; i += 10) trace('gpu', `stuck, ${what}:\n${l.slice(i, i + 10).map((x) => x.slice(0, 180)).join('\n')}`); }; // (a line of the log holds 2000 letters)
  say('memory', mem.split('\n').filter((l) => /\S/.test(l)).slice(1, 12));
  if (!threads.length) say('no sample', calls.split('\n').slice(0, 5));
  else say('its main thread', lines(threads[0]).slice(0, 10));
  for (const t of threads.slice(1).filter((x) => busyIn(x) > 0.3).sort((x, y) => busyIn(y) - busyIn(x)).slice(0, 4)) say('a busy thread', lines(t).slice(0, 25));
}
// How much it holds, in a line (MB).
const size = () => { const m = app.getAppMetrics().find((x) => x.type === 'GPU'); return m ? Math.round(m.memory.workingSetSize / 1024) : 0; };

module.exports = { pid: pidOf, stuck, close, restart, endedSince, size, traceTo: (f) => { trace = f; }, onEnd: (f) => told.push(f) };
