'use strict';
// Pylon's own file access, kept out of closed places. Agents write in their workspace's folder and
// the connections' folders, and Pylon reads and writes there for them (a note, a design, a memo):
// a link an agent put there must not take Pylon where the agent itself may not go (Pylon's data,
// its SSH sessions, another workspace). So a path that leads into a closed place only through a
// link is refused, wherever in Pylon it's opened; one that's written as being there works as ever.
// What's checked is what's used, not its path: an agent can swap a file or a folder in between (src/held.js).
// Set up once, at the start of main.js; zones come when they're known (main.js). Not covered: what only looks (stat, exists,
// watch), and what other programs Pylon runs open themselves.
const path = require('path');
const { real, within } = require('./keep');
const HELD = require('./held');

let zones = () => [];
let known = null, at = 0, busy = false;
// Each: { dir, raw: as it's written, real: where it is, but: folders in it that are open, only: closed just to links that
// lie in these folders, view: only writing is closed }.
function list() {
  if (!known || Date.now() - at > 2000) {
    busy = true;
    try { known = zones().map((z) => ({ raw: path.resolve(z.dir), real: real(z.dir), but: (z.but || []).map(real), only: z.only && z.only.map(real).concat(z.only), view: !!z.view })); at = Date.now(); } finally { busy = false; }
  }
  return known;
}
const inside = (p, z) => within(p, z.real) && !z.but.some((b) => within(p, b));
// The closed place a path leads to only by a link, if any. there: where it was found to lead.
function strays(file, there, writing) {
  if (busy || typeof file !== 'string') return null;
  const said = path.resolve(file), to = there || real(said);
  if (to === said) return null;
  return list().find((z) => inside(to, z) && (writing || !z.view) && (!z.only || z.only.some((d) => within(said, d))) && !within(said, z.raw) && !within(said, z.real)) || null;
}
function check(file, there, writing) {
  if (strays(file, there, writing)) throw Object.assign(new Error(`${file} is a link to a place that's closed to agents, so Pylon doesn't open it.`), { code: 'EACCES', path: file, refused: true });
}
const str = (p) => (typeof p === 'string' ? p : Buffer.isBuffer(p) ? p.toString() : p instanceof URL && p.protocol === 'file:' ? require('url').fileURLToPath(p) : '');

// Electron's own archives: read by Electron, not from a file there.
const packed = (p) => p.includes('.asar') && !!process.resourcesPath && within(path.resolve(p), process.resourcesPath);

