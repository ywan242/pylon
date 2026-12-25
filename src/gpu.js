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
  if (!busy) ends.push(Date.now());
  trace('gpu', `the graphics process ended: ${d.reason} (${d.exitCode})${busy ? ', by Pylon, as WebGPU was stuck' : ''}`);
  for (const f of told) f();
});

const PROBE = `Promise.race([
  navigator.gpu ? navigator.gpu.requestAdapter().then((a) => (a ? 'ok' : 'none'), () => 'none') : 'none',
  new Promise((r) => setTimeout(() => r('stuck'), ${WAIT})),
])`;
const pidOf = () => (app.getAppMetrics().find((m) => m.type === 'GPU') || {}).pid;

// Whether WebGPU is held up (none at all isn't: a page falls back or says so itself). Asked in a blank
// page of Pylon's own, before a game's page is loaded: that one may hang in its first call.
async function stuck() {
  const w = new BrowserWindow({ show: false, width: 100, height: 100, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  try {
    await w.loadFile(path.join(__dirname, '..', 'ui', 'blank.html'));
    return (await w.webContents.executeJavaScript(PROBE, true)) === 'stuck';
  } catch (e) { return false; } finally { w.destroy(); }
}

// Ends the graphics process; Chromium starts a new one by itself. False when it did that too lately.
function restart() {
  if (busy) return busy;
  if (tooSoon()) return Promise.resolve(false);
  const was = pidOf();
  if (!was) return Promise.resolve(false);
  ends.push(Date.now());
  busy = (async () => {
    await why(was);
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

// What it was at when it got stuck, for pyl pylon log --grep gpu: its memory, and what its main
// thread was doing for a second.
const run = (cmd, args) => new Promise((r) => execFile(cmd, args, { timeout: 8000, maxBuffer: 2e7 }, (e, out) => r(String(out || ''))));
async function why(pid) {
  const [mem, calls] = await Promise.all([run('/usr/bin/footprint', ['-p', String(pid)]), run('/usr/bin/sample', [String(pid), '1', '-mayDie'])]);
  // (Its first thread; Electron's own names there are wrong, macOS's tell: Metal compiling, waiting…)
  const main = (calls.split('Call graph:')[1] || '').split(/\n {4}(?=\d+ Thread_)/)[1] || calls.slice(0, 1500);
  const say = (what, l) => { for (let i = 0; i < l.length; i += 10) trace('gpu', `stuck, ${what}:\n${l.slice(i, i + 10).map((x) => x.slice(0, 180)).join('\n')}`); }; // (a line of the log holds 2000 letters)
  say('memory', mem.split('\n').filter((l) => /\S/.test(l)).slice(1, 12));
  say('its main thread', main.split('\n').filter((l) => /\S/.test(l) && !/in Electron/.test(l)).slice(0, 60).map((l) => l.replace(/^[\s+!:|]+/, '').replace(/ +\[0x.*$/, '')));
}
// How much it holds, in a line (MB).
const size = () => { const m = app.getAppMetrics().find((x) => x.type === 'GPU'); return m ? Math.round(m.memory.workingSetSize / 1024) : 0; };

module.exports = { stuck, restart, endedSince, size, traceTo: (f) => { trace = f; }, onEnd: (f) => told.push(f) };
