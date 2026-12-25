// The graphics process that every page shares. Now and then its WebGPU side gets stuck: a page's
// requestAdapter() never answers, in any page, until that process starts again.
const { app } = require('electron');

// Chromium counts each time it ends and forgets one an hour: at the third it stops using the card,
// and at the sixth it ends Pylon. So one an hour at most, its own crashes counted too.
const SLOW = 6000, GAP = 61 * 60000;
let last = 0, busy = null;
app.on('child-process-gone', (e, d) => { if (d.type === 'GPU') last = Date.now(); });

const PROBE = `Promise.race([
  navigator.gpu ? navigator.gpu.requestAdapter().then((a) => (a ? 'ok' : 'none'), () => 'none') : 'none',
  new Promise((r) => setTimeout(() => r('stuck'), ${SLOW})),
])`;
const pidOf = () => (app.getAppMetrics().find((m) => m.type === 'GPU') || {}).pid;

// Whether this page's WebGPU is stuck (none at all isn't: the page falls back or says so itself).
const stuck = (wc) => wc.executeJavaScript(PROBE, true).then((r) => r === 'stuck', () => false);

// Ends the graphics process; Chromium starts a new one by itself. False when it ended within the hour.
function restart() {
  if (busy) return busy;
  if (last && Date.now() - last < GAP) return Promise.resolve(false);
  const was = pidOf();
  if (!was) return Promise.resolve(false);
  last = Date.now();
  busy = (async () => {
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

module.exports = { stuck, restart };
