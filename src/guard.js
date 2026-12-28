'use strict';
// Pylon's own file access, kept out of closed places. Agents write in their workspace's folder and
// the connections' folders, and Pylon reads and writes there for them (a note, a design, a memo):
// a link an agent put there must not take Pylon where the agent itself may not go (Pylon's data,
// its SSH sessions, another workspace). So a path that leads into a closed place only through a
// link is refused, wherever in Pylon it's opened; one that's written as being there works as ever.
// Set up once, at the start of main.js; zones come when they're known (main.js).
const path = require('path');
const { real, within } = require('./keep');

let zones = () => [];
let known = null, at = 0, busy = false;
// Each: { dir, raw: as it's written, real: where it is, but: folders in it that are open, only: closed just to links that
// lie in these folders, view: only writing is closed }.
function list() {
  if (!known || Date.now() - at > 2000) {
    busy = true;
    try { known = zones().map((z) => ({ raw: path.resolve(z.dir), real: real(z.dir), but: (z.but || []).map(real), only: z.only && z.only.map(real).concat(z.only), view: !!z.view })); at = Date.now(); } finally { busy = false; }
  }
  return known;
}
const inside = (p, z) => within(p, z.real) && !z.but.some((b) => within(p, b));
// The closed place a path leads to only by a link, if any. there: where it was found to lead.
function strays(file, there, writing) {
  if (busy || typeof file !== 'string') return null;
  const said = path.resolve(file), to = there || real(said);
  if (to === said) return null;
  return list().find((z) => inside(to, z) && (writing || !z.view) && (!z.only || z.only.some((d) => within(said, d))) && !within(said, z.raw) && !within(said, z.real)) || null;
}
function check(file, there, writing) {
  if (strays(file, there, writing)) throw Object.assign(new Error(`${file} is a link to a place that's closed to agents, so Pylon doesn't open it.`), { code: 'EACCES', path: file });
}
const str = (p) => (typeof p === 'string' ? p : Buffer.isBuffer(p) ? p.toString() : p instanceof URL && p.protocol === 'file:' ? require('url').fileURLToPath(p) : '');

function install(fs) {
  if (fs.__guarded) return;
  Object.defineProperty(fs, '__guarded', { value: true });
  const O = { openSync: fs.openSync, closeSync: fs.closeSync, fstatSync: fs.fstatSync, statSync: fs.statSync, readFileSync: fs.readFileSync };
  // Reading: checked once it's open, on the file that was opened, so swapping it for a link at that
  // moment doesn't help.
  function opened(fd, p) {
    const to = real(p);
    check(p, to);
    const a = O.fstatSync(fd), b = O.statSync(to);
    if (a.ino !== b.ino || a.dev !== b.dev) throw Object.assign(new Error(`${p} changed while it was being opened.`), { code: 'EAGAIN', path: p });
  }
  fs.readFileSync = function readFileSync(f, ...more) {
    const p = str(f);
    if (!p || busy) return O.readFileSync.call(fs, f, ...more);
    if (p.includes('.asar')) return O.readFileSync.call(fs, f, ...more); // Electron's own archives
    const fd = O.openSync.call(fs, p, 'r');
    try { opened(fd, p); return O.readFileSync.call(fs, fd, ...more); } finally { O.closeSync.call(fs, fd); }
  };
  const READS = ['readdirSync', 'createReadStream', 'readFile', 'readdir'], writes = (n, how) => !READS.includes(n) && !(/^open/.test(n) && (typeof how === 'number' ? !(how & 3) : typeof how !== 'string' || how === 'r'));
  const one = (name) => { const was = fs[name]; fs[name] = function guarded(f, ...more) { check(str(f), '', writes(name, more[0])); return was.call(this, f, ...more); }; };
  for (const n of ['writeFileSync', 'appendFileSync', 'openSync', 'mkdirSync', 'readdirSync', 'createReadStream', 'createWriteStream', 'mkdtempSync', 'chmodSync', 'truncateSync']) one(n);
  // These act on a link itself, not on what it leads to: only the folder it's in counts.
  const spot = (p) => { const s = str(p); if (s) check(path.dirname(path.resolve(s)), '', true); };
  for (const n of ['rmSync', 'unlinkSync', 'rmdirSync']) { const was = fs[n]; fs[n] = function guarded(f, ...more) { spot(f); return was.call(this, f, ...more); }; }
  { const was = fs.renameSync; fs.renameSync = function renameSync(a, b) { spot(a); spot(b); return was.call(this, a, b); }; }
  for (const n of ['copyFileSync', 'cpSync']) { const was = fs[n]; fs[n] = function guarded(a, b, ...more) { check(str(a)); check(str(b), '', true); return was.call(this, a, b, ...more); }; }
  for (const n of ['readFile', 'writeFile', 'open', 'appendFile', 'readdir', 'mkdir']) { const was = fs.promises[n]; fs.promises[n] = async function guarded(f, ...more) { check(str(f), '', writes(n, more[0])); return was.call(this, f, ...more); }; }
  // With a callback: the same, the refusal given to it.
  for (const n of ['readFile', 'writeFile', 'open', 'appendFile', 'readdir', 'mkdir']) {
    const was = fs[n];
    fs[n] = function guarded(f, ...more) {
      try { check(str(f), '', writes(n, more[0])); } catch (e) { const cb = more[more.length - 1]; if (typeof cb === 'function') { process.nextTick(cb, e); return undefined; } throw e; }
      return was.call(this, f, ...more);
    };
  }
}
module.exports = { install, check, strays, setZones: (fn) => { zones = fn; known = null; } };
