'use strict';
// Databases another program keeps locked, as Chromium does with its list of what websites keep (QuotaManager): the nightly
// backup (server/backup-parts.js) has a whole copy of each, or says it has none. The program is another process here too.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { spawn, execFile } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const top = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-locked-')), on = [];
const PARTS = path.join(__dirname, '..', 'server', 'backup-parts.js');

// A program that has <file> open to itself. more: what it does there, with c its database and pair(n) a change over many
// pages, of which half would show: a + b is 0 in each row, and n the same in all.
async function hold(file, journal, more = '') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const p = spawn(process.execPath, ['-e', `
    const c = new (require('node:sqlite').DatabaseSync)(${JSON.stringify(file)});
    c.exec('pragma locking_mode=exclusive; pragma journal_mode=${journal}; pragma wal_autocheckpoint=20; create table t(a, b, n, x)');
    const put = c.prepare('insert into t values (?, ?, 0, ?)'); c.exec('begin'); for (let i = 0; i < 300; i++) put.run(i, -i, 'x'.repeat(900)); c.exec('commit');
    const pair = (n) => c.exec('begin; update t set n = ' + n + ', a = a + 1; update t set b = b - 1; commit');
    ${more}
    console.log('on'); setInterval(() => {}, 1000);`], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, NODE_NO_WARNINGS: '1' } });
  on.push(p);
  await new Promise((ok, no) => { p.stdout.once('data', ok); p.once('exit', () => no(new Error(`${file}: its program ended`))); });
}
async function copy(home) {
  const began = Date.now(), out = await new Promise((ok, no) => execFile(process.execPath, [PARTS, 'copy', home], (e, o, err) => (e ? no(new Error(err)) : ok(o))));
  const at = path.join(home, '.config', 'Pylon', 'backup-copies'), read = (n) => fs.readFileSync(path.join(at, n), 'utf8'), made = JSON.parse(read('made.json'));
  const names = fs.readdirSync(at).filter((n) => !['take', 'left', 'wrong', 'made.json'].includes(n));
  assert.deepStrictEqual(names.sort(), made.map((_, i) => String(i)).sort(), 'something lies beside the copies');
  return { at, made, out, took: Date.now() - began, wrong: read('wrong'), left: read('left').split('\0'), of: (rel) => { assert(made.includes(rel), `no copy of ${rel}: ${read('wrong')}`); return path.join(at, String(made.indexOf(rel))); } };
}
function whole(file) {
  const c = new DatabaseSync(file);
  try {
    assert.strictEqual(c.prepare('pragma integrity_check').get().integrity_check, 'ok');
    const r = c.prepare('select count(*) k, count(distinct n) n, max(abs(a + b)) d, max(n) last from t').get();
    assert.strictEqual(r.k, 300); assert.strictEqual(r.n, 1, 'half of a change is in it'); assert.strictEqual(r.d, 0, 'half of a change is in it');
    return r.last;
  } finally { c.close(); }
}
const DATA = '.config/Pylon', W = `${DATA}/Partitions/browser`;
const COOKIES = () => `c.exec("create table cookies(host_key, v)"); for (const h of ['shop.example', '.claude.ai', 'auth.openai.com']) c.prepare('insert into cookies values (?, ?)').run(h, 'canary-' + h);`;
const tests = {
  // Idle ones, many: each copied at once, none waited for.
  async idle(home) {
    const all = ['truncate', 'delete', 'persist', 'wal'].flatMap((j) => [1, 2, 3].map((n) => [`${W}/WebStorage/${j}${n}`, j]));
    all.push(['Pylon/someones.db', 'truncate']);
    await Promise.all(all.map(([f, j]) => hold(path.join(home, f), j, 'pair(7);')));
    const r = await copy(home);
    assert.strictEqual(r.wrong, ''); for (const [f] of all) { assert.strictEqual(whole(r.of(f)), 7, f); assert(r.left.includes(path.join(home, f)), `${f} itself is taken too`); }
    assert(r.took < 8000, `${all.length} took ${r.took} ms`);
  },
  // Claude's and OpenAI's sign-ins are in no copy, nor anywhere beside it: in the file, and in what's only in a -wal.
  async cookies(home) {
    await hold(path.join(home, W, 'Cookies'), 'truncate', COOKIES());
    await hold(path.join(home, DATA, 'Partitions', 'two', 'Cookies'), 'wal', `c.exec('pragma wal_checkpoint(truncate); pragma wal_autocheckpoint=0');` + COOKIES());
    assert(fs.readFileSync(path.join(home, DATA, 'Partitions/two/Cookies-wal')).includes('canary-.claude.ai'));
    const r = await copy(home);
    assert.strictEqual(r.wrong, '');
    for (const f of [`${W}/Cookies`, `${DATA}/Partitions/two/Cookies`]) {
      const c = new DatabaseSync(r.of(f)); assert.deepStrictEqual(c.prepare('select host_key h from cookies').all().map((x) => x.h), ['shop.example']); c.close();
      assert(r.left.includes(path.join(home, f + '-wal')) && r.left.includes(path.join(home, f + '-journal')));
    }
    for (const n of fs.readdirSync(r.at)) assert(!/canary-(\.claude|auth\.openai)/.test(fs.readFileSync(path.join(r.at, n), 'latin1')), `a sign-in is in ${n}`);
  },
  // Written again and again: a whole one, of one moment.
  async busy(home) {
    const all = ['truncate', 'persist', 'wal'].map((j) => `${W}/WebStorage/${j}`);
    await Promise.all(all.map((f) => hold(path.join(home, f), path.basename(f), 'let n = 0; const on = () => { pair(++n); setTimeout(on, Math.random() * 60); }; on();')));
    for (let i = 0; i < 8; i++) { const r = await copy(home); assert.strictEqual(r.wrong, ''); all.forEach((f) => whole(r.of(f))); }
  },
  // Without a pause: whole or none.
  async always(home) {
    const all = ['truncate', 'wal'].map((j) => `${W}/WebStorage/${j}`);
    await Promise.all(all.map((f) => hold(path.join(home, f), path.basename(f), 'let n = 0; const on = () => { pair(++n); setImmediate(on); }; setImmediate(on);')));
    const r = await copy(home); for (const f of all) if (r.made.includes(f)) whole(r.of(f)); else assert(r.wrong.includes(f), `${f} is missing and nothing says so`);
  },
  // A large one that changes at its beginning and its end while it's read: whole or none.
  async large(home) {
    const rel = `${W}/large`;
    await hold(path.join(home, rel), 'truncate', `c.exec('create table p(n); insert into p values(0); create table big(x); insert into big values(zeroblob(60000000)); create table q(n); insert into q values(0)');
      let n = 0; const on = () => { n++; c.exec('begin; update p set n = ' + n + '; update q set n = ' + n + '; commit'); setTimeout(on, 3); }; on();`);
    const r = await copy(home); if (!r.made.length) return assert(r.wrong.includes(rel), 'it’s missing and nothing says so');
    const c = new DatabaseSync(r.of(rel)), x = c.prepare('select p.n a, q.n b from p, q').get(); c.close(); assert.strictEqual(x.a, x.b, 'half of a change is in it');
  },
  // A change half in the file, and it stays so (a hot journal; one that's only in memory): no copy, and it's said.
  async half(home) {
    const HALF = `c.exec('pragma cache_size=5; begin; update t set n = 9');`;
    await hold(path.join(home, W, 'hot'), 'truncate', HALF); await hold(path.join(home, W, 'memory'), 'memory', HALF);
    assert(fs.readFileSync(path.join(home, W, 'hot-journal')).subarray(0, 8).equals(Buffer.from('d9d505f920a163d7', 'hex')), 'the journal isn’t hot: the check checks nothing');
    const r = await copy(home); assert.deepStrictEqual(r.made, []);
    for (const n of ['hot', 'memory']) assert(r.wrong.includes(`${W}/${n} (it was in use)`), r.wrong);
  },
  // The same, but it ends after a while.
  async ends(home) {
    await hold(path.join(home, W, 'hot'), 'truncate', `c.exec('pragma cache_size=5; begin; update t set n = 9'); setTimeout(() => c.exec('commit'), 2500);`);
    const r = await copy(home); assert.strictEqual(r.wrong, ''); assert.strictEqual(whole(r.of(`${W}/hot`)), 9);
  },
};
(async () => {
  const only = process.argv[2], bad = [];
  await Promise.all(Object.entries(tests).filter(([n]) => !only || n === only).map(async ([n, f]) => {
    const home = path.join(top, n); fs.mkdirSync(path.join(home, DATA), { recursive: true });
    try { await f(home); } catch (e) { bad.push(`${n}: ${e.stack}`); }
  }));
  on.forEach((p) => p.kill('SIGKILL'));
  fs.rmSync(top, { recursive: true, force: true, maxRetries: 5 });
  if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
})();
