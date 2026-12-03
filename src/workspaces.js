'use strict';
// Workspaces: separate places for separate work (personal, a shop, a client). Each has its own
// folder in ~/Pylon with what its apps and tasks make (Files, Notes, Sheets, Calendar, Tasks,
// Triggers, Downloads). Connections are shared: there is one of each (one sign-in, one memo, in
// ~/Pylon/Connections), and a workspace lists the ones it uses. Pylon's apps are in every one.
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');

const FIRST = 'personal';
// What lives in a workspace's folder; before workspaces, these were in ~/Pylon itself.
const PARTS = ['Files', 'Notes', 'Sheets', 'Calendar', 'Tasks', 'Triggers', 'Downloads'];
const TAKEN = new Set(['connections', ...PARTS.map((p) => p.toLowerCase())]);

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workspace';
const cleanName = (s) => String(s || '').replace(/[\/:\\\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 40);

class Workspaces extends EventEmitter {
  // file: where the list is kept (Pylon's data folder); root: ~/Pylon.
  constructor(file, root) {
    super();
    this.file = file;
    this.root = root;
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* first run */ }
    this.items = saved && Array.isArray(saved.items) && saved.items.length ? saved.items : [{ id: FIRST, name: 'Personal', folder: 'Personal', created: Date.now() }];
    this.current = saved && this.items.some((w) => w.id === saved.current) ? saved.current : this.items[0].id;
    if (!saved) this.save();
  }
  save() { fs.writeFileSync(this.file, JSON.stringify({ current: this.current, items: this.items }, null, 2)); this.emit('change'); }
  list() { return this.items.slice(); }
  get(id) { return this.items.find((w) => w.id === id) || null; }
  // The workspace a task or connection names, or the first one (for those from before workspaces).
  of(id) { return this.get(id) || this.items[0]; }
  dir(id) { return path.join(this.root, this.of(id).folder); }
  setCurrent(id) { if (!this.get(id) || id === this.current) return false; this.current = id; this.save(); return true; }

  add(name) {
    const n = cleanName(name);
    if (!n) throw new Error('Give the workspace a name.');
    if (this.items.some((w) => w.name.toLowerCase() === n.toLowerCase())) throw new Error(`There is already a workspace called “${n}”.`);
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
  // Out of the list (Pylon moves its folder to the Trash); the last one stays.
  remove(id) {
    if (!this.get(id)) throw new Error('No such workspace.');
    if (this.items.length < 2) throw new Error('Pylon keeps at least one workspace.');
    this.items = this.items.filter((w) => w.id !== id);
    if (this.current === id) this.current = this.items[0].id;
    this.save();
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
    fs.writeFileSync(meta, JSON.stringify(m, null, 2));
  } catch (e) { /* no sheets yet */ }
  return moved;
}

module.exports = { Workspaces, moveIntoFirst, FIRST, PARTS };
