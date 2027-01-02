'use strict';
// A folder watched with all that's in it, on Linux (keep.js, watch); a Mac does that itself. Linux watches one folder at a
// time, and only so many (fs.inotify.max_user_watches: 30,125 on a server with 4 GB, for all of Pylon's user's programs).
// Node's own way takes every file and every folder, node_modules too, and a folder that comes when there's no room left
// throws where nobody can catch it: on 2 Jan 2027 that held a server's Pylon up for good. So here:
// - only folders are watched, without those nobody needs to hear of (SKIP), and only those the one who asks wants;
// - no room is no error: what's watched goes on, the log says so once, and it's tried again every minute;
// - so is the watched folder itself, when it's gone: once it's back, it's watched again.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

// What programs put there themselves, by the thousand.
const SKIP = new Set(['node_modules', '.git', '.hg', '.svn', '.venv', 'venv', '__pycache__', '.cache', '.next', '.nuxt', '.svelte-kit', '.turbo', '.parcel-cache', '.pnpm-store', '.yarn']);
const FULL = new Set(['ENOSPC', 'EMFILE', 'ENFILE']);
const AGAIN = Number(process.env.PYLON_WATCH_AGAIN) || 60000; // (shorter, in a test)
let told = false;

// Which folder it is, not just its name: one removed and made again can have the same number, but not since the same moment.
const idOf = (s) => `${s.ino}:${s.birthtimeMs}`;
const look = (p, follow) => { try { const s = follow ? fs.statSync(p) : fs.lstatSync(p); return s.isDirectory() ? idOf(s) : ''; } catch (e) { return ''; } };

// fn(event, name) as fs.watch gives them, name from dir on. recursive: with the folders in it. want(name): is this folder in
// it one to watch (and so what's in that)? 'whole': all of it is watched again, after a time when not all was (part).
class Watch extends EventEmitter {
  constructor(dir, { recursive, want }, fn) {
    super();
    Object.assign(this, { dir, fn, deep: !!recursive, want: want || (() => true), closed: false, left: new Set(), t: null });
    if (!fs.statSync(dir).isDirectory()) throw Object.assign(new Error(`${dir} isn’t a folder`), { code: 'ENOTDIR' });
    this.top = null;
    this.add('', false);
  }
  get part() { return this.left.size > 0; }
  // The folder's own watch: { rel, id, w, kids: name → the same }. Null when it isn't watched.
  node(rel) { let n = this.top; for (const k of rel ? rel.split('/') : []) n = n && n.kids.get(k); return n || null; }

  // Watches rel and what's in it, those nearest first. tell: it's new, so what's in it is too.
  add(rel, tell) {
    const todo = [rel];
    for (let i = 0; i < todo.length && !this.closed; i++) {
      const at = todo[i], full = path.join(this.dir, at), id = look(full, !at), up = at.lastIndexOf('/'), name = at.slice(up + 1);
      const over = at ? this.node(at.slice(0, Math.max(0, up))) : null;
      if (!id || (at && !over)) continue;
      const had = at ? over.kids.get(name) : this.top;
      if (had && had.id === id) continue;
      if (had) this.drop(had);
      const n = this.hold(at, full, id);
      if (!n) continue;
      n.over = over;
      if (over) over.kids.set(name, n); else this.top = n;
      // (Read after it's watched: what comes in between is heard twice, not missed.)
      let l = [];
      try { if (this.deep || tell) l = fs.readdirSync(full, { withFileTypes: true }); } catch (e) { /* gone again, or not to be read */ }
      for (const x of l) {
        const r = at ? `${at}/${x.name}` : x.name;
        if (tell) this.fn('rename', r);
        if (x.isDirectory() && this.takes(x.name, r)) todo.push(r);
      }
    }
  }
  takes(name, rel) { return this.deep && !SKIP.has(name) && this.want(rel); }
  hold(rel, full, id) {
    const n = { rel, id, w: null, kids: new Map(), over: null };
    try {
      n.w = fs.watch(full, (ev, name) => this.heard(n, ev, name));
      n.w.on('error', (e) => { this.drop(n); this.short(rel, e); });
      return n;
    } catch (e) { this.short(rel, e); return null; }
  }
  // Not watched. No room: later, perhaps. Anything else (it's gone, it may not be read): it's left out.
  short(rel, e) {
    if (!FULL.has(e.code) || this.closed) return;
    this.later(rel);
    if (!told) { told = true; console.error(`No room to watch more folders (${e.code}; Linux’s fs.inotify.max_user_watches): what changes in ${path.join(this.dir, rel)} and in others is seen when it’s opened. Tried again every ${Math.round(AGAIN / 1000)} seconds.`); }
  }
  later(rel) {
    if (this.closed) return; // (by the one who listens, while it was told)
    this.left.add(rel);
    if (!this.t) { this.t = setTimeout(() => this.again(), AGAIN); this.t.unref(); }
  }
  again() {
    this.t = null;
    const l = [...this.left];
    this.left.clear();
    // (The folder itself is still gone, or back: then all in it is new.)
    if (!this.top) { this.add('', true); if (!this.top) this.later(''); if (this.left.size) { for (const r of l) this.left.add(r); return; } }
    for (let i = 0; i < l.length; i++) {
      this.add(l[i], false);
      if (this.left.size) { for (const r of l.slice(i + 1)) this.left.add(r); return; } // (still no room)
    }
    if (!this.closed) this.emit('whole');
  }
  drop(n) {
    if (!n.w) return;
    try { n.w.close(); } catch (e) { /* closed */ }
    n.w = null;
    for (const k of n.kids.values()) this.drop(k);
    n.kids.clear();
    const name = n.rel.slice(n.rel.lastIndexOf('/') + 1);
    if (this.top === n) this.top = null; else if (n.over && n.over.kids.get(name) === n) n.over.kids.delete(name);
  }

  heard(n, ev, name) {
    if (!n.w || this.closed) return;
    if (name === null || name === undefined) { this.fn(ev, n.rel || null); return; }
    const full = path.join(this.dir, n.rel);
    // Of the folder itself Linux says its own name, as if it were in it: it's gone, moved, or another by now. (Still the
    // same one: then what was in it by that name is gone.)
    if (name === path.basename(full) && !fs.existsSync(path.join(full, name)) && (ev !== 'rename' || look(full, !n.rel) !== n.id)) {
      if (ev === 'rename') { this.drop(n); this.add(n.rel, true); if (!this.top) this.later(''); }
      return;
    }
    const rel = n.rel ? `${n.rel}/${name}` : name;
    this.fn(ev, rel);
    if (ev !== 'rename' || this.closed || !n.w) return;
    if (look(path.join(full, name), false)) { if (this.takes(name, rel)) this.add(rel, true); } else if (n.kids.has(name)) this.drop(n.kids.get(name));
  }
  close() {
    this.closed = true;
    clearTimeout(this.t);
    if (this.top) this.drop(this.top);
  }
}

module.exports = { watch: (dir, opts, fn) => new Watch(dir, opts || {}, fn), SKIP };
