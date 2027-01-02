'use strict';
// Watches: how a connection sends events (docs/HOOKS.md). A watch is one of the connection's
// functions (pyl run <conn> help), written by an agent, that Pylon runs at the connection's refresh
// rate, without AI and only reading, through Pylon as a dashboard tile is (pylon.tileRun). It prints
// what is there now as JSON, a list of items each with an "id"; every item not seen before is an
// event (watch.event, or the item's own "event") that any agent's hook on it gets.
// The watch is kept on the connection ({ watch: { fn, every, event, on, seen, lately, last } }).
// Signed out, or its key refused, while it looks: src/watch-wait.js.
const path = require('path');
const { execFile } = require('child_process');
const { parseOut, errorOf, python } = require('./dash-run');
const { own } = require('./python-own');
const BELT = require('./seatbelt');
const ORDER = require('./memory-order');

const MIN_EVERY = 5; // minutes: at most every 5 minutes
const RUN_MS = 120000;
const MAX_OUT = 2 * 1024 * 1024;
const SEEN = 1000; // ids remembered, so an item still there isn't new again
const TICK_MS = 30000;
const EVENT_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;

// "5m", "10 min", "1h", "every 15 minutes" → minutes
function parseEvery(s) {
  const m = /^(?:every\s+)?(\d+)\s*(m|min|mins|minutes?|h|hours?)?$/i.exec(String(s || '').trim());
  if (!m) throw new Error(`Not a refresh rate: “${s}”. Say 5m, 15m, 1h.`);
  const n = Number(m[1]) * (/^h/i.test(m[2] || '') ? 60 : 1);
  if (n < MIN_EVERY) throw new Error(`At most every ${MIN_EVERY} minutes.`);
  return n;
}
const everyWords = (n) => (n % 60 === 0 ? `every ${n === 60 ? 'hour' : n / 60 + ' h'}` : `every ${n} min`);

// The items a watch printed: a list, or { items: [...] }; each an object with an id.
function itemsOf(data) {
  const list = Array.isArray(data) ? data : data && Array.isArray(data.items) ? data.items : null;
  if (!list) throw new Error('A watch prints a JSON list of items, each with an "id" (or {"items": [...]}).');
  const out = [];
  for (const x of list.slice(0, 500)) {
    if (!x || typeof x !== 'object' || x.id === undefined || x.id === null || x.id === '') throw new Error('Each item needs an "id" that stays the same, so Pylon knows what it has seen.');
    out.push(x);
  }
  return out;
}

// o: conns, run(conn) → { key, env, end } (pylon.tileRun), fnFile(conn, fn) → its file or '',
// emit(conn, event, data), changed(conn), waits() (watch-wait.js)
function makeWatches(o) {
  const running = new Set();
  // Runs it once. first: what's there now is only remembered (it isn't new to anyone).
  async function run(c, why) {
    const w = c.watch;
    if (!w || running.has(c.id)) return null;
    running.add(c.id);
    const started = Date.now();
    let found = [], error = '', used = {};
    try {
      const f = o.fnFile(c, w.fn);
      if (!f) throw new Error(`Its function “${w.fn}” isn't there any more.`);
      const py = path.extname(f) === '.py';
      const bin = py ? python() : path.extname(f) === '.sh' ? '/bin/bash' : process.execPath;
      if (!bin) throw new Error(`python3 isn’t on this ${process.platform === 'linux' ? 'server' : 'Mac'}: write the watch in JavaScript (.js) instead.`);
      const r = o.run(c, `${w.fn} (${c.name}'s watch)`);
      const env = Object.assign({ PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin', HOME: require('os').homedir(), LANG: 'en_US.UTF-8',
        PYL_SINCE: String((w.last && w.last.okAt) || 0) }, r.env);
      if (!py && bin === process.execPath) env.ELECTRON_RUN_AS_NODE = '1';
      try {
        const out = await new Promise((res) => execFile(...ORDER.command(BELT.wrap(bin, py ? own(f) : [f], o.box(c))), { cwd: path.dirname(f), env, timeout: RUN_MS, maxBuffer: MAX_OUT, killSignal: 'SIGKILL' },
          (e, stdout, stderr) => res({ e, stdout: String(stdout || ''), stderr: String(stderr || '') })));
        used = r.end() || {};
        // (Whatever it printed: what it was refused isn't “nothing new”.)
        if (used.out) throw new Error(errorOf(out.stderr) || `${c.name} needs the user to sign in.`);
        if (out.e) throw new Error(out.e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'It printed over 2 MB.' : out.e.killed ? `It ran over ${RUN_MS / 1000} s and was stopped.` : errorOf(out.stderr) || out.e.message);
        if (used.denied) throw new Error(`A watch only reads: ${used.denied} was refused.`);
        found = itemsOf(parseOut(out.stdout));
      } finally { r.end(); }
    } catch (e) { error = String(e.message || e).slice(0, 600); }
    running.delete(c.id);
    const now = o.conns.get(c.id);
    if (!now || !now.watch || now.watch.fn !== w.fn) return null; // removed or changed meanwhile
    const W = Object.assign({}, now.watch);
    const seen = new Set(W.seen || []);
    const first = !W.last || !W.last.okAt;
    const fresh = error ? [] : found.filter((x) => !seen.has(String(x.id)));
    if (!error) W.seen = [...new Set(found.map((x) => String(x.id)).concat(W.seen || []))].slice(0, SEEN);
    W.last = { at: started, ms: Date.now() - started, okAt: error ? (W.last || {}).okAt || 0 : started, error, n: first ? 0 : fresh.length, why: why || '' };
    const events = first ? [] : fresh.map((x) => ({ event: EVENT_RE.test(String(x.event || '')) ? x.event : W.event, data: x }));
    if (events.length) W.lately = events.map((e) => ({ at: started, event: e.event, title: String(e.data.title || e.data.subject || e.data.name || e.data.id).slice(0, 140) })).concat(W.lately || []).slice(0, 20);
    o.conns.update(c.id, { watch: W });
    // What's new is nobody's doing, even when an agent asked for the look (pyl watch <conn> run).
    for (const e of events) o.emit(c, e.event, Object.assign({}, e.data, { id: String(e.data.id), task: '', trigger: '' }));
    o.changed(c);
    const refused = error && (used.out || used.maybe);
    if (refused) o.waits().refused(c.id, used.out || 'signin', !used.out);
    else if (!error) o.waits().worked(c.id, used.calls > 0 && !used.failed);
    return { found: found.length, fresh: first ? 0 : fresh.length, first, error };
  }
  let timer = null;
  function tick() {
    const now = Date.now();
    for (const c of o.conns.list()) {
      const w = c.watch;
      if (!w || running.has(c.id) || o.waits().waiting(c) || !w.on) continue;
      if (now - ((w.last && w.last.at) || 0) >= w.every * 60000) run(c, 'time').catch((e) => console.error('Watch:', e.message));
    }
  }
  return {
    run,
    start() { if (!timer) { timer = setInterval(tick, TICK_MS); setTimeout(tick, 5000).unref(); } },
    stop() { clearInterval(timer); timer = null; },
  };
}

module.exports = { makeWatches, parseEvery, everyWords, itemsOf, MIN_EVERY, EVENT_RE };
