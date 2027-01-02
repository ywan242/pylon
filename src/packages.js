'use strict';
// The packages (node_modules) of a Pylon run from its source, when an update or an undo asks for others than those there.
// The new ones are made apart: a copy of those in use (the disk keeps only what differs), npm install in it. Only once
// that's whole do the two folders change places, so whatever goes wrong before leaves the Pylon in use as it was.
// Those from before are kept until the update has stood: when it's taken back (src/boot.js), or Pylon ends between the
// packages and the code, the next start finds them (atStart).
// A new Electron doesn't go in this way: Pylon runs from it, and Pylon.app holds a copy of it that npm doesn't touch.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const ORDER = require('./memory-order');

// Takes a folder away. Electron's own fs takes its default_app.asar for a folder and leaves it there; the next copy would then land inside what's left.
const away = (dir) => (process.versions.electron ? require('original-fs') : fs).promises.rm(dir, { recursive: true, force: true }).catch((e) => console.error('Packages:', e.message));

const APART = '.packages'; // beside node_modules, on the same disk: new/ while it's made, old/ those from before
const ELECTRON = 'node_modules/electron';
const parse = (text) => { try { return JSON.parse(text); } catch (e) { return null; } };
const read = (f) => { try { return parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const real = (d) => { try { return fs.realpathSync(d); } catch (e) { return d; } };
const isThere = (f) => { try { fs.lstatSync(f); return true; } catch (e) { return false; } };
const at = (root) => ({ mods: path.join(root, 'node_modules'), apart: path.join(root, APART), next: path.join(root, APART, 'new'), old: path.join(root, APART, 'old', 'node_modules') });

// What a folder of packages lacks for this package-lock.json: where they'd be, [] when it has all. Asked of the packages
// themselves: npm's own list of them (.package-lock.json) is only what npm meant to put there, and npm install
// --package-lock-only in a builder's copy writes it anew through the link. That list tells two of one version apart.
// An optional one may be missing, as npm leaves one that isn't for this computer or didn't build; but not one that is for it
// and that was, the lock of the code in use, didn't ask for yet. One more than asked for is no lack, unless it sits
// inside another package, which would then take that one.
const fits = (w) => !w.libc && [[w.os, process.platform], [w.cpu, process.arch]].every(([l, me]) => { const a = [].concat(l || []), yes = a.filter((x) => x[0] !== '!'); return !a.includes('!' + me) && (!yes.length || yes.includes(me) || yes.includes('any')); });
function lacks(lock, mods, was) {
  const want = lock.packages || {}, list = (read(path.join(mods, '.package-lock.json')) || {}).packages || {}, plain = (v) => String(v || '').replace(/^[v=\s]+/, '');
  const out = [];
  for (const [k, w] of Object.entries(want)) {
    if (!k || w.link) continue;
    const has = read(path.join(mods, k.slice(13), 'package.json')), h = has && list[k] && list[k].version === has.version ? list[k] : {}; // (a list that says another version is wrong about this one)
    if (!has) { if (!(w.optional || w.devOptional) || (was && !(was.packages || {})[k] && fits(w))) out.push(k); continue; }
    if (plain(has.version) !== plain(w.version) || (w.integrity && h.integrity ? h.integrity !== w.integrity : !!w.resolved && !!h.resolved && h.resolved !== w.resolved)) out.push(k);
  }
  for (const k of Object.keys(list)) { const i = k.lastIndexOf('/node_modules/'); if (i > 0 && !want[k] && want[k.slice(0, i)] && isThere(path.join(mods, k.slice(13)))) out.push(k); }
  return out;
}
const inUse = (root) => read(path.join(root, 'package-lock.json')) || {};
const some = (l) => l.slice(0, 5).map((k) => k.slice(k.lastIndexOf('node_modules/') + 13)).join(', ') + (l.length > 5 ? ` and ${l.length - 5} more` : '');

// Whether the packages for this code can go in, before anybody is asked: → what's lacking, [] for nothing to do. Throws why not.
// pkg, lock: the words of its package.json and package-lock.json.
function look(root, pkg, lock) {
  const { mods } = at(root), p = parse(pkg), l = parse(lock);
  if (!p) throw new Error('package.json can’t be read, so its packages can’t be put in.');
  if (!l || !l.packages) throw new Error('package-lock.json is missing or can’t be read, so its packages can’t be put in. npm install --package-lock-only makes it: commit it too.');
  const top = l.packages[''] || {}, same = (k) => { const a = p[k] || {}, b = top[k] || {}; return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((n) => a[n] === b[n]); };
  if (!['dependencies', 'devDependencies', 'optionalDependencies'].every(same)) throw new Error('package.json and package-lock.json ask for different packages. npm install --package-lock-only sets that right: commit package-lock.json too.');
  const need = lacks(l, mods, inUse(root));
  const has = (read(path.join(mods, 'electron', 'package.json')) || {}).version || '', want = (l.packages[ELECTRON] || {}).version || '';
  if (want && want !== has) {
    const app = path.resolve(process.execPath, '..', '..', '..'), dir = /\/Pylon\.app$/.test(app) ? path.dirname(app) : '', q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
    throw new Error(`This needs Electron ${want}, and Pylon runs on ${has || 'none'}. That can’t change while Pylon is open, so nothing was changed. Quit Pylon, run this in Terminal, open Pylon and update again:\ncd ${q(root)} && rm -f node_modules/.package-lock.json && npm install --no-save electron@${want} && node node_modules/electron/install.js${dir ? ` && zsh scripts/make-app.sh ${q(dir)}` : ''}`);
  }
  if (need.length && isThere(mods) && fs.lstatSync(mods).isSymbolicLink()) throw new Error(`The packages here are another Pylon’s (${fs.realpathSync(mods)}), so they stay as they are. Missing: ${some(need)}.`);
  return need;
}

// npm as the user's own shell finds it: opened from the Dock, Pylon doesn't have its PATH.
async function npm(args, cwd, loginEnv) {
  const own = await Promise.resolve(loginEnv ? loginEnv() : null).catch(() => null) || {};
  const PATH = [own.PATH, process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(':');
  return new Promise((resolve) => execFile(...ORDER.command(['npm', args]), { cwd, timeout: 5 * 60 * 1000, maxBuffer: 16 * 1024 * 1024, env: Object.assign({}, process.env, { PATH }) }, (err, out, errOut) => {
    const said = String(errOut || '').split('\n').map((x) => x.replace(/^npm (error|ERR!) ?/, '').trim()).filter((x) => x && !/^npm warn|complete log of this run|^\/.*\.log$/i.test(x));
    // (127 is also npm's own, when a package's script calls a program that isn't there: then npm says so.)
    const none = err && (err.code === 'ENOENT' || (err.code === 127 && !/^npm (error|ERR!)/m.test(errOut)));
    resolve({ ok: !err, why: !err ? '' : none ? 'npm isn’t there. Install Node.js, then update again.' : err.killed ? 'npm took over 5 minutes.' : said.slice(0, 8).join('\n') || err.message });
  }));
}
const copy = (from, to) => new Promise((yes, no) => execFile('/bin/cp', [process.platform === 'darwin' ? '-Rcp' : '-a', from, to], { timeout: 5 * 60 * 1000 }, (e, out, err) => (e ? no(new Error(String(err || e.message).trim().split('\n')[0])) : yes())));

// Makes the packages this code asks for, apart. → null when those there will do, else { in(), back() }: in() puts them in
// place at once, back() takes that back, drop() throws them away unused; without: the
// optional ones npm left out, in words }. Throws why it can't be, with nothing changed.
let busy = false; // one at a time; stays on once they're in, as Pylon closes then
async function ready(root, pkg, lock, loginEnv) {
  const need = look(root, pkg, lock);
  if (!need.length) return null;
  if (busy) throw new Error('Another update is putting in its packages. Update again once that’s done.');
  busy = true;
  const { mods, next, old } = at(root), made = path.join(next, 'node_modules');
  let without = '';
  const clear = () => away(next);
  const drop = async () => { await clear(); busy = false; };
  try {
    await clear();
    fs.mkdirSync(next, { recursive: true });
    if (fs.existsSync(mods)) await copy(mods, made);
    // What's to change is taken out, npm's list too: npm then looks at the folders, and gets what isn't there.
    for (const k of need.map((x) => x.slice(13)).concat('.package-lock.json')) fs.rmSync(path.join(made, k), { recursive: true, force: true });
    fs.writeFileSync(path.join(next, 'package.json'), pkg);
    fs.writeFileSync(path.join(next, 'package-lock.json'), lock);
    if (fs.existsSync(path.join(root, '.npmrc'))) fs.copyFileSync(path.join(root, '.npmrc'), path.join(next, '.npmrc'));
    const r = await npm(['install', '--include=dev', '--no-audit', '--no-fund'], next, loginEnv);
    if (!r.ok) throw new Error(r.why);
    const left = lacks(parse(lock), made);
    if (left.length) throw new Error(`npm finished, but these are still missing: ${some(left)}.`);
    without = some(lacks(parse(lock), made, inUse(root)));
  } catch (e) { await drop(); throw new Error(`The packages it needs couldn’t be put in, so nothing was changed. npm install:\n${e.message}`); }
  const swap = (from, to) => { // mods goes to `to`, `from` takes its place; or nothing moves
    const had = isThere(mods);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (had) fs.renameSync(mods, to);
    try { fs.renameSync(from, mods); } catch (e) { if (had) fs.renameSync(to, mods); throw e; }
  };
  return {
    in() { fs.rmSync(path.dirname(old), { recursive: true, force: true }); swap(made, old); },
    async back() { try { if (isThere(old)) swap(old, made); } finally { await drop(); } },
    drop, without,
  };
}

// First thing at a start, before anything asks for a package: the code is from before an update and the packages aren't.
// Those from before are still there: they go back when they fit it better. (Not only when they lack nothing: a new Electron,
// put in by hand before the update, is in both.) With none in place, Pylon ended between the two: they go back anyway.
function atStart(dir) {
  const root = real(dir);
  const { mods, apart, old } = at(root);
  if (!isThere(old)) return;
  try {
    const lock = read(path.join(root, 'package-lock.json'));
    const there = isThere(mods);
    if (there && (!lock || lacks(lock, old).length >= lacks(lock, mods).length)) return;
    if (there) fs.renameSync(mods, path.join(apart, `off-${process.pid}`));
    fs.renameSync(old, mods);
    console.error('Packages: those from before the update are back');
  } catch (e) { console.error('Packages:', e.message); }
}
// Pylon is up and stays: what was kept for going back isn't needed.
const stood = async (dir) => busy ? null : away(path.join(real(dir), APART));

module.exports = { look, ready, atStart, stood, lacks, APART, npm };
