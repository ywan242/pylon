'use strict';
// Which conversation made a note, a sheet, a design or a file in Files (src/shelf.js lists them by
// it), and for notes and designs whether anyone else has changed it since: an agent
// puts away what it made itself without asking (it goes to the trash); for anything else the user is
// asked, and told whose it is. Kept in Pylon's data folder, where no agent writes: what a design's
// own file says of who made it, an agent could have written there.
const fs = require('fs');
const path = require('path');
const KEEP = require('./keep');

const MOST = 3000;
// A file or folder as it is: every file's name, size and time, so any change to it shows.
function signOf(p) {
  const out = [];
  const walk = (f, name) => {
    const st = fs.lstatSync(f);
    if (st.isDirectory()) for (const n of fs.readdirSync(f).sort()) { if (n !== '.DS_Store') walk(path.join(f, n), name + '/' + n); } else out.push(`${name}:${st.size}:${st.mtimeMs}`);
  };
  try { walk(p, ''); } catch (e) { return ''; }
  return out.join('|');
}
class Made {
  constructor(file) { this.file = file; this.all = KEEP.readJson(file, {}, KEEP.isMap) || {}; }
  save() {
    const keys = Object.keys(this.all);
    if (keys.length > MOST) for (const k of keys.sort((a, b) => this.all[a].at - this.all[b].at).slice(0, keys.length - MOST)) delete this.all[k];
    KEEP.writeJson(this.file, this.all);
  }
  get(key) { return this.all[key] || null; }
  // A conversation made it (task), at the path p.
  made(key, p, task, who) { this.all[key] = { task, who: who || '', at: Date.now(), sign: signOf(p) }; this.save(); }
  // Before a command of a conversation's on its own things: one that isn't as it left it was changed
  // while nobody saw (with Pylon closed, say), and isn't only its own any more. Looked at first, as
  // its own change would hide it. at(kind, item): the path.
  look(task, ws, at) {
    let any = false;
    for (const [key, x] of Object.entries(this.all)) {
      if (x.task !== task || !x.sign) continue;
      const [kind, w, ...item] = key.split('|');
      if (w === ws && x.sign !== signOf(at(kind, item.join('|')))) { x.sign = ''; any = true; }
    }
    if (any) this.save();
  }
  // It changed. By the one that made it: as it is now is its own. By anyone else (the user, another
  // agent, an app outside Pylon): it isn't only that one's any more, for good.
  changed(key, p, task) {
    const x = this.all[key];
    if (!x || !x.sign) return;
    x.sign = task && task === x.task ? signOf(p) : '';
    this.save();
  }
  // Renamed or moved: the same thing under another key.
  move(from, to) { if (from !== to && this.all[from]) { this.all[to] = this.all[from]; delete this.all[from]; this.save(); } }
  gone(key) { if (this.all[key]) { delete this.all[key]; this.save(); } }
  // Only this conversation's: it made it, and it's as it left it.
  own(key, p, task) { const x = this.all[key]; return !!x && !!task && x.task === task && !!x.sign && x.sign === signOf(p); }
}
module.exports = { Made };
