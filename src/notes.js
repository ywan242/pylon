'use strict';
// Notes, Pylon's first app: Markdown files in ~/Pylon/Notes (folders are subfolders), kept on
// this Mac. What the files can't say lives in .pylon/notes.json beside them: who edited a note
// last. People and agents can also edit the files directly; a change from outside Pylon is
// noticed and shown.
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const { EventEmitter } = require('events');

const SELF = '.pylon';
const slug = (s) => String(s || '').trim().replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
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
    const walk = (d, depth) => {
      let names = [];
      try { names = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
      for (const n of names) {
        if (n.name.startsWith('.')) continue;
        const p = path.join(d, n.name);
        if (n.isDirectory() && depth < 3) walk(p, depth + 1);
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
    walk(this.dir, 0);
    return out.sort((a, b) => b.at - a.at);
  }
  // A note by its path, its file name, or its title (as agents name them).
  resolve(name) {
    const q = String(name || '').trim();
    if (!q) return null;
    for (const rel of [q, q + '.md']) { try { if (fs.statSync(this.full(rel)).isFile()) return rel; } catch (e) { /* not that */ } }
    const all = this.list(), low = q.toLowerCase().replace(/\.md$/, '');
    const hit = all.find((n) => n.title.toLowerCase() === low) || all.find((n) => path.basename(n.rel, '.md').toLowerCase() === low)
      || all.find((n) => n.title.toLowerCase().startsWith(low));
    return hit ? hit.rel : null;
  }
  read(rel) { return fs.readFileSync(this.full(rel), 'utf8'); }
  get(rel) {
    const p = this.full(rel);
    const text = fs.readFileSync(p, 'utf8');
    const m = this.info(rel);
    return Object.assign({ rel, text, at: fs.statSync(p).mtimeMs, by: m.by || YOU }, summary(text, rel));
  }

  // Notes' events, for triggers: note.created, note.changed, note.deleted, with the note's path,
  // title, folder and who; cause: the task or trigger that made the change, if any.
  happened(name, rel, by, cause, text, outside) {
    const s = text !== undefined ? summary(text, rel) : { title: path.basename(rel, '.md') };
    this.emit('event', name, { rel, title: s.title, folder: path.dirname(rel) === '.' ? '' : path.dirname(rel), by: by || YOU, task: (cause && cause.task) || '', trigger: (cause && cause.trigger) || '', ...(outside ? { outside: true } : {}) });
  }
  // Writing: by the user (the editor) or by an agent.
  // shared: a change from someone it's shared with, which goes in even when it's locked here.
  write(rel, text, by, cause, shared) {
    const p = this.full(rel);
    const lock = !shared && this.lockOf ? this.lockOf(rel) : '';
    if (lock) throw Object.assign(new Error(lock), { code: 65 });
    const m = this.info(rel);
    const existed = fs.existsSync(p);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    KEEP.write(p, String(text));
    this.gone.delete(rel);
    this.ours.set(rel, Date.now());
    Object.assign(m, { by: by || YOU, at: Date.now() });
    if (by && by !== YOU) m.agent = true;
    this.saveMeta();
    this.known.add(rel);
    this.emit('change', rel);
    this.happened(existed ? 'note.changed' : 'note.created', rel, by, cause, String(text));
    return rel;
  }
  // The user's text, from the page they write it on. base: the text the page began from. Changed by
  // someone else since (an agent, another editor): both changes go in; where they touch the same
  // lines the user's stays, and the other version is kept as a note beside it ({ copy: its title }).
  save(rel, text, base) {
    let now = null;
    try { now = this.read(rel); } catch (e) { /* new, or removed */ }
    // Deleted by you with its last words still on their way here: it stays deleted.
    if (now === null && base !== null && this.gone.has(rel)) return {};
    if (base === null || now === null || now === base || now === text) { if (now !== text) this.write(rel, text, YOU); return {}; }
    const m = merge3(base, text, now);
    if (m !== null) { this.write(rel, m, YOU); return {}; }
    const t = this.other(rel, now, this.info(rel).by || 'Pylon');
    this.write(rel, text, YOU);
    return { copy: t };
  }
  // Another version of a note, kept as a note beside it. Gives its title.
  other(rel, now, by) {
    const t = summary(now, rel).title + ' (other version)';
    let to = path.join(path.dirname(rel), slug(t) + '.md');
    for (let n = 2; fs.existsSync(path.join(this.dir, to)); n++) to = path.join(path.dirname(rel), `${slug(t)} ${n}.md`);
    this.write(to, /^#\s/m.test(now) ? now.replace(/^(#\s.*?)\s*$/m, '$1 (other version)') : now, by);
    return t;
  }
  // A new note: "<folder>/<title>.md", starting with its title as a heading.
  create(title, folder, body, by, cause) {
    const t = slug(title);
    const dir = folder ? slug(folder) : '';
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
    delete this.meta.files[rel];
    this.known.delete(rel);
    this.saveMeta();
    this.emit('change', rel);
    this.happened('note.deleted', rel, by, cause, was);
  }
  search(words) {
    const q = String(words || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!q.length) return [];
    return this.list().map((n) => {
      const text = this.read(n.rel).toLowerCase();
      if (!q.every((w) => text.includes(w) || n.title.toLowerCase().includes(w))) return null;
      const at = text.indexOf(q[0]);
      return Object.assign({}, n, { hit: this.read(n.rel).slice(Math.max(0, at - 60), at + 120).replace(/\s+/g, ' ').trim() });
    }).filter(Boolean);
  }
  // Changes made outside Pylon (another editor, or an agent writing the file itself).
  watch() {
    let soon = null;
    const changed = new Set();
    try {
      this.watcher = KEEP.watch(this.dir, { recursive: true }, (ev, name) => {
        if (!name || name.split(path.sep).some((s) => s.startsWith('.')) || !/\.md$/i.test(name)) return;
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
              if (ed) Object.assign(this.info(rel), { by: ed, at: mt, agent: true });
              else this.info(rel).outside = mt;
              let text;
              try { text = fs.readFileSync(path.join(this.dir, rel), 'utf8'); } catch (e) { /* gone */ }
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

// Two changes to one text, put together when they're to different lines; null when they aren't.
function merge3(base, mine, theirs) {
  const B = base.split('\n');
  const span = (text) => {
    const L = text.split('\n');
    let a = 0, z = 0;
    while (a < B.length && a < L.length && B[a] === L[a]) a++;
    while (z < B.length - a && z < L.length - a && B[B.length - 1 - z] === L[L.length - 1 - z]) z++;
    return { from: a, to: B.length - z, put: L.slice(a, L.length - z) };
  };
  const m = span(mine), t = span(theirs);
  const [one, two] = m.from < t.from || (m.from === t.from && m.to <= t.to) ? [m, t] : [t, m];
  if (one.to > two.from || (one.from === two.from && one.to === two.to)) return null;
  return [...B.slice(0, one.from), ...one.put, ...B.slice(one.to, two.from), ...two.put, ...B.slice(two.to)].join('\n');
}

// A note's title (its first heading, else its file name), first lines and length.
function summary(text, rel) {
  // Settings at the top (between ---) and comments aren't what it says.
  const lines = String(text).replace(/^---\r?\n[\s\S]*?\n---[ \t]*(\r?\n|$)/, '').replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const h = lines.find((l) => /^#\s+\S/.test(l));
  const title = h ? h.replace(/^#\s+/, '').trim() : path.basename(rel, '.md');
  const body = lines.filter((l) => l.trim() && l !== h && !/^#{1,6}\s/.test(l) && !/^\s*(\||-{3,}|```)/.test(l))
    .map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '').replace(/^\s*>\s?/, '')).join(' · ')
    .replace(/[*_`#[\]]/g, '').replace(/\(https?:[^)]+\)/g, '').replace(/\s+/g, ' ').trim();
  return { title, snippet: body.slice(0, 160), words: (String(text).match(/\S+/g) || []).length };
}

module.exports = { Notes, summary, merge3, YOU };
