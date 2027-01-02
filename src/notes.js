'use strict';
// Notes, Pylon's first app: Markdown files in ~/Pylon/Notes (folders are subfolders), kept on
// this Mac. What the files can't say lives in .pylon/notes.json beside them: who edited a note
// last. People and agents can also edit the files directly; a change from outside Pylon is
// noticed and shown. Pictures and files in one: note-files.js.
const fs = require('fs');
const KEEP = require('./keep');
const { mergeText } = require('./merge-text');
const NF = require('./note-files');
const path = require('path');
const { EventEmitter } = require('events');

const SELF = '.pylon';
const slug = (s) => String(s || '').trim().replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').slice(0, 80).trim() || 'Untitled'; // (a name that starts with a dot is hidden)
// A folder, or one in another: "Work/Plans".
const folders = (s) => path.join(...String(s || '').split('/').map((x) => x.trim()).filter((x) => x && !/^\.+$/.test(x)).map(slug));
const YOU = 'You';

class Notes extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    fs.mkdirSync(path.join(dir, SELF), { recursive: true });
    this.metaFile = path.join(dir, SELF, 'notes.json');
    this.meta = KEEP.readJson(this.metaFile, {}, KEEP.isMap);
    if (!this.meta.files) this.meta.files = {};
    // Edits waiting for review (an earlier version had them): just edits now.
    for (const m of Object.values(this.meta.files)) delete m.pending;
    try { fs.rmSync(path.join(dir, SELF, 'before'), { recursive: true, force: true }); } catch (e) { /* none */ }
    this.gone = new Set(); // deleted by you while Pylon ran: a late save doesn't bring one back
    this.known = new Set(this.list().map((n) => n.rel)); // there when Pylon last looked
    // Moved while Pylon was closed: what was in them comes along.
    for (const rel of this.known) try { NF.settle(this, rel, this.read(rel)); } catch (e) { /* as it is */ }
    this.ours = new Map(); // rel → when Pylon itself last wrote it (so the watcher can tell)
    this.watch();
  }
  saveMeta() { KEEP.writeJson(this.metaFile, this.meta); }
  info(rel) { return this.meta.files[rel] || (this.meta.files[rel] = {}); }

  // A path inside the folder, never outside it.
  full(rel) {
    const p = path.resolve(this.dir, String(rel || ''));
    if (!p.startsWith(this.dir + path.sep) || !/\.md$/i.test(p) || p.includes(path.sep + SELF + path.sep)) throw new Error(`Not a note: ${rel}`);
    return p;
  }
  // Every note: its folder, title, first lines, words, last edit and by whom, and whether an
  // agent's edit waits for the user.
  list() {
    const out = [];
    const walk = (d) => {
      let names = [];
      try { names = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
      for (const n of names) {
        if (n.name.startsWith('.')) continue;
        const p = path.join(d, n.name);
        if (n.isDirectory()) walk(p);
        else if (n.isFile() && /\.md$/i.test(n.name)) {
          const rel = path.relative(this.dir, p);
          let text = '', st;
          try { st = fs.statSync(p); text = fs.readFileSync(p, 'utf8'); } catch (e) { continue; }
          const m = this.info(rel);
          out.push(Object.assign({ rel, folder: path.dirname(rel) === '.' ? '' : path.dirname(rel), at: st.mtimeMs,
            by: m.at && m.at >= st.mtimeMs - 3000 ? m.by || YOU : m.outside === st.mtimeMs ? 'Outside Pylon' : m.by || YOU,
            agent: !!m.agent }, summary(text, rel)));
        }
      }
    };
    walk(this.dir);
    return out.sort((a, b) => b.at - a.at);
  }
  // A note by its path, its file name, or its title (as agents name them).
  resolve(name) {
    const q = String(name || '').trim();
    if (!q) return null;
    const hits = this.matches(q);
    return hits.length ? hits[0] : null;
  }
  // All it could be: one path ("Work/Plan", "Plan.md", a whole one, "./Plan.md"), else those of that title or
  // file name (the one at the top first), else whose title begins so.
  matches(name) {
    let q = String(name || '').trim();
    if (q.startsWith(this.dir + path.sep) || /^\.\//.test(q)) q = path.relative(this.dir, path.resolve(this.dir, q));
    if (!q) return [];
    const all = this.list(), same = (x) => String(x).normalize('NFC').toLowerCase(), low = same(q).replace(/\.md$/, ''), one = /[/]|\.md$/i.test(q);
    for (const is of [(n) => n.rel === q || (one && n.rel === q + '.md'), (n) => one && same(n.rel) === low + '.md', (n) => same(n.title) === low || same(path.basename(n.rel, '.md')) === low, (n) => same(n.title).startsWith(low)]) {
      const l = all.filter(is).map((n) => n.rel);
      if (l.length) return l.sort((a, b) => (same(b) === low + '.md') - (same(a) === low + '.md'));
    }
    return [];
  }
  read(rel) { return fs.readFileSync(this.full(rel), 'utf8'); }
  get(rel) {
    const p = this.full(rel);
    const text = fs.readFileSync(p, 'utf8');
    const m = this.info(rel);
    return Object.assign({ rel, text, at: fs.statSync(p).mtimeMs, by: m.by || YOU }, summary(text, rel));
  }

  // Notes' events, for hooks: note.created, note.changed, note.deleted, with the note's path,
  // title, folder and who; cause: the task or trigger that made the change, if any.
  happened(name, rel, by, cause, text, outside) {
    const s = text !== undefined ? summary(text, rel) : { title: path.basename(rel, '.md') };
    this.emit('event', name, { rel, title: s.title, folder: path.dirname(rel) === '.' ? '' : path.dirname(rel), by: by || YOU, task: (cause && cause.task) || '', trigger: (cause && cause.trigger) || '', ...(outside ? { outside: true } : {}) });
  }
  // The pictures and files in one (note-files.js), by their links.
  held(rel) { return NF.held(this, rel, this.read(rel)); }
  // It's back where it was (from the trash, by Undo): with what was in it.
  back(rel) { NF.follow(this, '', rel); NF.settle(this, rel, this.read(rel)); this.known.add(rel); this.saveMeta(); this.emit('change', rel); }
  // Writing: by the user (the editor) or by an agent.
  // shared: a change from someone it's shared with, which goes in even when it's locked here.
  write(rel, text, by, cause, shared) {
    const p = this.full(rel);
    const lock = !shared && this.lockOf ? this.lockOf(rel) : '';
    if (lock) throw Object.assign(new Error(lock), { code: 65 });
    const m = this.info(rel);
    const existed = fs.existsSync(p);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (!shared && cause && cause.may) text = NF.takeIn(this, rel, text, cause.may, this.said(rel));
    KEEP.write(p, String(text));
    this.gone.delete(rel);
    this.ours.set(rel, Date.now());
    Object.assign(m, { by: by || YOU, at: Date.now() });
    if (by && by !== YOU) { m.agent = true; m.lastAgent = by; } // the last agent's stays when you type: comments go to it
    if (NF.remember(this, rel, text).length) NF.settle(this, rel, text);
    this.saveMeta();
    this.known.add(rel);
    this.emit('change', rel);
    this.happened(existed ? 'note.changed' : 'note.created', rel, by, cause, String(text));
    return rel;
  }
  // What others it's shared with may have written in it: no file is taken in for a path in that.
  said(rel) { const s = this.shareOf ? this.shareOf(rel) : null; return s ? s.text : ''; }
  // The user's text, from the page they write it on. base: the text the page began from. Changed by
  // someone else since (an agent, another editor): both changes go in, words on the same line
  // too; where both rewrote the same long part the user's stays, and the other version is kept as a
  // note beside it ({ copy: its title }).
  save(rel, text, base) {
    let now = null;
    try { now = this.read(rel); } catch (e) { /* new, or removed */ }
    // Deleted by you with its last words still on their way here: it stays deleted.
    if (now === null && base !== null && this.gone.has(rel)) return {};
    if (base === null || now === null || now === base || now === text) { if (now !== text) this.write(rel, text, YOU); return {}; }
    const m = mergeText(base, text, now);
    const t = m.over ? this.other(rel, now, this.info(rel).by || 'Pylon') : '';
    this.write(rel, m.text, YOU);
    return t ? { copy: t } : {};
  }
  // Another version of a note, kept as a note beside it. Gives its title.
  other(rel, now, by) {
    const t = summary(now, rel).title + ' (other version)';
    let to = path.join(path.dirname(rel), slug(t) + '.md');
    for (let n = 2; fs.existsSync(path.join(this.dir, to)); n++) to = path.join(path.dirname(rel), `${slug(t)} ${n}.md`);
    NF.follow(this, rel, to);
    this.write(to, /^#\s/m.test(now) ? now.replace(/^(#\s.*?)\s*$/m, '$1 (other version)') : now, by);
    return t;
  }
  // A new note: "<folder>/<title>.md", starting with its title as a heading.
  create(title, folder, body, by, cause) {
    const t = slug(title);
    const dir = /[^/.\s]/.test(String(folder || '')) ? folders(folder) : '';
    let rel = path.join(dir, t + '.md');
    for (let n = 2; fs.existsSync(path.join(this.dir, rel)); n++) rel = path.join(dir, `${t} ${n}.md`);
    const text = /^#\s/.test(String(body || '').trimStart()) ? String(body) : `# ${String(title || 'Untitled').trim() || 'Untitled'}\n\n${body ? String(body).trim() + '\n' : ''}`;
    return this.write(rel, text, by, cause);
  }
  // Deleting moves the note to .pylon/trash, never removes it.
  remove(rel, by, cause) {
    const p = this.full(rel);
    if (!by || by === YOU) this.gone.add(rel);
    let was = '';
    try { was = fs.readFileSync(p, 'utf8'); } catch (e) { /* gone */ }
    const to = path.join(this.dir, SELF, 'trash', `${Date.now()}-${rel.replace(/[\\/]/g, '__')}`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(p, to);
    NF.gone(this, rel, was, to);
    delete this.meta.files[rel];
    this.known.delete(rel);
    this.saveMeta();
    this.emit('change', rel);
    this.happened('note.deleted', rel, by, cause, was);
  }
  // An agent wrote the file itself, with a picture by where it is on this Mac: taken in, as through its commands. Of one
  // that didn't ask (pyl notes files), only those in the workspace's own folder.
  takeIn(rel, text, now) {
    if (this.lockOf && this.lockOf(rel)) return text;
    const ws = KEEP.real(path.dirname(this.dir)), may = (now && now.may) || ((p) => { const r = KEEP.real(p); return r.startsWith(ws + path.sep) ? r : ''; });
    const t = NF.takeIn(this, rel, text, may, this.said(rel)), p = this.full(rel);
    if (t === text || fs.readFileSync(p, 'utf8') !== text) return text;
    KEEP.write(p, t);
    this.ours.set(rel, Date.now());
    return t;
  }
  // (Letters with their accents as one or as two, as a Mac may store them: the same.)
  search(words) {
    const q = String(words || '').normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
    if (!q.length) return [];
    return this.list().map((n) => {
      const own = NF.words(this.read(n.rel)).normalize('NFC'), text = own.toLowerCase(), title = n.title.normalize('NFC').toLowerCase();
      if (!q.every((w) => text.includes(w) || title.includes(w))) return null;
      const at = text.indexOf(q[0]);
      return Object.assign({}, n, { hit: own.slice(Math.max(0, at - 60), at + 120).replace(/\s+/g, ' ').trim() });
    }).filter(Boolean);
  }
  // Changes made outside Pylon (another editor, or an agent writing the file itself).
  watch() {
    let soon = null;
    const changed = new Set();
    try {
      this.watcher = KEEP.watch(this.dir, { recursive: true, want: (f) => !/(^|\/)\./.test(f) }, (ev, name) => {
        if (!name || name.split(path.sep).some((s) => s.startsWith('.'))) return;
        // A picture or file beside notes, put there or changed: those that have it show it.
        if (!/\.md$/i.test(name)) {
          const d = path.dirname(name);
          if (path.basename(d) === NF.DIR) for (const [rel, m] of Object.entries(this.meta.files)) if (path.dirname(rel) === path.dirname(d) && (m.holds || []).includes(`${NF.DIR}/${path.basename(name)}`.normalize('NFC'))) this.emit('change', rel);
          return;
        }
        changed.add(name);
        clearTimeout(soon);
        soon = setTimeout(() => {
          for (const rel of changed) {
            const ours = this.ours.get(rel) || 0;
            let mt = 0;
            try { mt = fs.statSync(path.join(this.dir, rel)).mtimeMs; } catch (e) { /* removed */ }
            // An agent that asked to edit the files (pyl notes files) is named; else it's from outside.
            const now = this.editing && this.editing.until > Date.now() ? this.editing : null, ed = now ? now.who : '';
            if (!mt && this.known.delete(rel)) this.happened('note.deleted', rel, ed || 'Outside Pylon', now, undefined, true);
            if (mt && mt - ours > 1500) {
              if (ed) Object.assign(this.info(rel), { by: ed, at: mt, agent: true, lastAgent: ed });
              else this.info(rel).outside = mt;
              let text;
              try { text = this.takeIn(rel, fs.readFileSync(path.join(this.dir, rel), 'utf8'), now); NF.settle(this, rel, text); } catch (e) { /* gone */ }
              this.happened(this.known.has(rel) ? 'note.changed' : 'note.created', rel, ed || 'Outside Pylon', now, text);
              this.known.add(rel);
            }
            this.emit('change', rel);
          }
          changed.clear();
          try { this.saveMeta(); } catch (e) { /* ignore */ }
        }, 250);
      });
    } catch (e) { /* no watching: the list refreshes when opened */ }
  }
}

// A note's title (its first heading, else its file name), first lines and length.
const SETTINGS = /^---\r?\n[\s\S]*?\n---[ \t]*(\r?\n|$)/;
// Its title's line: the first # heading, not one in its settings, a comment or a code block.
function heading(text) {
  const blank = (s) => s.replace(/[^\r\n]/g, ' ');
  const seen = String(text).replace(SETTINGS, blank).replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/^[ \t]*(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?)??(?:\n[ \t]*\1[`~]*[ \t]*\r?$|(?![\s\S]))/gm, blank);
  const m = /^#[ \t]+\S.*$/m.exec(seen);
  return m ? { at: m.index, end: m.index + m[0].length, title: m[0].replace(/^#\s+/, '').trim() } : null;
}
// The same note under another title; one without a heading gets it under its settings.
function retitle(text, title) {
  const h = heading(text), s = h ? null : SETTINGS.exec(text);
  if (h) return text.slice(0, h.at) + `# ${title}` + text.slice(h.end);
  const top = s ? s[0] + (s[0].endsWith('\n') ? '' : '\n') : '';
  return `${top}# ${title}\n\n${text.slice(s ? s[0].length : 0)}`;
}
function summary(text, rel) {
  // Settings at the top (between ---) and comments aren't what it says.
  const lines = NF.words(text).replace(SETTINGS, '').replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const h = heading(text), title = h ? h.title : path.basename(rel, '.md');
  const body = lines.filter((l) => l.trim() && !/^#{1,6}\s/.test(l) && !/^\s*(\||-{3,}|```)/.test(l))
    .map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '').replace(/^\s*>\s?/, '')).join(' · ')
    .replace(/[*_`#[\]]/g, '').replace(/\(https?:[^)]+\)/g, '').replace(/\s+/g, ' ').trim();
  return { title, snippet: body.slice(0, 160), words: (String(text).match(/\S+/g) || []).length };
}

module.exports = { Notes, summary, retitle, YOU };
