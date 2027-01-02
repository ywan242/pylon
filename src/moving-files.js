'use strict';
// The files of a move from one Pylon to another (docs/MOVING.md): what's in a folder, with checksums; what stays
// behind, and why; and putting what came in its place, where something may have changed too. No Electron here.
// A folder's list: { files: { <path>: { s: size, h: sha256, m: 0|1 (may be run), l: where a link leads } }, left: [{ p, b: bytes, why }] }.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Fetched or built again there, and for another kind of machine: by the folder's name.
const AGAIN = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.turbo', '.cache', '.parcel-cache', '.gradle', '.tox', '.pytest_cache', '.mypy_cache', 'DerivedData']);
// Built, when what it's built from stands beside it.
const BUILT = new Set(['dist', 'build', 'out', 'target', 'coverage']);
const SOURCES = ['package.json', 'Cargo.toml', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'pyproject.toml', 'setup.py', 'CMakeLists.txt', 'Makefile'];
// What may hold a key or a sign-in: never goes by itself, and is named.
const KEYS = [/^\.env(\..*)?$/i, /\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk)$/i, /^id_(rsa|ed25519|ecdsa|dsa)$/i, /^\.(npmrc|netrc|pypirc|git-credentials|pgpass|htpasswd)$/i,
  /^(credentials|auth|\.credentials)(\.json)?$/i, /^(service[-_]?account|client_secret).*\.json$/i, /^cookies(\.(txt|sqlite|json))?$/i];
const FINE = /^\.env\.(example|sample|template)$/i;
const SKIP = new Set(['.DS_Store', '.localized', 'Thumbs.db']);
const mayHoldKey = (n) => !FINE.test(n) && KEYS.some((r) => r.test(n));
// A repository's settings may have a password in an address, or a header that signs in.
const keyInConfig = (s) => /:\/\/[^/\s@]+@/.test(s.replace(/:\/\/git@/g, '://')) || /extraheader|^\s*(password|token|helper)\s*=/im.test(s);

const hashOf = (b) => crypto.createHash('sha256').update(b).digest('hex');
const RD = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
// A file's checksum and size, read piece by piece, never through a link.
async function sumFile(p) {
  const f = await fs.promises.open(p, RD);
  try {
    const st = await f.stat();
    if (!st.isFile()) throw new Error('not a file');
    const h = crypto.createHash('sha256'), b = Buffer.allocUnsafe(1 << 20);
    let n = 0;
    for (;;) { const r = await f.read(b, 0, b.length, n); if (!r.bytesRead) break; h.update(b.subarray(0, r.bytesRead)); n += r.bytesRead; }
    return { s: n, h: h.digest('hex'), m: st.mode & 0o100 ? 1 : 0 };
  } finally { await f.close(); }
}
async function bytesIn(dir) {
  let n = 0;
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += await bytesIn(p); else if (e.isFile()) n += await fs.promises.lstat(p).then((s) => s.size, () => 0);
  }
  return n;
}

