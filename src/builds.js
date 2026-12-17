'use strict';
// App Builder (docs/APPS.md): the apps being built in a workspace, each with its conversation (a
// task), its design (in Designs) and its draft: a folder of its own, beside the live app, where the
// agent works. The live app (Apps/<cmd>) changes only when the person updates it from the draft,
// and keeps its own data then; each update is a version.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const SKIP = new Set(['data', 'assets']); // at its top: its data, and big files

function readJson(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }
function writeJson(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v, null, 2)); fs.renameSync(tmp, f); }

// The files that make an app (not its data, not Pylon's records): their paths and a hash of them.
function appFiles(dir) {
  const out = [];
  const walk = (d, rel) => {
    let es = [];
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of es.sort((a, b) => a.name.localeCompare(b.name))) {
      if ((!rel && SKIP.has(e.name)) || e.name.startsWith('.')) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else if (e.isFile()) out.push(r);
    }
  };
  walk(dir, '');
  return out;
}
function hashOf(dir) {
  const h = crypto.createHash('sha256');
  for (const r of appFiles(dir)) { h.update(r + '\0'); try { h.update(fs.readFileSync(path.join(dir, r))); } catch (e) { /* gone */ } h.update('\0'); }
  return h.digest('hex').slice(0, 16);
}

// A copy of an app's files as they are, before another version takes their place: in its .pylon
// folder, which versions leave alone. Returns where, from the app's folder.
function keepCopy(dir, v) {
  const rel = path.join('.pylon', `before-v${v || 'next'}`), to = path.join(dir, rel);
  fs.rmSync(to, { recursive: true, force: true });
  for (const r of appFiles(dir)) { fs.mkdirSync(path.dirname(path.join(to, r)), { recursive: true }); fs.copyFileSync(path.join(dir, r), path.join(to, r)); }
  return rel;
}

class Builds extends EventEmitter {
  constructor(dir, drafts, live) {
    super();
    this.dir = dir; // <workspace>/App Builder
    this.drafts = drafts; // an Apps store over this folder: the drafts
    this.live = live; // the workspace's Apps
    this.file = path.join(dir, '.builds.json');
  }
  all() { return readJson(this.file, {}); }
  save(all) { writeJson(this.file, all); this.emit('change'); }
  get(id) { return this.all()[id] || null; }
  list() { return Object.values(this.all()).sort((a, b) => (b.updated || 0) - (a.updated || 0)); }
  byTask(task) { return task ? this.list().find((b) => b.task === task) || null : null; }
  byCmd(cmd) { return cmd ? this.list().find((b) => b.cmd === cmd) || null : null; }
  add(o) {
    const all = this.all();
    const id = 'b' + crypto.randomBytes(4).toString('hex');
    all[id] = Object.assign({ id, cmd: '', name: '', task: '', design: '', versions: [], created: Date.now(), updated: Date.now() }, o || {});
    this.save(all);
    return all[id];
  }
  edit(id, fn) {
    const all = this.all();
    if (!all[id]) throw new Error('No such app being built.');
    fn(all[id]);
    all[id].updated = Date.now();
    this.save(all);
    return all[id];
  }
  remove(id) { const all = this.all(); if (!all[id]) return false; delete all[id]; this.save(all); return true; }

  // Building an app that's already live: its draft starts as a copy of it (not its data).
  startFrom(cmd) {
    if (this.drafts.exists(cmd)) return;
    const from = this.live.folder(cmd), to = this.drafts.folder(cmd);
    for (const r of appFiles(from)) { fs.mkdirSync(path.dirname(path.join(to, r)), { recursive: true }); fs.copyFileSync(path.join(from, r), path.join(to, r)); }
    this.drafts.cache.delete(cmd);
  }
  // Where the draft stands against the live version: 'new' (never published), 'same', 'changed'.
  state(b) {
    if (!b.cmd || !this.drafts.exists(b.cmd)) return 'empty';
    if (!b.versions.length) return 'new';
    return hashOf(this.drafts.folder(b.cmd)) === b.versions[b.versions.length - 1].hash ? 'same' : 'changed';
  }
  // Publish (the first time) or update: the draft's files replace the live app's; its data stays.
  publish(id, notes, by) {
    const b = this.get(id);
    if (!b || !b.cmd) throw new Error('There’s no app to publish yet.');
    const p = this.drafts.problems(b.cmd);
    if (p.length) throw new Error(`Fix these first:\n- ${p.join('\n- ')}`);
    const from = this.drafts.folder(b.cmd), to = this.live.folder(b.cmd);
    if (!b.versions.length && this.live.exists(b.cmd)) throw new Error(`There’s an app “${b.cmd}” already.`);
    fs.mkdirSync(to, { recursive: true });
    const keep = new Set(appFiles(from));
    for (const r of appFiles(to)) if (!keep.has(r)) { try { fs.rmSync(path.join(to, r)); } catch (e) { /* gone */ } }
    for (const r of keep) { fs.mkdirSync(path.dirname(path.join(to, r)), { recursive: true }); fs.copyFileSync(path.join(from, r), path.join(to, r)); }
    // Big files the page loads (assets/) go too.
    const fa = path.join(from, 'assets');
    if (fs.existsSync(fa)) fs.cpSync(fa, path.join(to, 'assets'), { recursive: true });
    this.live.cache.delete(b.cmd);
    this.live.watch();
    const v = b.versions.length + 1;
    return this.edit(id, (x) => { x.versions.push({ v, at: Date.now(), by: by || '', notes: String(notes || '').slice(0, 2000), hash: hashOf(from) }); });
  }
}

module.exports = { Builds, hashOf, appFiles, keepCopy };
