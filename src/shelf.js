'use strict';
// Everything a workspace holds that the user would call a file, in one list: documents in Files,
// notes, sheets, designs, and files an agent showed under an answer (pyl show). The side panel lists
// an agent's under it, the Files page all of them. Who made each comes from made.js and stays with
// it, whoever edits it later. Pins are the user's alone, kept in Pylon's data folder: an agent can
// suggest one (pyl files suggest), never set it. A pinned thing comes first wherever it's listed.
const fs = require('fs');
const path = require('path');
const KEEP = require('./keep');
const KN = require('./kinds');

const PINS = 5, NEWEST = 5; // under an agent in the side panel
const YOU = 'You', LISTED = ['video', 'dashboard'];
const TABLE = /\.(xlsx?|xlsm|csv|tsv|numbers|ods)$/i, PICTURE = /\.(png|jpe?g|gif|webp|heic|heif|tiff?|bmp|avif|svg)$/i;
const keyOf = (kind, ws, item) => `${kind}|${ws}|${item}`;
function parseKey(key) { const [kind, ws, ...item] = String(key || '').split('|'); return { kind, ws, item: item.join('|') }; }
// The icon's kind: a file by what it holds, the rest by what they are.
const lookOf = (kind, name) => (kind !== 'doc' && kind !== 'shown' ? kind : TABLE.test(name) ? 'sheet' : PICTURE.test(name) ? 'picture' : 'doc');
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const sizeOf = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B');

// o: { file (where pins are kept), ids() (live workspaces), bundle(ws), made() (made.js), tasks(), task(id), wsOf(task), nameOf(task), path(task id, name), about(file) → { text } of a sheet or null while it's read }
class Shelf {
  constructor(o) {
    this.o = o;
    this.pins = KEEP.readJson(o.file, {}, KEEP.isMap) || {};
    this.kept = new Map(); // `${ws}|${kind}` → what was listed last, until it changes
    this.seen = new Map(); // task → the files it showed
  }
  save() { KEEP.writeJson(this.o.file, this.pins); }
  // Something of this kind changed there: listed again when next asked for.
  stale(ws, kind) { if (kind === 'shown') this.seen.clear(); else this.kept.delete(`${ws}|${kind}`); }

