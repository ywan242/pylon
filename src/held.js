'use strict';
// A file held fast while it's opened, made, moved or removed (for src/guard.js). A path is only words: between looking where it
// leads and using it, an agent can put a link in its place, or in place of a folder on the way. So nothing is used by its path:
// - On a Mac a file is opened by where it really is, with no link allowed anywhere in that path (O_NOFOLLOW_ANY); what has to
//   be done by name (rename, remove, make a folder) goes by the number of the folder it's in, held open (/.vol/<disk>/<number>/<name>).
// - On Linux the folder is opened first, the system says where that one is, and everything goes from there (/proc/self/fd/<n>/<name>).
const fs = require('fs');
const path = require('path');
const { real } = require('./keep');

const C = fs.constants, MAC = process.platform === 'darwin';
// Electron's fs takes an .asar for a folder, and then a folder with an app in it can't be copied. This is the one that doesn't.
const plain = (own) => { try { return require('original-fs'); } catch (e) { return own; } }; // (none in Node, which needs none)
const { openSync, closeSync, fstatSync, lstatSync, readlinkSync } = plain(fs), O = { openSync, closeSync, fstatSync, lstatSync, readlinkSync };
// Neither has a name in Node. ANY: no link anywhere in the path. FOLDER: a folder only to go on from, so one that may not be listed
// will do, and macOS doesn't ask the user about it.
const ANY = MAC ? 0x20000000 : C.O_NOFOLLOW, FOLDER = MAC ? 0x40000000 | 0x100000 | ANY : 0x200000 | C.O_DIRECTORY | C.O_NOFOLLOW;
const FLAGS = { r: C.O_RDONLY, rs: C.O_RDONLY | C.O_SYNC, 'r+': C.O_RDWR, 'rs+': C.O_RDWR | C.O_SYNC };
for (const [k, how] of [['w', C.O_TRUNC], ['a', C.O_APPEND]]) for (const [x, more] of [['', 0], ['x', C.O_EXCL]]) { FLAGS[k + x] = C.O_WRONLY | C.O_CREAT | how | more; FLAGS[`${k + x}+`] = C.O_RDWR | C.O_CREAT | how | more; }
const flagsOf = (f) => (f === undefined || f === null ? C.O_RDONLY : typeof f === 'number' ? f : FLAGS[f]);

const refuse = (code, file, why) => Object.assign(new Error(`${file} ${why}`), { code, path: file, refused: true });
const noFile = (p) => refuse('EINVAL', p, 'is a pipe, a socket or a device, not a file, so Pylon doesn’t open it.');
const odd = (s) => s.isFIFO() || s.isSocket() || s.isCharacterDevice() || s.isBlockDevice();
// An error says the path that was asked for, not the one used for it.
function told(e, used, p) {
  if (used.length < 2 || used === p) return e;
  for (const k of ['message', 'stack']) if (typeof e[k] === 'string') e[k] = e[k].split(used).join(p);
  for (const k of ['path', 'dest']) if (typeof e[k] === 'string') e[k] = e[k].split(used).join(p);
  return e;
}
const isLink = () => Object.assign(new Error('swapped'), { code: 'ELOOP' });
// The same file by its number, whatever its name leads to by now. While it's being renamed it has none for a moment, and removed
// it's gone: never its path instead, but all of it again. Only a disk without numbers (some network ones) goes by where it was.
const disks = new Map(); // dev → whether it has them
const has = (at) => { try { return O.lstatSync(at, { bigint: true }); } catch (e) { return null; } };
function numbered(s, where) {
  const at = `/.vol/${s.dev}/${s.ino}`;
  for (let n = 0; n < 3; n++) { const b = has(at); if (b && b.ino === s.ino && b.dev === s.dev) { disks.set(s.dev, true); return at; } }
  if (!disks.has(s.dev)) disks.set(s.dev, !!has(`/.vol/${s.dev}/2`)); // (2: the top of a disk)
  if (disks.get(s.dev)) throw isLink();
  return where;
}
const byFd = (fd, where) => (MAC ? numbered(O.fstatSync(fd, { bigint: true }), where) : `/proc/self/fd/${fd}`);

