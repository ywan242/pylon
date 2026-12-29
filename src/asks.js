'use strict';
// What was asked on an app's page or of a dashboard's tile until 2026-12-29: each ran as a task of
// its own, hidden under the app's task, and shows there as a one-line card, like a design's changes.
// Since then it's a message to the agent responsible (docs/COMMENTS.md); these are kept to read,
// reply to and undo. Per workspace, in Pylon's own data folder.
//
// An ask: { id, n (per app), app: { cmd }, home (the app's task), task (its run), on (what it
// was asked about), title, anchor ({ kind: 'el'|'area', x, y, w, h, path, label } in the page's
// viewport when asked), files (the app's data files it's about), thumb, msgs: [{ by, text, at,
// agent, note }], state: queued | working | needs | done | stopped | failed, at }.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const MAX = 400; // the newest are kept

class Asks extends EventEmitter {
  constructor(file) {
    super();
    this.file = file;
    this.list = [];
    try { this.list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { this.list = []; }
    if (!Array.isArray(this.list)) this.list = [];
  }
  save() {
    if (this.list.length > MAX) this.list = this.list.slice(-MAX);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.list, null, 1));
    fs.renameSync(this.file + '.tmp', this.file);
  }
  get(id) { return this.list.find((x) => x.id === id) || null; }
  ofApp(cmd) { return this.list.filter((x) => x.app.cmd === cmd); }
  ofHome(task) { return this.list.filter((x) => x.home === task); }
  edit(id, fn) {
    const x = this.get(id);
    if (!x) throw new Error('That change is gone.');
    if (fn(x) === false) return x;
    this.save();
    this.emit('change', x);
    return x;
  }
}

module.exports = { Asks };
