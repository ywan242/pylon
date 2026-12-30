'use strict';
// Takes in Pylon's daily usage reports (src/usage-words.js says what's in one) and adds them up. A service of its own
// beside the relay: a fault here never stops that one. Plain Node 22, no packages: `node relay/usage.js` (USAGE_PORT, USAGE_DIR).
//
//   POST /usage   a report   → 204 kept (or had already) · 400 not a report · 413 too big · 429 too many · 503 full
//   GET  /usage              → {ok: true}
//
// A report isn't kept as it came: it's added to the day's counts, so what one Mac sent can't be put together again. Kept of
// it alone: its day and its number, for ten days, so that one sent twice counts once. Never written down: who sent it.
//   counts   day, version, what, n                                                       13 months
//   fault    day, version, area, step, code, file and line, error: how often, in how many reports    90 days
//   detail   day, that fault, one thing about it (the model, the chip…): how often                  90 days
// Read by the dashboard: a file for each of its time ranges (7d.json…), only sums in it.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const W = require('../src/usage-words');

const PORT = Number(process.env.USAGE_PORT) || 8788;
const DIR = process.env.USAGE_DIR || path.join(__dirname, 'usage-data');
const DAY = 86400000;
const KEEP = { seen: 10, faults: 90, months: 13 };
// The disk: 500 MB at most, and so many new lines a day that ten days of made-up reports don't fill it. Past them, what's
// there already goes on counting; what would be a new line is only counted as left out.
const MOST = { pages: 128000, reports: 20000, counts: 6000, fault: 6000, detail: 12000 };
// Fair use, per address, in memory only: an office of many Macs behind one address fits, each with a week to catch up on.
const FAIR = { burst: 200, perHour: 200, senders: 50000 };
const WRITE_MS = Number(process.env.USAGE_WRITE_MS) || 30000;

