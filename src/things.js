'use strict';
// What a message between agents is about, attached to it (pyl agents message … --attach "<name>"):
// a design, a note or a sheet of the sender's workspace. Both conversations show it as a card with a
// picture of how it was when it was sent; a click opens the real one. An agent of the same workspace
// reads it with pyl, as any other; one in another workspace gets a copy of that one thing in its
// own folder, and nothing else of the sender's workspace.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const KEEP = require('./keep');
const { summary } = require('./notes');

const MOST = 10, COPY_MAX = 50 * 1024 * 1024;
const KIND = { design: 'design', designs: 'design', note: 'note', notes: 'note', sheet: 'sheet', sheets: 'sheet' };
const low = (s) => String(s || '').trim().toLowerCase();
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const bad = (m) => Object.assign(new Error(m), { code: 64 });

// o: { bundle(ws), ran(cmd), may(real path, ws): whether an agent of that workspace may read there, dir (Pylon's own folder for the pictures), shot(item, board, store) → [{file, board, part, parts}], shrink(file, side) → jpeg Buffer }
function things(o) {
  const store = (kind, ws) => { const B = o.bundle(ws); return kind === 'design' ? B.designs : kind === 'note' ? B.notes : B.sheets; };
  // Everything of a workspace that can be attached: { kind, item, title, names }.
  function all(ws) {
    const B = o.bundle(ws);
    return [
      ...B.designs.list().map((d) => ({ kind: 'design', item: d.item, title: d.title, names: [d.title, d.item], file: path.join(B.designs.dir, d.item) })),
      ...B.notes.list().map((n) => ({ kind: 'note', item: n.rel, title: n.title, names: [n.title, path.basename(n.rel, '.md'), n.rel], file: path.join(B.notes.dir, n.rel) })),
      ...B.sheets.list().filter((s) => s.here).map((s) => ({ kind: 'sheet', item: path.basename(s.file), title: s.name, names: [s.name, path.basename(s.file)], file: s.file })),
    ].map((x) => Object.assign(x, { ws: B.id }));
  }
  // One by the name an agent gave: its title, its file's name or its path; design:, note: or sheet:
  // in front when several have that name.
  function find(name, ws, list) {
    const m = /^(designs?|notes?|sheets?):\s*([\s\S]+)$/i.exec(String(name || '').trim());
    const kind = m ? KIND[low(m[1])] : '', q = m ? m[2].trim() : String(name || '').trim();
    const from = (list || all(ws)).filter((x) => !kind || x.kind === kind);
    const hits = path.isAbsolute(q) ? from.filter((x) => KEEP.real(x.file) === KEEP.real(q)) : from.filter((x) => x.names.some((n) => low(n) === low(q)));
    if (hits.length === 1) return hits[0];
    if (hits.length) throw bad(`Several things are called “${q}”: ${hits.map((x) => `--attach "${x.kind}:${x.kind === 'design' || hits.filter((y) => y.kind === x.kind).length > 1 ? x.item : x.title}"`).join(', ')}. Nothing was sent.`);
    const near = from.filter((x) => low(x.title).includes(low(q)) || low(q).includes(low(x.title))).slice(0, 5);
    throw bad(`No ${kind || 'design, note, sheet or file'} called “${q}”${near.length ? `. Did you mean ${near.map((x) => `“${x.title}” (${x.kind})`).join(', ')}?` : '.'} Nothing was sent.`);
  }
  // What the sender made or changed and names in quotes in its message.
  function named(sender, text, list) {
    const said = new Set([...String(text || '').matchAll(/["“]([^"“”\n]{2,120})["”]/g)].map((m) => low(m[1])));
    if (!said.size) return [];
    const VERBS = { design: /pyl designs (?:new|add|write|board|remove)\s+(?:"([^"]+)"|'([^']+)'|(\S+))/g, note: /pyl notes (?:new|add|edit|append)\s+(?:"([^"]+)"|'([^']+)'|(\S+))/g,
      sheet: /pyl sheets? (?:new|set|append|clear|insert|delete|fill|sort|format|tab)\s+(?:"([^"]+)"|'([^']+)'|(\S+))/g };
    const did = { design: new Set(), note: new Set(), sheet: new Set() };
    for (const s of sender.steps || []) {
      if (s.kind !== 'cmd' || s.state === 'error' || !/pyl (designs|notes|sheets?) /.test(s.cmd || '')) continue;
      for (const k of Object.keys(VERBS)) for (const m of o.ran(s.cmd).matchAll(VERBS[k])) did[k].add(low(m[1] || m[2] || m[3]));
    }
    const made = (x) => x.names.some((n) => did[x.kind].has(low(n))) || (x.kind === 'design' && (() => { try { return store('design', x.ws).meta(x.item).task === sender.id; } catch (e) { return false; } })());
    const hits = list.filter((x) => said.has(low(x.title)) && made(x));
    return hits.filter((x) => hits.filter((y) => low(y.title) === low(x.title)).length === 1).slice(0, 6);
  }
  // The files a thing is made of. Pylon reads them, not the agent, so each must be a plain file in
  // the thing's own place: a link could lead to what the agent itself can't read.
  function filesOf(x) {
    const root = KEEP.real(store(x.kind, x.ws).dir), out = [];
    const no = () => { throw bad(`“${x.title}” can't be attached: there's a link in it, not the file itself. Nothing was sent.`); };
    const walk = (p) => {
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink() || !KEEP.within(KEEP.real(p), root)) no();
      if (st.isDirectory()) { for (const n of fs.readdirSync(p)) if (!n.startsWith('.')) walk(path.join(p, n)); } else if (st.isFile()) out.push({ file: p, size: st.size }); else no();
    };
    // The folders from the app's own down to it, too.
    for (let d = path.dirname(x.file); KEEP.within(d, store(x.kind, x.ws).dir) && d !== store(x.kind, x.ws).dir; d = path.dirname(d)) if (fs.lstatSync(d).isSymbolicLink()) no();
    walk(x.file);
    for (const f of out) if (!o.may(KEEP.real(f.file), x.ws)) no();
    return out;
  }
  const stamp = (kind, ws, item) => { const S = store(kind, ws); return kind === 'design' ? S.meta(item).at || 0 : fs.statSync(kind === 'note' ? S.full(item) : path.join(S.dir, path.basename(item))).mtimeMs; };
  const picFile = (id) => (/^[a-f0-9]{16}$/.test(String(id)) ? path.join(o.dir, id + '.jpg') : '');

  // Made ready to send: its card, and (for another workspace) its copy, in a folder of Pylon's that
  // the caller moves into the receiver's. Nothing is sent when one of them can't be.
  async function ready(found, away) {
    const out = [];
    for (const x of found) {
      const files = filesOf(x);
      if (away && files.reduce((n, f) => n + f.size, 0) > COPY_MAX) throw bad(`“${x.title}” is over 50 MB, too large for an agent in another workspace. Nothing was sent.`);
      const t = { kind: x.kind, ws: x.ws, item: x.item, title: x.title, at: stamp(x.kind, x.ws, x.item) };
      const S = store(x.kind, x.ws);
      let shots = [];
      if (x.kind === 'design') {
        const m = S.meta(x.item);
        t.sub = plural(m.boards.length, 'artboard');
        if (m.boards.length) {
          try { shots = away ? await o.shot(x.item, '', S) : await o.shot(x.item, m.boards[0].id, S); } catch (e) { console.error('A design’s picture:', e.message); }
          if (shots.length) { const id = crypto.randomBytes(8).toString('hex'); fs.mkdirSync(o.dir, { recursive: true }); fs.writeFileSync(picFile(id), o.shrink(shots[0].file, 560)); t.pic = id; }
        }
      } else if (x.kind === 'note') {
        const s = summary(S.read(x.item), x.item);
        t.sub = plural(s.words, 'word'); t.snip = s.snippet;
      } else {
        const b = await S.get(x.file), sh = b.sheets[0], e = sh ? b.extent(sh) : { r2: -1, c2: -1 };
        t.sub = plural(e.r2 + 1, 'row'); t.rows = [];
        for (let r = 0; r <= Math.min(6, e.r2); r++) { const row = []; for (let c = 0; c <= Math.min(3, e.c2); c++) { const v = b.value(sh, r, c); row.push(v === null || v === undefined ? '' : String(v instanceof Object ? v.error || '' : v).slice(0, 24)); } t.rows.push(row); }
      }
      const r = { thing: t };
      if (away) {
        const dir = fs.mkdtempSync(path.join(o.staging(), 'thing-'));
        const name = x.title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/^\.+/, '').trim().slice(0, 80) || x.kind;
        if (x.kind === 'design') {
          const to = path.join(dir, name);
          fs.mkdirSync(to);
          // The design as it is: not its earlier versions, nor what was said about it.
          for (const f of files) { const rel = path.relative(x.file, f.file); if (rel !== 'design.json' && !/^(boards|pictures)[\\/]/.test(rel)) continue; const p = path.join(to, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.copyFileSync(f.file, p); }
          const seen = fs.mkdtempSync(path.join(to, 'seen-')); // then "as it looks": never over a file of the design's own
          const looks = path.join(to, 'As it looks');
          shots.forEach((s) => fs.copyFileSync(s.file, path.join(seen, `${s.board.id}${s.parts > 1 ? ' ' + s.part : ''}.png`)));
          if (fs.existsSync(looks)) fs.rmSync(seen, { recursive: true }); else fs.renameSync(seen, looks);
          r.copy = to;
        } else { r.copy = path.join(dir, name + path.extname(x.file)); fs.copyFileSync(x.file, r.copy); }
      }
      out.push(r);
    }
    return out;
  }
  // How a sent thing is now: its title, and whether it changed, went to the archive, or is gone.
  function now(t) {
    const S = store(t.kind, t.ws);
    try {
      const at = stamp(t.kind, t.ws, t.item);
      const title = t.kind === 'design' ? S.meta(t.item).title || t.title : t.title;
      return { title, state: at > t.at + 2000 ? 'changed' : '' };
    } catch (e) { return { title: t.title, state: trashed(t) ? 'arch' : 'gone' }; }
  }
  // Where an archived one is: the last one put there under its name.
  function trashed(t) {
    if (t.kind === 'sheet') return '';
    const S = store(t.kind, t.ws), dir = t.kind === 'design' ? path.join(S.dir, '.trash') : path.join(S.dir, '.pylon', 'trash');
    const tail = String(t.item).replace(/[\\/]/g, '__');
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return ''; }
    const when = (n) => { const m = t.kind === 'design' ? /^([\s\S]*) (\d{13})$/.exec(n) : /^(\d{13})-([\s\S]*)$/.exec(n); return !m ? 0 : t.kind === 'design' ? (m[1] === t.item ? Number(m[2]) : 0) : m[2] === tail ? Number(m[1]) : 0; };
    const hit = names.filter(when).sort((a, b) => when(b) - when(a))[0];
    return hit ? path.join(dir, hit) : '';
  }
  function restore(t) {
    const S = store(t.kind, t.ws), from = trashed(t), to = t.kind === 'sheet' ? '' : S.full(t.item);
    if (!from || fs.existsSync(to)) return false;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    S.emit('change', t.kind === 'design' ? { item: t.item, by: 'You', what: 'created' } : t.item);
    return true;
  }
  return { all, find, named, ready, now, restore, pic: (id) => { const f = picFile(id); return f && fs.existsSync(f) ? 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64') : ''; }, store };
}
module.exports = { things, MOST };
