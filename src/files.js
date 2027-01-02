'use strict';
// Files, Pylon's third app: real files in ~/Pylon/Files, in folders you can also open in Finder.
// Files you add (picked, or dropped on the page) are moved in, read, given a clear name when theirs
// is vague, and put in a folder: one an agent picks (an existing one, or a new one it makes), or the
// folder they were dropped on. Each add is one sort, kept in the history with Undo.
// Everything is indexed (its text, by page, slide, sheet or part) in a SQLite full-text index, so
// they can be searched, and asked about: the agent answers from the parts that match, citing them.
// The reading and the writing of that index are on a thread of its own (files-reader.js, files-index.js).
// Pylon's own data lives in ~/Pylon/Files/.pylon (the index, the history, folders' notes).
const fs = require('fs');
const KEEP = require('./keep');
const AS = require('./convert');
const PLACE = require('./maker-place');
const INDEX = require('./files-index');
const READER = require('./files-reader');
const { PACKAGE, PLAIN, SHEETS, IMAGES, TEXTUTIL, NO_TEXT, SECRET_NAME, SECRET_TEXT, KEPT_UNREAD, extOf, chunks, needsPylon } = require('./files-text');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { EventEmitter } = require('events');

const META = '.pylon';
const INBOX = 'Inbox';
const LOOK_BATCH = 5; // pictures in one look
const LOOK_PAGES = 40; // scanned pages of one PDF worth looking at
const SEE = [
  'You read pictures for a search index of a person\'s files: photos, screenshots, receipts, scanned pages, forms, IDs, whiteboards.',
  'For each picture, in order, write exactly this, and nothing else:',
  '=== <its number>',
  'About: <one or two sentences: what it is, and the key facts: who or what, from whom, amounts, dates, places, numbers that identify it>',
  'Text:',
  '<every piece of readable text in it, transcribed faithfully, in reading order; a table as one row per line, cells separated by " | ";',
  'write "(none)" when there is no text>',
  'Never guess or invent anything that is not visible; write [unclear] for what cannot be read.'].join('\n');
const STOP = new Set(('a an and are as at be but by can do does for from had has have how i if in into is it its me my of on or our so ' +
  'that the their them then there these they this to was we were what when where which who why will with you your about any all ' +
  'did get got just more most much no not now off out over same some such than too very want would should could tell show find').split(' '));

