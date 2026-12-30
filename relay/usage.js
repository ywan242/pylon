'use strict';
// Takes in Pylon's daily usage reports (src/usage-words.js says what's in one) and adds them up. A service of its own
// beside the relay: a fault here never stops that one. Plain Node 22, no packages: `node relay/usage.js` (USAGE_PORT, USAGE_DIR).
//
//   POST /usage   a report   → 204 kept (or had already) · 400 not a report · 413 too big · 429 too many · 503 no room now
//   GET  /usage              → {ok: true}
//
// A report isn't kept as it came: it's added to the counts of its day and version. (The only one of a day and version is
// all there is in those counts: still without a name or an ID.) Kept of it alone: its day and its number, for ten days, so
// that one sent twice counts once. Never written down: who sent it.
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
// The disk: 500 MB at most, and so many new lines a day (of any report's day) that made-up reports sent all year don't fill
// it. A report that needs more than what's left is refused whole, and its Mac sends it again: for a week, every hour.
const MOST = { pages: 128000, seen: 100000, counts: 7000, fault: 4000, detail: 12000 };
// Fair use, per sender, in memory only: an office of many Macs behind one address fits, each with a week to catch up on.
// new: the lines nobody had yet that one may bring in a day. The biggest report there can be fits in it.
const FAIR = { burst: 200, perHour: 20, senders: 50000, new: { seen: 1000, counts: 1200, fault: 500, detail: 1500 } };
const NAME = 40; // a model's name, at most: no maker's is longer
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
// The new lines of today, by table: everyone's. (Begins again with the service, which nobody outside can restart.)
const today = { day: '', new: {} };
const fresh = (x) => { const day = dayOf(Date.now()); if (x.day !== day) { x.day = day; x.new = { seen: 0, counts: 0, fault: 0, detail: 0 }; } return x.new; };

// A length of time or of a conversation is kept as its step on a scale (two steps up is twice as much):
// the middle of many can be read from how many are on each step.
const stepOf = (x) => (x < 1 ? 0 : 1 + Math.round(Math.log2(x) * 2));
const fromStep = (k) => (k < 1 ? 0 : 2 ** ((k - 1) / 2));

// No one Mac does more in a day than this: what's above it counts as this much.
const most = (n, max) => Math.min(n, max);

// by: its sender, of whom only the new lines are counted. False: there's no room for it now, and nothing of it is kept.
function take(r, by) {
  const { day, pylon } = r, all = fresh(today), own = fresh(by), made = { seen: 1, counts: 0, fault: 0, detail: 0 };
  const model = (m) => (m.length > NAME ? 'other' : m);
  // Adds to a line, or makes it. keys: the line's, in the order of the statement.
  const add = (table, nums, ...keys) => {
    if (Q[table].more.run(...nums, ...keys).changes) return;
    Q[table].add.run(...nums, ...keys);
    made[table]++;
  };
  const count = (what, name, n = 1) => { if (n) add('counts', [n], day, pylon, what, String(name)); };
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!Q.seen.run(day, r.n).changes) { db.exec('ROLLBACK'); return true; }
    count('report', 'all');
    count('age', r.age); count('used', r.used); count('macos', r.macos); count('chip', r.chip);
    for (const s of r.setup) { count('setup', s); if (r.age === 'week') count('setup-new', s); }
    for (const [k, n] of Object.entries(r.jobs)) count('job', k, most(n, 1e5));
    for (const [k, n] of Object.entries(r.signins)) count('signin', k, most(n, 1e4));
    for (const [k, t] of Object.entries(r.tools)) {
      count('tool', k + '|n', most(t.n, 1e6)); count('tool', k + '|failed', most(t.failed, 1e6));
      if (t.n) count('tool-ms', `${k}|${stepOf(t.ms)}`, most(t.n, 1e6));
    }
    for (const [m, t] of Object.entries(r.tokens)) for (const k of ['new', 'again', 'out']) count('token', `${model(m)}|${k}`, most(t[k], 1e11));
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
    for (const [id, same] of faults) {
      add('fault', [same.length, 1], day, pylon, id);
      const about = (what, name, n = 1) => add('detail', [n], day, id, what, String(name));
      about('macos', r.macos, same.length); about('chip', r.chip, same.length);
      for (const w of same) {
        if (w.model) about('model', model(w.model));
        if (w.ms !== undefined) about('ms', stepOf(w.ms));
        if (w.after && w.after.length) about('after', w.after.join(' '));
      }
    }
    if (Object.keys(made).some((t) => all[t] + made[t] > MOST[t] || own[t] + made[t] > FAIR.new[t])) {
      db.exec('ROLLBACK');
      if (!Q.counts.more.run(1, day, '', 'left', 'all').changes) Q.counts.add.run(1, day, '', 'left', 'all'); // (said on the dashboard)
      later();
      return false;
    }
    db.exec('COMMIT');
    for (const t of Object.keys(made)) { all[t] += made[t]; own[t] += made[t]; }
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (e2) { /* it was already */ }
    throw e;
  }
  later();
  return true;
}

