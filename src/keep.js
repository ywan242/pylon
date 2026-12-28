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
const writeJson = (file, value, opts) => write(file, JSON.stringify(value, null, 2), opts);
// ok: what it has to be (a list, say); anything else counts as damaged too.
function readJson(file, fallback, ok) {
  let text;
  for (let n = 0; text === undefined; n++) {
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
      if (e.code === 'ENOENT') return fallback;
      if (n < 3) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60); continue; } // too much open just then, say
      console.error(`Couldn't read ${file}:`, e.message);
      try { unread.add(fs.realpathSync.native(file)); } catch (x) { unread.add(file); }
      return fallback;
    }
  }
  try {
    const v = JSON.parse(text);
    if (ok && !ok(v)) throw new Error('not what it should hold');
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

// Where a path really leads: links followed, and names spelled as on the disk (macOS opens ~/.SSH as
// ~/.ssh). The end of it may not exist yet.
function real(p) {
  const rest = [];
  for (let d = path.resolve(String(p)); ; d = path.dirname(d)) {
    try { return path.join(fs.realpathSync.native(d), ...rest); } catch (e) { if (path.dirname(d) === d) return path.resolve(String(p)); rest.unshift(path.basename(d)); }
  }
}
// p is dir, or in it, whatever the case it's written in. Both from real().
const same = (s) => String(s).normalize('NFC').toLowerCase();
const within = (p, dir) => same(p) === same(dir) || same(p).startsWith(same(dir) + path.sep);

module.exports = { real, within, watch, write, writeJson, readJson, isList, isMap };
