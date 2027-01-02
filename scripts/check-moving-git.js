'use strict';
// A project's versions going to another Pylon and back (src/moving-git.js), with two made-up sets of projects in one folder:
// new there, further on there, further on here, both, and everything twice. By itself: node scripts/check-moving-git.js
const fs = require('fs'), os = require('os'), path = require('path');
const { Projects } = require('../src/projects');
const G = require('../src/moving-git');
const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moving-git-')));
const bad = [], ok = (is, what) => { if (!is) bad.push(what); };
function side(name) {
  const root = path.join(top, name);
  for (const d of ['ws', 'data']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const P = new Projects({ data: path.join(root, 'data'), wsDir: () => path.join(root, 'ws'), env: async () => Object.assign({}, process.env, { HOME: root }), changed() {} });
  P.shutIn = () => null; // (only made-up files: no need to shut git in, and a check run in a sandbox can't)
  return P;
}
const put = (P, id, f, text) => { const p = path.join(P.code(id), f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const log = async (P, id) => (await P.git(id, ['log', '--format=%s'])).trim().split('\n');
const clean = async (P, id) => (await P.git(id, ['status', '--porcelain'])).trim();
// As a move does it: the files first, then the versions.
let had = ''; // (where both stood after the last one: only what's new goes)
async function go(A, B, id, move, files) {
  const at = path.join(top, move + '.bundle'), v = await A.inLine(id, () => G.pack(A, id, at, had)), to = fs.existsSync(at) ? at : '';
  ok(v.since === had && !to === (v.head === had), `${move}: more goes than is new`); had = v.head;
  B.take(id, 'w', A.get(id).name);
  for (const f of files) put(B, id, f, fs.readFileSync(path.join(A.code(id), f), 'utf8'));
  const r = await B.inLine(id, () => G.unpack(B, id, to, 'Mac', move, v.head)), one = (await B.git(id, ['rev-parse', 'HEAD'])).trim();
  const again = await B.inLine(id, () => G.unpack(B, id, to, 'Mac', move, v.head)), two = (await B.git(id, ['rev-parse', 'HEAD'])).trim();
  ok(one === two && !again.both, `${move}: done twice, it isn't the same`);
  B.landed(id);
  ok(await clean(B, id) === '', `${move}: files and versions differ: ${await clean(B, id)}`);
  return r;
}
(async () => {
  const A = side('a'), B = side('b'), p = A.add('w', 'Shop'), id = p.id;
  const save = async (P, text) => { put(P, id, 'a.txt', text); await P.inLine(id, () => P.settle(id, text)); };
  await save(A, 'one'); await save(A, 'two'); put(A, id, 'dist/app.js', 'built and kept'); await A.inLine(id, () => A.settle(id, 'three'));
  ok((await G.tracked(A, id)).has('dist') || (await A.git(id, ['ls-files'])).includes('dist') === false, 'a folder in the versions isn’t found');
  ok(!(await go(A, B, id, 'mv000000000001', ['a.txt', 'dist/app.js'])).both, 'new: said as both');
  ok((await log(B, id)).join() === (await log(A, id)).join(), 'new: other versions there');
  await save(B, 'there');
  ok(!(await go(B, A, id, 'mv000000000002', ['a.txt'])).both, 'further on there: said as both');
  ok((await log(B, id)).join() === (await log(A, id)).join(), 'further on there: not the same here');
  await save(A, 'here only');
  const n = (await log(A, id)).length;
  ok(!(await go(B, A, id, 'mv000000000003', [])).both && (await log(A, id)).length === n, 'nothing new there: changed here');
  await save(B, 'b went on'); put(A, id, 'other.txt', 'here'); await A.inLine(id, () => A.settle(id, 'a went on'));
  ok((await go(B, A, id, 'mv000000000004', ['a.txt'])).both, 'both went on: not said');
  const l = (await A.git(id, ['log', '--format=%H'])).trim().split('\n'), theirs = (await B.git(id, ['rev-parse', 'HEAD'])).trim();
  ok(l.includes(theirs), 'both went on: theirs isn’t in it');
  ok(fs.readFileSync(path.join(A.code(id), 'other.txt'), 'utf8') === 'here' && fs.readFileSync(path.join(A.code(id), 'a.txt'), 'utf8') === 'b went on', 'both went on: a file is lost');
  // A key saved once, and taken out again: found in the versions by its name.
  const repo = path.join(top, 'repo'); fs.mkdirSync(repo);
  const git = (...a) => A.run('git', a, null, { cwd: repo, env: { PATH: process.env.PATH, HOME: top, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b' } });
  await git('init', '-q'); fs.writeFileSync(path.join(repo, '.env'), 'made up'); await git('add', '-A'); await git('commit', '-qm', 'x'); await git('rm', '-q', '.env'); await git('commit', '-qm', 'y', '--allow-empty');
  const look = () => G.keysIn(A, [{ dir: path.join(repo, '.git'), at: 'repo' }, { dir: A.gitDir(id), at: 'Shop' }], path.join(top, 'look'));
  const k = await look();
  ok(k.length === 1 && k[0].at === 'repo' && Object.values(k[0].files).join() === '.env', `a key saved earlier: ${JSON.stringify(k)}`);
  await git('gc', '-q'); ok((await look()).length === 1, 'a key saved earlier isn’t found once packed');
  // (by what's in it: another key under the same name is a new one)
  fs.writeFileSync(path.join(repo, '.env'), 'another'); await git('add', '-A'); await git('commit', '-qm', 'z'); ok(Object.keys((await look())[0].files).length === 2, 'another key under the same name isn’t told apart');
  await B.take('p12345678', 'w', 'Off'); B.untake('p12345678'); ok(!B.get('p12345678') && !fs.existsSync(path.join(top, 'b', 'ws', 'Projects', 'Off')), 'called off: something is left');
  if (bad.length) { console.error(bad.join('\n')); process.exitCode = 1; } else console.log('The versions of a move: all right.');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => fs.rmSync(top, { recursive: true, force: true }));
