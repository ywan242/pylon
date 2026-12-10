'use strict';
// Changes asked on an app's page (the Ask for a change pill beside the task building it, or the
// app's own pylon.agent.ask): each runs as a task of its own, hidden under the app's task, and shows
// there as a one-line card, like a design's changes (docs/APPS.md, Asking an agent). A dashboard
// tile's changes too (kind 'dash', app.cmd 'dash:<item>'). Kept per workspace in Pylon's own data folder.
//
// An ask: { id, n (per app), app: { cmd, draft }, home (the app's task), task (its run), on (what it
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
  add(o) {
    const n = this.ofApp(o.app.cmd).reduce((m, x) => Math.max(m, x.n || 0), 0) + 1;
    const a = o.anchor && typeof o.anchor === 'object' ? o.anchor : null;
    const num = (v) => Math.round(Number(v) || 0);
    const x = {
      id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, n, app: { cmd: String(o.app.cmd), draft: !!o.app.draft },
      home: o.home || '', task: '', on: String(o.on || '').slice(0, 120), title: String(o.title || '').slice(0, 80),
      anchor: a ? { kind: a.kind === 'area' ? 'area' : 'el', x: num(a.x), y: num(a.y), w: num(a.w), h: num(a.h), path: String(a.path || '').slice(0, 600), label: String(a.label || '').slice(0, 120), ...(a.follow ? { follow: true } : {}) } : null,
      files: (o.files || []).slice(0, 20), thumb: o.thumb || '', extra: String(o.extra || '').slice(0, 6000),
      ...(o.dash ? { kind: 'dash', dash: { item: String(o.dash.item), tile: String(o.dash.tile) } } : {}),
      ...(o.fast ? { fast: true } : {}),
      msgs: [{ by: o.by || 'You', text: String(o.text).slice(0, 4000), at: Date.now() }], state: 'queued', at: Date.now(),
    };
    this.list.push(x);
    this.save();
    this.emit('change', x);
    return x;
  }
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
