'use strict';
// Workspaces: separate places for separate work (personal, a shop, a client). Each has its own
// folder in ~/Pylon with what its apps and tasks make (Files, Notes, Sheets, Calendar, Tasks,
// Downloads). Connections are shared: there is one of each (one sign-in, one memo, in
// ~/Pylon/Connections), and a workspace lists the ones it uses. Pylon's apps are in every one.
const EventEmitter = require('events');
const fs = require('fs');
const KEEP = require('./keep');
const ORDER = require('./order');
const path = require('path');

const FIRST = 'personal';
// What lives in a workspace's folder; before workspaces, these were in ~/Pylon itself.
const PARTS = ['Files', 'Notes', 'Sheets', 'Calendar', 'Tasks', 'Downloads'];
const TAKEN = new Set(['connections', ...PARTS.map((p) => p.toLowerCase())]);

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workspace';
const cleanName = (s) => String(s || '').replace(/[\/:\\\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 40).trim();

// A workspace is a folder in ~/Pylon with .pylon/workspace.json in it ({ id, name }): the list is
// those folders, and renaming one is editing its file. Which one is shown is Pylon's own (file).
const META = (dir) => path.join(dir, '.pylon', 'workspace.json');
class Workspaces extends EventEmitter {
  // file: which one is shown (Pylon's data folder; it once had the list too); root: ~/Pylon.
  constructor(file, root) {
    super();
    this.file = file;
    this.root = root;
    ORDER.open(path.join(path.dirname(file), 'order.json'));
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* first run */ }
    this.hidden = [];
    this.archived = []; // archived workspaces: off the list, folder and all kept (Settings › Archived agents brings one back)
    this.items = this.split(this.scan());
    // The list as it was kept before: each gets its file in its folder.
    if (!this.items.length && saved && Array.isArray(saved.items) && saved.items.length) { this.items = saved.items.map((w) => Object.assign({}, w)); this.writeMeta(); }
    if (!this.items.length) { this.items = [{ id: FIRST, name: 'Personal', folder: 'Personal', created: Date.now() }]; this.writeMeta(); }
    this.current = saved && this.items.some((w) => w.id === saved.current) ? saved.current : (this.get(FIRST) || this.items[0]).id;
    this.saveCurrent();
    // A workspace.json edited, or a workspace folder added or gone: the list again.
    try { KEEP.watch(root, { recursive: true, want: (f) => !f.includes('/') || /^[^/]+\/\.pylon$/.test(f) }, (ev, f) => { if (/(^|[/\\])\.pylon[/\\]workspace\.json$/.test(String(f || '')) || !/[/\\]/.test(String(f || ''))) this.rescan(); }); } catch (e) { /* read at start only */ }
  }
  // The folders in ~/Pylon that are workspaces, first the first, then by when they were made.
  scan() {
    const out = [];
    let names = [];
    try { names = fs.readdirSync(this.root); } catch (e) { return out; }
    for (const folder of names) {
      if (folder.startsWith('.') || TAKEN.has(folder.toLowerCase())) continue;
      let m = null;
      try { m = JSON.parse(fs.readFileSync(META(path.join(this.root, folder)), 'utf8')); } catch (e) { if (!fs.existsSync(META(path.join(this.root, folder)))) continue; m = {}; }
      const id = slug(m.id || folder), name = cleanName(m.name) || folder;
      if (out.some((w) => w.id === id)) continue;
      out.push({ id, name, folder, created: Number(m.created) || 0, ...(m.archived ? { archived: Number(m.archived) } : {}) });
    }
    return out.sort((a, b) => (a.id === FIRST ? -1 : b.id === FIRST ? 1 : a.created - b.created));
  }
  // Whether a folder in ~/Pylon may be a workspace that isn't in the list: it can't be read (a link to a disk that isn't
  // connected), or came back since.
  missing() {
    const all = this.items.concat(this.archived), none = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR';
    let names;
    try { names = fs.readdirSync(this.root); } catch (e) { return true; }
    return names.some((folder) => {
      if (folder.startsWith('.') || TAKEN.has(folder.toLowerCase()) || all.some((w) => w.folder === folder)) return false;
      const dir = path.join(this.root, folder);
      try { const m = JSON.parse(fs.readFileSync(META(dir), 'utf8')); return !all.some((w) => w.id === slug(m.id || folder)); } catch (e) { if (!none(e)) return true; } // (a copy of one in the list isn't another)
      try { fs.statSync(dir); return false; } catch (e) { return true; }
    });
  }
  // The live ones; the archived go aside.
  split(all) { this.archived = all.filter((w) => w.archived); return all.filter((w) => !w.archived); }
  rescan() {
    clearTimeout(this.scanT);
    this.scanT = setTimeout(() => {
      const all = this.scan(), next = all.filter((w) => !w.archived);
      if (!next.length || JSON.stringify(all) === JSON.stringify(this.items.concat(this.archived))) return;
      this.items = this.split(all);
      if (!this.get(this.current)) { this.current = (this.get(FIRST) || this.items[0]).id; this.saveCurrent(); }
      this.emit('change');
    }, 300);
  }
  writeMeta() {
    for (const w of this.items.concat(this.archived)) {
      const f = META(path.join(this.root, w.folder)), body = JSON.stringify(Object.assign({ id: w.id, name: w.name, created: w.created || 0 }, w.archived ? { archived: w.archived } : {}), null, 2) + '\n';
      try { if (fs.readFileSync(f, 'utf8') === body) continue; } catch (e) { /* not yet */ }
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, body);
    }
  }
  saveCurrent() { KEEP.writeJson(this.file, { current: this.current }); }
  save() { this.writeMeta(); this.saveCurrent(); this.emit('change'); }
  list() { return ORDER.workspaces(this.items); } // as the user has them in the left panel
  // A workspace of Pylon's own, not in the list and never the one shown: Improve Pylon's, in
  // ~/Pylon/.Improve Pylon (its mockups, notes and task folder stay out of the user's).
  addHidden(w) { if (!this.hidden.some((x) => x.id === w.id)) this.hidden.push(Object.assign({ hidden: true, created: 0 }, w)); fs.mkdirSync(path.join(this.root, w.folder), { recursive: true }); }
  isHidden(id) { return this.hidden.some((w) => w.id === id); }
  get(id) { return this.items.find((w) => w.id === id) || this.hidden.find((w) => w.id === id) || this.archived.find((w) => w.id === id) || null; }
  // The workspace a task or connection names, or the first one (for those from before workspaces).
  of(id) { return this.get(id) || this.items[0]; }
  dir(id) { return path.join(this.root, this.of(id).folder); }
  // Every workspace's folder, archived ones too: what's closed to another's agents (archived, it
  // leaves the list, not its privacy).
  folders() { return this.items.concat(this.archived).map((w) => path.join(this.root, w.folder)); }
  setCurrent(id) { if (!this.items.some((w) => w.id === id) || id === this.current) return false; this.current = id; this.saveCurrent(); return true; }

  // The name a new one would have; an error says why it can't be.
  fresh(name) {
    const n = cleanName(name);
    if (!n) throw new Error('Give the workspace a name.');
    const same = (w) => w.name.toLowerCase() === n.toLowerCase();
    if (this.items.some(same)) throw new Error(`There is already a workspace called “${n}”.`);
    if (this.archived.some(same)) throw new Error(`An archived workspace is called “${n}”. Pick another name, or restore it in Settings.`);
    return n;
  }
  add(name) {
    const n = this.fresh(name);
    let id = slug(n);
    for (let i = 2; this.get(id); i++) id = `${slug(n)}-${i}`;
    // Its folder is named after it, unless that name is taken in ~/Pylon (or is one Pylon uses).
    let folder = n;
    for (let i = 2; TAKEN.has(folder.toLowerCase()) || fs.existsSync(path.join(this.root, folder)); i++) folder = `${n} ${i}`;
    fs.mkdirSync(path.join(this.root, folder), { recursive: true });
    const w = { id, name: n, folder, created: Date.now() };
    this.items.push(w);
    this.save();
    return w;
  }
  // Off the list, never deleted: its folder stays as it is, marked archived in its workspace.json,
  // and restore brings it back. The last one stays.
  archive(id) {
    const w = this.items.find((x) => x.id === id);
    if (!w) throw new Error('No such workspace.');
    if (this.items.length < 2) throw new Error('Pylon keeps at least one workspace.');
    this.items = this.items.filter((x) => x !== w);
    w.archived = Date.now();
    this.archived.push(w);
    if (this.current === id) this.current = this.items[0].id;
    this.save();
    return w;
  }
  restore(id) {
    const w = this.archived.find((x) => x.id === id);
    if (!w) throw new Error('No such archived workspace.');
    this.archived = this.archived.filter((x) => x !== w);
    delete w.archived;
    this.items.push(w);
    this.items.sort((a, b) => (a.id === FIRST ? -1 : b.id === FIRST ? 1 : (a.created || 0) - (b.created || 0)));
    this.save();
    return w;
  }
  // A new name only: the folder keeps its name, since tasks' conversations are kept by folder.
  rename(id, name) {
    const w = this.get(id), n = cleanName(name);
    if (!w) throw new Error('No such workspace.');
    if (!n) throw new Error('Give the workspace a name.');
    if (this.items.some((x) => x !== w && x.name.toLowerCase() === n.toLowerCase())) throw new Error(`There is already a workspace called “${n}”.`);
    w.name = n;
    this.save();
    return w;
  }
}

