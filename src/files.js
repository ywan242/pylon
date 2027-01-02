'use strict';
// Files, Pylon's third app: real files in ~/Pylon/Files, in folders you can also open in Finder.
// Files you add (picked, or dropped on the page) are moved in, read, given a clear name when theirs
// is vague, and put in a folder: one an agent picks (an existing one, or a new one it makes), or the
// folder they were dropped on. Each add is one sort, kept in the history with Undo.
// Everything is indexed (its text, by page, slide, sheet or part) in a SQLite full-text index, so
// they can be searched, and asked about: the agent answers from the parts that match, citing them.
// Pylon's own data lives in ~/Pylon/Files/.pylon (the index, the history, folders' notes).
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { EventEmitter } = require('events');

const META = '.pylon';
const INBOX = 'Inbox';
const PLAIN = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'yaml', 'yml', 'xml', 'html', 'htm', 'ini', 'toml', 'py', 'js', 'ts', 'sh', 'sql', 'tex', 'srt', 'vtt', 'eml']);
const SHEETS = new Set(['xlsx', 'xlsm', 'xls', 'ods', 'numbers']);
// Pictures: the agent looks at them (and at scanned PDF pages) and writes down what they show.
const IMAGES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'tif', 'tiff', 'bmp', 'avif']);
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
const TEXTUTIL = new Set(['doc', 'rtf', 'rtfd', 'odt', 'webarchive', 'wordml']);
const CHUNK = 1800; // characters in one part of the index
const MAX_TEXT = 3e6; // characters of one file worth indexing
const STOP = new Set(('a an and are as at be but by can do does for from had has have how i if in into is it its me my of on or our so ' +
  'that the their them then there these they this to was we were what when where which who why will with you your about any all ' +
  'did get got just more most much no not now off out over same some such than too very want would should could tell show find').split(' '));