  /* ---------- What there is ---------- */
  source(ws, kind) {
    const k = `${ws}|${kind}`;
    if (this.kept.has(k)) return this.kept.get(k);
    const B = this.o.bundle(ws);
    let l = [];
    try {
      if (kind === 'note') l = B.notes.list().map((n) => ({ item: n.rel, title: n.title, name: path.basename(n.rel), at: n.at, about: n.snippet || '', folder: n.folder, you: n.by === YOU && !n.agent }));
      if (kind === 'sheet') l = B.sheets.list().filter((s) => s.here).map((s) => ({ item: path.basename(s.file), title: s.name, name: path.basename(s.file), at: s.at, about: '', file: s.file, folder: '', you: s.by === YOU }));
      if (kind === 'design') l = B.designs.list().filter((d) => !(d.auto && !d.boards.length)).map((d) => ({ item: d.item, title: d.title, name: d.title, at: d.at, about: d.boards.length ? `${plural(d.boards.length, 'artboard')}: ${d.boards.slice(0, 4).map((b) => b.title).join(', ')}` : 'No artboards yet', folder: '', you: d.by === YOU, task: d.task }));
      // (The other kinds: as kinds.js lists them.)
      if (LISTED.includes(kind)) { const K = KN.kindOf(kind), S = K.of(B); l = K.list(S).map((x) => ({ item: x.item, title: x.title, name: x.title, at: K.at(S, x.item), about: KN.sub(K, S, x.item), task: (S.meta(x.item) || {}).task || '', folder: '', you: S.meta(x.item).by === YOU })); }
      if (kind === 'doc') {
        const by = new Map();
        for (const b of B.files.batches()) for (const it of b.items || []) if (it.to && !by.has(it.to)) by.set(it.to, b.by || YOU);
        l = B.files.all().map((f) => ({ item: f.rel, title: f.name.replace(/\.[^.]+$/, '') || f.name, name: f.name, at: f.mtime, about: f.summary || '', size: f.size, folder: path.dirname(f.rel) === '.' ? '' : path.dirname(f.rel), you: by.get(f.rel) === YOU }));
      }
    } catch (e) { console.error(`Files, ${kind}s:`, e.message); }
    l = l.map((x) => Object.assign(x, { kind, ws, key: keyOf(kind, ws, x.item), look: lookOf(kind, x.name) }));
    this.kept.set(k, l);
    return l;
  }
  // The files a conversation showed, while they're there.
  shownBy(t) {
    const n = (t.steps || []).length, was = this.seen.get(t.id);
    if (was && was.n === n) return was.list;
    const names = [...new Set((t.steps || []).filter((s) => s.kind === 'files' && s.shown).flatMap((s) => s.names))], sig = names.join('\n');
    if (was && was.sig === sig) { was.n = n; return was.list; }
    const ws = this.o.wsOf(t), list = [];
    for (const name of names) {
      try {
        const p = this.o.path(t.id, name);
        if (!p) continue;
        const st = fs.statSync(p), base = path.basename(name), item = `${t.id}/${name}`;
        list.push({ kind: 'shown', ws, item, key: keyOf('shown', ws, item), title: base.replace(/\.[^.]+$/, '') || base, name: base, at: st.mtimeMs, size: st.size, about: `${PICTURE.test(base) ? 'Picture' : (path.extname(base).slice(1).toUpperCase() || 'File')}, ${sizeOf(st.size)}`, folder: '', look: lookOf('shown', base), task: t.id });
      } catch (e) { /* gone */ }
    }
    this.seen.set(t.id, { n, sig, list });
    return list;
  }
  // Whose it is: the agent's (or the one-off task's) conversation; a hidden one's is the one it works under.
  owner(x) {
    const e = x.kind === 'shown' ? null : this.o.made().get(x.key);
    let t = this.o.task(x.kind === 'shown' || !e ? x.task : e.task);
    for (let n = 0; t && t.under && n < 20; n++) t = this.o.task(t.under) || null;
    if (t && t.kind === 'agent') return { maker: t.id, from: this.o.nameOf(t), agent: !t.archived };
    if (t) return { maker: '', from: this.o.nameOf(t) };
    return { maker: '', from: e ? e.who || '' : x.you ? YOU : '' };
  }
  full(x) { return Object.assign({}, x, this.owner(x), { pin: this.pinned(x.key) }, x.kind === 'sheet' ? { about: (this.o.about(x.file) || {}).text || '' } : {}); }
  raw() {
    const out = [], live = new Set(this.o.ids());
    for (const ws of live) for (const k of ['note', 'sheet', 'design', ...LISTED, 'doc']) out.push(...this.source(ws, k));
    for (const t of this.o.tasks()) if (!t.hidden && !t.improve && live.has(this.o.wsOf(t))) out.push(...this.shownBy(t));
    return out;
  }
  get(key) { const x = this.inProject(key) || this.raw().find((y) => y.key === key); return x ? this.full(x) : null; }
  // A file of a project's Resources isn't listed here (its project's page has it), but a card can be about one.
  inProject(key) {
    const { kind, ws, item } = parseKey(key);
    if (kind !== 'doc' || !KN.inProject(item)) return null;
    try {
      const name = path.basename(item), st = fs.statSync(KN.docFile(this.o.bundle(ws).files, item));
      return { kind, ws, item, key, title: name.replace(/\.[^.]+$/, '') || name, name, at: st.mtimeMs, about: '', size: st.size, folder: '', look: lookOf(kind, name) };
    } catch (e) { return null; }
  }

