'use strict';
// Designs: screens agents make as HTML, for people to look at and ask changes of. Each design is
// a folder in ~/Pylon/<workspace>/Designs:
//   design.json   its title, artboards (id, title, width, height), version, who
//   boards/<id>.html   one artboard: a whole HTML page, with its own CSS
//   changes.json  what people asked to change: each change is on an element or an area of one
//                 artboard, and is a thread with the agent that works on it
//   history/<id>.v<n>.html   an artboard as it was before version n changed it
//   pictures/<name>   the pictures its artboards show (src="pictures/hero.jpg"), put in as data:
//                 URLs wherever an artboard is shown or exported. A picture is never replaced: a
//                 changed one is a new file, so every version of an artboard keeps its own
// Agents write artboards (pyl designs); people ask for changes, and each one runs as its own task.
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const { EventEmitter } = require('events');

const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const folderName = (s) => String(s || '').trim().replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled design';
const MAX_HTML = 2 * 1024 * 1024;
const MAX_NOTE = 4000;
// A picture an artboard names: pictures/<name> after a quote, a bracket, a space, = or a comma.
const PIC_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(png|jpe?g|webp|gif|svg|avif)$/i;
const PIC_REF = /(^|["'(\s=,])(?:\.\/)?pictures\/([A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(?:png|jpe?g|webp|gif|svg|avif))(?=$|["')\s,?#])/gi;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif' };
const PIC_MAX = 700 * 1024; // so one goes in one sharing message (the relay takes 1 MB)

class Designs extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
  }
  // A design's folder, never outside Designs.
  full(item) {
    const p = path.resolve(this.dir, String(item || ''));
    if (path.dirname(p) !== this.dir || path.basename(p).startsWith('.')) throw new Error(`Not a design: ${item}`);
    return p;
  }
  exists(item) { try { return fs.existsSync(path.join(this.full(item), 'design.json')); } catch (e) { return false; } }
  meta(item) {
    const m = JSON.parse(fs.readFileSync(path.join(this.full(item), 'design.json'), 'utf8'));
    if (!Array.isArray(m.boards)) m.boards = [];
    return m;
  }
  saveMeta(item, m) { KEEP.writeJson(path.join(this.full(item), 'design.json'), m); }
  changes(item) { try { const n = JSON.parse(fs.readFileSync(path.join(this.full(item), 'changes.json'), 'utf8')); return Array.isArray(n) ? n : []; } catch (e) { return []; } }
  saveChanges(item, list) { KEEP.writeJson(path.join(this.full(item), 'changes.json'), list); }

  list() {
    let names = [];
    try { names = fs.readdirSync(this.dir, { withFileTypes: true }); } catch (e) { return []; }
    const out = [];
    for (const n of names) {
      if (!n.isDirectory() || n.name.startsWith('.') || !this.exists(n.name)) continue;
      try { out.push(this.summary(n.name)); } catch (e) { /* a broken one */ }
    }
    return out.sort((a, b) => b.at - a.at);
  }
  summary(item) {
    const m = this.meta(item);
    const ch = this.changes(item), count = (st) => ch.filter((x) => x.state === st).length;
    return { item, title: m.title || item, boards: m.boards.map((b) => ({ id: b.id, title: b.title, w: b.w, h: b.h || 0 })),
      version: m.version || 0, by: m.by || '', task: m.task || '', at: m.at || 0, ...(m.auto ? { auto: true } : {}), working: count('working'), needs: count('needs'), queued: count('queued') };
  }
  // A design by its folder name or title, as agents name them.
  resolve(name) {
    const q = String(name || '').trim();
    if (!q) return null;
    if (this.exists(q)) return q;
    const all = this.list(), low = q.toLowerCase();
    const hit = all.find((d) => d.title.toLowerCase() === low) || all.find((d) => d.item.toLowerCase() === low) || all.find((d) => d.title.toLowerCase().startsWith(low));
    return hit ? hit.item : null;
  }
  // A design Pylon made to show a page the agent began before making one (auto): pyl designs new in
  // the same task takes it over, with its own title, while it has no artboards.
  autoOf(task) { return (task && this.list().find((d) => d.auto && d.task === task && !d.boards.length)) || null; }
  adopt(item, title) {
    const m = this.meta(item);
    const want = String(title || '').trim() || m.title;
    const taken = new Set(this.list().filter((d) => d.item !== item).map((d) => d.title.toLowerCase()));
    let t = want;
    for (let n = 2; taken.has(t.toLowerCase()); n++) t = `${want} ${n}`;
    delete m.auto;
    this.saveMeta(item, Object.assign(m, { title: t }));
    this.emit('change', { item, what: 'renamed' });
    return item;
  }
  create(title, by, ctx) {
    const base = folderName(title);
    let item = base;
    for (let n = 2; fs.existsSync(path.join(this.dir, item)); n++) item = `${base} ${n}`;
    const p = path.join(this.dir, item);
    fs.mkdirSync(path.join(p, 'boards'), { recursive: true });
    // Titles are how agents name designs, so no two share one: a second "Landing page" is
    // "Landing page 2".
    const want = String(title || base).trim() || base;
    const taken = new Set(this.list().map((d) => d.title.toLowerCase()));
    let t = want;
    for (let n = 2; taken.has(t.toLowerCase()); n++) t = `${want} ${n}`;
    this.saveMeta(item, { title: t, boards: [], version: 0, by: by || 'You', task: (ctx && ctx.task) || '', at: Date.now(), ...(ctx && ctx.auto ? { auto: true } : {}) });
    this.emit('change', { item, by, what: 'created' });
    return item;
  }
  // Its title, as the user gives it. Titles are how agents name designs: no two the same.
  rename(item, title) {
    const t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!t) throw new Error('Give it a name.');
    const lock = this.lockOf ? this.lockOf(item) : '';
    if (lock) throw new Error(lock);
    if (this.list().some((d) => d.item !== item && d.title.toLowerCase() === t.toLowerCase())) throw new Error(`There’s already a design “${t}”.`);
    this.saveMeta(item, Object.assign(this.meta(item), { title: t }));
    this.emit('change', { item, by: 'You', what: 'renamed' });
  }
  // An artboard by its id or title.
  boardOf(item, name) {
    const m = this.meta(item), q = String(name || '').trim().toLowerCase();
    return m.boards.find((b) => b.id === q) || m.boards.find((b) => b.title.toLowerCase() === q) || m.boards.find((b) => b.id === slug(q)) || null;
  }
  boardFile(item, id) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(String(id))) throw new Error(`Not an artboard: ${id}`);
    return path.join(this.full(item), 'boards', id + '.html');
  }
  html(item, id) { return fs.readFileSync(this.boardFile(item, id), 'utf8'); }
  // As it's shown: its pictures put in, and an app's page in Pylon's window when the artboard says
  // so (design-frame.js).
  shown(item, id) {
    const html = this.inline(item, this.html(item, id));
    const b = (this.meta(item).boards || []).find((x) => x.id === id);
    return b && b.frame ? require('./design-frame').framed(html, b.frame) : html;
  }

  /* Pictures: files in pictures/, named by the artboards that show them. */
  picFile(item, name) {
    const n = String(name || '').replace(/^(\.\/)?pictures\//, '');
    if (!PIC_NAME.test(n)) throw new Error(`Not a picture's name: ${name}`);
    return path.join(this.full(item), 'pictures', n);
  }
  pictures(item) { try { return fs.readdirSync(path.join(this.full(item), 'pictures')).filter((n) => PIC_NAME.test(n)).sort(); } catch (e) { return []; } }
  // The pictures a page names.
  refs(html) { const out = new Set(); String(html || '').replace(PIC_REF, (all, pre, n) => { out.add(n); return all; }); return [...out]; }
  missing(item, html) { return this.refs(html).filter((n) => !fs.existsSync(this.picFile(item, n))); }
  // The page with each picture it names put in as a data: URL (artboards load nothing).
  inline(item, html) {
    const got = new Map();
    return String(html || '').replace(PIC_REF, (all, pre, n) => {
      if (!got.has(n)) { let u = ''; try { u = `data:${MIME[n.split('.').pop().toLowerCase()]};base64,${fs.readFileSync(this.picFile(item, n)).toString('base64')}`; } catch (e) { /* not there */ } got.set(n, u); }
      return got.get(n) ? pre + got.get(n) : all;
    });
  }
  // Puts a picture in the design: made smaller for a page (at most 1800 px; a JPEG unless it's see-
  // through), under a name of its own (hero.jpg, else hero-2.jpg). Gives its name.
  addPicture(item, src, want) {
    const dir = path.join(this.full(item), 'pictures');
    fs.mkdirSync(dir, { recursive: true });
    const ext0 = path.extname(src).toLowerCase().replace('.jpeg', '.jpg');
    const sips = (args) => require('child_process').spawnSync('sips', args, { encoding: 'utf8' });
    const info = sips(['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', src]).stdout || '';
    const num = (k) => Number((info.match(new RegExp(k + ':\\s*(\\d+)')) || [])[1]) || 0;
    const big = Math.max(num('pixelWidth'), num('pixelHeight'));
    const alpha = /hasAlpha:\s*yes/i.test(info);
    const keep = ext0 === '.svg' || ext0 === '.gif';
    const ext = keep ? ext0 : alpha ? '.png' : '.jpg';
    const base = slug(want || path.basename(src, path.extname(src))).replace(/-?\d{8,}$/, '') || 'picture';
    let name = base + ext;
    for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = `${base}-${n}${ext}`;
    const dest = path.join(dir, name);
    if (keep) fs.copyFileSync(src, dest);
    else {
      for (const [side, q] of [[1800, 82], [1400, 72], [1000, 65]]) {
        const args = ext === '.jpg' ? ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(q)] : ['-s', 'format', 'png'];
        if (big > side) args.push('-Z', String(side));
        const r = sips(args.concat([src, '--out', dest]));
        if (r.status !== 0) { fs.copyFileSync(src, dest); break; }
        if (fs.statSync(dest).size <= PIC_MAX) break;
      }
    }
    return name;
  }
  // Add an artboard, or replace one: its whole HTML. o: title, w, h (h 0: as tall as its content).
  writeBoard(item, name, html, o, by, ctx) {
    o = o || {};
    html = String(html || '');
    if (!html.trim()) throw new Error('The artboard’s HTML is empty.');
    if (Buffer.byteLength(html) > MAX_HTML) throw new Error('That artboard is over 2 MB. Put its pictures in the design (pyl designs picture) and name them: src="pictures/hero.jpg".');
    const gone = this.missing(item, html);
    if (gone.length) throw new Error(`It shows ${gone.map((n) => 'pictures/' + n).join(', ')}, which ${gone.length === 1 ? 'isn’t' : 'aren’t'} in the design. Make ${gone.length === 1 ? 'it' : 'them'} first: pyl designs picture <design> "<what it shows>" --name <name>.`);
    const m = this.meta(item);
    let b = this.boardOf(item, name);
    const isNew = !b;
    if (!b) {
      const title = String(o.title || name || 'Artboard').trim().slice(0, 80);
      let id = slug(title) || 'artboard';
      for (let n = 2; m.boards.some((x) => x.id === id); n++) id = `${slug(title) || 'artboard'}-${n}`;
      b = { id, title, w: 480, h: 0 };
      m.boards.push(b);
    } else b = m.boards.find((x) => x.id === b.id);
    if (o.title) b.title = String(o.title).trim().slice(0, 80);
    if (o.w) b.w = Math.max(200, Math.min(4000, Math.round(Number(o.w)) || 480));
    if (o.h !== undefined && o.h !== null && o.h !== '') b.h = Math.max(0, Math.min(8000, Math.round(Number(o.h)) || 0));
    // In Pylon's window: its size is the window's; the page is the part the app draws.
    if (o.frame === 'none') delete b.frame;
    else if (o.frame) {
      const F = require('./design-frame');
      if (!F.KINDS.includes(o.frame.kind)) throw new Error(`--frame is ${F.KINDS.join(' or ')}.`);
      b.frame = o.frame;
      b.w = F.W[o.frame.kind];
      if (!b.h) b.h = F.H;
    }
    const f = this.boardFile(item, b.id);
    m.version = (m.version || 0) + 1;
    if (!isNew && fs.existsSync(f)) {
      const hist = path.join(this.full(item), 'history');
      fs.mkdirSync(hist, { recursive: true });
      fs.copyFileSync(f, path.join(hist, `${b.id}.v${m.version}.html`));
    }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    KEEP.write(f, html);
    this.known(item, b.id, html);
    m.by = by || 'You'; m.at = Date.now();
    if (ctx && ctx.task) m.task = ctx.task;
    this.saveMeta(item, m);
    this.emit('change', { item, by, board: b.id, v: m.version, task: (ctx && ctx.task) || '', what: isNew ? 'added' : 'changed' });
    return b;
  }
  removeBoard(item, name, by, ctx) {
    const m = this.meta(item), b = this.boardOf(item, name);
    if (!b) throw new Error(`No artboard “${name}”.`);
    m.boards = m.boards.filter((x) => x.id !== b.id);
    m.removed = Object.assign({}, m.removed, { [b.id]: b }); // its title and size, for Undo
    m.version = (m.version || 0) + 1; m.by = by || 'You'; m.at = Date.now();
    const hist = path.join(this.full(item), 'history');
    fs.mkdirSync(hist, { recursive: true });
    try { fs.renameSync(this.boardFile(item, b.id), path.join(hist, `${b.id}.v${m.version}.html`)); } catch (e) { /* gone */ }
    fs.rmSync(this.knownFile(item, b.id), { force: true });
    this.saveMeta(item, m);
    this.emit('change', { item, by, board: b.id, title: b.title, v: m.version, task: (ctx && ctx.task) || '', what: 'removed' });
    return b;
  }
  /* Direct editing: an agent may edit design.json and boards/<id>.html itself, then check. Pylon
     keeps each artboard as it last knew it (history/<id>.now.html), so an edit made outside it
     still becomes a version, with the one before kept in the history like any other. */
  knownFile(item, id) { return path.join(this.full(item), 'history', `${id}.now.html`); }
  known(item, id, html) { const f = this.knownFile(item, id); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); }
  // dry: only say what's wrong and what would change; nothing is written.
  check(item, by, ctx, dry) {
    const errors = [];
    let m;
    try { m = JSON.parse(fs.readFileSync(path.join(this.full(item), 'design.json'), 'utf8')); } catch (e) { return { errors: [`design.json isn't valid JSON (${e.message.split('\n')[0]}).`] }; }
    if (!m || !Array.isArray(m.boards)) return { errors: ['design.json is {"title": …, "boards": [{"id", "title", "w", "h"}, …]}.'] };
    if (!String(m.title || '').trim()) errors.push('Give the design a "title".');
    const ids = new Set();
    m.boards.forEach((b, i) => {
      const label = `boards[${i}]${b && b.title ? ` “${String(b.title).slice(0, 40)}”` : ''}`;
      if (!b || !/^[a-z0-9][a-z0-9-]*$/.test(b.id || '')) { errors.push(`${label}: "id" is lowercase letters, digits and -, and its page is boards/<id>.html.`); return; }
      if (ids.has(b.id)) { errors.push(`${label}: the id "${b.id}" is used twice.`); return; }
      ids.add(b.id);
      if (!String(b.title || '').trim()) errors.push(`${label}: give it a "title".`);
      if (!(Number(b.w) >= 200 && Number(b.w) <= 4000)) errors.push(`${label}: "w" (its width in px) is 200 to 4000.`);
      if (b.h !== undefined && !(Number(b.h) >= 0 && Number(b.h) <= 8000)) errors.push(`${label}: "h" is 0 (as tall as its content) to 8000.`);
      const f = this.boardFile(item, b.id);
      if (!fs.existsSync(f)) errors.push(`${label}: its page boards/${b.id}.html isn't there.`);
      else if (fs.statSync(f).size > MAX_HTML) errors.push(`${label}: boards/${b.id}.html is over 2 MB.`);
      else if (!fs.readFileSync(f, 'utf8').trim()) errors.push(`${label}: boards/${b.id}.html is empty.`);
      else { const gone = this.missing(item, fs.readFileSync(f, 'utf8')); if (gone.length) errors.push(`${label}: it shows ${gone.map((n) => 'pictures/' + n).join(', ')}, not in the design's pictures folder.`); }
    });
    let stray = [];
    // A page Pylon knew, taken out of "boards": removed (below). One it never knew: say what to do.
    try { stray = fs.readdirSync(path.join(this.full(item), 'boards')).filter((n) => /\.html$/.test(n) && !ids.has(n.slice(0, -5)) && !fs.existsSync(this.knownFile(item, n.slice(0, -5)))); } catch (e) { /* none */ }
    if (stray.length) errors.push(`boards/${stray.join(', boards/')} ${stray.length === 1 ? 'isn\'t' : 'aren\'t'} in design.json's "boards": add ${stray.length === 1 ? 'it' : 'them'} there, or remove the file.`);
    if (errors.length) return { errors };
    if (dry) {
      const pending = [];
      for (const b of m.boards) { const kf = this.knownFile(item, b.id); if (fs.existsSync(kf) && fs.readFileSync(kf, 'utf8') !== fs.readFileSync(this.boardFile(item, b.id), 'utf8')) pending.push(b.title); }
      try { for (const n of fs.readdirSync(path.join(this.full(item), 'history'))) if (/\.now\.html$/.test(n) && !ids.has(n.slice(0, -9))) pending.push(n.slice(0, -9) + ' (removed)'); } catch (e) { /* none */ }
      return { pending };
    }
    // What changed against what Pylon knew: each changed artboard is a version.
    const changed = [], added = [], removed = [];
    let v = Number(m.version) || 0;
    for (const b of m.boards) {
      const html = fs.readFileSync(this.boardFile(item, b.id), 'utf8');
      const kf = this.knownFile(item, b.id);
      const was = fs.existsSync(kf) ? fs.readFileSync(kf, 'utf8') : null;
      if (was === html) continue;
      if (was === null) { added.push(b.title); this.known(item, b.id, html); continue; }
      v++;
      fs.copyFileSync(kf, path.join(this.full(item), 'history', `${b.id}.v${v}.html`));
      this.known(item, b.id, html);
      changed.push({ id: b.id, title: b.title, v });
    }
    let knownIds = [];
    try { knownIds = fs.readdirSync(path.join(this.full(item), 'history')).filter((n) => /\.now\.html$/.test(n)).map((n) => n.slice(0, -9)); } catch (e) { /* none */ }
    for (const id of knownIds) if (!ids.has(id)) {
      v++;
      fs.renameSync(this.knownFile(item, id), path.join(this.full(item), 'history', `${id}.v${v}.html`));
      fs.rmSync(this.boardFile(item, id), { force: true });
      removed.push(id);
    }
    m.boards = m.boards.map((b) => ({ id: b.id, title: String(b.title).trim().slice(0, 80), w: Math.round(Number(b.w)), h: Math.round(Number(b.h) || 0), ...(b.frame && require('./design-frame').KINDS.includes(b.frame.kind) ? { frame: b.frame } : {}) }));
    m.title = String(m.title).trim().slice(0, 80);
    const any = changed.length || added.length || removed.length;
    if (any) { m.version = v; m.by = by || m.by || 'You'; m.at = Date.now(); if (ctx && ctx.task) m.task = ctx.task; }
    this.saveMeta(item, m);
    for (const c of changed) this.emit('change', { item, by, board: c.id, v: c.v, task: (ctx && ctx.task) || '', what: 'changed' });
    this.emit('change', { item, by, what: any ? 'changed' : 'checked', task: (ctx && ctx.task) || '' });
    return { changed, added, removed, version: m.version || 0 };
  }
  // The whole design goes to Designs/.trash.
  remove(item, by) {
    const p = this.full(item);
    const trash = path.join(this.dir, '.trash');
    fs.mkdirSync(trash, { recursive: true });
    fs.renameSync(p, path.join(trash, `${item} ${Date.now()}`));
    this.emit('change', { item, by, what: 'deleted' });
  }
  // An artboard as it was before version v changed it, written back (or taken out again, if
  // version v added it).
  restore(item, id, v, by) {
    const f = path.join(this.full(item), 'history', `${id}.v${v}.html`);
    if (fs.existsSync(f) && !this.boardOf(item, id)) {
      const m = this.meta(item), was = (m.removed || {})[id];
      m.boards.push(Object.assign({ id, title: id, w: 480, h: 0 }, was));
      if (was) delete m.removed[id];
      this.saveMeta(item, m);
    }
    if (fs.existsSync(f)) return this.writeBoard(item, id, fs.readFileSync(f, 'utf8'), {}, by);
    if (this.boardOf(item, id)) return this.removeBoard(item, id, by);
    return null;
  }

  // Changes. A change is on one artboard: an element (its path, tag and words), an area (x, y, w, h
  // in the artboard's pixels), or the whole artboard. It's a thread: msgs from people and from the
  // agent that works on it (an agent's message lists the artboard versions it made, for Undo).
  // state: queued (waits its turn on its artboard), working, needs (the agent asked something),
  // done (the agent finished; reply for more), stopped, failed, resolved (closed by a person).
  // host: the Pylon that runs it (whoever asked last), task: its task there.
  addChange(item, c, by, host) {
    const m = this.meta(item);
    if (!m.boards.some((b) => b.id === c.board)) throw new Error('That artboard isn’t there any more.');
    const text = String(c.text || '').trim().slice(0, MAX_NOTE);
    if (!text) throw new Error('Say what to change.');
    const list = this.changes(item);
    const num = list.reduce((a, x) => Math.max(a, x.n || 0), 0) + 1;
    const a = c.anchor || {};
    const anchor = a.kind === 'el' ? { kind: 'el', path: String(a.path || '').slice(0, 600), tag: String(a.tag || '').slice(0, 20), label: String(a.label || '').slice(0, 120), x: num0(a.x), y: num0(a.y), w: num0(a.w), h: num0(a.h) }
      : a.kind === 'area' ? { kind: 'area', x: num0(a.x), y: num0(a.y), w: num0(a.w), h: num0(a.h) } : { kind: 'board' };
    const ch = { id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, n: num, board: c.board, anchor, by: by || 'You', at: Date.now(), v: m.version || 0,
      state: 'queued', host: host || '', task: '', msgs: [{ by: by || 'You', text, at: Date.now() }] };
    list.push(ch);
    this.saveChanges(item, list);
    this.emit('change', { item, by, what: 'change', change: ch.id });
    return ch;
  }
  // A change by its id or number (#3 or 3).
  changeOf(item, id) {
    const q = String(id || '').replace(/^#/, '');
    return this.changes(item).find((x) => x.id === q || String(x.n) === q) || null;
  }
  // Changes one change: fn(change) edits it in place; return false from fn to leave it as it was.
  editChange(item, id, fn, by) {
    const list = this.changes(item);
    const q = String(id || '').replace(/^#/, '');
    const c = list.find((x) => x.id === q || String(x.n) === q);
    if (!c) throw new Error(`No change ${id}.`);
    if (fn(c) === false) return c;
    this.saveChanges(item, list);
    this.emit('change', { item, by, what: 'change', change: c.id });
    return c;
  }
  removeChange(item, id, by) {
    const list = this.changes(item);
    const c = list.find((x) => x.id === id);
    if (!c) return;
    list.splice(list.indexOf(c), 1);
    this.saveChanges(item, list);
    this.emit('change', { item, by, what: 'change', change: id });
  }

  // For sharing: the design as named values, each one changed on its own. meta: the title and
  // artboards; b:<id>: an artboard's HTML; c:<id>: a change.
  values(item) {
    const m = this.meta(item);
    const v = {};
    // Pictures first, so an artboard never arrives before what it shows. Only the ones shown now.
    const html = {};
    for (const b of m.boards) { try { html[b.id] = this.html(item, b.id); } catch (e) { /* missing */ } }
    for (const n of this.refs(Object.values(html).join('\n'))) { try { v['p:' + n] = fs.readFileSync(this.picFile(item, n)).toString('base64'); } catch (e) { /* not there */ } }
    v.meta = { title: m.title, boards: m.boards, version: m.version || 0, by: m.by || '', at: m.at || 0 };
    for (const id of Object.keys(html)) v['b:' + id] = html[id];
    for (const c of this.changes(item)) v['c:' + c.id] = c;
    return v;
  }
  setValues(item, v, by) {
    const p = this.full(item);
    fs.mkdirSync(path.join(p, 'boards'), { recursive: true });
    const old = (() => { try { return this.meta(item); } catch (e) { return { boards: [] }; } })();
    const meta = v.meta && typeof v.meta === 'object' ? v.meta : old;
    const boards = (Array.isArray(meta.boards) ? meta.boards : []).filter((b) => b && /^[a-z0-9][a-z0-9-]*$/.test(String(b.id)));
    for (const k of Object.keys(v)) {
      if (!k.startsWith('p:') || typeof v[k] !== 'string' || !PIC_NAME.test(k.slice(2))) continue;
      const f = this.picFile(item, k.slice(2)), buf = Buffer.from(v[k], 'base64');
      if (buf.length > 4 * PIC_MAX) continue;
      let cur = null;
      try { cur = fs.readFileSync(f); } catch (e) { /* new */ }
      if (!cur || !cur.equals(buf)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); }
    }
    for (const b of boards) {
      const html = v['b:' + b.id];
      if (typeof html === 'string' && Buffer.byteLength(html) <= MAX_HTML) {
        const f = this.boardFile(item, b.id);
        let cur = null;
        try { cur = fs.readFileSync(f, 'utf8'); } catch (e) { /* new */ }
        if (cur !== html) KEEP.write(f, html);
        this.known(item, b.id, html); // not an agent's edit, when one checks the files
      }
    }
    for (const b of old.boards) if (!boards.some((x) => x.id === b.id)) {
      // Taken out by someone it's shared with: kept in the history, like one taken out here.
      const hist = path.join(this.full(item), 'history');
      fs.mkdirSync(hist, { recursive: true });
      try { fs.renameSync(this.boardFile(item, b.id), path.join(hist, `${b.id}.v${Number(meta.version) || 0}.html`)); } catch (e) { /* gone */ }
      fs.rmSync(this.knownFile(item, b.id), { force: true });
    }
    this.saveMeta(item, { ...(old.removed ? { removed: old.removed } : {}), title: String(meta.title || old.title || item), boards, version: Number(meta.version) || old.version || 0, by: String(meta.by || by || ''), task: old.task || '', at: Number(meta.at) || Date.now() });
    const ch = Object.keys(v).filter((k) => k.startsWith('c:') && v[k] && typeof v[k] === 'object' && Array.isArray(v[k].msgs)).map((k) => v[k]).filter((c) => boards.some((b) => b.id === c.board));
    this.saveChanges(item, ch.sort((a, b) => (a.n || 0) - (b.n || 0)));
    this.emit('change', { item, by, what: 'shared', shared: true });
  }
}
function num0(x) { const n = Math.round(Number(x)); return Number.isFinite(n) ? Math.max(-10000, Math.min(20000, n)) : 0; }

module.exports = { Designs, slug };
