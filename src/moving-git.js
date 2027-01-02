'use strict';
// The history of a project's Code, and of repositories in an agent's folder, when they move to another Pylon
// (docs/MOVING.md). No Electron here. P: the projects (src/projects.js), which runs git shut in to a project.
const fs = require('fs');
const path = require('path');
const KEEP = require('./keep');
const GIT = require('./git');
const F = require('./moving-files');

const yes = (p) => p.then(() => true, (e) => { if (e.code === 1) return false; throw e; });

// The repositories in a part's files, and Pylon's own versions: where a name that says it holds a key was ever in one.
// Its objects are read from an empty repository made for it (tmp), so nothing in its own settings is run.
// → [{ at: which, files: { the file's own number (git's): name } }]
async function keysIn(P, repos, tmp) {
  const out = [], env = await P.o.env(), bin = GIT.own() || GIT.find(env.PATH);
  if (!bin || !repos.length) return out;
  fs.mkdirSync(tmp, { recursive: true });
  for (const r of repos) {
    const objects = path.join(r.dir, 'objects');
    if (!fs.existsSync(objects) || objects.includes(':')) continue;
    const heads = refsOf(r.dir);
    if (!heads.length) continue;
    const at = fs.mkdtempSync(path.join(tmp, 'look-'));
    const rules = P.o.closed ? { closed: P.o.closed().map(KEEP.real), open: [KEEP.real(at), KEEP.real(r.dir)], writes: [KEEP.real(at)] } : null;
    const git = (args, input, more) => P.run(bin, args, rules, { cwd: at, maxBuffer: 1e9, timeout: 600000, env: Object.assign({ PATH: env.PATH, HOME: at, GIT_DIR: at, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'en_US.UTF-8' }, more) }, input);
    try {
      await git(['init', '-q', '--bare', '--template=', at]);
      const all = await git(['-c', 'core.quotePath=false', 'rev-list', '--objects', '--ignore-missing', '--stdin'], heads.join('\n') + '\n', { GIT_ALTERNATE_OBJECT_DIRECTORIES: objects });
      const files = {};
      for (const l of all.split('\n')) { const i = l.indexOf(' '), p = i < 0 ? '' : l.slice(i + 1); if (p && F.mayHoldKey(path.basename(p))) files[l.slice(0, i)] = p; }
      if (Object.keys(files).length) out.push({ at: r.at, files });
    } finally { fs.rmSync(at, { recursive: true, force: true }); }
  }
  return out;
}
// What a repository's branches and tags stand at, read as files.
function refsOf(dir) {
  const out = new Set(), add = (s) => { if (isSha(s)) out.add(s); };
  const plain = (p) => { try { const st = fs.lstatSync(p); return st.isFile() && st.size < 50e6 ? fs.readFileSync(p, 'utf8') : ''; } catch (e) { return ''; } };
  add(plain(path.join(dir, 'HEAD')).trim());
  for (const l of plain(path.join(dir, 'packed-refs')).split('\n')) add(l.replace(/^\^/, '').split(' ')[0]);
  for (const l of plain(path.join(dir, 'logs', 'stash')).concat('\n', plain(path.join(dir, 'logs', 'refs', 'stash'))).split('\n')) add(l.split(' ')[1] || '');
  const walk = (d) => { let l = []; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; } for (const e of l) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else add(plain(p).trim()); } };
  walk(path.join(dir, 'refs'));
  return [...out];
}

// The folders that only look built, but have files in the project's versions: they go, or it would look as if they were deleted.
async function tracked(P, id) {
  const out = new Set();
  for (const f of (await P.git(id, ['ls-files', '-z'])).split('\0')) for (let d = path.dirname(f); d !== '.' && !out.has(d); d = path.dirname(d)) out.add(d);
  return out;
}
// Code as it is now, kept as a version, and its versions in one file: all, or those after `since`, which the other side has (none
// after it: no file). In the project's line (inLine). → { head, since }
async function pack(P, id, to, since) {
  await P.settle(id, 'Not known');
  const head = (await P.git(id, ['rev-parse', 'HEAD'])).trim();
  since = await has(P, id, since) && await within(P, id, since, head) ? since : '';
  if (since === head) return { head, since };
  const at = path.join(P.gitDir(id), 'moving.bundle');
  try {
    await P.git(id, ['bundle', 'create', '-q', at, 'HEAD', ...(since ? ['^' + since] : [])]);
    fs.copyFileSync(at, to);
  } finally { fs.rmSync(at, { force: true }); }
  return { head, since };
}
const isSha = (s) => /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(s || '');
const has = (P, id, c) => (isSha(c) ? P.git(id, ['cat-file', '-e', `${c}^{commit}`]).then(() => true, () => false) : Promise.resolve(false));
const within = (P, id, a, b) => yes(P.git(id, ['merge-base', '--is-ancestor', a, b]));
// Those versions, here, once the files are in place. Ours are in theirs: on from theirs. Theirs in ours: nothing to do. Both went on:
// one more, on top of both. What the files have beyond that is a version of its own. Done twice, it ends the same. In its line.
// from: their file, or '' when there's nothing after what's here (head: where they stand).
async function unpack(P, id, from, name, move, head) {
  await P.ready(id);
  const at = path.join(P.gitDir(id), 'moving.bundle');
  let theirs = head || '';
  if (from) try {
    fs.copyFileSync(from, at);
    theirs = (await P.git(id, ['bundle', 'unbundle', at])).trim().split(/\s/)[0];
  } finally { fs.rmSync(at, { force: true }); }
  if (!await has(P, id, theirs)) throw new Error('The project’s versions didn’t arrive whole.');
  await P.git(id, ['update-ref', `refs/moves/${move}`, theirs]);
  const ours = await P.git(id, ['rev-parse', '--verify', '--quiet', 'HEAD']).then((s) => s.trim(), () => '');
  let both = false;
  if (!ours || (ours !== theirs && await within(P, id, ours, theirs))) { await P.git(id, ['update-ref', 'HEAD', theirs]); await P.git(id, ['read-tree', theirs]); }
  else if (!(await within(P, id, theirs, ours))) {
    both = true;
    await P.gather(id);
    const tree = (await P.git(id, ['write-tree'])).trim();
    const c = (await P.git(id, ['-c', 'user.name=Pylon', '-c', 'user.email=versions@pylon.local', 'commit-tree', tree, '-p', ours, '-p', theirs, '-F', '-'], `Brought together with ${name}\n\n`)).trim();
    await P.git(id, ['update-ref', 'HEAD', c, ours]);
  }
  if (await P.stage(id)) await P.commit(id, 'Pylon', `Brought from ${name}`, '');
  P.seen.delete(id);
  return { both };
}

module.exports = { keysIn, tracked, pack, unpack, has };