// A folder, held: at is how to reach it until end().
function folder(dir, look) {
  const fd = O.openSync(dir, FOLDER);
  try {
    const at = byFd(fd, dir);
    if (!MAC) look(O.readlinkSync(at));
    return { at, end: () => O.closeSync(fd) };
  } catch (e) { O.closeSync(fd); throw e; }
}
// Something swapped just then: looked at again, a few times.
const again = (e, n, p) => { if (e.code !== 'ELOOP') throw e; if (n >= 4) throw refuse('EAGAIN', p, 'changed while it was being opened.'); };
// Where p leads, seen and allowed by look(there): { at: the path to use, to: where that is, end }. What's the matter has to be
// told by told(e, at, p). own: the name itself counts, not what a link there leads to.
function place(p, own, look) {
  const said = path.resolve(p), name = path.basename(said);
  for (let n = 0; ; n++) {
    let f = null, dir = '';
    try {
      const to = own ? path.join(real(path.dirname(said)), name) : real(said), last = path.basename(to);
      look(to);
      if (!last) return { at: to, to, end() {} }; // (the disk itself)
      dir = path.dirname(to);
      f = folder(dir, (is) => look(path.join(is, last)));
      const at = path.join(f.at, last);
      if (!own) { const s = O.lstatSync(at, { throwIfNoEntry: false }); if (s && s.isSymbolicLink()) throw isLink(); }
      return { at, to, end: f.end };
    } catch (e) { if (f) f.end(); if (!e.refused) told(e, dir, p); again(e, n, p); }
  }
}
// A folder to list: { at, end }.
function list(p, look) {
  for (let n = 0; ; n++) {
    let to = '';
    try { to = real(p); look(to); return folder(to, look); } catch (e) { if (!e.refused) told(e, to, p); again(e, n, p); }
  }
}
// p opened as asked (Node's flags): its number. Never waits for a pipe, and opens nothing but files and folders.
function open(p, flags, mode, look) {
  const said = path.resolve(p), how = flagsOf(flags);
  if (how === undefined) return O.openSync(p, flags, mode); // (Node says what's wrong with it)
  const own = !!(how & C.O_NOFOLLOW) || (how & C.O_EXCL && how & C.O_CREAT), bits = (MAC ? how & ~C.O_NOFOLLOW : how) | ANY | C.O_NONBLOCK; // (a Mac takes only one of the two)
  for (let n = 0; ; n++) {
    let fd, f = null, used = '';
    try {
      const to = used = own ? path.join(real(path.dirname(said)), path.basename(said)) : real(said), last = path.basename(to);
      look(to);
      if (!MAC && last) { used = path.dirname(to); f = folder(used, (is) => look(path.join(is, last))); used = path.join(f.at, last); }
      if (how & ANY && MAC) used = said; // (asked for so: no link, wherever)
      fd = O.openSync(used, bits, mode);
      if (said !== '/dev/null' && odd(O.fstatSync(fd))) throw noFile(p);
      return fd;
    } catch (e) {
      if (fd !== undefined) O.closeSync(fd);
      if (e.code === 'ENXIO' || e.code === 'EOPNOTSUPP') throw noFile(p); // (a pipe nobody reads, a socket)
      if (e.code === 'ELOOP' && own) throw told(e, used, p);
      if (!e.refused && used) told(e, used, p);
      again(e, n, p);
    } finally { if (f) f.end(); }
  }
}
// A file by a path that stays on it, whoever may read it: for its mode and times. { at, end }.
function thing(p, look) {
  for (let n = 0; ; n++) {
    const s = place(p, false, look);
    try {
      if (MAC) { const x = O.lstatSync(s.at, { bigint: true }); if (x.isSymbolicLink()) throw isLink(); return { at: numbered(x, s.at), end() {} }; }
      const fd = O.openSync(s.at, 0x200000 | C.O_NOFOLLOW);
      return { at: `/proc/self/fd/${fd}`, end: () => O.closeSync(fd) };
    } catch (e) { again(told(e, s.at, p), n, p); } finally { s.end(); }
  }
}
module.exports = { plain, again, open, place, list, thing, byFd, flagsOf, refuse, told, MAC };