function install(fs) {
  if (fs.__guarded) return;
  Object.defineProperty(fs, '__guarded', { value: true });
  const C = fs.constants, as = (x) => Object.create(null, Object.getOwnPropertyDescriptors(x)), E = as(fs), EP = as(fs.promises), O = as(HELD.plain(fs)), P = as(HELD.plain(fs).promises), { told, byFd, flagsOf, MAC } = HELD;
  // E, EP: as they were, for what's off. O, P: the same without Electron's .asar, to which an app in the user's folder is a folder.
  const off = (p) => !p || busy || packed(p); // (a number or a file already open: checked when it was opened)
  const look = (p, writing) => (to) => check(p, to, writing);
  const open = (p, flags, mode) => HELD.open(p, flags, mode, look(p, typeof flags === 'string' ? flags !== 'r' : !!(flags & (3 | C.O_CREAT | C.O_TRUNC))));
  const flagOf = (o, usual) => (o && typeof o === 'object' && o.flag) || usual, modeOf = (o) => (o && typeof o === 'object' && o.mode !== undefined ? o.mode : 0o666);
  // Each with its own way of waiting: now, as a promise, or with a callback.
  const cbOf = (more) => { const cb = more[more.length - 1]; if (typeof cb !== 'function') throw new TypeError('The "cb" argument must be of type function.'); return cb; };
  const later = (p, go, more) => { const cb = cbOf(more); let r; try { r = go(); } catch (e) { process.nextTick(cb, e); return; } process.nextTick(cb, null, r); };

  // Its number was gone, as it was just renamed or replaced: from the start, a few times.
  const swapped = (e, n, p) => HELD.again(e.code === 'ENOENT' && !e.refused ? Object.assign(e, { code: 'ELOOP' }) : e, n, p);

  // What's read or written whole: opened here, then done by its number.
  for (const [name, usual] of [['readFile', 'r'], ['writeFile', 'w'], ['appendFile', 'a']]) {
    const at = (more) => (usual === 'r' ? more[0] : more[1]), get = (p, more) => {
      const fd = open(p, flagOf(at(more), usual), modeOf(at(more)));
      if (usual === 'r' && O.fstatSync(fd).isDirectory()) { O.closeSync(fd); throw HELD.refuse('EISDIR', p, 'is a folder, not a file.'); } // (by its number Node gives '')
      return fd;
    };
    fs[`${name}Sync`] = function guarded(f, ...more) {
      const p = str(f);
      if (off(p)) return E[`${name}Sync`].call(this, f, ...more);
      const fd = get(p, more);
      try { return O[`${name}Sync`].call(this, fd, ...more); } finally { O.closeSync(fd); }
    };
    fs[name] = function guarded(f, ...more) {
      const p = str(f), cb = cbOf(more);
      if (off(p)) return E[name].call(this, f, ...more);
      let fd;
      try { fd = get(p, more.slice(0, -1)); } catch (e) { process.nextTick(cb, e); return undefined; }
      return O[name].call(this, fd, ...more.slice(0, -1), (...r) => { O.closeSync(fd); cb(...r); });
    };
    fs.promises[name] = async function guarded(f, ...more) {
      const p = str(f);
      if (off(p)) return EP[name](f, ...more);
      const fd = get(p, more);
      try { return await new Promise((done, no) => { O[name](fd, ...more, (e, r) => (e ? no(e) : done(r))); }); } finally { O.closeSync(fd); }
    };
  }
  fs.openSync = function openSync(f, flags, mode) { const p = str(f); return off(p) ? E.openSync(f, flags, mode) : open(p, flags, mode); };
  fs.open = function guarded(f, ...more) { const p = str(f); return off(p) ? E.open(f, ...more) : later(p, () => open(p, ...more.slice(0, -1)), more); }; // (streams open with it)
  fs.promises.open = async function guarded(f, flags, mode) {
    const p = str(f);
    if (off(p)) return EP.open(f, flags, mode);
    const made = C.O_CREAT | C.O_EXCL | C.O_TRUNC;
    for (let n = 0; ; n++) {
      const fd = open(p, flags, mode);
      try { return await EP.open(byFd(fd, p), flagsOf(flags) & ~made & ~C.O_NOFOLLOW); } catch (e) { swapped(e, n, p); } finally { O.closeSync(fd); }
    }
  };
  fs.truncateSync = function truncateSync(f, n) { const p = str(f); if (off(p)) return E.truncateSync(f, n); const fd = open(p, 'r+'); try { return O.ftruncateSync(fd, n); } finally { O.closeSync(fd); } };

  // A folder's list. Each in it says the folder that was asked for.
  const names = (p, at, l) => { for (const x of l) if (x && typeof x.parentPath === 'string') x.parentPath = p + x.parentPath.slice(at.length); return l; };
  fs.readdirSync = function readdirSync(f, ...more) {
    const p = str(f);
    if (off(p)) return E.readdirSync(f, ...more);
    const d = HELD.list(p, look(p));
    try { return names(p, d.at, O.readdirSync(d.at, ...more)); } catch (e) { throw told(e, d.at, p); } finally { d.end(); }
  };
  fs.promises.readdir = async function guarded(f, ...more) {
    const p = str(f);
    if (off(p)) return EP.readdir(f, ...more);
    const d = HELD.list(p, look(p));
    try { return names(p, d.at, await P.readdir(d.at, ...more)); } catch (e) { throw told(e, d.at, p); } finally { d.end(); }
  };
  fs.readdir = function guarded(f, ...more) { const p = str(f), cb = cbOf(more); if (off(p)) return E.readdir(f, ...more); fs.promises.readdir(p, ...more.slice(0, -1)).then((l) => process.nextTick(cb, null, l), (e) => process.nextTick(cb, e)); return undefined; };

  // By name, in a folder that's held: a link there counts as itself.
  const held = (p) => HELD.place(p, true, look(p, true));
  for (const n of ['rmSync', 'unlinkSync', 'rmdirSync']) {
    const gone = (e, o) => n === 'rmSync' && o && o.force && e.code === 'ENOENT', name = n.slice(0, -4);
    fs[n] = function guarded(f, ...more) {
      const p = str(f);
      if (off(p)) return E[n](f, ...more);
      let s;
      try { s = held(p); } catch (e) { if (gone(e, more[0])) return undefined; throw e; }
      try { return O[n](s.at, ...more); } catch (e) { throw told(e, s.at, p); } finally { s.end(); }
    };
    fs.promises[name] = async function guarded(f, ...more) {
      const p = str(f);
      if (off(p)) return EP[name](f, ...more);
      let s;
      try { s = held(p); } catch (e) { if (gone(e, more[0])) return undefined; throw e; }
      try { return await P[name](s.at, ...more); } catch (e) { throw told(e, s.at, p); } finally { s.end(); }
    };
  }
  fs.renameSync = function renameSync(a, b) {
    const p = str(a), q = str(b);
    if (off(p) || off(q)) return E.renameSync(a, b);
    const s = held(p);
    try { const t = held(q); try { return O.renameSync(s.at, t.at); } catch (e) { throw told(told(e, s.at, p), t.at, q); } finally { t.end(); } } finally { s.end(); }
  };
  fs.promises.rename = async (a, b) => fs.renameSync(a, b);
  fs.symlinkSync = function symlinkSync(to, f, ...more) { const p = str(f); if (off(p)) return E.symlinkSync(to, f, ...more); const s = held(p); try { return O.symlinkSync(to, s.at, ...more); } catch (e) { throw told(e, s.at, p); } finally { s.end(); } };
  const mkdir = (p, mode) => { const s = held(p); try { O.mkdirSync(s.at, mode === undefined ? {} : { mode }); } catch (e) { throw told(e, s.at, p); } finally { s.end(); } };
  const isDir = (p) => { const s = O.statSync(p, { throwIfNoEntry: false }); return !!s && s.isDirectory(); };
  fs.mkdirSync = function mkdirSync(f, o) {
    const p = str(f), deep = !!o && typeof o === 'object' && o.recursive, mode = o && typeof o === 'object' ? o.mode : o;
    if (off(p)) return E.mkdirSync(f, o);
    if (!deep) { mkdir(p, mode); return undefined; }
    let d = real(p), first;
    check(p, d, true);
    const none = [];
    while (!isDir(d) && path.dirname(d) !== d) { none.unshift(d); d = path.dirname(d); }
    for (const x of none) try { mkdir(x, mode); first = first || x; } catch (e) { if (e.code !== 'EEXIST' || !isDir(x)) throw e; }
    return first;
  };
  fs.mkdir = function guarded(f, ...more) { const p = str(f); return off(p) ? E.mkdir(f, ...more) : later(p, () => fs.mkdirSync(p, ...more.slice(0, -1)), more); };
  fs.promises.mkdir = async (f, o) => fs.mkdirSync(f, o);
  fs.mkdtempSync = function mkdtempSync(f, ...more) { const p = str(f); if (off(p)) return E.mkdtempSync(f, ...more); const s = held(`${p}x`), at = s.at.slice(0, -1); try { return p + O.mkdtempSync(at, ...more).slice(at.length); } catch (e) { throw told(e, at, p); } finally { s.end(); } };
  // Its mode, its times: on the file itself, also one that may not be read.
  for (const n of ['chmodSync', 'utimesSync']) fs[n] = function guarded(f, ...more) { const p = str(f); if (off(p)) return E[n](f, ...more); const s = HELD.thing(p, look(p, true)); try { return O[n](s.at, ...more); } catch (e) { throw told(e, s.at, p); } finally { s.end(); } };
  fs.promises.chmod = async (f, mode) => fs.chmodSync(f, mode);

  // A copy: both opened first, then copied by their numbers. copy gets those, and what's left of how.
  function* copying(a, b, how) {
    const p = str(a), q = str(b), excl = how & C.COPYFILE_EXCL;
    for (let n = 0; ; n++) {
      const from = open(p, 'r');
      let to, fresh = false, at = ['', ''];
      try {
        const s = O.fstatSync(from);
        if (!s.isFile()) throw HELD.refuse('EISDIR', p, 'is a folder, not a file.');
        to = open(q, C.O_WRONLY | C.O_CREAT | (excl ? C.O_EXCL : 0), (s.mode & 0o777) | 0o600);
        const t = O.fstatSync(to);
        fresh = !t.size;
        if (s.ino === t.ino && s.dev === t.dev) return;
        try { at = [byFd(from, p), byFd(to, q)]; yield [...at, MAC ? 0 : how & ~excl]; return; } catch (e) {
          if (fresh) try { fs.unlinkSync(q); } catch (x) { /* gone */ } // (half a copy isn't left behind)
          swapped(told(told(e, at[0], p), at[1], q), n, p);
        }
      } finally { O.closeSync(from); if (to !== undefined) O.closeSync(to); }
    }
  }
  fs.copyFileSync = function copyFileSync(a, b, how) {
    if (off(str(a)) || off(str(b))) return E.copyFileSync(a, b, how);
    const c = copying(a, b, how | 0);
    for (let x = c.next(); !x.done;) { let bad; try { O.copyFileSync(...x.value); } catch (e) { bad = e; } x = bad ? c.throw(bad) : c.next(); }
    return undefined;
  };
  fs.promises.copyFile = async function guarded(a, b, how) {
    if (off(str(a)) || off(str(b))) return EP.copyFile(a, b, how);
    const c = copying(a, b, how | 0);
    for (let x = c.next(); !x.done;) { let bad; try { await P.copyFile(...x.value); } catch (e) { bad = e; } x = bad ? c.throw(bad) : c.next(); }
    return undefined;
  };
  // A folder with all in it, one by one with the above. Links are copied as links. Of Node's options only what Pylon uses.
  fs.cpSync = function cpSync(a, b, o = {}) {
    const s = O.lstatSync(a);
    if (s.isSymbolicLink()) {
      const to = O.readlinkSync(a);
      fs.rmSync(b, { force: true });
      fs.symlinkSync(o.verbatimSymlinks ? to : path.resolve(path.dirname(a), to), b);
    } else if (s.isDirectory()) {
      if (!o.recursive) throw HELD.refuse('ERR_FS_EISDIR', a, 'is a folder: recursive wasn’t asked for.');
      if (within(real(b), real(a))) throw HELD.refuse('ERR_FS_CP_EINVAL', b, `is in ${a}: a folder can’t be copied into itself.`);
      const made = fs.mkdirSync(b, { recursive: true });
      for (const n of fs.readdirSync(a)) fs.cpSync(path.join(a, n), path.join(b, n), o);
      if (made) fs.chmodSync(b, s.mode & 0o7777);
    } else { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); if (o.preserveTimestamps) fs.utimesSync(b, s.atime, s.mtime); }
  };
}
module.exports = { install, check, strays, setZones: (fn) => { zones = fn; known = null; } };
