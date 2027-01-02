'use strict';
// Which files changed in the apps' folders, noted as it happens (pyl check-edits, in pylon.js). After each step of an
// agent only those are looked at, not every file of every design; at a turn's end the folders are walked once, whole,
// for what the watch may have missed.
const fs = require('fs'), path = require('path');
const KEEP = require('./keep');

const MOST = 5000; // changes noted at once: with more (a big folder copied in), it starts over, and that step walks
const START = 1000; // what changed just as a watch began may not be noted

class Watched {
  constructor(dir, watch = KEEP.watch) {
    this.dir = dir;
    this.ino = fs.statSync(dir).ino;
    this.clear();
    this.w = watch(dir, { recursive: true }, (ev, f) => (f ? this.note(String(f).split(path.sep).join('/')) : this.clear()));
    this.w.on('error', () => { this.over = true; }); // (it has stopped: walked from now on, till a new one)
    this.w.on('whole', () => this.clear()); // (Linux had no room for some of it until now: w.part, watch-linux.js)
  }
  clear() { this.from = Date.now() + START; this.at = new Map(); this.tops = new Map(); }
  note(rel) {
    if (this.at.size >= MOST) this.clear();
    const now = Date.now();
    this.at.set(rel, now);
    this.tops.set(rel.split('/')[0], now);
  }
  // The same folder still, not one put in its place.
  alive() { try { return !this.over && fs.statSync(this.dir).ino === this.ino; } catch (e) { return false; } }
  close() { try { this.w.close(); } catch (e) { /* closed */ } }
  // The paths noted since t under sub ('' is all); null when it wasn't watching yet then.
  since(t, sub) { return t < this.from || this.w.part ? null : [...this.at].filter(([r, at]) => at >= t && (!sub || r === sub || r.startsWith(sub + '/'))).map(([r]) => r); }
  // Nothing in this folder of it changed since t.
  quiet(top, t) { return t >= this.from && !this.w.part && (this.tops.get(top) || 0) < t; }
}

const all = new Map(); // folder → Watched
// The watch of a folder, begun when first asked for; null where there can't be one (then it's walked).
function watched(dir) {
  const old = all.get(dir);
  if (old && old.alive()) return old;
  if (old) { old.close(); all.delete(dir); }
  for (const [d, w] of all) if (!w.alive()) { w.close(); all.delete(d); }
  try { const w = new Watched(dir); all.set(dir, w); return w; } catch (e) { return null; }
}

// The files in dir, `depth` folders deep; hidden ones left out.
function walk(dir, depth, fn) {
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const x of names) {
    if (x.name.startsWith('.')) continue;
    const p = path.join(dir, x.name);
    if (!x.isDirectory()) fn(p); else if (depth > 0) walk(p, depth - 1, fn);
  }
}
// The files that may have changed in root/sub since t, `depth` folders deep: those noted, else (or with whole) all of them.
function maybe(root, sub, depth, t, whole, fn) {
  const W = watched(root), top = path.join(root, sub);
  const noted = !whole && W && W.since(t, sub);
  if (!noted) return walk(top, depth, fn);
  const seen = new Set(), once = (p) => { if (!seen.has(p)) { seen.add(p); fn(p); } };
  for (const r of noted) {
    const parts = path.relative(top, path.join(root, r)).split(path.sep).filter(Boolean), p = path.join(top, ...parts);
    if (parts.length > depth + 1 || parts.some((x) => x.startsWith('.'))) continue;
    let s; try { s = fs.lstatSync(p); } catch (e) { continue; } // (gone again)
    // A folder moved in is noted by its own name only.
    if (!s.isDirectory()) once(p); else if (parts.length <= depth) walk(p, depth - parts.length, once);
  }
}

module.exports = { Watched, watched, maybe, walk };
