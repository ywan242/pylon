'use strict';
// Pylon's own files (connections, tasks, settings, the calendar…), written and read so one can't be
// lost: a write goes to a file beside it and takes its place only once whole, so a crash or a full
// disk midway leaves the old one; and a file that can't be read is set aside (<name>.damaged-<when>),
// never written over with an empty one.
const fs = require('fs');
const path = require('path');

const unread = new Set(); // there, but couldn't be read: kept aside before anything takes its place
const aside = (file) => `${file}.damaged-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
function write(file, data, opts) {
  require('./guard').check(file, '', true); // a link's own file is written: not one in a closed place
  // A link's own file is written, not the link; and it keeps who may read it.
  try { file = fs.realpathSync.native(file); } catch (e) { /* new */ }
  if (unread.has(file)) { if (fs.existsSync(file)) fs.renameSync(file, aside(file)); unread.delete(file); }
  let mode;
  try { mode = fs.statSync(file).mode & 0o777; } catch (e) { /* new */ }
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
  try {
    fs.writeFileSync(tmp, data, opts);
    if (mode !== undefined && !(opts && opts.mode)) fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, file);
  } catch (e) { try { fs.unlinkSync(tmp); } catch (x) { /* none */ } throw e; }
}
// Adds to the end of a file that is `at` long (0: a new one, whatever was there). Not the length it
// should be: something else wrote in it, and nothing is added.
function append(file, text, at) {
  require('./guard').check(file, '', true);
  const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT | (at ? 0 : fs.constants.O_TRUNC) | (fs.constants.O_NOFOLLOW || 0), 0o600);
  try {
    if (fs.fstatSync(fd).size !== at) throw new Error(`${path.basename(file)} isn't as it was left`);
    const b = Buffer.from(text);
    for (let n = 0; n < b.length;) n += fs.writeSync(fd, b, n, b.length - n, at + n);
  } finally { fs.closeSync(fd); }
}
const writeJson = (file, value, opts) => write(file, JSON.stringify(value, null, 2), opts);
// A file's text, tried a few times: too much may be open just then, say. Not there: said at once.
function readText(file) {
  for (let n = 0; ; n++) {
    try { return fs.readFileSync(file, 'utf8'); } catch (e) {
      if (e.code === 'ENOENT' || n >= 3) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);
    }
  }
}
// ok: what it has to be (a list, say); anything else counts as damaged too. seen: gets the text it was read from.
function readJson(file, fallback, ok, seen) {
  let text;
  try { text = readText(file); } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    console.error(`Couldn't read ${file}:`, e.message);
    try { unread.add(fs.realpathSync.native(file)); } catch (x) { unread.add(file); }
    return fallback;
  }
  try {
    const v = JSON.parse(text);
    if (ok && !ok(v)) throw new Error('not what it should hold');
    if (seen) seen(text);
    return v;
  } catch (e) {
    const to = aside(file);
    try { fs.copyFileSync(file, to); } catch (x) { /* as it is */ }
    console.error(`${file} couldn't be read (${e.message.split('\n')[0]}): set aside as ${path.basename(to)}.`);
    return fallback;
  }
}
const isList = Array.isArray;
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// A folder watched for changes. A watch can fail later on (its folder gone, too many files open):
// said in the log and stopped, never an error that closes Pylon. Pages read the folder when opened.
function watch(dir, opts, fn) {
  const w = fs.watch(dir, opts, fn);
  w.on('error', (e) => { console.error('Watching stopped:', dir, e.message); try { w.close(); } catch (err) { /* closed */ } });
  return w;
}

// While fn runs, what these stores (notes, designs, dashboards) read of the disk is read once: a conversation's page
// asks for the same list and the same designs many times over. fn only reads, and waits for nothing.
function once(stores, fn) {
  const held = [];
  try {
    for (const S of new Set(stores)) for (const k of S ? ['list', 'meta', 'changes'] : []) {
      if (typeof S[k] !== 'function' || Object.hasOwn(S, k)) continue;
      const read = S[k], got = new Map();
      S[k] = (x) => { if (!got.has(x)) got.set(x, read.call(S, x)); return got.get(x); };
      held.push([S, k]);
    }
    return fn();
  } finally { for (const [S, k] of held) delete S[k]; }
}

// Where a path really leads: links followed, and names spelled as on the disk (macOS opens ~/.SSH as
// ~/.ssh). The end of it may not exist yet; nor may what a link names, and writing to that link makes it there.
function real(p) {
  const rest = [];
  for (let d = path.resolve(String(p)); ; d = path.dirname(d)) {
    try { return path.join(fs.realpathSync.native(d), ...rest); } catch (e) {
      if (path.dirname(d) === d) return path.resolve(String(p));
      if (linked(d) !== null) { const to = followed(path.join(d, ...rest)); return to ? real(to) : path.join(d, ...rest); }
      rest.unshift(path.basename(d));
    }
  }
}
const linked = (f) => { try { return fs.readlinkSync(f); } catch (e) { return null; } };
// The same by hand, a name at a time, for a link that leads to nothing. '': it goes round in circles, so nothing opens it.
function followed(p) {
  let at = path.parse(p).root, n = 0;
  const names = (s) => s.split(path.sep).filter((x) => x && x !== '.'), left = names(p.slice(at.length));
  while (left.length) {
    const s = left.shift(), to = s === '..' ? null : linked(path.join(at, s));
    if (to === null) { at = path.join(at, s); continue; }
    if (++n > 64) return '';
    if (path.isAbsolute(to)) at = path.parse(to).root;
    left.unshift(...names(to));
  }
  return at;
}
// p is dir, or in it, whatever the case it's written in. Both from real().
const same = (s) => String(s).normalize('NFC').toLowerCase();
const within = (p, dir) => same(p) === same(dir) || same(p).startsWith(same(dir) + path.sep);

module.exports = { once, real, within, watch, write, append, writeJson, readText, readJson, isList, isMap };
