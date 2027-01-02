'use strict';
// Where Pylon makes a file on its way: a folder in its own data, which every agent's sandbox closes, and not among the
// temporary files, which all of them read and write. There an agent of another workspace could read it, change it before it's
// used, or put a link in its place that takes Pylon to a closed file. So: a picture or a sound made for an agent (on a server
// with a copy of the AI's sign-in), one made smaller to be shown, a page being drawn, a file from another device, an update.
// Each time gets folders of its own, taken away after; what a Pylon that was cut off left goes when the next one starts.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { real } = require('./keep');
const { server } = require('./where');

let at = null; // ('': it couldn't be made, so nothing is; null: not Pylon but a script of its own, on a Mac)
function setUp(data) {
  at = '';
  try {
    const own = fs.realpathSync(data), d = path.join(own, 'maker');
    for (const n of fs.readdirSync(own)) if (/^(maker(-\w{6})?|drawn)$/.test(n)) gone(path.join(own, n));
    try { fs.mkdirSync(d, { mode: 0o700 }); at = d; } catch (e) { at = fs.mkdtempSync(d + '-'); } // (something in it couldn't be taken away: another)
  } catch (e) { console.error('The folder things are made in:', e.message); }
}
function root() {
  if (!at && (server || at === '')) throw new Error('There’s no place to make it in.');
  return at || os.tmpdir();
}
// A new folder, for its owner alone.
const folder = (name) => fs.mkdtempSync(path.join(root(), name));
// One that stays while Pylon runs, for what's made once and shown again.
function kept(name) {
  const d = path.join(root(), name);
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  return d;
}

// A file that may be an agent's, for a program that opens it by its path: that could lead to a closed one by then (Pylon's own
// reading can't be led there: guard.js). So the program gets a copy from in here: fn(the copy, a folder to make something in).
// A large one isn't copied but gets a second name here, where its disk can: that stays the same file, whatever comes in its old place.
// Recordings, which may be huge and on any disk, are never copied: opened().
const BIG = 64e6, SPARE = 1e9; // (SPARE: what's left free on the disk, whatever is made)
const free = (dir) => { const d = fs.statfsSync(dir); return d.bavail * d.bsize; };
function named(file, to) {
  const fd = fs.openSync(file, 'r');
  try {
    const s = fs.fstatSync(fd);
    fs.linkSync(real(file), to);
    const t = fs.lstatSync(to);
    if (t.ino === s.ino && t.dev === s.dev) return true;
    fs.rmSync(to);
  } catch (e) { /* another disk */ } finally { fs.closeSync(fd); }
  return false;
}
function lending(file) {
  const dir = folder('lent-'), to = path.join(dir, 'in' + path.extname(file)), s = fs.statSync(file, { throwIfNoEntry: false });
  const there = () => { // (without a second name it's copied, if there's room)
    if (!s || s.size <= BIG) return false;
    if (named(file, to)) return true;
    if (s.size + SPARE > free(dir)) throw new Error(`There isn’t room on this ${server ? 'server' : 'Mac'} for the copy of ${path.basename(file)} that’s needed to read it (${Math.ceil(s.size / 1e6)} MB).`);
    return false;
  };
  return { dir, to, there, times: () => { if (s) fs.utimesSync(to, s.atime, s.mtime); } };
}
async function lent(file, fn) {
  const l = lending(file);
  try { if (!l.there()) { await fs.promises.copyFile(file, l.to); l.times(); } return await fn(l.to, l.dir); } finally { gone(l.dir); }
}
function lentNow(file, fn) {
  const l = lending(file);
  try { if (!l.there()) { fs.copyFileSync(file, l.to); l.times(); } return fn(l.to, l.dir); } finally { gone(l.dir); }
}
// The same for a program that only reads it from start to end or in pieces, without a copy, on any disk: Pylon opens it and the
// program gets that, as its file number 3, under a name here with the right ending. fn(the name, a folder, the number to give as
// the fourth of its stdio), for one program once: a second would go on where the
// first stopped reading. Not for sips: it asks for a real file.
async function opened(file, fn) {
  const dir = folder('open-'), to = path.join(dir, 'in' + path.extname(file));
  let fd;
  try { fd = fs.openSync(file, 'r'); fs.symlinkSync('/dev/fd/3', to); return await fn(to, dir, fd); } finally { if (fd !== undefined) fs.closeSync(fd); gone(dir); }
}
// A folder taken away: also one that was closed to everybody by who wrote in it.
function gone(d) {
  try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); return; } catch (e) { /* below */ }
  try { execFileSync('/bin/chmod', ['-R', 'u+rwx', d], { stdio: 'ignore' }); } catch (e) { /* as far as it got */ }
  try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch (e) { console.error('Taking away a picture’s folder:', e.message); }
}

// closed(): for a sandbox that doesn't close all of Pylon's data.
module.exports = { setUp, folder, kept, lent, lentNow, opened, full: (dir) => free(dir) < SPARE, gone, closed: () => (at ? [at] : []) };