  /* ---------- Lists ---------- */
  // Pinned first, in the order the user has them, then the newest.
  order(list) {
    const at = new Map();
    for (const l of Object.values(this.pins)) l.forEach((k, i) => at.set(k, i));
    return list.sort((a, b) => (at.has(b.key) - at.has(a.key)) || (at.has(a.key) ? at.get(a.key) - at.get(b.key) : b.at - a.at));
  }
  // For the side panel: how many each workspace has, and under each agent its pinned and newest.
  side() {
    const ws = {}, by = new Map();
    for (const x of this.raw()) {
      ws[x.ws] = (ws[x.ws] || 0) + 1;
      const m = this.owner(x);
      if (!m.agent) continue;
      if (!by.has(m.maker)) by.set(m.maker, []);
      by.get(m.maker).push(x);
    }
    const agents = {};
    for (const [id, all] of by) {
      const l = this.order(all), pins = l.filter((x) => this.pinned(x.key)).slice(0, PINS);
      const list = pins.concat(l.filter((x) => !this.pinned(x.key)).slice(0, NEWEST));
      agents[id] = { n: all.length, list: list.map((x) => ({ key: x.key, ws: x.ws, kind: x.kind, title: x.title, name: x.name, look: x.look, pin: this.pinned(x.key) })) };
    }
    return { ws, agents };
  }
  // For the Files page: a workspace's, or one agent's in every workspace.
  list(ws, of) {
    const l = this.raw().filter((x) => (of ? this.owner(x).maker === of : x.ws === ws)).map((x) => this.full(x));
    return this.order(l);
  }
  // By name and what's in them, best first. hit: the words around what matched, when it's in the text.
  search(ws, of, q) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const inside = new Map();
    for (const w of of ? this.o.ids() : [ws]) {
      const B = this.o.bundle(w);
      try { for (const n of B.notes.search(q)) inside.set(keyOf('note', w, n.rel), n.hit); } catch (e) { /* none */ }
      try { for (const f of B.files.search(q, 60)) { const k = keyOf('doc', w, f.rel); if (!inside.has(k)) inside.set(k, String(f.snippet || '').replace(/[«»]/g, '')); } } catch (e) { /* none */ }
    }
    const has = (s) => { const t = String(s || '').toLowerCase(); return words.every((w) => t.includes(w)); };
    return this.list(ws, of).map((x) => {
      const rank = has(x.name) || has(x.title) ? 3 : has(`${x.title} ${x.about}`) ? 2 : has(`${x.title} ${x.about} ${x.folder} ${x.from}`) ? 1 : inside.has(x.key) ? 1 : 0;
      return rank ? Object.assign(x, { rank, hit: rank < 2 ? inside.get(x.key) || '' : '' }) : null;
    }).filter(Boolean).sort((a, b) => b.rank - a.rank || b.at - a.at);
  }
  // One an agent names, by its title or its file's name: its own first. Listed anew, as it may have
  // made it a moment ago.
  find(ws, name, task) {
    for (const kind of ['note', 'sheet', 'design', ...LISTED, 'doc', 'shown']) this.stale(ws, kind);
    const q = String(name || '').trim().toLowerCase(), l = this.list(ws).filter((x) => [x.title, x.name, x.item, x.kind === 'shown' ? x.item.slice(x.task.length + 1) : ''].some((n) => String(n).toLowerCase() === q));
    const mine = l.filter((x) => x.maker === task);
    return mine.length ? mine : l;
  }

  /* ---------- Pins ---------- */
  pinned(key) { return (this.pins[parseKey(key).ws] || []).includes(key); }
  // before: the pin it goes in front of (dragged there); else last.
  pin(key, on, before) {
    const { ws } = parseKey(key), l = (this.pins[ws] || []).filter((k) => k !== key), at = before ? l.indexOf(before) : -1;
    if (on) l.splice(at < 0 ? l.length : at, 0, key);
    this.pins[ws] = l;
    this.save();
  }
  // Renamed or moved: its pin goes with it. A folder's: everything in it too.
  moved(from, to) {
    for (const [ws, l] of Object.entries(this.pins)) this.pins[ws] = l.map((k) => (k === from ? to : k));
    this.save();
  }
}
module.exports = { Shelf, keyOf, parseKey };
