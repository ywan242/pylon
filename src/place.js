'use strict';
// Pylon opened from its download (the disk image, or where macOS runs an app it has just downloaded from): it puts
// itself in Applications and opens from there, so a double-click is all there is to installing. Run where it was, it couldn't
// update itself and would be gone with the disk image. Before anything else in main.js: nothing of the user's is
// open yet, and macOS hasn't been asked for a key.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const pieces = (v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = pieces(a), y = pieces(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const versionOf = (app) => { try { return JSON.parse(fs.readFileSync(path.join(app, 'Contents', 'Resources', 'app', 'package.json'), 'utf8')).version || ''; } catch (e) { return ''; } };
const there = (p) => { try { fs.lstatSync(p); return true; } catch (e) { return false; } };
const mayWrite = (d) => { try { fs.accessSync(d, fs.constants.W_OK); return true; } catch (e) { return false; } };

// Only from a place that can't be written: a disk image, or macOS's own stand-in for a downloaded app (AppTranslocation).
// One the user keeps on another disk stays there.
function fromDownload(bundle) {
  if (!/\.app$/.test(bundle) || !(bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/'))) return false;
  try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); return false; } catch (e) { return e.code === 'EROFS' || bundle.includes('/AppTranslocation/'); }
}
// Where it goes: over the Pylon that's there, else Applications (the user's own, where this one isn't theirs to write).
// { to, copy }: copy false when that one is as new, is open now, or runs from its source: then that one is opened.
function plan(bundle, { apps = '/Applications', own = path.join(os.homedir(), 'Applications'), open }) {
  const had = [apps, own].map((d) => path.join(d, 'Pylon.app')).find(there);
  if (!had) return { to: path.join(mayWrite(apps) ? apps : own, 'Pylon.app'), copy: true };
  let source = false;
  try { source = fs.lstatSync(path.join(had, 'Contents', 'Resources', 'app')).isSymbolicLink(); } catch (e) { /* not whole: replaced */ }
  return { to: had, copy: !source && newer(versionOf(bundle), versionOf(had)) && !open(had) && mayWrite(path.dirname(had)) };
}
// Whole or not at all: copied beside its place first. Without the mark of a download: macOS has checked it, and the user opened it.
function put(bundle, to) {
  const dir = path.dirname(to), tmp = path.join(dir, `.Pylon-${process.pid}.app`), old = path.join(dir, `.Pylon-${process.pid}-before.app`);
  fs.mkdirSync(dir, { recursive: true });
  try {
    const r = spawnSync('/usr/bin/ditto', ['--noqtn', bundle, tmp], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error((r.stderr || '').trim().split('\n').pop() || 'It couldn’t be copied.');
    if (there(to)) fs.renameSync(to, old);
    try { fs.renameSync(tmp, to); } catch (e) { if (there(old)) fs.renameSync(old, to); throw e; }
    fs.rmSync(old, { recursive: true, force: true });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
// true: it's in its place, and opens from there once this one has quit.
function settle(bundle) {
  if (process.platform !== 'darwin' || process.env.PYLON_DATA_DIR || !fromDownload(bundle)) return false;
  try {
    const p = plan(bundle, { open: (a) => spawnSync('/usr/bin/pgrep', ['-f', path.join(a, 'Contents', 'MacOS', 'Pylon')]).status === 0 });
    if (p.copy) put(bundle, p.to);
    // (Asked to open it while this one runs, macOS would only bring this one to the front.)
    spawn('/bin/sh', ['-c', 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; exec /usr/bin/open "$2"', 'pylon', String(process.pid), p.to], { detached: true, stdio: 'ignore' }).unref();
    return true;
  } catch (e) { console.error('Couldn’t put Pylon in Applications:', e.message); return false; } // it runs from where it is
}

module.exports = { settle, fromDownload, plan, put };