const run = (cmd, args, opts) => new Promise((resolve) => execFile(cmd, args, Object.assign({ maxBuffer: 64e6, timeout: 120000 }, opts || {}), (err, out) => resolve(err ? null : out)));
const now = () => Date.now();
const id = () => crypto.randomBytes(5).toString('hex');
// A name that is safe as one file or folder name.
const clean = (s) => String(s || '').replace(/[/\\:\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 180);
// The same for a file that isn't in Files (src/moving-things.js): by its name, or how it begins. Never through a link.
async function holdsKey(abs) {
  if (SECRET_NAME.test(path.basename(abs))) return true;
  if (NO_TEXT.has(path.extname(abs).slice(1).toLowerCase())) return false;
  let f;
  try { f = await fs.promises.open(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0)); const b = Buffer.alloc(1 << 16), r = await f.read(b, 0, b.length, 0); return SECRET_TEXT.test(b.toString('utf8', 0, r.bytesRead)); } catch (e) { return false; } finally { if (f) await f.close(); }
}
// The types Files knows: a new name ending in one of these has its type already.
const KNOWN = (ext) => PLAIN.has(ext) || SHEETS.has(ext) || IMAGES.has(ext) || TEXTUTIL.has(ext) || /^(pdf|docx|pptx|ppt|pages|key|zip|gz|tar|dmg|pkg|mp3|m4a|wav|mp4|mov|m4v|webm|svg|epub|ics|vcf|psd|ai)$/.test(ext);
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u; // written without spaces between words
// Moved, also from another disk (a rename can't cross one).
function move(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(from, to); } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.cpSync(from, to, { recursive: true, preserveTimestamps: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}
// "Name (2).pdf", cut where it must be to fit in the 255 characters macOS allows a name.
function numbered(name, n) {
  let ext = path.extname(name);
  if (ext.length > 20) ext = ''; // not a type: a full stop in a long title
  const end = (n > 1 ? ` (${n})` : '') + ext;
  return name.slice(0, name.length - ext.length).slice(0, 255 - end.length).replace(/[\ud800-\udbff]$/, '') + end;
}
// A free name in a folder: "Name (2).pdf" when "Name.pdf" is taken.
function free(dir, name) {
  let n = 1, out = numbered(name, 1);
  while (fs.existsSync(path.join(dir, out))) out = numbered(name, ++n);
  return out;
}

// A folder removed if nothing is left in it but empty folders (and Finder's .DS_Store).
function rmEmpty(dir) {
  let st;
  try { st = fs.statSync(dir); } catch (e) { return true; }
  if (!st.isDirectory()) return false;
  let empty = true;
  for (const e of fs.readdirSync(dir)) {
    if (e === '.DS_Store') continue;
    if (!rmEmpty(path.join(dir, e))) empty = false;
  }
  if (empty) try { fs.rmSync(dir, { recursive: true }); } catch (e) { return false; }
  return empty;
}

class Files extends EventEmitter {
  // o.think(system, input) → the agent's text answer (or throws).
  constructor(dir, o) {
    super();
    this.dir = dir;
    this.o = o || {};
    this.meta = path.join(dir, META);
    fs.mkdirSync(this.meta, { recursive: true });
    this.db = INDEX.open(path.join(this.meta, 'index.sqlite'));
    this.histFile = path.join(this.meta, 'history.json');
    this.history = KEEP.readJson(this.histFile, [], KEEP.isList);
    this.queue = [];
    this.coming = new Map(); // sorts of thousands still being moved in: their id → until it's done
    this.working = null;
    this.resume();
    this.scanning = null;
    this.ready = this.scan().catch((e) => console.error('Files scan:', e.message));
    try {
      this.watcher = KEEP.watch(dir, { recursive: true, want: (f) => !/(^|\/)\./.test(f) }, (ev, f) => { if (f && !String(f).startsWith(META) && !this.working) this.soon(); });
    } catch (e) { /* no watching: scans on open */ }
  }
  // Files moved in but not placed when Pylon closed: sorted now. Twice interrupted (or stopped
  // before this was done), they go in Inbox, where they're seen.
  resume() {
    const left = [];
    for (const b of this.history) {
      const was = b.state;
      if (was === 'working') b.state = 'stopped';
      const items = this.unplaced(b);
      if (!items.length) continue;
      b.tries = (b.tries || 0) + 1;
      if (was === 'working' && b.tries < 3) { for (const it of items) it.state = 'waiting'; b.state = 'working'; left.push(b); } else this.rescue(b);
    }
    if (!left.length) return;
    this.saveHistory();
    setTimeout(() => { this.queue.push(...left); this.pump(); }, 4000).unref?.();
  }
  unplaced(b) { return (b.items || []).filter((it) => !it.to && it.stage && it.state !== 'undone' && fs.existsSync(it.stage)); }
  // What wasn't placed goes in Inbox (or back where it came from): never left in the hidden folder.
  rescue(b) {
    for (const it of this.unplaced(b)) {
      const inbox = path.join(this.dir, INBOX);
      try { fs.mkdirSync(inbox, { recursive: true }); it.to = path.join(inbox, free(inbox, it.was)); move(it.stage, it.to); it.state = 'inbox'; } catch (e) {
        it.to = ''; it.state = 'failed'; it.error = e.message;
        try { move(it.stage, path.join(path.dirname(it.src), free(path.dirname(it.src), it.was))); } catch (err) { console.error('Files: left in', it.stage, err.message); }
      }
    }
    rmEmpty(path.join(this.meta, 'incoming', b.id));
    this.saveHistory();
    this.soon();
  }
  // Its folder is about to move: nothing here holds on to it.
  close() { this.shut = true; clearTimeout(this.scanTimer); clearTimeout(this.chTimer); try { if (this.watcher) this.watcher.close(); } catch (e) { /* closed */ } READER.close(this.dir).catch(() => {}).then(() => { try { this.db.close(); } catch (e) { /* closed */ } }); }
  // (What comes while it's read may be in a folder looked through already: once more, then.)
  soon() { if (this.shut) return; if (this.scanning) { this.again = true; return; } clearTimeout(this.scanTimer); this.scanTimer = setTimeout(() => this.scan().catch(() => {}), 1500); }
  saveHistory() { KEEP.writeJson(this.histFile, this.history.slice(-200).map((b) => Object.assign({}, b, { items: (b.items || []).map((it) => Object.assign({}, it, { parts: undefined })) }))); }
  // How a sort is getting on, kept and told. One of thousands: now and then, as each time it's all of them.
  step(b, save) {
    if (b.items.length > 50 && Date.now() - (this.stepAt || 0) < 1000) return;
    if (save) this.saveHistory();
    this.emit('progress', this.view(b));
    this.stepAt = Date.now();
  }
  changed() { clearTimeout(this.chTimer); this.chTimer = setTimeout(() => this.emit('change'), 150); }

  /* ---------- Where things are ---------- */
  abs(rel) {
    const p = path.resolve(this.dir, String(rel || '').replace(/^\/+/, ''));
    if (p !== this.dir && !p.startsWith(this.dir + path.sep)) return null;
    const r = path.relative(this.dir, p);
    if (r.split(path.sep)[0] === META) return null;
    return p;
  }
  rel(abs) { return path.relative(this.dir, abs).split(path.sep).join('/'); }
  folderRow(rel) { return this.db.prepare('select about, pinned from folders where rel = ?').get(rel) || { about: '', pinned: 0 }; }
  pinnedIn(rel) {
    // A folder is pinned when it, or a folder it's in, is.
    const parts = String(rel || '').split('/').filter(Boolean);
    for (let i = parts.length; i > 0; i--) if (this.folderRow(parts.slice(0, i).join('/')).pinned) return parts.slice(0, i).join('/');
    return '';
  }
  // What's directly in a folder: its folders (with how many files, when updated, what's in them)
  // and its files (with what each is).
  list(rel) {
    rel = String(rel || '').replace(/^\/+|\/+$/g, '');
    const dir = this.abs(rel);
    if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
    const folders = [], files = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        const s = this.db.prepare(`select count(*) n, max(mtime) m from files where ${INDEX.IN}`).get(...INDEX.within(r));
        const f = this.folderRow(r);
        let updated = s.m || 0;
        if (!updated) try { updated = fs.statSync(path.join(dir, e.name)).mtimeMs; } catch (err) { /* gone */ }
        // Not described yet: what's in it, by its folders' names.
        let about = f.about;
        if (!about) try { about = fs.readdirSync(path.join(dir, e.name), { withFileTypes: true }).filter((x) => x.isDirectory() && !x.name.startsWith('.')).map((x) => x.name).slice(0, 6).join(', '); } catch (err) { /* gone */ }
        folders.push({ name: e.name, rel: r, count: s.n, updated, about, pinned: !!f.pinned });
      } else if (e.isFile()) {
        const row = this.db.prepare('select size, mtime, summary, parts from files where rel = ?').get(r);
        let st = null;
        if (!row) try { st = fs.statSync(path.join(dir, e.name)); } catch (err) { continue; }
        files.push({ name: e.name, rel: r, ext: extOf(e.name), size: row ? row.size : st.size, mtime: row ? row.mtime : st.mtimeMs, summary: row ? row.summary : '', read: !!row, text: !!(row && row.parts) });
      }
    }
    // Inbox first (it needs you), then by name.
    folders.sort((a, b) => (b.name === INBOX) - (a.name === INBOX) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    files.sort((a, b) => b.mtime - a.mtime);
    const tot = this.db.prepare('select count(*) n from files').get().n;
    return { rel, folders, files, pinned: !!this.pinnedIn(rel), about: rel ? this.folderRow(rel).about : '', total: tot, folderCount: this.countFolders() };
  }
  all() { return this.db.prepare('select rel, name, size, mtime, summary from files').all(); }
  // For an agent, before it begins: what's here. since: only what came, changed or moved after that
  // time, by when it was read here (a file's own date comes with it), but for what the task (not) put
  // here itself. Few files: each, with what it is. Many: the folders, and the newest. Names are told
  // whole, so they open; what may hold a key isn't listed.
  brief(since, not) {
    const flat = (x) => String(x || '').replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]+/g, ' ');
    const about = (x, n) => { const t = flat(x).trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
    const line = (f) => `- ${flat(f.rel)}${f.summary ? ': ' + about(f.summary, 140) : ''}`;
    const where = "secret = 0 and (? = 0 or (seen > ? and (by = '' or by <> ?)))", args = [since || 0, since || 0, String(not || '')];
    const n = this.db.prepare(`select count(*) n from files where ${where}`).get(...args).n;
    if (!n) return '';
    const newest = (k) => this.db.prepare(`select rel, summary from files where ${where} order by max(added, seen) desc limit ?`).all(...args, k).map(line);
    if (n <= 30) return newest(30).join('\n');
    if (since) return newest(15).concat(`- and ${n - 15} more`).join('\n');
    const dirs = new Map();
    for (const f of this.db.prepare(`select rel from files where ${where}`).all(...args)) {
      const at = f.rel.split('/').slice(0, -1);
      for (let k = 1; k <= Math.min(2, at.length); k++) { const d = at.slice(0, k).join('/'); dirs.set(d, (dirs.get(d) || 0) + 1); }
    }
    // Too many for a line each: the outer folders first.
    const all = [...dirs.keys()].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
    const tops = all.slice(0, 30).sort().map((d) => { const w = this.folderRow(d).about; return `- ${flat(d)}/ (${dirs.get(d)})${w ? ': ' + about(w, 100) : ''}`; });
    return [`${n} files. Folders:`].concat(tops, all.length > 30 ? [`- and ${all.length - 30} more folders`] : [], 'The newest:', newest(10)).join('\n');
  }
  count() { return this.db.prepare('select count(*) n from files').get().n; }
  countFolders() {
    let n = 0;
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.')) { n++; walk(path.join(d, e.name)); } };
    try { walk(this.dir); } catch (e) { /* gone */ }
    return n;
  }
  // Every folder, for the agent placing files (and for its own use): "School/Pegasus — about".
  tree(maxDepth) {
    const out = [];
    const walk = (d, depth) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue;
        const r = this.rel(path.join(d, e.name));
        const f = this.folderRow(r);
        const n = this.db.prepare(`select count(*) n from files where ${INDEX.IN}`).get(...INDEX.within(r)).n;
        out.push({ rel: r, about: f.about, pinned: !!f.pinned, count: n });
        if (depth < (maxDepth || 4)) walk(path.join(d, e.name), depth + 1);
      }
    };
    try { walk(this.dir, 1); } catch (e) { /* none */ }
    return out;
  }

  /* ---------- Reading ---------- */
  // A file's text, in parts: a PDF by page, slides by slide, a spreadsheet by sheet, else in parts.
  async extract(abs, name) {
    const no = Object.assign([], { secret: true });
    if (SECRET_NAME.test(name || '') || SECRET_NAME.test(path.basename(abs))) return no;
    const parts = await this.textOf(abs);
    return SECRET_TEXT.test(parts.map((p) => p.text).join('\n')) ? no : parts;
  }
  async textOf(abs) {
    const ext = extOf(abs);
    if (!needsPylon(ext)) return READER.text(abs);
    try {
      const size = fs.statSync(abs).size;
      if (!size) return [];
      if (IMAGES.has(ext)) {
        const [text] = await this.see([{ src: abs }]);
        return chunks(text || '', 'part');
      }
      if (ext === 'pdf') {
        const out = await AS.pdfText(abs);
        if (!out) return [];
        const pages = out.map((t) => String(t || '').trim());
        // Pages that are pictures of text (a scan): looked at.
        const scans = pages.map((t, i) => (t.replace(/\s+/g, '').length < 30 ? i + 1 : 0)).filter(Boolean).slice(0, LOOK_PAGES);
        if (scans.length && this.o.look) {
          const tmp = PLACE.folder('pyl-pages-');
          try {
            const made = await AS.pdfPages(abs, tmp, scans);
            const seen = await this.see(made.map((f) => ({ src: f, ready: true })));
            made.forEach((f, k) => { const n = Number(/page-(\d+)\.png$/.exec(f)[1]); if (seen[k]) pages[n - 1] = seen[k]; });
          } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
        }
        return pages.map((t, i) => ({ loc: `page ${i + 1}`, text: t })).filter((p) => p.text);
      }
      const out = await AS.wordText(abs);
      return chunks(out || '', 'part');
    } catch (e) { return []; }
  }
  // What pictures show, written down by the agent: [text for each] ('' where it couldn't).
  // Each is made a JPEG of at most 2000 px first (HEIC and TIFF too), unless it's ready.
  async see(list) {
    if (!this.o.look || !list.length) return list.map(() => '');
    const tmp = PLACE.folder('pyl-look-');
    const out = [];
    try {
      const imgs = [];
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (it.ready) { imgs.push(it.src); continue; }
        const to = path.join(tmp, `${i + 1}.jpg`);
        imgs.push(await AS.make(it.src, to, { kind: 'jpeg', quality: 80, side: 2000 }).then(() => to, () => ''));
      }
      for (let i = 0; i < imgs.length; i += LOOK_BATCH) {
        const group = imgs.slice(i, i + LOOK_BATCH).map((f, k) => ({ f, k: i + k })).filter((x) => x.f);
        if (!group.length) continue;
        // Ready pictures may live elsewhere: all in one folder, for the agent to read.
        const files = group.map((x) => {
          if (path.dirname(x.f) === tmp) return x.f;
          const to = path.join(tmp, `p${x.k + 1}${path.extname(x.f)}`);
          fs.copyFileSync(x.f, to);
          return to;
        });
        let text = '';
        try { text = await this.o.look(SEE, group.length > 1 ? `Read these ${group.length} pictures.` : 'Read this picture.', files); } catch (e) { continue; }
        const parts = String(text || '').split(/^===\s*(\d+)\s*$/m);
        for (let j = 1; j < parts.length; j += 2) {
          const x = group[Number(parts[j]) - 1];
          if (x) out[x.k] = parts[j + 1].trim().replace(/^Text:\s*\(none\)\s*$/m, '').trim();
        }
        if (parts.length === 1 && group.length === 1) out[group[0].k] = String(text || '').trim();
      }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    return list.map((_, i) => out[i] || '');
  }
  // Into the index (again): the file's facts and its parts: read already, or else now (files-reader.js, put).
  index(rel, o) { const { parts, ...more } = o || {}; return READER.put(this.dir, rel, parts ? { ...more, parts: [...parts], keyed: !!parts.secret } : more, { read: (abs) => this.textOf(abs) }); }
  // One that may hold a key, known by its name before it's at its place: a scan that finds it there first doesn't read it.
  // With its name's part, as it may stay like this. (In INDEX.all: the row and its part together.)
  unread(rel, was) {
    if (this.db.prepare('update files set secret = 2 where rel = ?').run(rel).changes) return;
    const st = fs.statSync(was), num = INDEX.newNum(), name = path.basename(rel);
    const row = this.db.prepare("insert into parts (rel, loc, name, text) values (?, '', ?, '')").run(rel, name.replace(/[._-]+/g, ' ')).lastInsertRowid;
    this.db.prepare('insert into part_of (row, num) values (?, ?)').run(row, num);
    this.db.prepare('insert into files (rel, name, ext, size, mtime, summary, added, secret, seen, num) values (?, ?, ?, ?, ?, ?, ?, 2, ?, ?)')
      .run(rel, name, extOf(rel), st.size, Math.round(st.mtimeMs), KEPT_UNREAD, now(), now(), num);
  }
  // Found no more at once; its parts go at the next scan.
  forget(rel) { this.db.prepare('delete from files where rel = ?').run(rel); }
  // The index caught up with the folder: files new or changed since (put there in Finder, say)
  // are read, files gone are dropped. On a thread of its own: thousands at once take minutes.
  scan() {
    if (this.scanning) return this.scanning;
    if (this.shut) return Promise.resolve();
    this.scanning = READER.scan(this.dir, { read: (abs) => this.textOf(abs), some: () => this.changed() }).then((did) => {
      if (this.shut) return;
      // Folders' notes for folders that are no longer there.
      for (const f of this.db.prepare('select rel from folders').all()) if (!fs.existsSync(path.join(this.dir, f.rel))) this.db.prepare('delete from folders where rel = ?').run(f.rel);
      if (did) this.changed();
    }).finally(() => { this.scanning = null; if (this.again) { this.again = false; this.soon(); } });
    return this.scanning;
  }

  /* ---------- Adding: moved in, read, placed ---------- */
  // Files (or folders: the files in them) moved in, to be sorted. into: a folder they go in (it
  // only picks the subfolder and names), or '' for the agent to place them anywhere.
  add(paths, o) {
    o = o || {};
    const into = String(o.into || '').replace(/^\/+|\/+$/g, '');
    if (into && !this.abs(into)) throw new Error('No such folder.');
    const b = { id: 'b' + id(), at: now(), by: o.by || 'You', task: o.task || '', trigger: o.trigger || '', into, state: 'working', items: [], made: [], error: '' };
    const stage = path.join(this.meta, 'incoming', b.id);
    const names = new Set();
    const whole = [];
    const take = (src) => {
      const st = fs.statSync(src);
      if (st.isDirectory()) {
        if (PACKAGE.test(src)) { whole.push(path.basename(src)); return; }
        for (const e of fs.readdirSync(src)) if (!e.startsWith('.')) take(path.join(src, e));
        return;
      }
      if (!st.isFile()) return;
      let name = path.basename(src);
      for (let n = 2; names.has(name.toLowerCase()); n++) name = numbered(path.basename(src), n);
      names.add(name.toLowerCase());
      b.items.push({ src, was: path.basename(src), stage: path.join(stage, name), state: 'waiting', to: '', summary: '' });
    };
    for (const p of paths || []) {
      const src = path.resolve(String(p));
      if (src === this.dir || src === this.meta || src.startsWith(this.meta + path.sep) || this.dir.startsWith(src + path.sep) || src === require('os').homedir() || src.split(path.sep).length < 3) continue;
      if (!fs.existsSync(src)) continue;
      try { take(src); } catch (e) { /* unreadable: skipped */ }
    }
    if (!b.items.length) throw new Error(whole.length ? `${whole[0]} is a folder the Mac shows as one file, which Files can’t keep. It’s where it was.` : 'Nothing to add.');
    if (whole.length) b.error = `${whole.length === 1 ? `${whole[0]} was` : `${whole.length} (${whole.slice(0, 3).join(', ')}) were`} left where ${whole.length === 1 ? 'it was' : 'they were'}: Files can’t keep a folder the Mac shows as one file`;
    fs.mkdirSync(stage, { recursive: true });
    // Moved now (so they're out of Downloads at once), placed when read.
    const bring = (it) => {
      try { move(it.src, it.stage); } catch (e) { it.state = 'failed'; it.error = e.message; it.stage = ''; }
      if (it.src.startsWith(this.dir + path.sep)) {
        const rel = this.rel(it.src), row = this.db.prepare('select secret from files where rel = ?').get(rel);
        if (row && row.secret === 2) it.secret = true; // still not read, by the sorter either
        this.forget(rel);
      }
    };
    // A folder dropped in leaves nothing behind once its files are moved out (only empty folders go).
    // Never a folder of the Mac's own (Downloads, Desktop…): those stay, emptied.
    const home = require('os').homedir();
    const tidy = () => { for (const p of paths || []) { const src = path.resolve(String(p)); if (path.dirname(src) !== home && src !== home && src.split(path.sep).length > 3) rmEmpty(src); } };
    this.history.push(b);
    // Thousands: some at a time, and sorted once they're all in. (Cut off, those not in yet are where they were.)
    for (const it of b.items.slice(0, 200)) bring(it);
    if (b.items.length > 200) this.coming.set(b.id, (async () => {
      for (let i = 200; i < b.items.length; i++) { if (i % 20 === 0) await new Promise((r) => setImmediate(r)); if (b.items[i].state === 'waiting') bring(b.items[i]); }
      tidy();
    })().catch((e) => console.error('Files: moving in:', e.message))); else tidy();
    this.saveHistory();
    this.queue.push(b);
    this.emit('progress', this.view(b));
    this.pump();
    return this.view(b);
  }
  view(b) {
    return { id: b.id, at: b.at, by: b.by, into: b.into, state: b.state, error: b.error, undone: !!b.undone, made: b.made,
      items: b.items.map((it) => ({ was: it.was, name: it.to ? path.basename(it.to) : it.was, to: it.to ? this.rel(it.to) : '', folder: it.to ? path.dirname(this.rel(it.to)).replace(/^\.$/, '') : '', state: it.state, summary: it.summary || '', src: it.src })) };
  }
  batches() { return this.history.slice().reverse().map((b) => this.view(b)); }
  active() { return this.history.filter((b) => b.state === 'working').map((b) => this.view(b)); }
  async pump() {
    if (this.working || !this.queue.length) return;
    const b = this.working = this.queue.shift();
    try { await this.sort(b); } catch (e) { b.error = e.message; } finally {
      if (!b.undone) this.rescue(b);
      b.state = b.undone ? 'undone' : 'done';
      this.working = null;
      this.saveHistory();
      this.emit('progress', this.view(b));
      this.changed();
      const placed = b.items.filter((it) => it.to);
      if (placed.length) this.emit('event', 'file.sorted', { count: placed.length, folders: [...new Set(placed.map((it) => path.dirname(this.rel(it.to))))].join(', '), by: b.by, task: b.task || '', trigger: b.trigger || '' });
      this.pump();
    }
  }
  async sort(b) {
    await this.coming.get(b.id);
    this.coming.delete(b.id);
    const items = b.items.filter((it) => it.state === 'waiting');
    // Read each, three at a time (a picture waits on the agent looking at it).
    const todo = items.slice();
    const worker = async () => {
      for (let it; (it = todo.shift());) {
        if (it.state === 'undone') continue;
        it.state = 'reading';
        this.step(b);
        try { it.parts = it.secret ? Object.assign([], { secret: true }) : await this.extract(it.stage, it.was); } catch (e) { it.parts = []; }
        if (it.state !== 'undone') it.state = 'placing';
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    this.emit('progress', this.view(b));
    // Dropped on a pinned folder: put there as they are.
    const pin = b.into && this.pinnedIn(b.into);
    let plan = [];
    if (!pin && this.o.think) {
      for (let i = 0; i < items.length; i += 20) {
        const group = items.slice(i, i + 20);
        try { plan = plan.concat(await this.place(group, b.into, i)); } catch (e) { b.error = e.message || String(e); }
      }
    } else if (!pin) b.error = 'No coding agent to sort with: they’re in Inbox.';
    const folderNotes = {}, planned = new Map(plan.slice().reverse().map((x) => [x.i, x]));
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.state === 'undone') continue;
      const p = planned.get(i + 1) || {};
      let folder = pin ? b.into : String(p.folder || '').replace(/^\/+|\/+$/g, '').split('/').map(clean).filter(Boolean).join('/');
      if (!folder || !this.abs(folder)) folder = b.into || INBOX;
      // Inbox is the one at the top, for what nobody placed: one told where to go goes there.
      if (b.into && folder.split('/').pop() === INBOX && b.into.split('/').pop() !== INBOX) folder = b.into;
      if (b.into && folder !== b.into && !folder.startsWith(b.into + '/')) folder = `${b.into}/${folder}`;
      // Never into a pinned folder it wasn't dropped on.
      if (!b.into && this.pinnedIn(folder)) folder = INBOX;
      let name = pin ? it.was : clean(p.name) || it.was;
      if (extOf(name) !== extOf(it.was)) name = `${name.replace(/\.[a-z0-9]{1,6}$/i, '')}${path.extname(it.was)}`;
      const dir = this.abs(folder);
      const parts = folder.split('/');
      for (let k = 1; k <= parts.length; k++) { const f = parts.slice(0, k).join('/'); if (!fs.existsSync(path.join(this.dir, f))) b.made.push(f); }
      fs.mkdirSync(dir, { recursive: true });
      const to = path.join(dir, free(dir, name));
      const rel = this.rel(to);
      try { if (it.secret || SECRET_NAME.test(it.was)) INDEX.all(this.db, () => this.unread(rel, it.stage)); move(it.stage, to); } catch (e) { this.forget(rel); it.error = e.message; continue; } // to Inbox, by rescue()
      it.to = to;
      it.summary = String(p.summary || '').slice(0, 300);
      it.state = folder === INBOX ? 'inbox' : 'done';
      try { await this.index(rel, { parts: it.parts, summary: it.summary, by: b.task, was: it.was, secret: it.secret }); } catch (e) { console.error('Files: not read:', rel, e.message); }
      delete it.parts;
      this.emit('event', 'file.added', { name: path.basename(to), folder, by: b.by, task: b.task || '', trigger: b.trigger || '' });
      this.step(b, true);
      if (p.about) folderNotes[folder] = p.about;
    }
    for (const f of plan.filter((x) => x.folderAbout)) Object.assign(folderNotes, f.folderAbout);
    for (const [rel, about] of Object.entries(folderNotes)) if (rel && rel !== INBOX && fs.existsSync(path.join(this.dir, rel))) this.setAbout(rel, about);
  }
  // The agent's plan for some files: [{i, name, folder, summary}], and what folders hold.
  async place(group, into, offset) {
    const tree = this.tree(4).filter((f) => !f.pinned && f.rel !== INBOX && (!into || f.rel === into || f.rel.startsWith(into + '/')));
    const lines = [];
    lines.push(into ? `These files go in the folder "${into}": choose a subfolder inside it (or "${into}" itself), new or existing.` : 'Place these files in the folders below, or in new folders you make.');
    lines.push('', 'FOLDERS (path — what is in it — files):');
    lines.push(tree.length ? tree.map((f) => `${f.rel} — ${f.about || '(no description)'} — ${f.count}`).join('\n') : '(none yet)');
    lines.push('', 'FILES:');
    group.forEach((it, k) => {
      const text = (it.parts || []).map((p) => p.text).join('\n').slice(0, 2500);
      lines.push(`--- ${k + 1}. ${it.was} (${extOf(it.was) || 'no type'}, ${(fs.statSync(it.stage).size / 1024).toFixed(0)} KB)`);
      lines.push(text ? text : (it.parts || []).secret ? '(not read: it may hold a key. Name and file it by its name)' : '(no text could be read: decide from the name, or put it in Inbox)');
    });
    const system = [
      'You file documents for a person, into a tidy folder tree on their Mac. Answer with JSON only, no prose, in this shape:',
      '{"files":[{"i":1,"name":"<new file name with its extension>","folder":"<folder path>","summary":"<one line: what it is>"}],"folders":{"<folder path>":"<a short line: what is in it>"}}',
      'Rules: Prefer an existing folder when one fits; make a new folder only when none does. Folder paths use "/", at most 3 levels,',
      'short plain names in Title Case (Finance/Taxes/2025, School/Pegasus/2026-27, Home/Manuals, Work/Contracts). Group by what the',
      'document is about, and by year when there are many of a kind. Keep a file\'s name when it is already clear; rename vague names',
      '(scan0042.pdf, Document (3).docx, IMG_2231.jpg, Screenshot 2026-03-14 at 9.41.02.png) to a clear one: what it is, who from, and the date',
      'or year when known (e.g. "2025 W-2 – Acme Corp.pdf", "Receipt – Home Depot – 2026-03-14.jpg"). For a picture, its text is what was seen in it.',
      '(e.g. "2025 W-2 – Acme Corp.pdf"). Never invent facts not in the file. Keep the extension. When a file cannot be understood,',
      'folder "Inbox". In "folders", describe each folder you put files in, and each folder above it (Finance, Finance/Taxes), in under',
      '12 words, as a list of what it holds now (keep what an existing folder\'s description says, adding the new kind of thing).',
      'The summary is one short line (under 15 words).'].join('\n');
    const text = await this.o.think(system, lines.join('\n'));
    const m = String(text || '').match(/\{[\s\S]*\}/);
    if (!m) throw new Error('The agent’s answer couldn’t be read.');
    const j = JSON.parse(m[0]);
    const out = (Array.isArray(j.files) ? j.files : []).map((f) => ({ i: Number(f.i), name: f.name, folder: f.folder, summary: f.summary }));
    if (offset) for (const f of out) f.i += offset;
    if (j.folders && typeof j.folders === 'object') out.push({ i: -1, folderAbout: j.folders });
    return out;
  }
  // Undo a sort: each file back where it came from (if it's still where it was put), and folders
  // it made, if empty, gone.
  undo(bid) {
    const b = this.history.find((x) => x.id === bid);
    if (!b) throw new Error('No such sort.');
    if (b.undone) return this.view(b);
    let back = 0;
    for (const it of b.items) {
      const at = it.to && fs.existsSync(it.to) ? it.to : it.state !== 'done' && it.stage && fs.existsSync(it.stage) ? it.stage : '';
      if (!at) { if (it.state === 'waiting') it.state = 'undone'; continue; } // (not moved in yet: it stays where it is)
      let dest = it.src;
      if (fs.existsSync(dest)) dest = path.join(path.dirname(dest), free(path.dirname(dest), path.basename(dest)));
      try { move(at, dest); back++; if (it.to) this.forget(this.rel(it.to)); it.state = 'undone'; } catch (e) { it.error = e.message; }
    }
    for (const f of b.made.slice().reverse()) {
      const d = path.join(this.dir, f);
      try { if (fs.readdirSync(d).filter((x) => x !== '.DS_Store').length === 0) fs.rmSync(d, { recursive: true }); } catch (e) { /* not empty */ }
    }
    b.undone = true;
    b.state = this.working === b ? 'working' : 'undone';
    this.saveHistory();
    this.emit('progress', this.view(b));
    this.changed();
    return Object.assign(this.view(b), { back });
  }

  /* ---------- Folders and files: by hand ---------- */
  setAbout(rel, about) { this.db.prepare('insert into folders (rel, about) values (?, ?) on conflict(rel) do update set about = excluded.about').run(rel, String(about || '').slice(0, 200)); this.changed(); }
  pin(rel, on) {
    rel = String(rel || '').replace(/^\/+|\/+$/g, '');
    const at = this.abs(rel);
    if (!rel || !at || !fs.existsSync(at) || !fs.statSync(at).isDirectory()) throw new Error(`No folder “${rel}”.`);
    this.db.prepare('insert into folders (rel, pinned) values (?, ?) on conflict(rel) do update set pinned = excluded.pinned').run(rel, on ? 1 : 0);
    this.changed();
  }
  // A file or folder moved (or renamed) inside Files.
  moveTo(rel, folder, name) {
    rel = String(rel || '').replace(/^\/+|\/+$/g, '');
    const from = this.abs(rel);
    if (!from || !fs.existsSync(from)) throw new Error(`No file “${rel}”.`);
    const dir = this.abs(String(folder || '').replace(/^\/+|\/+$/g, ''));
    if (!dir) throw new Error('No such folder.');
    if (dir === from || dir.startsWith(from + path.sep)) throw new Error('A folder can’t go inside itself.');
    fs.mkdirSync(dir, { recursive: true });
    // A new name without its type keeps it ("Lease 2026" for "scan.pdf").
    let as = clean(name) || path.basename(from);
    if (name && fs.statSync(from).isFile() && path.extname(from) && extOf(as) !== extOf(from) && !KNOWN(extOf(as))) as += path.extname(from);
    // The same file under its own name, or with other capitals, isn't in its own way.
    let to = path.join(dir, as);
    try { const a = fs.statSync(to), f = fs.statSync(from); if (a.ino !== f.ino || a.dev !== f.dev) to = path.join(dir, free(dir, as)); } catch (e) { to = path.join(dir, free(dir, as)); }
    const nrel = this.rel(to);
    let rows = [];
    // Held while it moves: the thread that reads doesn't take it for gone.
    INDEX.all(this.db, () => {
    // (One that may hold a key and hasn't been come to yet: known as such before its name no longer says so.)
    if (SECRET_NAME.test(path.basename(from)) && fs.statSync(from).isFile()) this.unread(rel, from);
    if (to !== from) move(from, to);
    // What's known of folders goes with them (what's in them, pinned), and the history finds its files.
    for (const r of this.db.prepare(`select rel from folders where rel = ? or (${INDEX.IN})`).all(rel, ...INDEX.within(rel))) this.db.prepare('update or replace folders set rel = ? where rel = ?').run(nrel + r.rel.slice(rel.length), r.rel);
    rows = this.db.prepare(`select rel, num from files where rel = ? or (${INDEX.IN})`).all(rel, ...INDEX.within(rel));
    const put = this.db.prepare("update or replace files set rel = ?, name = ?, seen = ?, by = '' where num = ?");
    for (const r of rows) { const n = nrel + r.rel.slice(rel.length); put.run(n, path.basename(n), now(), r.num); }
    // (The first part is its name.)
    if (rows.length === 1 && rows[0].rel === rel) this.db.prepare('update parts set name = ? where rowid = (select min(row) from part_of where num = ?)').run(path.basename(nrel).replace(/[._-]+/g, ' '), rows[0].num);
    });
    for (const b of this.history) for (const it of b.items || []) if (it.to === from || (it.to && it.to.startsWith(from + path.sep))) it.to = to + it.to.slice(from.length);
    this.saveHistory();
    this.emit('moved', rel, nrel, rows.map((r) => [r.rel, nrel + r.rel.slice(rel.length)]));
    this.changed();
    return nrel;
  }

  /* ---------- Finding and asking ---------- */
  terms(q) {
    return [...new Set(String(q || '').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || [])].filter((w) => w.length > 1 && !STOP.has(w)).slice(0, 16);
  }
  // Parts that match, best first: {rel, name, folder, loc, snippet}.
  search(q, limit) {
    const words = this.terms(q);
    if (!words.length) return [];
    // Chinese, Japanese, Thai… are indexed a whole run of characters at a time: looked for as they're written.
    const runs = words.filter((w) => CJK.test(w));
    const match = words.map((w) => `"${w.replace(/"/g, '')}"*`).join(' OR ');
    let rows = [];
    try {
      // (parts.parts: the full-text table itself; files has a column of that name.)
      rows = this.db.prepare(`select f.rel, parts.loc, snippet(parts.parts, 3, '«', '»', '…', 18) snip, snippet(parts.parts, 2, '«', '»', '…', 12) nsnip, bm25(parts.parts, 0, 0, 4, 1) score
        from parts cross join part_of o on o.row = parts.rowid cross join files f on f.num = o.num where parts.parts match ? order by score limit ?`).all(match, (limit || 20) * 3);
    } catch (e) { return []; }
    if (runs.length) {
      const like = (c) => runs.map(() => `${c} like ? escape '\\'`).join(' or '), args = runs.map((w) => `%${w.replace(/[%_\\]/g, '\\$&')}%`);
      for (const r of this.db.prepare(`select f.rel, p.loc, p.text, p.name from parts p cross join part_of o on o.row = p.rowid cross join files f on f.num = o.num where ${like('p.text')} or ${like('p.name')} limit 200`).all(...args, ...args)) {
        const w = runs.find((x) => `${r.text}\n${r.name}`.toLowerCase().includes(x)), src = r.text.toLowerCase().includes(w) ? r.text : r.name, at = src.toLowerCase().indexOf(w);
        rows.push({ rel: r.rel, loc: r.loc, snip: `${at > 30 ? '…' : ''}${src.slice(Math.max(0, at - 30), at)}«${src.slice(at, at + w.length)}»${src.slice(at + w.length, at + 60)}…` });
      }
    }
    const out = [], per = {}, seen = new Set();
    for (const r of rows) {
      // A file read whole is one part with no place, like the row its name is in: one hit.
      if (seen.has(r.rel + '\n' + r.loc)) continue;
      seen.add(r.rel + '\n' + r.loc);
      per[r.rel] = (per[r.rel] || 0) + 1;
      if (per[r.rel] > 3) continue;
      out.push({ rel: r.rel, name: path.basename(r.rel), folder: path.dirname(r.rel).replace(/^\.$/, ''), loc: r.loc, snippet: (r.snip || r.nsnip || '').replace(/\s+/g, ' ').trim() });
      if (out.length >= (limit || 20)) break;
    }
    return out;
  }
  part(rel, loc) {
    const r = this.partsOf(rel, loc || '').sort((a, b) => b.text.length - a.text.length)[0];
    return r ? r.text : '';
  }
  // A file's text, all of it or one page/part.
  // A file from what an agent typed: its place in Files, or its name (if only one has it).
  resolve(q) {
    q = String(q || '').trim().replace(/^\/+/, '');
    if (!q) return '';
    const p = this.abs(q);
    if (p && fs.existsSync(p) && fs.statSync(p).isFile()) return this.rel(p);
    const rows = this.matches(q);
    return rows.length === 1 ? rows[0] : '';
  }
  // All a name could be: those called so, else with other spaces or capitals, else without its type ("Lease 2026").
  matches(q) {
    q = String(q || '').trim().replace(/^\/+/, '');
    if (!q) return [];
    const rows = this.db.prepare('select rel from files where name = ? collate nocase or rel like ? escape \'\\\'').all(path.basename(q), '%/' + q.replace(/[%_\\]/g, '\\$&'));
    const at = rows.filter((r) => r.rel.toLowerCase().endsWith(q.toLowerCase()));
    if (rows.length) return (at.length ? at : rows).map((r) => r.rel);
    // Typed again with plain spaces: macOS puts a narrow one before PM in a screenshot's name.
    const loose = (x) => String(x).normalize('NFKC').replace(/[\s\u0000-\u001f\u007f\u0085]+/g, ' ').trim().toLowerCase(), want = loose(q);
    const all = this.db.prepare('select rel from files').all().map((r) => r.rel), is = (x) => x === want || x.endsWith('/' + want);
    const like = all.filter((r) => is(loose(r)));
    return like.length ? like : all.filter((r) => is(loose(r.replace(/\.[a-z0-9]{1,6}$/i, ''))));
  }
  // Everything read from a file, part by part, in order.
  partsOf(rel, loc) { return this.db.prepare(`select p.loc, p.text from files f cross join part_of o on o.num = f.num cross join parts p on p.rowid = o.row where f.rel = ?${loc === undefined ? '' : ' and p.loc = ?'} order by o.row`).all(...(loc === undefined ? [rel] : [rel, loc])); }
  parts(rel) { return this.partsOf(rel).filter((p) => p.text !== ''); }
  read(rel, loc) {
    const rows = loc ? this.partsOf(rel, loc) : this.parts(rel);
    return rows.map((r) => (r.loc ? `[${r.loc}]\n` : '') + r.text).join('\n\n');
  }
  // A question answered from the files: the best-matching parts go to the agent, which answers
  // citing them as [n]. → {answer, sources: [{n, rel, name, folder, loc}]}
  async ask(question) {
    await this.ready;
    const hits = this.search(question, 14);
    if (!hits.length) return { answer: 'Nothing in your files seems to be about that.', sources: [] };
    if (!this.o.think) throw new Error('No coding agent to answer with.');
    const ex = hits.map((h, i) => `[${i + 1}] ${h.folder ? h.folder + '/' : ''}${h.name}${h.loc ? ', ' + h.loc : ''}\n${(this.part(h.rel, h.loc) || h.snippet).slice(0, 2200)}`);
    const system = ['You answer a person\'s question from excerpts of their own files. Use only the excerpts. Be brief and plain: a sentence,',
      'or a few bullet points ("- "); **bold** the key facts (dates, times, amounts). Cite the excerpts you used right after the facts as [1], [2].',
      'If the excerpts do not answer it, say so in one sentence. No preamble, no headings, no list of sources at the end.'].join('\n');
    const today = new Date().toDateString();
    const text = await this.o.think(system, `Today is ${today}.\n\nQUESTION: ${question}\n\nEXCERPTS:\n\n${ex.join('\n\n')}`);
    // The sources it cited, numbered again in the order they're first cited.
    const order = [];
    String(text).replace(/\[(\d+)\]/g, (m, n) => { n = Number(n); if (hits[n - 1] && !order.includes(n)) order.push(n); return m; });
    const answer = String(text).replace(/\[(\d+)\]/g, (m, n) => { const k = order.indexOf(Number(n)); return k < 0 ? '' : `[${k + 1}]`; }).trim();
    return { answer, sources: order.map((n, k) => Object.assign({ n: k + 1 }, hits[n - 1], { snippet: undefined })) };
  }
}

module.exports = { Files, SECRET_NAME, SECRET_TEXT, INBOX, META, IMAGES, holdsKey };
