'use strict';
// Comments on what agents made: a design, an app's page, a dashboard (docs/COMMENTS.md). The person
// points at parts and writes; all they wrote goes as one message to the agent that made it, in its
// own conversation. Kept per workspace in Pylon's own data folder.
//
// drafts: page key → what's written and not sent yet: [{ id, n, board, boardTitle, anchor, label,
//   text, pic, thumb }]. to: page key → { id, once }: the agent picked for it (once: for the next
//   message only). last: page key → the last comment's number.
// list: the messages sent: { id, key, title, to, at, state, items: [a draft, as it was sent],
//   edits (what the agent changed for it: src/comments-main.js, commentEdited), undone, seen }.
//   ask: asked with the page's own button, not Comment (a new tile, pylon.agent.ask, the look): one
//   item, no pin; files, about: what an app said it's on; tile: the one being made on a dashboard.
//   state: waiting (the agent is on something else) | working | needs | done | failed.
// A page's key: design:<item>, app:<cmd>, dash:<item>.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const KEEP = require('./keep');

const MAX = 300; // messages kept; the newest
const MOST = 20; // comments in one message
const num = (v) => Math.round(Number(v) || 0);
const str = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);

function anchorOf(a) {
  a = a && typeof a === 'object' ? a : {};
  const box = { x: num(a.x), y: num(a.y), w: Math.max(0, num(a.w)), h: Math.max(0, num(a.h)) };
  if (a.kind === 'el') return Object.assign({ kind: 'el', path: str(a.path, 600) }, a.sx || a.sy ? { sx: num(a.sx), sy: num(a.sy) } : {}, box);
  if (a.kind === 'area') return Object.assign({ kind: 'area' }, a.sx || a.sy ? { sx: num(a.sx), sy: num(a.sy) } : {}, box);
  return { kind: 'board' };
}
// The line that says exactly which part: its id, else its place in the page, else the area.
function spotOf(a) {
  if (a.kind === 'el') return a.path;
  if (a.kind === 'area') return `x ${a.x + (a.sx || 0)}, y ${a.y + (a.sy || 0)}, ${a.w} × ${a.h}`;
  return '';
}
const OPEN = new Set(['waiting', 'working', 'needs']);

class Comments extends EventEmitter {
  constructor(file) {
    super();
    this.file = file;
    const d = KEEP.readJson(file, {}, KEEP.isMap) || {};
    this.drafts = KEEP.isMap(d.drafts) ? d.drafts : {};
    this.to = KEEP.isMap(d.to) ? d.to : {};
    this.last = KEEP.isMap(d.last) ? d.last : {};
    this.list = Array.isArray(d.list) ? d.list : [];
  }
  get picDir() { return path.join(path.dirname(this.file), path.basename(this.file, '.json')); }
  save(key) {
    if (this.list.length > MAX) this.list = this.list.filter((b, i) => OPEN.has(b.state) || i >= this.list.length - MAX);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    KEEP.writeJson(this.file, { drafts: this.drafts, to: this.to, last: this.last, list: this.list });
    this.emit('change', key);
  }
  draftsOf(key) { return this.drafts[key] || []; }
  // One written or written on; emptied, it goes.
  draft(key, o) {
    const list = this.draftsOf(key).slice(), i = list.findIndex((x) => x.id === o.id);
    const text = str(o.text, 4000);
    if (!text.trim()) {
      if (i < 0) return null;
      list.splice(i, 1);
      if (list.length) this.drafts[key] = list; else delete this.drafts[key];
      this.save(key);
      return null;
    }
    if (i >= 0) { list[i] = Object.assign({}, list[i], { text }); this.drafts[key] = list; this.save(key); return list[i]; }
    if (list.length >= MOST) throw new Error(`${MOST} comments go in one message. Send these first.`);
    const n = Math.max(this.last[key] || 0, ...list.map((x) => x.n)) + 1;
    const x = { id: crypto.randomBytes(5).toString('hex'), n, board: str(o.board, 120), boardTitle: str(o.boardTitle, 120), anchor: anchorOf(o.anchor), label: str(o.label, 120), text, pic: str(o.pic, 40), thumb: str(o.thumb, 60000) };
    this.drafts[key] = list.concat([x]);
    this.save(key);
    return x;
  }
  pick(key, id, once) { this.to[key] = { id, once: !!once }; this.save(key); }
  // The drafts become a message.
  send(key, o) {
    const items = this.draftsOf(key);
    if (!items.length) throw new Error('Write a comment first.');
    const b = { id: crypto.randomBytes(5).toString('hex'), key, title: o.title, to: o.to, at: Date.now(), state: 'waiting', items };
    delete this.drafts[key];
    this.last[key] = Math.max(this.last[key] || 0, ...items.map((x) => x.n));
    if ((this.to[key] || {}).once) delete this.to[key];
    this.list.push(b);
    this.save(key);
    return b;
  }
  // Something asked with the page's own button: a message of one, never a draft.
  // after: numbers taken before there were comments.
  ask(key, o) {
    const n = Math.max(this.last[key] || 0, Number(o.after) || 0, ...this.draftsOf(key).map((x) => x.n)) + 1;
    const a = o.anchor && typeof o.anchor === 'object' ? o.anchor : {};
    // A ring the page moves itself: a selector of its own to follow.
    const anchor = Object.assign(anchorOf(a), a.kind === 'area' && a.path ? { path: str(a.path, 600), follow: true } : {});
    const x = { id: crypto.randomBytes(5).toString('hex'), n, board: str(o.board, 120), boardTitle: str(o.boardTitle, 120), anchor, label: str(o.label, 120), text: str(o.text, 4000), pic: '', thumb: str(o.thumb, 60000) };
    const b = { id: crypto.randomBytes(5).toString('hex'), key, title: o.title, to: o.to, at: Date.now(), state: 'waiting', ask: true, items: [x] };
    if (o.about) b.about = str(o.about, 80);
    if ((o.files || []).length) b.files = o.files.slice(0, 20).map((f) => str(f, 300));
    if (o.tile) b.tile = str(o.tile, 120);
    this.last[key] = n;
    this.list.push(b);
    this.save(key);
    return b;
  }
  drop(b) { this.list = this.list.filter((x) => x !== b); this.save(b.key); }
  // Not sent after all: the comments are drafts again.
  unsend(b) {
    this.list = this.list.filter((x) => x !== b);
    this.drafts[b.key] = b.items.concat(this.draftsOf(b.key));
    this.save(b.key);
  }
  get(id) { return this.list.find((x) => x.id === id) || null; }
  edit(id, fn) {
    const b = this.get(id);
    if (!b || fn(b) === false) return b;
    this.save(b.key);
    return b;
  }
  open() { return this.list.filter((b) => OPEN.has(b.state)); }
  // Those with a pin on the page: not finished, or finished and not seen yet.
  pins(key) { return this.list.filter((b) => b.key === key && !b.seen && !b.ask); }
}

