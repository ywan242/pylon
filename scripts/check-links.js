'use strict';
// npm run check: where a path really leads (src/keep.js real), which says what an agent may have Pylon write: also through a
// link to what isn't there yet, as writing to one makes it. Compared with where the system itself writes. And the guard with it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { real } = require('../src/keep');
const G = require('../src/guard');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-links-'))), at = (...n) => path.join(root, ...n);
try {
  for (const d of ['shut/in', 'work/deep', 'other']) fs.mkdirSync(at(d), { recursive: true });
  const link = (to, n) => fs.symlinkSync(to, at('work', n));
  link(at('shut/new1'), 'full'); link('../shut/new2', 'near'); link('full2', 'chain'); link(at('shut/new3'), 'full2'); link(at('shut'), 'dir'); link('dir/new4', 'by-dir');
  link('dir/in/../new5', 'up'); link('deep/../../shut/./new6', 'round'); link(at('other/new7'), 'free');
  for (const n of ['full', 'near', 'chain', 'by-dir', 'up', 'round', 'free', 'dir/new8', 'plain']) {
    const said = real(at('work', n)), had = new Set(all());
    fs.writeFileSync(at('work', n), 'x');
    const made = all().filter((f) => !had.has(f));
    ok(made.length === 1 && said === made[0], `${n}: said ${path.relative(root, said)}, the system wrote ${made.map((f) => path.relative(root, f))}`);
    for (const f of made) fs.rmSync(f);
  }
  link('nowhere/more', 'gone'); ok(real(at('work/gone/a/b')) === at('work/nowhere/more/a/b'), 'what’s under a link to nothing');
  link('b', 'a'); link('a', 'b'); ok(real(at('work/a')) === at('work/a') && real(at('work/a/x')) === at('work/a/x'), 'links that go round in circles');
  ok(real(at('none/at/all')) === at('none/at/all') && real('/') === '/', 'a path that isn’t there, without links');
  // The guard: none of them takes Pylon in, and the free ones work.
  const g = Object.assign({}, fs, { promises: Object.assign({}, fs.promises) });
  G.install(g); G.setZones(() => [{ dir: at('shut') }]);
  for (const n of ['full', 'near', 'chain', 'by-dir', 'up', 'round', 'dir/new8']) {
    for (const [how, fn] of [['writeFileSync', () => g.writeFileSync(at('work', n), 'x')], ['copyFileSync', () => g.copyFileSync(__filename, at('work', n))], ['mkdirSync', () => g.mkdirSync(at('work', n, 'x'), { recursive: true })]]) {
      let no = ''; try { fn(); } catch (e) { no = e.message; }
      ok(/closed to agents/.test(no), `the guard lets ${how} through ${n}`);
    }
  }
  ok(all().every((f) => !f.startsWith(at('shut') + path.sep)), 'something was made in the closed place');
  g.writeFileSync(at('work/free'), 'x'); ok(fs.existsSync(at('other/new7')), 'a link to an open place doesn’t work any more');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
function all(d = root) { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : e.isSymbolicLink() ? [] : [path.join(d, e.name)])); }
console.log(problems.length ? 'Where links lead:\n  ' + problems.join('\n  ') : 'Where links lead: all right.');
process.exitCode = problems.length ? 1 : 0;
