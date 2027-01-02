'use strict';
// What a message between agents is about, attached to it (pyl agents message … --attach "<name>"):
// a design, a video, a note or any other of the kinds in kinds.js, of the sender's workspace. Both conversations show it as a card with a
// picture of how it was when it was sent; a click opens the real one. An agent of the same workspace
// reads it with pyl, as any other; one in another workspace gets a copy of that one thing in its
// own folder, and nothing else of the sender's workspace.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const KEEP = require('./keep');
const { summary } = require('./notes');
const { Designs } = require('./designs');
const { Book, load, textRows } = require('./sheets');
const K = require('./kinds');
const NF = require('./note-files');

const MOST = 10, COPY_MAX = 50 * 1024 * 1024;
const WORDS = K.KINDS.map((k) => k.kind).join('|');
const low = (s) => String(s || '').trim().toLowerCase();
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const bad = (m) => Object.assign(new Error(m), { code: 64 });

// o: { bundle(ws), ran(cmd), may(real path, ws): whether an agent of that workspace may read there, dir (Pylon's own folder for the pictures), sizes(file) → { small, big, ext, w, h }, shot(item, board, store) → [{file, board, part, parts}], shrink(file, side) → jpeg Buffer, look(thing) → a data URL of a frame of a video, '' when it has none }
function things(o) {
  const store = (kind, ws) => K.kindOf(kind).of(o.bundle(ws));
  // Everything of a workspace that can be attached: { kind, item, title, names }.
  function all(ws) {
    const B = o.bundle(ws);
    return K.KINDS.flatMap((k) => { const S = k.of(B); try { return S ? k.list(S).map((x) => Object.assign(x, { kind: k.kind, ws: B.id })) : []; } catch (e) { console.error(`Attached, ${k.kind}:`, e.message); return []; } });
  }
  // One by the name an agent gave: its title, its file's name or its path; its kind and a colon (design:, video:)
  // in front when several have that name.
  function find(name, ws, list) {
    const m = new RegExp(`^(${WORDS})s?:\\s*([\\s\\S]+)$`, 'i').exec(String(name || '').trim());
    const kind = m ? low(m[1]) : '', q = m ? m[2].trim() : String(name || '').trim();
    const from = (list || all(ws)).filter((x) => !kind || x.kind === kind);
    const hits = path.isAbsolute(q) ? from.filter((x) => x.file && KEEP.real(x.file) === KEEP.real(q)) : from.filter((x) => x.names.some((n) => low(n) === low(q)));
    if (hits.length === 1) return hits[0];
    // (A calendar entry, or an app, says so itself: a design of that name is what's meant.)
    const main = hits.filter((x) => !['event', 'app', 'doc'].includes(x.kind));
    if (main.length === 1) return main[0];
    if (hits.length) throw bad(`Several things are called “${q}”: ${hits.map((x) => `--attach "${x.kind}:${!['note', 'sheet'].includes(x.kind) || hits.filter((y) => y.kind === x.kind).length > 1 ? x.item : x.title}"`).join(', ')}. Nothing was sent.`);
    const near = from.filter((x) => low(x.title).includes(low(q)) || low(q).includes(low(x.title))).slice(0, 5);
    throw bad(`No ${kind || 'design, video, note, sheet, dashboard, app, calendar entry or file'} called “${q}”${near.length ? `. Did you mean ${near.map((x) => `“${x.title}” (${x.kind})`).join(', ')}?` : '.'} Nothing was sent.`);
  }
  // What the sender made or changed and names in quotes in its message.
  function named(sender, text, list) {
    const said = new Set([...String(text || '').matchAll(/["“]([^"“”\n]{2,120})["”]/g)].map((m) => low(m[1])));
    if (!said.size) return [];
    const did = Object.fromEntries(K.KINDS.map((k) => [k.kind, new Set()]));
    for (const s of sender.steps || []) {
      if (s.kind !== 'cmd' || s.state === 'error' || !/pyl /.test(s.cmd || '')) continue;
      for (const [k, re] of Object.entries(K.DOES)) for (const m of o.ran(s.cmd).matchAll(re)) did[k].add(low(m[1] || m[2] || m[3]));
    }
    const made = (x) => x.names.some((n) => did[x.kind].has(low(n))) || ((k) => { try { return !!k.by && k.by(store(x.kind, x.ws), x.item) === sender.id; } catch (e) { return false; } })(K.kindOf(x.kind));
    const hits = list.filter((x) => said.has(low(x.title)) && made(x));
    return hits.filter((x) => hits.filter((y) => low(y.title) === low(x.title)).length === 1).slice(0, 6);
  }
  // A thing as it is this moment, copied into a folder of Pylon's before anything else happens: its
  // card, its picture and the copy for another workspace all come from that, never from the real
  // files again. Pylon reads them, not the agent, so each must be a plain file in the thing's own
  // place: checked on the file that was opened, so one swapped for a link meanwhile isn't read.
  function snap(x, dir) {
    const S = store(x.kind, x.ws), root = KEEP.real(S.dir || path.dirname(x.file)), k = K.kindOf(x.kind);
    if (k.kind === 'app') throw bad(`“${x.title}” is an app: to have it in another workspace, share it (pyl apps help). Nothing was sent.`);
    const no = () => { throw bad(`“${x.title}” can't be attached: there's a link in it, not the file itself. Nothing was sent.`); };
    const name = x.title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/^[.\s]+/, '').trim().slice(0, 80) || x.kind;
    let total = 0;
    const copy = (from, to) => {
      let fd;
      try { fd = fs.openSync(from, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); } catch (e) { if (e.code === 'ELOOP' || e.code === 'EACCES') no(); throw e; }
      try {
        const st = fs.fstatSync(fd), at = KEEP.real(from), is = fs.statSync(at);
        if (!st.isFile() || is.ino !== st.ino || is.dev !== st.dev || !KEEP.within(at, root) || !o.may(at, x.ws)) no();
        total += st.size;
        if (total > COPY_MAX) throw bad(`“${x.title}” is over 50 MB. Nothing was sent.`);
        fs.writeFileSync(to, fs.readFileSync(fd));
      } finally { fs.closeSync(fd); }
    };
    // A note's pictures and files, beside it as they are there; what there's no room for is left out.
    const beside = (S, item, to) => { for (const [link, y] of S.held(item)) { const l = NF.own(link), at = l && path.join(path.dirname(to), l); if (!y.file || !l || y.size > NF.SEND || total + y.size > COPY_MAX || fs.existsSync(at)) continue; fs.mkdirSync(path.dirname(at), { recursive: true }); copy(path.join(S.dir, path.dirname(item), l), at); } };
    if (k.kind === 'event') { const e = S.get(x.item) || {}, to = path.join(dir, name + '.md'); fs.writeFileSync(to, `# ${x.title}\n\n${e.start || x.item}${e.end ? ` to ${e.end}` : ''}${e.repeat ? `, every ${e.repeat}` : ''}\n${e.notes ? `\n${e.notes}\n` : ''}`); return to; }
    if (['note', 'sheet', 'doc'].includes(k.kind)) { const to = path.join(dir, name.replace(new RegExp(path.extname(x.file).replace('.', '\\.') + '$', 'i'), '') + path.extname(x.file)); copy(x.file, to); if (k.kind === 'note') beside(S, x.item, to); return to; }
    // A folder of its own, as it is: not its earlier versions, nor what was said about it, nor a video's recordings.
    const to = path.join(dir, name);
    fs.mkdirSync(to);
    for (const [from, rel] of Object.entries(K.filesOf(k, S, x.item))) { fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true }); copy(from, path.join(to, rel)); }
    return to;
  }
  const stamp = (kind, ws, item) => K.kindOf(kind).at(store(kind, ws), item);
  const drew = (b) => { const id = crypto.randomBytes(8).toString('hex'); fs.mkdirSync(o.dir, { recursive: true }); fs.writeFileSync(picFile(id), b); return id; };
  const picFile = (id) => (/^[a-f0-9]{16}$/.test(String(id)) ? path.join(o.dir, id + '.jpg') : '');
  // A picture a card shows (an answer's, the file it's about), as it is now: kept small and large, so the card
  // shows what was asked whatever becomes of the file. null: it can't be read as one.
  function keep(file, title) {
    const r = o.sizes(file);
    if (!r) return null;
    const id = crypto.randomBytes(8).toString('hex');
    fs.mkdirSync(o.dir, { recursive: true });
    fs.writeFileSync(path.join(o.dir, `${id}.${r.ext}`), r.small); fs.writeFileSync(path.join(o.dir, `${id}-big.${r.ext}`), r.big);
    return { kind: 'pic', ws: '', item: id, title, pic: id, sub: `${r.w} × ${r.h}`, at: Date.now() };
  }
  function kept(id, big) {
    const f = picFile(id);
    return f ? (big ? ['-big.jpg', '-big.png'] : []).concat('.jpg', '.png').map((x) => f.replace(/\.jpg$/, x)).find((x) => fs.existsSync(x)) || '' : '';
  }

  // Made ready to send: its card, and (for another workspace) its copy, in a folder of Pylon's that
  // the caller moves into the receiver's. Nothing is sent, or left behind, when one of them can't be.
  async function ready(found, away) {
    const out = [], dirs = [];
    const drop = (d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* gone */ } };
    try {
      for (const x of found) if (x.kind === 'sheet') await store('sheet', x.ws).flush(x.file); // an edit of a moment ago
      for (const x of found) {
        const dir = fs.mkdtempSync(path.join(o.staging(), 'thing-'));
        dirs.push(dir);
        // (A card here is only a card: what isn't drawn from a copy needs none.)
        const own = away || ['design', 'note', 'sheet'].includes(x.kind);
        out.push({ dir, copy: own ? snap(x, dir) : '', thing: { kind: x.kind, ws: x.ws, item: x.item, title: x.title, at: stamp(x.kind, x.ws, x.item) } });
      }
      for (const r of out) {
        const t = r.thing;
        if (t.kind === 'design') {
          const S = new Designs(r.dir), item = path.basename(r.copy), m = S.meta(item);
          t.sub = plural(m.boards.length, 'artboard');
          const shots = [], list = away ? m.boards.slice() : m.boards.slice(0, 1);
          // A few at a time: a design can have many.
          const draw = async () => { for (let b; (b = list.shift());) { try { shots.push(...await o.shot(item, b.id, S)); } catch (e) { console.error('A design’s picture:', e.message); } } };
          await Promise.all([draw(), draw(), draw(), draw()]);
          const first = m.boards[0] && shots.find((s) => s.board.id === m.boards[0].id);
          if (first) t.pic = drew(o.shrink(first.file, 560));
          if (away && shots.length) {
            const looks = path.join(r.copy, 'As it looks');
            fs.mkdirSync(looks);
            for (const s of shots) fs.copyFileSync(s.file, path.join(looks, `${s.board.id}${s.parts > 1 ? ' ' + s.part : ''}.png`));
          }
        } else if (t.kind === 'note') {
          const s = summary(fs.readFileSync(r.copy, 'utf8'), t.item);
          t.sub = plural(s.words, 'word'); t.snip = s.snippet;
        } else if (t.kind !== 'sheet') {
          t.sub = K.sub(K.kindOf(t.kind), store(t.kind, t.ws), t.item);
          const pic = t.kind === 'video' ? /^data:image\/jpeg;base64,(.+)$/.exec(await o.look(t).catch(() => '')) : null;
          if (pic) { const b = Buffer.from(pic[1], 'base64'); t.pic = drew(b); if (r.copy) fs.writeFileSync(path.join(r.copy, 'As it looks.jpg'), b); }
        } else {
          const b = new Book(r.copy);
          await load(b);
          b.recalc();
          const sh = b.sheets[0], e = sh ? b.extent(sh) : { r2: -1, c2: -1 };
          t.sub = plural(e.r2 + 1, 'row');
          t.rows = e.r2 < 0 ? [] : textRows(b, sh).slice(0, 7).map((row) => row.slice(0, 4).map((v) => String(v === null || v === undefined ? '' : v).slice(0, 24)));
        }
        if (!away) { drop(r.dir); r.copy = ''; }
      }
      return out;
    } catch (e) { dirs.forEach(drop); throw e; }
  }
  // How a sent thing is now: its title, and whether it changed, went to the archive, or is gone.
  function now(t) {
    const k = K.kindOf(t.kind), S = store(t.kind, t.ws);
    try {
      const at = stamp(t.kind, t.ws, t.item);
      return { title: K.title(k, S, t.item) || t.title, state: at > t.at + 2000 ? 'changed' : '', ...(k.long ? { sub: K.sub(k, S, t.item) } : {}) };
    } catch (e) { return { title: t.title, state: trashed(t) ? 'arch' : 'gone' }; }
  }
  const trashed = (t) => K.trashed(K.kindOf(t.kind), store(t.kind, t.ws), t.item);
  function restore(t) {
    const S = store(t.kind, t.ws), from = trashed(t), to = from && S.full(t.item);
    if (!from || fs.existsSync(to)) return false;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    if (t.kind === 'note') S.back(t.item); else S.emit('change', { item: t.item, by: 'You', what: 'created' });
    return true;
  }
  return { all, find, named, ready, snap, now, restore, keep, kept, pic: (id, big) => { const f = kept(id, big); return f ? `data:image/${f.endsWith('.png') ? 'png' : 'jpeg'};base64,` + fs.readFileSync(f).toString('base64') : ''; }, store };
}
module.exports = { things, MOST };