const run = (cmd, args, opts) => new Promise((resolve) => execFile(cmd, args, Object.assign({ maxBuffer: 64e6, timeout: 120000 }, opts || {}), (err, out) => resolve(err ? null : out)));
const extOf = (name) => path.extname(name).slice(1).toLowerCase();
const now = () => Date.now();
const id = () => crypto.randomBytes(5).toString('hex');
// A name that is safe as one file or folder name.
const clean = (s) => String(s || '').replace(/[/\\:\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 180);
function chunks(text, label) {
  const out = [];
  text = String(text || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  for (let i = 0, n = 1; i < text.length && i < MAX_TEXT; n++) {
    let end = Math.min(text.length, i + CHUNK);
    if (end < text.length) { const br = text.lastIndexOf('\n', end); if (br > i + CHUNK / 2) end = br; }
    out.push({ loc: `${label} ${n}`, text: text.slice(i, end).trim() });
    i = end;
  }
  if (out.length === 1) out[0].loc = '';
  return out;
}
// A folder the Mac shows as one file (an app, an older Pages document): its insides are never taken apart.
const PACKAGE = /\.(app|bundle|framework|photoslibrary|aplibrary|musiclibrary|tvlibrary|imovielibrary|fcpbundle|band|logicx|garageband|rtfd|pages|key|numbers|graffle|sketch|xcodeproj|xcworkspace|playground|workflow|sparsebundle|plugin|prefpane|kext|appex|download|scriv|bear|epub|ooutline|vbox|vmwarevm|pvm|utm)$/i;
// Text as it was saved: UTF-8, or UTF-16 (what Windows' Notepad and Excel can write), from its first bytes.
function readText(abs, max) {
  const fd = fs.openSync(abs, 'r');
  let b;
  try { b = Buffer.alloc(Math.min(fs.fstatSync(fd).size, max)); b = b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)); } finally { fs.closeSync(fd); }
  const as = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(as).decode(b);
}
// What may hold a key or a password: kept and sorted by its name, never read, searched or shown to an
// agent. By its name, then by what's in it.
const SECRET_NAME = /^\.?env(\..*)?$|\.env$|^id_(rsa|dsa|ecdsa|ed25519)(?!.*\.pub$)|\.(pem|key|p12|pfx|ppk|kdbx?|jks|keystore|p8|asc|gpg|ovpn|agilekeychain|1pux|keychain(-db)?)$|^\.?(credentials?|secrets?|netrc|npmrc|pypirc|pgpass|htpasswd|git-credentials)(\.[a-z]+)?$|access_?keys?( \(\d+\))?\.csv$|^rootkey.*\.csv$/i;
const SECRET_TEXT = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----|PuTTY-User-Key-File|\bsecret access key\s*(?:[,|\t]|$)|\baws_secret_access_key\s*[=:]|\b(?:sk-(?:ant|proj)-|sk_live_|rk_live_|ghp_|github_pat_|glpat-|xox[abp]-|AIza)[\w-]{16,}/im;
// Types with no text to read here.
const NO_TEXT = new Set(['zip', 'gz', 'tar', 'dmg', 'pkg', 'mp3', 'm4a', 'wav', 'aiff', 'flac', 'mp4', 'mov', 'm4v', 'webm', 'psd', 'ai', 'sketch', 'fig', 'numbers', 'pages', 'ttf', 'otf', 'woff', 'woff2', 'glb', 'icns', 'eps', 'epub', 'rar', '7z', 'bz2', 'xz', 'avi', 'mkv', 'ogg', 'indd', 'xd', 'blend', 'stl', 'obj', 'fbx', 'usdz', 'ico', 'key']);
const KEPT_UNREAD = 'Not read: it may hold a key or a password';
// The types Files knows: a new name ending in one of these has its type already.
const KNOWN = (ext) => PLAIN.has(ext) || SHEETS.has(ext) || IMAGES.has(ext) || TEXTUTIL.has(ext) || /^(pdf|docx|pptx|ppt|pages|key|zip|gz|tar|dmg|pkg|mp3|m4a|wav|mp4|mov|m4v|webm|svg|epub|ics|vcf|psd|ai)$/.test(ext);
const MAX_BOOK = 80e6; // bytes of one spreadsheet, Word file or slides opened whole to read it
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
    const { DatabaseSync } = require('node:sqlite');
    this.db = new DatabaseSync(path.join(this.meta, 'index.sqlite'));
    this.db.exec(`create table if not exists files (rel text primary key, name text, ext text, size int, mtime int, summary text default '', parts int default 0, added int);
      create table if not exists folders (rel text primary key, about text default '', pinned int default 0);
      create virtual table if not exists parts using fts5(rel unindexed, loc unindexed, name, text, tokenize='porter unicode61');`);
    this.db.exec("delete from parts where text like '%PRIVATE KEY-----%'"); // read before keys were left out
    // secret: it may hold a key, 1 for what's in it (judged again when it changes), 2 for a name it has
    // or had (for good); seen: when it was last read here; by: the task that put it here then.
    const cols = new Set(this.db.prepare('pragma table_info(files)').all().map((c) => c.name));
    if (!cols.has('seen')) {
      this.db.exec('begin');
      for (const c of ['secret int default 0', 'seen int default 0', "by text default ''"]) if (!cols.has(c.split(' ')[0])) this.db.exec(`alter table files add column ${c}`);
      // From before: one without text may have been left unread for a key, under a name it no longer has.
      // Taken as one, never read again to find out; but for types that never have text.
      for (const f of this.db.prepare('select rel, name, ext, size, parts, summary from files').all()) {
        const k = SECRET_NAME.test(f.name) || f.summary === KEPT_UNREAD ? 2 : f.parts || !f.size || NO_TEXT.has(f.ext) ? 0 : IMAGES.has(f.ext) || f.ext === 'pdf' ? 1 : 2;
        if (k) this.db.prepare('update files set secret = ? where rel = ?').run(k, f.rel);
      }
      this.db.exec('commit');
    }
    this.histFile = path.join(this.meta, 'history.json');
    this.history = KEEP.readJson(this.histFile, [], KEEP.isList);
    this.queue = [];
    this.working = null;
    this.resume();
    this.scanning = null;
    this.ready = this.scan().catch((e) => console.error('Files scan:', e.message));
    try {
      this.watcher = KEEP.watch(dir, { recursive: true }, (ev, f) => { if (f && !String(f).startsWith(META) && !this.working) this.soon(); });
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
  close() { this.shut = true; clearTimeout(this.scanTimer); clearTimeout(this.chTimer); try { if (this.watcher) this.watcher.close(); } catch (e) { /* closed */ } Promise.resolve(this.scanning).catch(() => {}).then(() => { try { this.db.close(); } catch (e) { /* closed */ } }); }
  soon() { if (this.shut) return; clearTimeout(this.scanTimer); this.scanTimer = setTimeout(() => this.scan().catch(() => {}), 1500); }
  saveHistory() { KEEP.writeJson(this.histFile, this.history.slice(-200).map((b) => Object.assign({}, b, { items: (b.items || []).map((it) => Object.assign({}, it, { parts: undefined })) }))); }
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
        const s = this.db.prepare("select count(*) n, max(mtime) m from files where rel like ? escape '\\'").get(r.replace(/[%_\\]/g, '\\$&') + '/%');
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
        const n = this.db.prepare("select count(*) n from files where rel like ? escape '\\'").get(r.replace(/[%_\\]/g, '\\$&') + '/%').n;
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
    try {
      const size = fs.statSync(abs).size;
      if (!size || (size > MAX_BOOK && (ext === 'docx' || ext === 'pptx' || SHEETS.has(ext)))) return [];
      if (IMAGES.has(ext)) {
        const [text] = await this.see([{ src: abs }]);
        return chunks(text || '', 'part');
      }
      if (ext === 'pdf') {
        const out = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDF_JXA, abs]);
        if (!out) return [];
        const pages = JSON.parse(out).map((t) => String(t || '').trim());
        // Pages that are pictures of text (a scan): looked at.
        const scans = pages.map((t, i) => (t.replace(/\s+/g, '').length < 30 ? i + 1 : 0)).filter(Boolean).slice(0, LOOK_PAGES);
        if (scans.length && this.o.look) {
          const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pyl-pages-'));
          try {
            const made = JSON.parse(await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PAGES_JXA, abs, tmp, JSON.stringify(scans)]) || '[]');
            const seen = await this.see(made.map((f) => ({ src: f, ready: true })));
            made.forEach((f, k) => { const n = Number(/page-(\d+)\.png$/.exec(f)[1]); if (seen[k]) pages[n - 1] = seen[k]; });
          } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
        }
        return pages.map((t, i) => ({ loc: `page ${i + 1}`, text: t })).filter((p) => p.text);
      }
      if (ext === 'docx') {
        const mammoth = require('mammoth');
        const r = await mammoth.extractRawText({ path: abs });
        return chunks(r.value, 'part');
      }
      if (ext === 'pptx') {
        const JSZip = require('jszip');
        const zip = await JSZip.loadAsync(fs.readFileSync(abs));
        const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10));
        const out = [];
        for (const n of names) {
          const xml = await zip.files[n].async('string');
          const text = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
          if (text.trim()) out.push({ loc: `slide ${n.replace(/\D/g, '')}`, text: text.trim() });
        }
        return out;
      }
      if (SHEETS.has(ext) || ext === 'csv' || ext === 'tsv') {
        if (ext === 'numbers') return [];
        const XLSX = require('xlsx');
        if (!SHEETS.has(ext) && size > MAX_TEXT) return chunks(readText(abs, MAX_TEXT), 'part'); // a very long list: its start, as text
        const book = XLSX.read(fs.readFileSync(abs), { type: 'buffer', dense: true });
        const out = [];
        for (const name of book.SheetNames) {
          const csv = XLSX.utils.sheet_to_csv(book.Sheets[name], { blankrows: false });
          for (const c of chunks(csv, 'part')) out.push({ loc: `${book.SheetNames.length > 1 || ext !== 'csv' ? `sheet ${name}` : ''}${c.loc ? (book.SheetNames.length > 1 || ext !== 'csv' ? ', ' : '') + c.loc : ''}`, text: c.text });
        }
        return out;
      }
      if (TEXTUTIL.has(ext) || ext === 'pages') {
        if (ext === 'pages') return [];
        const out = await run('/usr/bin/textutil', ['-convert', 'txt', '-stdout', abs]);
        return chunks(out || '', 'part');
      }
      if (PLAIN.has(ext)) {
        let text = readText(abs, MAX_TEXT);
        if (ext === 'html' || ext === 'htm') text = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
        return chunks(text, 'part');
      }
      // Another type, or none (README, code): read when it is text after all.
      if (size < 1e6) { const text = readText(abs, size); if (!/[\u0000\ufffd]/.test(text.slice(0, 8192))) return chunks(text, 'part'); }
    } catch (e) { return []; }
    return [];
  }
  // What pictures show, written down by the agent: [text for each] ('' where it couldn't).
  // Each is made a JPEG of at most 2000 px first (HEIC and TIFF too), unless it's ready.
  async see(list) {
    if (!this.o.look || !list.length) return list.map(() => '');
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pyl-look-'));
    const out = [];
    try {
      const imgs = [];
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (it.ready) { imgs.push(it.src); continue; }
        const to = path.join(tmp, `${i + 1}.jpg`);
        const ok = await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', '2000', it.src, '--out', to]);
        imgs.push(ok !== null && fs.existsSync(to) ? to : '');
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
  // Into the index (again): the file's facts and its parts.
  async index(rel, o) {
    const abs = this.abs(rel);
    if (!abs || !fs.existsSync(abs)) { this.forget(rel); return null; }
    const st = fs.statSync(abs);
    const old = this.db.prepare('select summary, added, secret from files where rel = ?').get(rel);
    const name = path.basename(abs);
    // A name that says it holds a key counts for good: under a clearer one it's still not read.
    const named = (old && old.secret === 2) || (o && o.secret) || SECRET_NAME.test(name) || SECRET_NAME.test((o && o.was) || '');
    const parts = named ? [] : (o && o.parts) || await this.extract(abs);
    const secret = named ? 2 : parts.secret ? 1 : 0, was = old && (secret || old.summary !== KEPT_UNREAD) ? old.summary : '';
    this.db.exec('begin'); // all at once: a long file's parts one by one hold everything up
    try {
    this.db.prepare('delete from parts where rel = ?').run(rel);
    const ins = this.db.prepare('insert into parts (rel, loc, name, text) values (?, ?, ?, ?)');
    ins.run(rel, '', name.replace(/[._-]+/g, ' '), '');
    for (const p of parts) ins.run(rel, p.loc, '', p.text);
    this.db.prepare('insert or replace into files (rel, name, ext, size, mtime, summary, parts, added, secret, seen, by) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(rel, name, extOf(name), st.size, Math.round(st.mtimeMs), (o && o.summary) || was || (secret ? KEPT_UNREAD : ''), parts.length, (old && old.added) || now(), secret, now(), (o && o.by) || '');
    this.db.exec('commit');
    } catch (e) { this.db.exec('rollback'); throw e; }
    return parts;
  }
  forget(rel) {
    this.db.prepare('delete from files where rel = ?').run(rel);
    this.db.prepare('delete from parts where rel = ?').run(rel);
  }
  // The index caught up with the folder: files new or changed since (put there in Finder, say)
  // are read, files gone are dropped.
  scan() {
    if (this.scanning) return this.scanning;
    this.scanning = (async () => {
      const seen = new Set();
      const todo = [];
      const walk = (d) => {
        let list = [];
        try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
        for (const e of list) {
          if (e.name.startsWith('.')) continue;
          const p = path.join(d, e.name);
          if (e.isDirectory()) { if (!PACKAGE.test(e.name)) walk(p); continue; }
          if (!e.isFile()) continue;
          const rel = this.rel(p);
          seen.add(rel);
          let st;
          try { st = fs.statSync(p); } catch (err) { continue; }
          const row = this.db.prepare('select size, mtime from files where rel = ?').get(rel);
          if (!row || row.size !== st.size || Math.abs(row.mtime - st.mtimeMs) > 1500) todo.push([rel, st]);
        }
      };
      walk(this.dir);
      let gone = 0;
      // One not read for its name, renamed or copied outside Pylon: the same size and date under a new name.
      const keys = this.db.prepare('select size, mtime from files where secret = 2').all();
      for (const r of this.db.prepare('select rel from files').all()) if (!seen.has(r.rel)) { this.forget(r.rel); gone++; }
      for (const [rel, st] of todo) await this.index(rel, { secret: keys.some((k) => k.size === st.size && Math.abs(k.mtime - st.mtimeMs) <= 1500) });
      // Folders' notes for folders that are no longer there.
      for (const f of this.db.prepare('select rel from folders').all()) if (!fs.existsSync(path.join(this.dir, f.rel))) this.db.prepare('delete from folders where rel = ?').run(f.rel);
      if (todo.length || gone) this.changed();
    })().finally(() => { this.scanning = null; });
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
    const dirs = new Set();
    for (const it of b.items) {
      try { move(it.src, it.stage); dirs.add(path.dirname(it.src)); } catch (e) { it.state = 'failed'; it.error = e.message; it.stage = ''; }
      if (it.src.startsWith(this.dir + path.sep)) {
        const rel = this.rel(it.src), row = this.db.prepare('select secret from files where rel = ?').get(rel);
        if (row && row.secret === 2) it.secret = true; // still not read, by the sorter either
        this.forget(rel);
      }
    }
    // A folder dropped in leaves nothing behind once its files are moved out (only empty folders go).
    // Never a folder of the Mac's own (Downloads, Desktop…): those stay, emptied.
    const home = require('os').homedir();
    for (const p of paths || []) { const src = path.resolve(String(p)); if (path.dirname(src) !== home && src !== home && src.split(path.sep).length > 3) rmEmpty(src); }
    this.history.push(b);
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
    const items = b.items.filter((it) => it.state === 'waiting');
    // Read each, three at a time (a picture waits on the agent looking at it).
    const todo = items.slice();
    const worker = async () => {
      for (let it; (it = todo.shift());) {
        if (it.state === 'undone') continue;
        it.state = 'reading';
        this.emit('progress', this.view(b));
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
    const folderNotes = {};
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.state === 'undone') continue;
      const p = plan.find((x) => x.i === i + 1) || {};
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
      try { move(it.stage, to); } catch (e) { it.error = e.message; continue; } // to Inbox, by rescue()
      it.to = to;
      this.saveHistory();
      it.summary = String(p.summary || '').slice(0, 300);
      it.state = folder === INBOX ? 'inbox' : 'done';
      const rel = this.rel(to);
      try { await this.index(rel, { parts: it.parts, summary: it.summary, by: b.task, was: it.was, secret: it.secret }); } catch (e) { console.error('Files: not read:', rel, e.message); }
      delete it.parts;
      this.emit('event', 'file.added', { name: path.basename(to), folder, by: b.by, task: b.task || '', trigger: b.trigger || '' });
      this.emit('progress', this.view(b));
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
      if (!at) continue;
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
    if (to !== from) move(from, to);
    const nrel = this.rel(to);
    // What's known of folders goes with them (what's in them, pinned), and the history finds its files.
    for (const r of this.db.prepare("select rel from folders where rel = ? or rel like ? escape '\\'").all(rel, rel.replace(/[%_\\]/g, '\\$&') + '/%')) this.db.prepare('update or replace folders set rel = ? where rel = ?').run(nrel + r.rel.slice(rel.length), r.rel);
    for (const b of this.history) for (const it of b.items || []) if (it.to === from || (it.to && it.to.startsWith(from + path.sep))) it.to = to + it.to.slice(from.length);
    this.saveHistory();
    const rows = this.db.prepare("select rel from files where rel = ? or rel like ? escape '\\'").all(rel, rel.replace(/[%_\\]/g, '\\$&') + '/%');
    for (const r of rows) {
      const n = nrel + r.rel.slice(rel.length);
      this.db.prepare("update files set rel = ?, name = ?, seen = ?, by = '' where rel = ?").run(n, path.basename(n), now(), r.rel);
      this.db.prepare('update parts set rel = ? where rel = ?').run(n, r.rel);
    }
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
      rows = this.db.prepare(`select rel, loc, snippet(parts, 3, '«', '»', '…', 18) snip, snippet(parts, 2, '«', '»', '…', 12) nsnip, bm25(parts, 0, 0, 4, 1) score
        from parts where parts match ? order by score limit ?`).all(match, (limit || 20) * 3);
    } catch (e) { return []; }
    if (runs.length) {
      const like = (c) => runs.map(() => `${c} like ? escape '\\'`).join(' or '), args = runs.map((w) => `%${w.replace(/[%_\\]/g, '\\$&')}%`);
      for (const r of this.db.prepare(`select rel, loc, text, name from parts where ${like('text')} or ${like('name')} limit 200`).all(...args, ...args)) {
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
    const r = this.db.prepare('select text from parts where rel = ? and loc = ? order by length(text) desc').get(rel, loc || '');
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
  parts(rel) { return this.db.prepare("select loc, text from parts where rel = ? and text != '' order by rowid").all(rel); }
  read(rel, loc) {
    const rows = loc ? this.db.prepare('select loc, text from parts where rel = ? and loc = ?').all(rel, loc) : this.db.prepare("select loc, text from parts where rel = ? and text != ''").all(rel);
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

// PDF text by page, with macOS's own PDFKit (no extra software).
const PDF_JXA = `ObjC.import('PDFKit');
function run(argv) {
  const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!d || d.isNil()) return '[]';
  const out = [];
  for (let i = 0; i < d.pageCount; i++) { const s = d.pageAtIndex(i).string; out.push(s && !s.isNil() ? ObjC.unwrap(s) : ''); }
  return JSON.stringify(out);
}`;

// Pages of a PDF as PNG pictures (about 1600 px on the long side): argv path, folder, [page numbers].
const PAGES_JXA = `ObjC.import('PDFKit'); ObjC.import('AppKit');
function run(argv) {
  const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!d || d.isNil()) return '[]';
  const out = [];
  for (const n of JSON.parse(argv[2])) {
    const pg = d.pageAtIndex(n - 1);
    if (!pg || pg.isNil()) continue;
    const b = pg.boundsForBox(0);
    const sc = 1600 / Math.max(b.size.width, b.size.height, 1);
    const img = pg.thumbnailOfSizeForBox($.NSMakeSize(b.size.width * sc, b.size.height * sc), 0);
    const rep = $.NSBitmapImageRep.imageRepWithData(img.TIFFRepresentation);
    const png = rep.representationUsingTypeProperties(4, $({}));
    const f = argv[1] + '/page-' + n + '.png';
    if (png.writeToFileAtomically(f, true)) out.push(f);
  }
  return JSON.stringify(out);
}`;

module.exports = { Files, SECRET_NAME, SECRET_TEXT, INBOX, META, IMAGES };
