'use strict';
// Pictures and files in a note (docs/NOTES.md). The note stays plain Markdown, each on a line that any editor knows:
//   ![Shop front](files/Shop-front-3f9a2b.jpg)      a picture, shown in the text
//   [Prices.pdf](files/Prices-81c0de.pdf)           a file, a row that opens
// They lie in one folder "files" beside the note, copied there: nothing is taken from where the original is. A name has
// a few letters of what's in the file, so two of one name never meet, here or in someone else's Notes, and a changed
// picture is a new file: every earlier version of the note still has its own.
// A store is Notes (notes.js); these functions take it, so that it stays about the words.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const DIR = 'files';
const SIDE = 2400; // a picture's longest side here; larger is made smaller
const SEND = 20 * 1024 * 1024; // of one note, to those it's shared with (the relay's log takes 64 MB, sealed)
const SOON = 10 * 60000; // one that hasn't come by then isn't on its way
const MIME = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/bmp' };
const PIC = /\.(png|jpe?g|gif|webp|avif|svg|bmp|heic|heif|tiff?)$/i;

const sizeOf = (n) => (n >= 1048576 ? `${n >= 10485760 ? Math.round(n / 1048576) : (n / 1048576).toFixed(1).replace(/\.0$/, '')} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const plain = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
// What a file is, by what's in it: a picture's kind, or ''.
function picKind(b) {
  const s = b.subarray(0, 16).toString('latin1');
  if (s.startsWith('\x89PNG')) return 'png';
  if (s.startsWith('\xff\xd8\xff')) return 'jpg';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp';
  if (s.slice(4, 8) === 'ftyp') return /^avi[fs]/.test(s.slice(8)) ? 'avif' : /^(hei|hev|mif1|msf1)/.test(s.slice(8)) ? 'heic' : '';
  if (s.startsWith('II*\0') || s.startsWith('MM\0*')) return 'tiff';
  if (s.startsWith('BM') && b.length > 26 && b.readUInt32LE(6) === 0) return 'bmp';
  return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE svg[^>]*>\s*)*<svg[\s>]/i.test(b.subarray(0, 2000).toString('utf8').replace(/^\uFEFF/, '')) ? 'svg' : '';
}
function headOf(file) {
  const fd = fs.openSync(file, 'r');
  try { const b = Buffer.alloc(2048), n = fs.readSync(fd, b, 0, b.length, 0); return b.subarray(0, n); } finally { fs.closeSync(fd); }
}

/* ---------- In the text ---------- */
const blank = (s) => s.replace(/[^\r\n]/g, ' ');
// Without its comments. (Only up to where the last one ends: one that's never closed isn't looked for from each start.)
const uncomment = (s) => { const z = s.lastIndexOf('-->') + 3; return z > 2 ? s.slice(0, z).replace(/<!--[\s\S]*?-->/g, blank) + s.slice(z) : s; };
// Each picture and link in it: { at, end, pic, label, to (as it's written), where its address stands: [from, to] }. Not
// those in code or comments. A path with spaces in it, which Markdown doesn't take, counts for a picture (an agent's).
const LABEL = String.raw`(?:\\[\s\S]|[^\[\]\\]|\[[^\[\]]*\])*`; // (to the next "[" at most, but for a pair: a log's colours are all "[")
const LINK = new RegExp(String.raw`(!?)\[(${LABEL})\]\([ \t]*(<[^>\n]*>|(?:\\.|[^\s()\\<]|\([^\s()]*\))+|(?<=!\[${LABEL}\]\([ \t]*)(?:~?\/|file:)(?:[^()\n"]|\([^()\n"]*\))*?)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?[ \t]*\)`, 'g');
function links(text) {
  const seen = uncomment(String(text)).replace(/^[ \t]*(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?)??(?:\n[ \t]*\1[`~]*[ \t]*\r?$|(?![\s\S]))/gm, blank).replace(/(`+)(?!`)[^\n]*?[^`\n]\1(?!`)/g, blank);
  return [...seen.matchAll(LINK)].map((m) => {
    const from = m.index + m[0].indexOf(m[3], m[1].length + m[2].length + 3);
    return { at: m.index, end: m.index + m[0].length, pic: !!m[1], label: String(text).substr(m.index + m[1].length + 1, m[2].length).replace(/\\([\s\S])/g, '$1'), to: m[3].replace(/^<([\s\S]*)>$/, '$1').trim(), spot: [from, from + m[3].length] };
  });
}
// Its text without where things are: for the list, and what a search finds.
const SHOWS = new RegExp(String.raw`!\[${LABEL}\]\([^)\n]*\)`, 'g'), GOES = new RegExp(String.raw`\[(${LABEL})\]\((?![a-z][a-z0-9+.-]*:)[^)\n]*\)`, 'gi');
const words = (text) => String(text).replace(SHOWS, '').replace(GOES, '$1');
const line = (x) => `${x.pic ? '!' : ''}[${String(x.label).replace(/\s+/g, ' ').replace(/[\\[\]]/g, '\\$&')}](${x.link})`;
// The line put into the text: under the block that has those words, or at the end of a heading's section; else at the
// end. null: no such words.
function insert(text, add, o) {
  const { marked } = require('marked');
  const front = (/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text) || [''])[0], toks = marked.lexer(text.slice(front.length), { gfm: true });
  const same = (s) => plainWords(s).toLowerCase();
  let at = text.length;
  if (o && (o.after !== undefined || o.under !== undefined)) {
    const want = same(String(o.after !== undefined ? o.after : o.under).replace(/^#+\s*/, ''));
    let i = want ? toks.findIndex((t) => (o.after !== undefined ? t.type === 'heading' && same(t.text) === want : same(t.raw).includes(want))) : -1;
    if (i < 0) return null;
    if (o.after !== undefined) { const deep = toks[i].depth; while (i + 1 < toks.length && !(toks[i + 1].type === 'heading' && toks[i + 1].depth <= deep)) i++; }
    at = front.length + toks.slice(0, i + 1).reduce((n, t) => n + t.raw.length, 0);
  }
  const before = text.slice(0, at).replace(/\s*$/, ''), rest = text.slice(at).replace(/^\s*\n/, '');
  return `${before}${before ? '\n\n' : ''}${add}\n${rest.trim() ? '\n' + rest : ''}`;
}
const plainWords = (s) => words(s).replace(/[*_`~\\]/g, '').replace(/\s+/g, ' ').trim();

/* ---------- Where they are ---------- */
// The link as one goes by, here and to others: files/<name>; '' for any other.
function own(to) { const l = plain(String(to)).replace(/^\.\//, '').normalize('NFC'); return /^files\/[^/\\\x00-\x1f]{1,200}$/.test(l) && !/^files\/\./.test(l) && !/\.md$/i.test(l) ? l : ''; }
// The file a link means, in Notes' own folder and never out of it, by a link on the disk either. '': none of ours.
function fileOf(store, rel, to) {
  const l = plain(String(to));
  if (!l || /^(?:[a-z][a-z0-9+.-]*:|[/#?~])/i.test(l) || /\.md$/i.test(l) || /[\x00-\x1f]/.test(l)) return '';
  const p = path.resolve(store.dir, path.dirname(rel), l), sub = path.relative(store.dir, p);
  return sub && !sub.split(path.sep).some((s) => s.startsWith('.')) ? p : '';
}
function here(store, file) {
  try { const r = fs.realpathSync.native(file); if (!r.startsWith(fs.realpathSync.native(store.dir) + path.sep)) return null; const st = fs.statSync(r); return st.isFile() ? { file: r, size: st.size, at: st.mtimeMs } : null; } catch (e) { return null; }
}
// What a note holds, by the link as it's written: { name, pic, size, at, file, state }. state, when it isn't here:
// 'coming', 'big' (too big to share) or 'gone'; when it is: 'kept', too big for those it's shared with.
// A link to a page, a heading or another note is none of them, nor one to nowhere outside files/.
function held(store, rel, text) {
  const out = new Map(), sh = store.shareOf ? store.shareOf(rel) : null;
  for (const x of links(text)) {
    if (out.has(x.to)) { if (x.pic) out.get(x.to).pic = true; continue; }
    const file = fileOf(store, rel, x.to) || (x.pic && (/^(?:file:|~?\/)/.test(x.to)) ? '?' : ''), l = own(x.to);
    if (!file) continue;
    const st = file === '?' ? null : here(store, file), v = sh && l ? sh.files[l] : null;
    if (!st && !x.pic && !l) continue;
    const due = ((store.meta.files[rel] || {}).due || {})[l];
    const state = st ? (v && v.big && sh.mine ? 'kept' : '') : v && v.big ? 'big' : sh && l && (sh.coming(l) || (due && Date.now() - due < SOON)) ? 'coming' : 'gone';
    out.set(x.to, { name: x.label || path.basename(plain(x.to)), pic: x.pic, size: st ? st.size : v && v.big ? v.n : 0, at: st ? st.at : 0, file: st ? st.file : '', state });
  }
  return out;
}
// The same as a page needs it, no paths.
const shown = (store, rel, text) => Object.fromEntries([...held(store, rel, text)].map(([to, x]) => [to, { name: x.name, size: x.size ? sizeOf(x.size) : '', v: Math.round(x.at), state: x.state }]));
const oneOf = (store, rel, to) => held(store, rel, store.read(rel)).get(String(to)) || null;
// A picture in it as a data: URL, for a page of its own (an export, a guest). '': none to show.
function dataUrl(x) {
  if (x && x.data) return x.data;
  if (!x || !x.file) return '';
  try {
    let b = fs.readFileSync(x.file), k = picKind(b);
    if (k === 'heic' || k === 'tiff') { const t = made(x.file, 'jpg', SIDE); if (!t) return ''; b = fs.readFileSync(t); k = 'jpg'; fs.rmSync(path.dirname(t), { recursive: true, force: true }); }
    return MIME[k] ? `data:${MIME[k]};base64,${b.toString('base64')}` : '';
  } catch (e) { return ''; }
}

/* ---------- Put in ---------- */
const sips = (args) => spawnSync('/usr/bin/sips', args, { encoding: 'utf8', timeout: 60000 });
function look(file) { const s = sips(['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', file]).stdout || '', n = (k) => Number((new RegExp(k + ':\\s*(\\d+)').exec(s) || [])[1]) || 0; return { w: n('pixelWidth'), h: n('pixelHeight'), clear: /hasAlpha:\s*yes/i.test(s) }; }
// A copy of a picture as another kind, no larger than side; in a folder of its own. '': it couldn't be.
function made(file, kind, side) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pyl-pic-')), to = path.join(dir, 'p.' + kind), { w, h } = look(file);
  const r = sips([...(kind === 'jpg' ? ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85'] : ['-s', 'format', 'png']), ...(Math.max(w, h) > side ? ['-Z', String(side)] : []), file, '--out', to]);
  if (!r.status && fs.existsSync(to)) return to;
  fs.rmSync(dir, { recursive: true, force: true });
  return '';
}
// Put beside the note: a copy. src: { file } or { bytes }, and the name it came under. → { link, label, pic }
function put(store, rel, src, label) {
  const lock = store.lockOf ? store.lockOf(rel) : '';
  if (lock) throw Object.assign(new Error(lock), { code: 65 });
  const dir = path.join(path.dirname(store.full(rel)), DIR);
  let st = null, temp = '', from = src.file;
  try {
    if (from) {
      try { st = fs.statSync(from); } catch (e) { throw new Error(`${path.basename(from)} isn’t there.`); }
      if (!st.isFile()) throw new Error(`${path.basename(from)} is a folder. Put in a file, or a zip of it.`);
      if (!st.size) throw new Error(`${path.basename(from)} is empty.`);
    } else {
      if (!src.bytes || !src.bytes.length) throw new Error('There’s nothing in it.');
      temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pyl-put-')); from = path.join(temp, 'in');
      fs.writeFileSync(from, src.bytes);
    }
    const as = path.basename(src.name || src.file || 'Picture'), kind = picKind(headOf(from));
    let ext = path.extname(as).slice(1);
    if (kind) {
      ext = kind;
      const is = ['png', 'jpg', 'webp', 'heic', 'tiff', 'bmp'].includes(kind) ? look(from) : { w: 0, h: 0 }, big = Math.max(is.w, is.h) > SIDE;
      if (big || ['heic', 'tiff', 'bmp'].includes(kind) || (kind === 'png' && !is.clear && fs.statSync(from).size > 2097152)) {
        const to = made(from, is.clear ? 'png' : 'jpg', SIDE);
        if (to) { if (temp) fs.rmSync(temp, { recursive: true, force: true }); temp = path.dirname(to); from = to; ext = is.clear ? 'png' : 'jpg'; }
      }
    }
    // (A Markdown file beside notes would be one of them.)
    if (/^md$/i.test(ext)) ext = 'markdown';
    if (!/^[A-Za-z0-9]{0,12}$/.test(ext)) ext = '';
    const size = fs.statSync(from).size, fd = fs.openSync(from, 'r'), h = crypto.createHash('sha1').update(String(size));
    try { const b = Buffer.alloc(1 << 20); for (const at of [0, Math.max(0, size - b.length)]) h.update(b.subarray(0, fs.readSync(fd, b, 0, b.length, at))); } finally { fs.closeSync(fd); }
    const base = path.basename(as, path.extname(as)).normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'File', mark = h.digest('hex').slice(0, 6);
    let link = `${DIR}/${base}-${mark}${ext ? '.' + ext : ''}`;
    for (let n = 2; fs.existsSync(path.join(dir, path.basename(link))) && !alike(path.join(dir, path.basename(link)), from); n++) link = `${DIR}/${base}-${mark}-${n}${ext ? '.' + ext : ''}`;
    const to = path.join(dir, path.basename(link));
    if (!fs.existsSync(to)) {
      fs.mkdirSync(dir, { recursive: true });
      const t = path.join(dir, `.${path.basename(link)}.tmp`);
      try { fs.copyFileSync(from, t, fs.constants.COPYFILE_FICLONE); fs.chmodSync(t, 0o644); fs.renameSync(t, to); } catch (e) { fs.rmSync(t, { force: true }); throw e; }
    }
    // (Put in here: ours to send, whoever named it before.)
    for (const k of ['theirs', 'due']) { const m = (store.meta.files[rel] || {})[k]; if (m) delete m[link]; }
    return { link: link.split('/').map(encodeURIComponent).join('/'), label: String(label || '').trim() || (kind ? path.basename(as, path.extname(as)) : as), pic: !!kind, size };
  } finally { if (temp) fs.rmSync(temp, { recursive: true, force: true }); }
}
function alike(a, b) { try { return fs.statSync(a).size === fs.statSync(b).size && fs.readFileSync(a).equals(fs.readFileSync(b)); } catch (e) { return false; } }
// Pictures an agent wrote by where they are on this Mac: taken in, and the text says where they are now. may(path) → the
// real one, or it throws: what its agent can't read isn't put in for it. Never one that's in the text others wrote (said).
function takeIn(store, rel, text, may, said) {
  let out = String(text);
  for (const x of links(out).reverse()) {
    if (!x.pic || own(x.to) || /^(?!file:)[a-z][a-z0-9+.-]*:/i.test(x.to) || /^[#?]|^\/\//.test(x.to) || (said && said.includes(x.to))) continue;
    const l = plain(x.to.replace(/^file:\/\/(?:localhost)?/i, '')).replace(/^~(?=\/)/, os.homedir()), file = path.resolve(path.dirname(store.full(rel)), l);
    try {
      const real = may(file);
      if (!real || !fs.statSync(real).isFile() || !picKind(headOf(real))) continue;
      const r = put(store, rel, { file: real, name: path.basename(file) });
      out = out.slice(0, x.spot[0]) + r.link + out.slice(x.spot[1]);
    } catch (e) { /* shown as not found */ }
  }
  return out;
}

/* ---------- They follow the note ---------- */
const named = (text) => [...new Set(links(text).map((x) => own(x.to)).filter(Boolean))];
// Said with who edited it last, so that a note moved outside Pylon, also while it's closed, can be told.
function remember(store, rel, text) { const l = named(text), m = store.info(rel); if (l.length) m.holds = l; else delete m.holds; return l; }
const dirOf = (store, rel) => path.join(store.dir, path.dirname(rel));
// Whether another note beside it has the same file in it.
function shares(store, rel, l) {
  const d = dirOf(store, rel);
  let names = [];
  try { names = fs.readdirSync(d); } catch (e) { return false; }
  return names.some((n) => /\.md$/i.test(n) && !n.startsWith('.') && path.join(path.dirname(rel), n) !== path.join(rel) && (() => { try { return named(fs.readFileSync(path.join(d, n), 'utf8')).includes(l); } catch (e) { return false; } })());
}
function move(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  try { fs.rmdirSync(path.dirname(from)); } catch (e) { /* others in it */ }
}
const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE); };
// The note went to the trash as `to`: what's in it too, a copy of what another note still has (that one may go later).
function gone(store, rel, text, to) {
  const { theirs } = store.info(rel);
  if (theirs) (store.meta.gone = store.meta.gone || {})[rel] = theirs;
  for (const l of named(text).filter((x) => !(theirs || {})[x])) { const f = path.join(dirOf(store, rel), l), bin = path.join(to + '.files', path.basename(l)); if (here(store, f)) try { (shares(store, rel, l) ? copy : move)(f, bin); } catch (e) { /* stays */ } }
}
// It's in another place now, or back from the trash (from: ''), or this is another version of it: what others named in it
// is still theirs.
function follow(store, from, to) {
  const was = from ? (store.meta.files[from] || {}).theirs : (store.meta.gone || {})[to];
  if (was) store.info(to).theirs = Object.assign({}, was, store.info(to).theirs);
  if (!from && was) delete store.meta.gone[to];
}
// A note that's here (moved, back from the trash) without what's in it: from the trash it was in, else from beside where
// it was. Another note there still has it: a copy.
function settle(store, rel, text) {
  const theirs = store.info(rel).theirs || {}, miss = remember(store, rel, text).filter((l) => !theirs[l] && !fs.existsSync(path.join(dirOf(store, rel), l)));
  if (!miss.length) return false;
  const trash = path.join(store.dir, '.pylon', 'trash'), end = '-' + rel.replace(/[\\/]/g, '__') + '.files', name = '__' + path.basename(rel) + '.files';
  let bins = [], any = false;
  try { bins = fs.readdirSync(trash).filter((n) => /^\d{13}-/.test(n) && n.endsWith('.files')).sort().reverse(); } catch (e) { /* none */ }
  bins = bins.filter((n) => n.slice(13) === end).concat(bins.filter((n) => n.slice(13) !== end && (n.endsWith(name) || n.slice(14) === path.basename(rel) + '.files')));
  const was = Object.entries(store.meta.files).filter(([r, m]) => r !== rel && Array.isArray(m.holds) && !fs.existsSync(path.join(store.dir, r)));
  for (const l of miss) {
    const to = path.join(dirOf(store, rel), l), bin = bins.map((n) => path.join(trash, n, path.basename(l))).find((f) => here(store, f));
    try {
      if (bin) { move(bin, to); any = true; continue; }
      const [r] = was.find(([r, m]) => m.holds.includes(l) && here(store, path.join(dirOf(store, r), l))) || [];
      if (!r) continue;
      const f = path.join(dirOf(store, r), l);
      (shares(store, r, l) ? copy : move)(f, to);
      any = true;
    } catch (e) { console.error('A note’s file:', e.message); }
  }
  return any;
}

/* ---------- Shared ---------- */
// Each goes as a value of its own (share.js), f:files/<name>: { h: what's in it, n: how large, d: itself }, or { n, big }
// when there's no room for it. d is read only when it's sent, and left out of what's kept once it's in its file.
const KEY = (l) => 'f:' + l, isKey = (k) => /^f:/.test(k) && own(k.slice(2)) === k.slice(2);
const hashed = new Map(); // a file as it was → its hash
function hashOf(x) {
  const k = `${x.file}|${x.size}|${x.at}`;
  if (!hashed.has(k)) { if (hashed.size > 2000) hashed.clear(); hashed.set(k, crypto.createHash('sha1').update(fs.readFileSync(x.file)).digest('base64').slice(0, 20)); }
  return hashed.get(k);
}
// state: what's shared of it now. Those already there keep their room.
function values(store, rel, text, state) {
  const v = { text }, m = store.info(rel), was = (l) => (state[KEY(l)] || {}).v, l = named(text).filter((x) => !(m.theirs || {})[x]);
  let left = SEND;
  for (const x of l.filter((y) => (was(y) || {}).h).concat(l.filter((y) => !(was(y) || {}).h))) {
    const f = here(store, path.join(dirOf(store, rel), x));
    // Not here (still to come, or taken away): as others have it.
    if (!f) { if (was(x)) v[KEY(x)] = was(x); continue; }
    if (f.size > left) { v[KEY(x)] = { n: f.size, big: true }; continue; }
    left -= f.size;
    const o = { h: hashOf(f), n: f.size };
    Object.defineProperty(o, 'd', { enumerable: true, get: () => fs.readFileSync(f.file).toString('base64') });
    v[KEY(x)] = o;
  }
  // (One someone else put in the text: theirs to send, never ours, also when a file of that name comes here later. As
  // it's shared, if it is.)
  for (const x of named(text)) if ((m.theirs || {})[x] && was(x)) v[KEY(x)] = was(x);
  return v;
}
const norm = (k, v) => (!isKey(k) ? v : v && v.h ? v.h : v && v.big ? `big ${v.n}` : null);
const light = (k, v) => (isKey(k) && v && typeof v === 'object' ? (v.h ? { h: String(v.h), n: Number(v.n) || 0 } : { n: Number(v.n) || 0, big: true }) : v);
// What someone sent, put in its place. One that's here under its name with something else in it stays, unless it's this
// note's alone. was: the text before theirs.
function receive(store, rel, v, was, text) {
  const m = store.info(rel), had = new Set(named(was || '')), d = dirOf(store, rel);
  let any = false;
  for (const l of named(text)) {
    const f = path.join(d, l), isHere = !!here(store, f);
    if (had.has(l)) continue;
    (m.theirs = m.theirs || {})[l] = true;
    if (!isHere) (m.due = m.due || {})[l] = Date.now();
  }
  for (const [k, x] of Object.entries(v)) {
    if (!isKey(k) || !x || typeof x.d !== 'string' || x.d.length > SEND * 1.4) continue;
    const l = k.slice(2), f = path.join(d, l), b = Buffer.from(x.d, 'base64'), h = crypto.createHash('sha1').update(b).digest('base64').slice(0, 20);
    if (h !== x.h) continue;
    let cur = null;
    try { cur = fs.lstatSync(f); } catch (e) { /* new */ }
    const is = cur && here(store, f), same = is && hashOf(is) === h;
    if (cur && !same && (!is || (m.theirs || {})[l] || shares(store, rel, l))) continue;
    if (!same) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      if (!fs.realpathSync.native(path.dirname(f)).startsWith(fs.realpathSync.native(store.dir))) continue;
      require('./keep').write(f, b);
      any = true;
    }
    if (m.theirs) delete m.theirs[l];
    if (m.due) delete m.due[l];
  }
  for (const k of ['theirs', 'due']) if (m[k] && !Object.keys(m[k]).length) delete m[k];
  store.saveMeta();
  return any;
}

/* ---------- To look at ---------- */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Put in place of them while Markdown is read, and drawn after: one that's alone in its paragraph is a block.
// draw(x, its link, alone) → HTML
function places(has, draw) {
  const l = [], mark = (to) => `\u0001${l.push(to) - 1}\u0001`, put = (s, alone) => s.replace(/\u0001(\d+)\u0001/g, (m, i) => draw(has.get(l[i]), l[i], alone));
  return {
    of: (href) => (has && has.has(href) ? mark(href) : null),
    paragraph: (t) => (/^(?:\s|<br>|\u0001\d+\u0001)+$/.test(t) && t.trim() ? put(t.replace(/<br>/g, ''), true) : `<p>${t}</p>\n`),
    done: (html) => put(html, false),
  };
}
// Beside its words where it isn't shown.
const SAID = (x) => ({ gone: 'Not found', coming: 'On its way', big: 'Too big to share', kept: `${sizeOf(x.size)}, not shared` })[x.state] || sizeOf(x.size);
const ICON = (pic) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pic ? '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 11l3-3 3 3 2-2 2.5 2.5"/>' : '<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/>'}</svg>`;
// To read, on a phone or someone else's copy. src(x) → a picture's address, or '' when the page asks for it by data-in.
function row(x, to, alone, src) {
  const here = x.file || x.data, gone = ['gone', 'coming', 'big'].includes(x.state), is = here ? ` data-in="${esc(to)}" data-name="${esc(x.name)}"` : '';
  if (x.pic && here) { const i = `<img alt="${esc(x.name)}"${src(x) ? ` src="${src(x)}"` : ''}${is}>`; return alone ? `<p class="pic">${i}</p>` : i; }
  return alone ? `<p class="fl${gone ? ' gone' : ''}"${is}>${ICON(x.pic)}<span class="n">${esc(x.name)}</span><span class="s">${SAID(x)}</span></p>` : `<span class="fli"${is}>${esc(x.name)}</span>`;
}
// The note's text as HTML for a page of its own (an export): its pictures in it, a file by its name alone.
// has: what it holds (held); mark(x): words that stand for a picture, for what can't take it in the page (note-word.js).
function toHtml(text, has, mark) {
  const { marked } = require('marked'), r = new marked.Renderer(), { image, link } = r;
  r.image = function (href, title, t) { const x = has.get(href), m = x && mark ? mark(x) : ''; if (m) return m; const u = mark ? '' : dataUrl(x); return !x ? image.call(this, href, title, t) : u ? `<img src="${u}" alt="${esc(x.name)}">` : `<span class="gone">${esc(x.name)}</span>`; };
  r.link = function (href, title, t) { return has.has(href) ? `<span class="file">${t}</span>` : link.call(this, href, title, t); };
  return marked.parse(text.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, ''), { gfm: true, renderer: r });
}
// Its files beside an exported Markdown file, where its text says they are.
function beside(has, dir) {
  for (const [to, x] of has) { const l = own(to); if (!l || !x.file) continue; const f = path.join(dir, l); fs.mkdirSync(path.dirname(f), { recursive: true }); if (!fs.existsSync(f)) fs.copyFileSync(x.file, f, fs.constants.COPYFILE_FICLONE); }
}
// What's in it, for an agent: a line each, with where it is.
function told(store, rel, text) {
  const l = [...held(store, rel, text)];
  if (!l.length) return '';
  const SAY = { gone: 'not found', coming: 'on its way', big: 'too big to share', kept: 'not shared: too big' };
  return 'In it:\n' + l.map(([to, x]) => {
    const is = x.pic && x.file && !/\.svg$/i.test(x.file) ? look(x.file) : null;
    return `  ${plain(to)}  ${[x.pic ? 'picture' : 'file', is && is.w ? `${is.w} × ${is.h}` : '', x.size ? sizeOf(x.size) : '', SAY[x.state] || ''].filter(Boolean).join(', ')}${x.file ? `\n    ${x.file}` : ''}`;
  }).join('\n');
}

// Someone who may read the conversation gets a copy of the note (theirs.js): its pictures in it, its files by name. Not
// one that another person put in by the name of a file here, nor one that lies outside files/.
function pack(store, rel, text) {
  const theirs = store.info(rel).theirs || {};
  let left = SEND;
  return [...held(store, rel, text)].slice(0, 500).map(([to, x]) => {
    const no = !own(to) || theirs[own(to)], d = x.pic && !no && x.size <= left ? dataUrl(x) : '';
    left -= d.length;
    return { to, name: x.name, pic: x.pic, size: no ? 0 : x.size, data: d, state: no ? 'gone' : x.state === 'kept' ? 'big' : x.pic && x.file && !d ? 'big' : x.state };
  });
}
// The same as it came, each field checked. → as held
function unpack(l) {
  const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  return new Map((Array.isArray(l) ? l : []).slice(0, 500).filter((x) => x && typeof x === 'object' && s(x.to, 2000)).map((x) => [s(x.to, 2000), { name: s(x.name, 300) || 'File', pic: x.pic === true, size: Math.max(0, Number(x.size) || 0), at: 0, file: '',
    data: typeof x.data === 'string' && /^data:image\/(?:png|jpeg|gif|webp|avif|bmp|svg\+xml);base64,[A-Za-z0-9+/=]*$/.test(x.data) ? x.data : '', state: ['gone', 'coming', 'big'].includes(x.state) ? x.state : '' }]));
}

module.exports = { look, made, SIDE, places, row, pack, unpack, toHtml, beside, DIR, PIC, MIME, headOf, SEND, sizeOf, picKind, links, words, line, insert, own, held, shown, oneOf, dataUrl, put, takeIn, remember, gone, follow, settle, values, norm, light, isKey, receive, told, named };
