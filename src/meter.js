// Where Pylon's own time goes, measured where it runs: each part counts its calls and the time it
// took (and, for some, the bytes). Once a minute the busiest go to pyl pylon log as one "perf" line,
// so a slow Pylon can be looked at on the Mac it's slow on, without guessing.
const parts = new Map();
let since = Date.now();

function add(name, ms, bytes) {
  let p = parts.get(name);
  if (!p) { p = { n: 0, ms: 0, max: 0, bytes: 0 }; parts.set(name, p); }
  p.n++; p.ms += ms; if (ms > p.max) p.max = ms; if (bytes) p.bytes += bytes;
}
// Time fn (sync, or a promise) under name.
function time(name, fn) {
  const t0 = performance.now();
  let r;
  try { r = fn(); } catch (e) { add(name, performance.now() - t0); throw e; }
  // Waited for (a page asking for something that goes out to the web, say): counted apart, as it
  // isn't Pylon's own time.
  if (r && typeof r.then === 'function') { add(name, performance.now() - t0); const t1 = performance.now(); return r.finally(() => add(name + ' (wait)', performance.now() - t1)); }
  add(name, performance.now() - t0);
  return r;
}
// The minute's busiest parts, a line: "pushState 1800× 2.1 s (max 9 ms) · …"; '' when idle.
function take(top = 10) {
  const secs = Math.round((Date.now() - since) / 1000);
  const l = [...parts.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, top).filter(([, p]) => p.ms >= 5);
  parts.clear(); since = Date.now();
  if (!l.length) return '';
  const ms = (x) => (x >= 1000 ? (x / 1000).toFixed(1) + ' s' : Math.round(x) + ' ms');
  return `${secs} s: ` + l.map(([k, p]) => `${k} ${p.n}× ${ms(p.ms)} (max ${ms(p.max)})${p.bytes ? ` ${Math.round(p.bytes / 1024)} KB` : ''}`).join(' · ');
}
// Its share of the process: how busy the main process was over the same minute.
let cpuWas = process.cpuUsage(), atWas = Date.now();
function cpu() {
  const c = process.cpuUsage(cpuWas), t = Date.now() - atWas;
  cpuWas = process.cpuUsage(); atWas = Date.now();
  return t > 0 ? Math.round(((c.user + c.system) / 1000 / t) * 100) : 0;
}

module.exports = { add, time, take, cpu };