// Before workspaces, a workspace's folders were in ~/Pylon itself: they move, once, into the first
// workspace's folder (~/Pylon/Personal). Two things there know a folder's full path and move with it:
// Sheets' list of sheets it has seen, and each task's Claude Code conversation, which Claude Code
// keeps by the folder it ran in (~/.claude/projects/<the folder, as a name>).
function moveIntoFirst(root, ws, claudeProjects) {
  const to = ws.dir(FIRST);
  const moved = [];
  for (const part of PARTS) {
    const from = path.join(root, part);
    if (!fs.existsSync(from) || fs.existsSync(path.join(to, part))) continue;
    fs.mkdirSync(to, { recursive: true });
    fs.renameSync(from, path.join(to, part));
    moved.push(part);
  }
  if (!moved.length) return moved;
  const asName = (p) => p.replace(/[^a-zA-Z0-9]/g, '-');
  if (moved.includes('Tasks') && claudeProjects) {
    let ids = [];
    try { ids = fs.readdirSync(path.join(to, 'Tasks')); } catch (e) { /* none */ }
    for (const id of ids) {
      const a = path.join(claudeProjects, asName(path.join(root, 'Tasks', id))), b = path.join(claudeProjects, asName(path.join(to, 'Tasks', id)));
      try { if (fs.existsSync(a) && !fs.existsSync(b)) fs.renameSync(a, b); } catch (e) { /* that conversation starts over */ }
    }
  }
  const meta = path.join(to, 'Sheets', '.pylon', 'sheets.json');
  try {
    const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
    const books = {};
    for (const [p, v] of Object.entries(m.books || {})) {
      const part = PARTS.find((x) => moved.includes(x) && p.startsWith(path.join(root, x) + path.sep));
      books[part ? path.join(to, path.relative(root, p)) : p] = v;
    }
    m.books = books;
    KEEP.writeJson(meta, m);
  } catch (e) { /* no sheets yet */ }
  return moved;
}

module.exports = { Workspaces, moveIntoFirst, FIRST, PARTS };