// o.kept(rel): that folder is in the project's versions, so it goes though it looks built.
// o.skip(rel, isDir): not looked at, and not named (it goes another way). o.only: just these paths in it.
async function list(root, o = {}) {
  const files = {}, left = [];
  const leave = (p, b, why) => left.push({ p, b, why });
  const one = async (rel, e) => {
    const p = path.join(root, rel), n = path.basename(rel);
    if (SKIP.has(n) || (o.skip && o.skip(rel, e.isDirectory()))) return;
    if (e.isSymbolicLink()) {
      const to = await fs.promises.readlink(p), at = path.normalize(path.join(path.dirname(rel), to));
      if (path.isAbsolute(to) || at === '..' || at.startsWith('../')) leave(rel, 0, 'link'); // (leads out of the folder: there it would lead elsewhere)
      else files[rel] = { s: 0, h: hashOf('link ' + to), m: 0, l: to };
      return;
    }
    if (e.isDirectory()) {
      if (AGAIN.has(n) && !(o.kept && o.kept(rel))) { leave(rel, await bytesIn(p), 'again'); return; }
      if (BUILT.has(n) && !o.all && SOURCES.some((x) => fs.existsSync(path.join(path.dirname(p), x))) && !(o.kept && o.kept(rel))) { leave(rel, await bytesIn(p), 'again'); return; }
      await walk(rel);
      return;
    }
    if (!e.isFile()) { leave(rel, 0, 'other'); return; }
    const size = await fs.promises.lstat(p).then((s) => s.size, () => 0);
    if (mayHoldKey(n)) { leave(rel, size, 'key'); return; }
    if (n === 'config' && /(^|\/)\.git(\/modules\/.*)?$/.test(path.dirname(rel)) && keyInConfig(await fs.promises.readFile(p, 'utf8').catch(() => ''))) { leave(rel, size, 'key'); return; }
    if (o.quick) { files[rel] = { s: size, h: '', m: 0 }; return; } // (only how much it is)
    try { files[rel] = await sumFile(p); } catch (x) { leave(rel, size, 'unread'); }
  };
  const walk = async (rel) => {
    for (const e of (await fs.promises.readdir(path.join(root, rel), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) await one(rel ? path.join(rel, e.name) : e.name, e);
  };
  if (o.only) {
    for (const rel of o.only) { const st = await fs.promises.lstat(path.join(root, rel)).catch(() => null); if (st) await one(rel, st); }
  } else if (await fs.promises.lstat(root).then((s) => s.isDirectory(), () => false)) await walk('');
  return { files, left };
}

/* ---------- Putting in place ---------- */
// Each file: as it was when both sides last had the same (base), as it is here, as it came. Changed on one side: that one.
// On both: the one here stays, and the other stands beside it. → [{ do: 'put'|'beside'|'gone', p, to }]
// left: what the other side left behind, which says nothing of whether it's still there.
function plan(here, came, base, left, from) {
  const out = [], under = (p) => (left || []).some((x) => p === x.p || p.startsWith(x.p + '/'));
  const repo = (p) => { const m = /^(.*?\/)?\.git(?=\/)/.exec(p); return m ? m[0] : ''; }, repos = new Map();
  for (const p of new Set([...Object.keys(came), ...Object.keys(base)])) {
    const r = repo(p);
    if (r) { repos.set(r, (repos.get(r) || []).concat(p)); continue; }
    const L = (here[p] || {}).h, I = (came[p] || {}).h, B = (base[p] || {}).h;
    if (L === I || I === B || (!I && under(p))) continue;
    if (L === B) out.push(I ? { do: 'put', p, to: p } : { do: 'gone', p });
    else if (!I) continue; // gone there, changed here
    else if (!L) out.push({ do: 'put', p, to: p });
    else out.push({ do: 'beside', p, to: '' });
  }
  // A git repository is one thing: half of each would be neither.
  const loose = (p) => /\/(index|FETCH_HEAD|ORIG_HEAD|COMMIT_EDITMSG|gc\.log)$|\/logs\//.test(p); // (git writes these when it's only looked at)
  for (const [r, l] of repos) {
    const inHere = Object.keys(here).filter((p) => p.startsWith(r + '/')), all = [...new Set(l.concat(inHere))], differ = (a, b) => all.some((p) => !loose(p) && (a[p] || {}).h !== (b[p] || {}).h);
    if (!differ(came, base) || !differ(came, here)) continue;
    if (!inHere.length || !differ(here, base)) for (const p of all) { if (came[p]) { if ((here[p] || {}).h !== came[p].h) out.push({ do: 'put', p, to: p }); } else if (here[p] && !under(p)) out.push({ do: 'gone', p }); }
    else for (const p of all) if (came[p]) out.push({ do: 'put', p, to: `${r} (from ${from})${p.slice(r.length)}`, repo: r });
  }
  // A name for what stands beside: one that isn't taken, here or by what comes.
  const taken = new Set([...Object.keys(here), ...Object.keys(came)].map((x) => x.toLowerCase()));
  for (const x of out) if (x.do === 'beside') {
    const e = path.extname(x.p), b = x.p.slice(0, x.p.length - e.length);
    for (let n = 1; !x.to; n++) { const t = `${b} (from ${from}${n > 1 ? ' ' + n : ''})${e}`; if (!taken.has(t.toLowerCase())) { taken.add(t.toLowerCase()); x.to = t; } }
  }
  return out;
}

// Folders only, from root down: what's in the way of one (a file, a link) goes aside first.
function folder(root, rel, aside) {
  let at = root;
  fs.mkdirSync(root, { recursive: true });
  for (const s of rel.split('/').filter((x) => x && x !== '.')) {
    if (s === '..') throw new Error('Not a path in the folder.');
    at = path.join(at, s);
    let st = null;
    try { st = fs.lstatSync(at); } catch (e) { /* new */ }
    if (st && !st.isDirectory()) { aside(path.relative(root, at)); st = null; }
    if (!st) fs.mkdirSync(at);
  }
}
const safe = (p) => typeof p === 'string' && !!p && !path.isAbsolute(p) && !p.includes('\0') && !p.split('/').some((x) => x === '..' || x === '.' || x === '');

// What came, put in root. blob(h) → the file it's kept in. asideDir: what was there goes here, under the same path.
// Done again after it was cut off, it ends the same: what's in place already is left.
async function put(root, steps, came, blob, asideDir, priv, off) {
  const aside = (rel) => {
    const from = path.join(root, rel);
    let to = path.join(asideDir, rel);
    try { fs.lstatSync(from); } catch (e) { return; }
    for (let n = 2; ; n++) { try { fs.lstatSync(to); to = path.join(asideDir, `${rel} ${n}`); } catch (e) { break; } }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try { fs.renameSync(from, to); } catch (e) { if (e.code !== 'EXDEV') throw e; fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true }); fs.rmSync(from, { recursive: true }); }
  };
  let n = 0;
  for (const x of steps) {
    if (++n % 50 === 0) await new Promise((r) => setImmediate(r)); // (Pylon goes on meanwhile)
    if (off && off()) return;
    if (!safe(x.p) || (x.to && !safe(x.to))) throw new Error(`Not a path in the folder: ${x.p}`);
    if (x.do === 'gone') { const d = await sumAt(path.join(root, x.p)); if (d) aside(x.p); continue; }
    const f = came[x.p], to = path.join(root, x.to);
    if (await sumAt(to) === f.h) continue;
    folder(root, path.dirname(x.to), aside);
    if (f.l !== undefined) {
      if (path.isAbsolute(f.l) || path.normalize(path.join(path.dirname(x.to), f.l)).startsWith('..')) continue;
      aside(x.to); fs.symlinkSync(f.l, to); continue;
    }
    const tmp = path.join(path.dirname(to), `.moving-${crypto.randomBytes(6).toString('hex')}`);
    try {
      await fs.promises.copyFile(blob(f.h), tmp, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
      fs.chmodSync(tmp, priv ? 0o600 : f.m ? 0o755 : 0o644);
      aside(x.to);
      fs.renameSync(tmp, to);
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  }
}
// Called off: what put brought is taken out again where it's still as it came, and what was there comes back.
async function undo(root, steps, came, asideDir) {
  for (const x of steps.slice().reverse()) {
    const at = path.join(root, x.to || x.p), was = path.join(asideDir, x.to || x.p);
    if (x.do !== 'gone') { const now = await sumAt(at); if (now && now !== came[x.p].h) continue; fs.rmSync(at, { force: true }); }
    if (!fs.existsSync(at) && await sumAt(was)) { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.cpSync(was, at, { recursive: true, verbatimSymlinks: true }); }
    for (let d = path.dirname(at); d.length > root.length; d = path.dirname(d)) { try { fs.rmdirSync(d); } catch (e) { break; } } // (folders it made, when nothing's in them)
  }
}
async function sumAt(p) {
  let st;
  try { st = await fs.promises.lstat(p); } catch (e) { return ''; }
  if (st.isSymbolicLink()) return hashOf('link ' + await fs.promises.readlink(p));
  return st.isFile() ? sumFile(p).then((x) => x.h, () => 'unread') : 'folder';
}

const bytes = (files) => Object.values(files).reduce((n, f) => n + f.s, 0);
const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

module.exports = { list, plan, put, undo, sumFile, sumAt, bytes, size, safe, mayHoldKey, hashOf, AGAIN };
