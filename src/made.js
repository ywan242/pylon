'use strict';
// Which conversation made a note, a sheet, a design or a file in Files (src/shelf.js lists them by
// it). Kept in Pylon's data folder, where no agent writes: what a design's own file says of who
// made it, an agent could have written there.
const KEEP = require('./keep');

const MOST = 3000;
class Made {
  constructor(file) { this.file = file; this.all = KEEP.readJson(file, {}, KEEP.isMap) || {}; }
  save() {
    const keys = Object.keys(this.all);
    if (keys.length > MOST) for (const k of keys.sort((a, b) => this.all[a].at - this.all[b].at).slice(0, keys.length - MOST)) delete this.all[k];
    KEEP.writeJson(this.file, this.all);
  }
  get(key) { return this.all[key] || null; }
  // A conversation made it (task).
  made(key, task, who) { this.all[key] = { task, who: who || '', at: Date.now() }; this.save(); }
  // Renamed or moved: the same thing under another key.
  move(from, to) { if (from !== to && this.all[from]) { this.all[to] = this.all[from]; delete this.all[from]; this.save(); } }
  gone(key) { if (this.all[key]) { delete this.all[key]; this.save(); } }
}
module.exports = { Made };