/* What an app was before a message's work began, for Undo: its own files (not its data or assets),
   put aside in Pylon's data folder. */
const SKIP = new Set(['data', 'assets', 'node_modules']);
const MOST_FILES = 400, MOST_BYTES = 20 * 1048576;
function appFiles(dir) {
  const out = new Map();
  let bytes = 0;
  const list = []; // sizes first: nothing of an app that's too big is read
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (e.name.startsWith('.') || (!rel && SKIP.has(e.name))) continue;
      const r = rel ? path.join(rel, e.name) : e.name;
      if (e.isDirectory()) { walk(r); continue; }
      if (!e.isFile()) continue; // never through a link
      bytes += fs.lstatSync(path.join(dir, r)).size;
      list.push(r);
      if (list.length > MOST_FILES || bytes > MOST_BYTES) throw Object.assign(new Error('too big'), { code: 'TOOBIG' });
    }
  };
  walk('');
  for (const r of list) out.set(r, fs.readFileSync(path.join(dir, r)));
  return out;
}
// For one too big to keep: whether its files changed, by their names, sizes and times.
function markOf(dir) {
  const h = crypto.createHash('sha1');
  let n = 0;
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (e.name.startsWith('.') || (!rel && SKIP.has(e.name))) continue;
      const r = path.join(rel, e.name);
      if (e.isDirectory()) { walk(r); continue; }
      if (!e.isFile() || ++n > 20000) continue;
      const st = fs.lstatSync(path.join(dir, r));
      h.update(`${r}|${st.size}|${st.mtimeMs}\n`);
    }
  };
  walk('');
  return h.digest('hex');
}
// The app's own folder, where it really is. A link in its place has none: it leads elsewhere.
function rootOf(dir) {
  let st = null;
  try { st = fs.lstatSync(dir); } catch (e) { /* gone */ }
  return st && st.isDirectory() ? KEEP.real(dir) : '';
}
const same = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.has(k) && v.equals(b.get(k)));
function keepFiles(files, to) {
  for (const [r, b] of files) { const f = path.join(to, r); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); }
}
// Back to `want`: what isn't in it goes, the rest is written. Only plain files in plain folders, and
// only while the app's folder is the one it was when they were kept (root).
function putFiles(dir, want, root) {
  const its = () => { if (!root || rootOf(dir) !== root) throw new Error('The app’s folder was moved or is a link now, so nothing was put back.'); };
  its();
  const now = appFiles(dir);
  const at = (r) => {
    its();
    const f = path.join(dir, r);
    for (let p = path.dirname(f); p.length > dir.length; p = path.dirname(p)) { let st = null; try { st = fs.lstatSync(p); } catch (e) { continue; } if (!st.isDirectory()) throw new Error(`${path.relative(dir, p)} was a folder and is a ${st.isSymbolicLink() ? 'link' : 'file'} now, so nothing was put back.`); }
    if (!KEEP.within(KEEP.real(path.dirname(f)), root)) throw new Error(`${r} is outside the app now.`);
    let st = null; try { st = fs.lstatSync(f); } catch (e) { /* not there */ }
    if (st && !st.isFile()) throw new Error(`${r} was a file and is a ${st.isSymbolicLink() ? 'link' : 'folder'} now, so nothing was put back.`);
    return f;
  };
  for (const r of new Set([...want.keys(), ...now.keys()])) at(r); // all of it can be done, before any of it is
  for (const r of now.keys()) if (!want.has(r)) fs.rmSync(at(r), { force: true });
  for (const [r, b] of want) if (!now.has(r) || !now.get(r).equals(b)) { const f = at(r); fs.mkdirSync(path.dirname(f), { recursive: true }); KEEP.write(f, b); }
}

module.exports = { Comments, anchorOf, spotOf, appFiles, markOf, rootOf, keepFiles, putFiles, same, OPEN };