/* ---------- What's old goes ---------- */
function tidy() {
  db.prepare('DELETE FROM seen WHERE day < ?').run(back(KEEP.seen));
  db.prepare('DELETE FROM fault WHERE day < ?').run(back(KEEP.faults));
  db.prepare('DELETE FROM detail WHERE day < ?').run(back(KEEP.faults));
  db.prepare('DELETE FROM counts WHERE day < ?').run(monthsBack(KEEP.months));
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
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

// Added up by SQLite, which needs little memory for it however much there is; of what a stranger can make up without end
// (versions, models, places in the code) only the most frequent come out, so these files stay small.
const SQL = {
  days: db.prepare(`SELECT day, what, CASE WHEN what IN ('job', 'signin') THEN name ELSE '' END AS name, sum(n) AS n FROM counts
    WHERE day >= ? AND day <= ? AND what IN ('report', 'wrong', 'more', 'job', 'signin', 'left') GROUP BY 1, 2, 3`),
  versions: db.prepare(`SELECT pylon, sum(CASE WHEN what = 'report' THEN n ELSE 0 END) AS reports, sum(CASE WHEN what IN ('wrong', 'more') THEN n ELSE 0 END) AS failures,
    sum(CASE WHEN what = 'job' THEN n ELSE 0 END) AS jobs, sum(CASE WHEN what = 'job' AND name = 'failed' THEN n ELSE 0 END) AS jobsFailed
    FROM counts WHERE day >= ? AND day <= ? AND pylon <> '' GROUP BY pylon ORDER BY reports DESC, pylon DESC LIMIT 40`),
  listed: db.prepare(`SELECT what, name, sum(n) AS n FROM counts WHERE day >= ? AND day <= ? AND what IN ('setup', 'setup-new', 'age', 'tool', 'tool-ms', 'size', 'compacting') GROUP BY what, name`),
  named: db.prepare('SELECT name, sum(n) AS n FROM counts WHERE day >= ? AND day <= ? AND what = ? GROUP BY name ORDER BY n DESC, name LIMIT 20'),
  models: db.prepare(`SELECT substr(name, 1, instr(name, '|') - 1) AS model, sum(CASE WHEN name LIKE '%|new' THEN n ELSE 0 END) AS new, sum(CASE WHEN name LIKE '%|again' THEN n ELSE 0 END) AS again,
    sum(CASE WHEN name LIKE '%|out' THEN n ELSE 0 END) AS out FROM counts WHERE day >= ? AND day <= ? AND what = 'token' GROUP BY 1 ORDER BY sum(n) DESC LIMIT 40`),
  before: db.prepare("SELECT sum(CASE WHEN what = 'report' THEN n ELSE 0 END) AS reports, sum(CASE WHEN what IN ('wrong', 'more') THEN n ELSE 0 END) AS failures FROM counts WHERE day >= ? AND day < ?"),
  faults: db.prepare('SELECT count(DISTINCT id) AS n FROM fault WHERE day >= ? AND day <= ?'),
  often: db.prepare('SELECT id, sum(times) AS times, sum(reports) AS reports, max(day) AS last FROM fault WHERE day >= ? AND day <= ? GROUP BY id ORDER BY 2 DESC, 3 DESC LIMIT 50'),
  wide: db.prepare('SELECT id, sum(times) AS times, sum(reports) AS reports, max(day) AS last FROM fault WHERE day >= ? AND day <= ? GROUP BY id ORDER BY 3 DESC, 2 DESC LIMIT 50'),
};
// Of those faults alone, in one pass each: a query by fault would read all the days again for every one.
const of = (ids, q, from, to) => db.prepare(q.replace('IDS', ids.map(() => '?').join(', '))).iterate(...ids, from, to);

function sums(range, from) {
  const now = dayOf(Date.now()), to = dayOf(Date.now() + DAY);
  const out = { at: Date.now(), range, from, reports: 0, failures: 0, left: 0, days: [], versions: {}, setup: {}, setupNew: {}, ages: {}, tools: {}, tokens: {}, sizes: {}, compacted: 0, macos: {}, chips: {}, wrong: [] };
  const days = new Map();
  const dayAt = (d) => { if (!days.has(d)) days.set(d, { day: d, reports: 0, failures: 0, jobs: {}, signins: {} }); return days.get(d); };
  for (let t = Date.parse(from); dayOf(t) < now; t += DAY) dayAt(dayOf(t));
  for (const r of SQL.days.iterate(from, to)) {
    const d = dayAt(r.day);
    if (r.what === 'report') { out.reports += r.n; d.reports += r.n; }
    else if (r.what === 'job') add(d.jobs, r.name, r.n);
    else if (r.what === 'signin') add(d.signins, r.name, r.n);
    else if (r.what === 'left') out.left += r.n;
    else { out.failures += r.n; d.failures += r.n; }
  }
  out.days = [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  for (const { pylon, ...v } of SQL.versions.iterate(from, to)) out.versions[pylon] = v;
  for (const { model, ...t } of SQL.models.iterate(from, to)) out.tokens[model] = t;
  for (const [k, what] of [['macos', 'macos'], ['chips', 'chip']]) for (const r of SQL.named.iterate(from, to, what)) out[k][r.name] = r.n;
  const ms = {}, sizes = {};
  for (const r of SQL.listed.iterate(from, to)) {
    const [a, b] = r.name.split('|');
    if (r.what === 'setup') add(out.setup, a, r.n);
    else if (r.what === 'setup-new') add(out.setupNew, a, r.n);
    else if (r.what === 'age') add(out.ages, a, r.n);
    else if (r.what === 'tool') add(out.tools[a] = out.tools[a] || { n: 0, failed: 0 }, b, r.n);
    else if (r.what === 'tool-ms') add(ms[a] = ms[a] || {}, b, r.n);
    else if (r.what === 'size') add(sizes[a] = sizes[a] || {}, b, r.n);
    else if (r.what === 'compacting') out.compacted += r.n;
  }
  for (const k of Object.keys(out.tools)) out.tools[k].ms = ms[k] ? middle(ms[k]) : null;
  for (const k of Object.keys(sizes)) out.sizes[k] = middle(sizes[k]);
  // The same number of days before these, to compare with, while they're all still kept.
  const n = Math.round((Date.parse(now) - Date.parse(from)) / DAY), before = dayOf(Date.parse(from) - n * DAY);
  if (range !== 'year') { const p = SQL.before.get(before, from); out.before = { days: n, reports: p.reports || 0, failures: p.failures || 0 }; }
  // What failed most: the 50 that failed most often and the 50 in most reports, with what's known of them.
  out.faults = SQL.faults.get(from, to).n;
  const by = new Map();
  for (const q of [SQL.often, SQL.wide]) for (const f of q.iterate(from, to)) by.set(f.id, { ...f, pylon: {}, more: {} });
  const ids = [...by.keys()];
  if (ids.length) {
    for (const r of of(ids, 'SELECT id, pylon, sum(times) AS n FROM fault WHERE id IN (IDS) AND day >= ? AND day <= ? GROUP BY id, pylon ORDER BY n DESC LIMIT 5000', from, to)) by.get(r.id).pylon[r.pylon] = r.n;
    for (const r of of(ids, 'SELECT id, what, name, sum(n) AS n FROM detail WHERE id IN (IDS) AND day >= ? AND day <= ? GROUP BY id, what, name ORDER BY n DESC LIMIT 20000', from, to)) add(by.get(r.id).more[r.what] = by.get(r.id).more[r.what] || {}, r.name, r.n);
  }
  out.wrong = [...by.values()].sort((a, b) => b.reports - a.reports || b.times - a.times).map((f) => {
    const [area, step, code, at, type] = f.id.split('|'), { more } = f;
    return { area, step, code, at, type, times: f.times, reports: f.reports, last: f.last, pylon: top(f.pylon, 4), macos: top(more.macos || {}, 3), chip: top(more.chip || {}, 3), model: top(more.model || {}, 3), after: top(more.after || {}, 2), ms: more.ms ? middle(more.ms) : null };
  });
  out.words = { areas: W.AREAS, codes: W.CODES, kinds: { ...W.KINDS, ...W.MOMENTS }, setup: W.SETUP };
  return out;
}
function write() {
  const from = ranges(), began = Date.now();
  for (const r of RANGES) {
    const f = path.join(DIR, r + '.json');
    fs.writeFileSync(f + '.new', JSON.stringify(sums(r, from[r])));
    fs.chmodSync(f + '.new', 0o644);
    fs.renameSync(f + '.new', f);
  }
  took = Date.now() - began;
}
// (No report gets in while it adds up: with a great many lines it does so less often, a twentieth of the time at most.)
let due = null, took = 0;
function later() { if (!due) due = setTimeout(() => { due = null; safely(write); }, WRITE_MS + took * 20); }
// Only the fault's own name goes to the log, nothing of a report or its sender.
const say = (e) => console.error(`Usage: ${e.code || e.name} ${e.errcode || ''}`.trim());
function safely(f) { try { f(); } catch (e) { say(e); } }

/* ---------- The door ---------- */
const senders = new Map(); // address → {tokens, at, day, new: its new lines that day}
// The last address in x-forwarded-for is Caddy's own word; nothing else reaches this port. An IPv6 sender is
// its network, as wide as one customer can have it (/48): else one has 65,536 of them.
function addrOf(req) {
  const a = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',').pop().trim().replace(/^::ffff:(?=\d+\.)/, '');
  if (!a.includes(':')) return a;
  const [head, tail = ''] = a.split('::'), h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  return h.concat(Array(Math.max(0, 8 - h.length - t.length)).fill('0'), t).slice(0, 3).map((x) => parseInt(x || '0', 16).toString(16)).join(':');
}
// The sender, when it may send one more now.
function allow(req) {
  const a = addrOf(req), now = Date.now();
  let u = senders.get(a);
  if (!u) {
    if (senders.size >= FAIR.senders) senders.delete(senders.keys().next().value); // (the one longest there: a full list keeps nobody out)
    senders.set(a, u = { tokens: FAIR.burst, at: now, day: '', new: null });
  }
  u.tokens = Math.min(FAIR.burst, u.tokens + (now - u.at) / 3600000 * FAIR.perHour); u.at = now;
  if (u.tokens < 1) return null;
  u.tokens--;
  return u;
}
// Forgotten once it may send as many as anyone again, and bring as much.
setInterval(() => { const now = Date.now(), day = dayOf(now); for (const [a, u] of senders) if (u.day !== day && u.tokens + (now - u.at) / 3600000 * FAIR.perHour >= FAIR.burst) senders.delete(a); }, 60000).unref();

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
    const by = allow(req);
    if (!by) return answer(res, 429, { error: 'Too many' });
    // A web page can't send this kind without asking first, and it's never told yes.
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return answer(res, 400, { error: 'Send JSON' });
    let r;
    try { r = JSON.parse(await body(req)); } catch (e) { return answer(res, e.status || 400, { error: e.status === 413 ? 'Too big' : 'Not JSON' }); }
    const bad = W.check(r);
    if (bad) return answer(res, 400, { error: bad });
    // Its day by the Mac's own clock: up to a day ahead of this one, and at most a week late.
    if (r.day < back(KEEP.seen - 1) || r.day > dayOf(Date.now() + DAY)) return answer(res, 400, { error: 'day' });
    return take(r, by) ? answer(res, 204) : answer(res, 503, { error: 'No room now' });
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