fs.mkdirSync(DIR, { recursive: true });
const db = new DatabaseSync(path.join(DIR, 'usage.db'));
db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON; PRAGMA max_page_count = ${MOST.pages}; PRAGMA journal_size_limit = 8000000;
  CREATE TABLE IF NOT EXISTS seen (day TEXT, n INTEGER, PRIMARY KEY (day, n)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS counts (day TEXT, pylon TEXT, what TEXT, name TEXT, n INTEGER, PRIMARY KEY (day, pylon, what, name)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS fault (day TEXT, pylon TEXT, id TEXT, times INTEGER, reports INTEGER, PRIMARY KEY (day, pylon, id)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS detail (day TEXT, id TEXT, what TEXT, name TEXT, n INTEGER, PRIMARY KEY (day, id, what, name)) WITHOUT ROWID;`);

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const back = (n) => dayOf(Date.now() - n * DAY);
function monthsBack(n) { const d = new Date(); return dayOf(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, d.getUTCDate())); }

/* ---------- Taking one in ---------- */
const Q = {
  seen: db.prepare('INSERT OR IGNORE INTO seen VALUES (?, ?)'),
  counts: { more: db.prepare('UPDATE counts SET n = n + ? WHERE day = ? AND pylon = ? AND what = ? AND name = ?'), add: db.prepare('INSERT INTO counts (n, day, pylon, what, name) VALUES (?, ?, ?, ?, ?)') },
  fault: { more: db.prepare('UPDATE fault SET times = times + ?, reports = reports + ? WHERE day = ? AND pylon = ? AND id = ?'), add: db.prepare('INSERT INTO fault (times, reports, day, pylon, id) VALUES (?, ?, ?, ?, ?)') },
  detail: { more: db.prepare('UPDATE detail SET n = n + ? WHERE day = ? AND id = ? AND what = ? AND name = ?'), add: db.prepare('INSERT INTO detail (n, day, id, what, name) VALUES (?, ?, ?, ?, ?)') },
};
// How many lines each day has, by table.
const lines = { seen: new Map(), counts: new Map(), fault: new Map(), detail: new Map() };
function countLines() { for (const t of Object.keys(lines)) lines[t] = new Map(db.prepare(`SELECT day, count(*) AS n FROM ${t} GROUP BY day`).all().map((r) => [r.day, r.n])); }
countLines();
const linesOf = (t, day) => lines[t].get(day) || 0;
const oneMore = (t, day) => lines[t].set(day, linesOf(t, day) + 1);

// A length of time or of a conversation is kept as its step on a scale (two steps up is twice as much):
// the middle of many can be read from how many are on each step.
const stepOf = (x) => (x < 1 ? 0 : 1 + Math.round(Math.log2(x) * 2));
const fromStep = (k) => (k < 1 ? 0 : 2 ** ((k - 1) / 2));

// No one Mac does more in a day than this: what's above it counts as this much.
const most = (n, max) => Math.min(n, max);

function take(r) {
  const { day, pylon } = r;
  let left = 0;
  // Adds to a line, or makes it. keys: the line's, in the order of the statement.
  const add = (table, nums, ...keys) => {
    if (Q[table].more.run(...nums, ...keys).changes) return;
    if (linesOf(table, day) >= MOST[table]) { left++; return; }
    Q[table].add.run(...nums, ...keys);
    oneMore(table, day);
  };
  const count = (what, name, n = 1) => { if (n) add('counts', [n], day, pylon, what, String(name)); };
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!Q.seen.run(day, r.n).changes) { db.exec('ROLLBACK'); return; }
    oneMore('seen', day);
    count('report', 'all');
    count('age', r.age); count('used', r.used); count('macos', r.macos); count('chip', r.chip);
    for (const s of r.setup) { count('setup', s); if (r.age === 'week') count('setup-new', s); }
    for (const [k, n] of Object.entries(r.jobs)) count('job', k, most(n, 1e5));
    for (const [k, n] of Object.entries(r.signins)) count('signin', k, most(n, 1e4));
    for (const [k, t] of Object.entries(r.tools)) {
      count('tool', k + '|n', most(t.n, 1e6)); count('tool', k + '|failed', most(t.failed, 1e6));
      if (t.n) count('tool-ms', `${k}|${stepOf(t.ms)}`, most(t.n, 1e6));
    }
    for (const [m, t] of Object.entries(r.tokens)) for (const k of ['new', 'again', 'out']) count('token', `${m}|${k}`, most(t[k], 1e11));
    if (r.perJob !== undefined) count('size', 'perJob|' + stepOf(r.perJob));
    if (r.starting !== undefined) count('size', 'starting|' + stepOf(r.starting));
    if (r.compacting && r.compacting.n) { count('size', 'compacting|' + stepOf(r.compacting.tokens)); count('compacting', 'n', most(r.compacting.n, 1e5)); }
    count('more', 'all', most(r.more, 1e5));
    // The same fault several times in one report is one line of it.
    const faults = new Map();
    for (const w of r.wrong) {
      count('wrong', `${w.area}|${w.step}|${w.code}`);
      const id = [w.area, w.step, w.code, w.at || '', w.type || ''].join('|');
      if (!faults.has(id)) faults.set(id, []);
      faults.get(id).push(w);
    }
    for (const [id, all] of faults) {
      add('fault', [all.length, 1], day, pylon, id);
      const about = (what, name, n = 1) => add('detail', [n], day, id, what, String(name));
      about('macos', r.macos, all.length); about('chip', r.chip, all.length);
      for (const w of all) {
        if (w.model) about('model', w.model);
        if (w.ms !== undefined) about('ms', stepOf(w.ms));
        if (w.after && w.after.length) about('after', w.after.join(' '));
      }
    }
    if (left && !Q.counts.more.run(left, day, '', 'left', 'all').changes) Q.counts.add.run(left, day, '', 'left', 'all');
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (e2) { /* it was already */ }
    countLines();
    throw e;
  }
  later();
}

/* ---------- What's old goes ---------- */
function tidy() {
  db.prepare('DELETE FROM seen WHERE day < ?').run(back(KEEP.seen));
  db.prepare('DELETE FROM fault WHERE day < ?').run(back(KEEP.faults));
  db.prepare('DELETE FROM detail WHERE day < ?').run(back(KEEP.faults));
  db.prepare('DELETE FROM counts WHERE day < ?').run(monthsBack(KEEP.months));
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  countLines();
}

/* ---------- The sums the dashboard reads ---------- */
// The dashboard's own time ranges. A report is about the day before, so “today” is yesterday's too.
function ranges() {
  const today = dayOf(Date.now()), y = back(1), first = (d) => (d < y ? d : y);
  return { today: y, '7d': back(7), '30d': back(30), month: first(today.slice(0, 8) + '01'), year: first(today.slice(0, 5) + '01-01') };
}
const RANGES = ['today', '7d', '30d', 'month', 'year'];
const add = (o, k, n) => { o[k] = (o[k] || 0) + n; };
// The middle of what's on the scale: {step: how many}.
function middle(steps) {
  const all = Object.entries(steps).map(([k, n]) => [Number(k), n]).sort((a, b) => a[0] - b[0]), half = all.reduce((s, x) => s + x[1], 0) / 2;
  let n = 0;
  for (const [k, m] of all) { n += m; if (n >= half) return Math.round(fromStep(k)); }
  return null;
}
const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);

function sums(range, from) {
  const today = dayOf(Date.now()), to = dayOf(Date.now() + DAY);
  const out = { at: Date.now(), range, from, reports: 0, failures: 0, left: 0, days: [], versions: {}, setup: {}, setupNew: {}, ages: {}, tools: {}, tokens: {}, sizes: {}, compacted: 0, macos: {}, chips: {}, wrong: [] };
  const days = new Map();
  const dayAt = (d) => { if (!days.has(d)) days.set(d, { day: d, reports: 0, failures: 0, jobs: {}, signins: {} }); return days.get(d); };
  for (let t = Date.parse(from); dayOf(t) < today; t += DAY) dayAt(dayOf(t));
  const ms = {}, sizes = {};
  for (const r of db.prepare('SELECT day, pylon, what, name, n FROM counts WHERE day >= ? AND day <= ?').iterate(from, to)) {
    const d = dayAt(r.day), v = r.pylon && (out.versions[r.pylon] = out.versions[r.pylon] || { reports: 0, failures: 0, jobs: 0, jobsFailed: 0 }), [a, b] = r.name.split('|');
    if (r.what === 'report') { out.reports += r.n; d.reports += r.n; v.reports += r.n; }
    else if (r.what === 'wrong' || r.what === 'more') { out.failures += r.n; d.failures += r.n; v.failures += r.n; }
    else if (r.what === 'job') { add(d.jobs, a, r.n); v.jobs += r.n; if (a === 'failed') v.jobsFailed += r.n; }
    else if (r.what === 'signin') add(d.signins, a, r.n);
    else if (r.what === 'setup') add(out.setup, a, r.n);
    else if (r.what === 'setup-new') add(out.setupNew, a, r.n);
    else if (r.what === 'age') add(out.ages, a, r.n);
    else if (r.what === 'macos') add(out.macos, a, r.n);
    else if (r.what === 'chip') add(out.chips, a, r.n);
    else if (r.what === 'tool') add(out.tools[a] = out.tools[a] || { n: 0, failed: 0 }, b, r.n);
    else if (r.what === 'tool-ms') add(ms[a] = ms[a] || {}, b, r.n);
    else if (r.what === 'token') add(out.tokens[a] = out.tokens[a] || { new: 0, again: 0, out: 0 }, b, r.n);
    else if (r.what === 'size') add(sizes[a] = sizes[a] || {}, b, r.n);
    else if (r.what === 'compacting') out.compacted += r.n;
    else if (r.what === 'left') out.left += r.n;
  }
  for (const k of Object.keys(out.tools)) out.tools[k].ms = ms[k] ? middle(ms[k]) : null;
  for (const k of Object.keys(sizes)) out.sizes[k] = middle(sizes[k]);
  out.days = [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  // The same number of days before these, to compare with, while they're all still kept.
  const n = Math.round((Date.parse(today) - Date.parse(from)) / DAY), before = dayOf(Date.parse(from) - n * DAY);
  if (range !== 'year') {
    const p = db.prepare("SELECT sum(CASE WHEN what = 'report' THEN n ELSE 0 END) AS reports, sum(CASE WHEN what IN ('wrong', 'more') THEN n ELSE 0 END) AS failures FROM counts WHERE day >= ? AND day < ?").get(before, from);
    out.before = { days: n, reports: p.reports || 0, failures: p.failures || 0 };
  }
  // What failed most: the 50 that failed most often and the 50 in most reports, with what's known of them.
  const by = new Map();
  for (const r of db.prepare('SELECT id, pylon, sum(times) AS times, sum(reports) AS reports, max(day) AS last FROM fault WHERE day >= ? AND day <= ? GROUP BY id, pylon').iterate(from, to)) {
    const f = by.get(r.id) || { id: r.id, times: 0, reports: 0, last: '', pylon: {} };
    f.times += r.times; f.reports += r.reports; add(f.pylon, r.pylon, r.times); if (r.last > f.last) f.last = r.last;
    by.set(r.id, f);
  }
  const all = [...by.values()], often = (a, b) => b.times - a.times || b.reports - a.reports, wide = (a, b) => b.reports - a.reports || b.times - a.times;
  const about = db.prepare('SELECT what, name, sum(n) AS n FROM detail WHERE id = ? AND day >= ? AND day <= ? GROUP BY what, name');
  out.faults = all.length;
  out.wrong = [...new Set(all.sort(often).slice(0, 50).concat(all.sort(wide).slice(0, 50)))].sort(wide).map((f) => {
    const [area, step, code, at, type] = f.id.split('|'), more = {};
    for (const r of about.iterate(f.id, from, to)) add(more[r.what] = more[r.what] || {}, r.name, r.n);
    return { area, step, code, at, type, times: f.times, reports: f.reports, last: f.last, pylon: top(f.pylon, 4), macos: top(more.macos || {}, 3), chip: top(more.chip || {}, 3), model: top(more.model || {}, 3), after: top(more.after || {}, 2), ms: more.ms ? middle(more.ms) : null };
  });
  out.words = { areas: W.AREAS, codes: W.CODES, kinds: { ...W.KINDS, ...W.MOMENTS }, setup: W.SETUP };
  return out;
}
function write() {
  const from = ranges();
  for (const r of RANGES) {
    const f = path.join(DIR, r + '.json');
    fs.writeFileSync(f + '.new', JSON.stringify(sums(r, from[r])));
    fs.chmodSync(f + '.new', 0o644);
    fs.renameSync(f + '.new', f);
  }
}
let due = null;
function later() { if (!due) due = setTimeout(() => { due = null; safely(write); }, WRITE_MS); }
// Only the fault's own name goes to the log, nothing of a report or its sender.
const say = (e) => console.error(`Usage: ${e.code || e.name} ${e.errcode || ''}`.trim());
function safely(f) { try { f(); } catch (e) { say(e); } }

/* ---------- The door ---------- */
const senders = new Map(); // address → {tokens, at}
// The last address in x-forwarded-for is Caddy's own word; nothing else reaches this port. An IPv6 sender is its network.
function addrOf(req) {
  const a = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',').pop().trim().replace(/^::ffff:(?=\d+\.)/, '');
  if (!a.includes(':')) return a;
  const [head, tail = ''] = a.split('::'), h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  return h.concat(Array(Math.max(0, 8 - h.length - t.length)).fill('0'), t).slice(0, 4).map((x) => parseInt(x || '0', 16).toString(16)).join(':');
}
function allow(req) {
  const a = addrOf(req), now = Date.now();
  let u = senders.get(a);
  if (!u) { if (senders.size >= FAIR.senders) return false; senders.set(a, u = { tokens: FAIR.burst, at: now }); }
  u.tokens = Math.min(FAIR.burst, u.tokens + (now - u.at) / 3600000 * FAIR.perHour); u.at = now;
  if (u.tokens < 1) return false;
  u.tokens--;
  return true;
}
// Forgotten once it may send as many as anyone again.
setInterval(() => { const now = Date.now(); for (const [a, u] of senders) if (u.tokens + (now - u.at) / 3600000 * FAIR.perHour >= FAIR.burst) senders.delete(a); }, 60000).unref();

function body(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let n = 0;
    const big = () => reject(Object.assign(new Error('Too big'), { status: 413 }));
    if (Number(req.headers['content-length']) > W.MOST.bytes) return big();
    req.on('data', (c) => { n += c.length; if (n > W.MOST.bytes) { req.pause(); big(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
    req.on('close', () => reject(Object.assign(new Error('Gone'), { status: 400 })));
  });
}
function answer(res, status, o) {
  if (res.headersSent) return;
  res.writeHead(status, { 'cache-control': 'no-store', ...(o ? { 'content-type': 'application/json' } : {}), ...(status === 413 ? { connection: 'close' } : {}), ...(status === 429 || status === 503 ? { 'retry-after': '3600' } : {}) });
  res.end(o ? JSON.stringify(o) : undefined);
}
const server = http.createServer(async (req, res) => {
  try {
    if (String(req.url).split('?')[0] !== '/usage') return answer(res, 404, { error: 'Not here' });
    if (req.method === 'GET' || req.method === 'HEAD') return answer(res, 200, { ok: true });
    if (req.method !== 'POST') return answer(res, 405, { error: 'No' });
    if (!allow(req)) return answer(res, 429, { error: 'Too many' });
    // A web page can't send this kind without asking first, and it's never told yes.
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return answer(res, 400, { error: 'Send JSON' });
    let r;
    try { r = JSON.parse(await body(req)); } catch (e) { return answer(res, e.status || 400, { error: e.status === 413 ? 'Too big' : 'Not JSON' }); }
    const bad = W.check(r);
    if (bad) return answer(res, 400, { error: bad });
    // Its day by the Mac's own clock: up to a day ahead of this one, and at most a week late.
    if (r.day < back(KEEP.seen - 1) || r.day > dayOf(Date.now() + DAY)) return answer(res, 400, { error: 'day' });
    if (linesOf('seen', r.day) >= MOST.reports) return answer(res, 503, { error: 'Full' });
    take(r);
    return answer(res, 204);
  } catch (e) {
    say(e);
    return answer(res, 503, { error: 'Not kept' });
  }
});
server.headersTimeout = 10000;
server.requestTimeout = 20000;
server.maxConnections = 200;

safely(tidy);
safely(write);
setInterval(() => { safely(tidy); safely(write); }, 3600000);
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { try { db.close(); } catch (e) { /* closed */ } process.exit(0); });
server.listen(PORT, '127.0.0.1', () => console.log(`Pylon usage on :${PORT} (${DIR})`));
