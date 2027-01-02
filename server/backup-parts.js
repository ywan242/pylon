'use strict';
// What's in a backup of a Pylon on a server, and copies of its databases that are whole (docs/SERVER-BACKUP.md).
// Run as Pylon's user, never as root: these folders are that user's, who could put a link in one. ("opens" begins as root,
// for the key, and is that user before it reads anything there.)
//   node backup-parts.js copy <home>   makes ~/.config/Pylon/backup-copies: the copies, and for restic what to take and leave
//   node backup-parts.js put <home>    in a backup put back: each copy to its place, and that folder gone
//   node backup-parts.js opens <home> <uid> <gid>   does the key in $CREDENTIALS_DIRECTORY open what's sealed there?
const fs = require('fs');
const path = require('path');

// Names are bytes on Linux, and not always words (an old zip's): here one letter for each byte, so none is lost. B for
// the disk, T for people.
const B = (p) => Buffer.from(p, 'latin1'), T = (p) => B(p).toString('utf8');
const what = process.argv[2], home = Buffer.from(process.argv[3]).toString('latin1');
const DATA = path.join(home, '.config', 'Pylon'), COPIES = path.join(DATA, 'backup-copies');

// Of the agents' programs only this, by name: their sign-ins may not be copied, and what a new version of one keeps, or
// where, isn't known here. So a list of what's left out would miss one.
const PROGRAMS = {
  '.claude': ['projects', 'plans', 'skills', 'agents', 'commands', 'CLAUDE.md'],
  '.codex': ['sessions', 'archived_sessions', 'session_index.jsonl', 'memories', 'skills', 'prompts', 'AGENTS.md'],
  '.gemini': ['antigravity-cli/conversations', 'antigravity-cli/brain', 'GEMINI.md'],
};
// What Chromium makes again, in Pylon's data folder and in each of its Partitions. (It keeps DIPS and
// the performance one locked too, but nobody misses them.)
const AGAIN = /^(Cache|Code Cache|GPUCache|GPUPersistentCache|Dawn\w*Cache|Shared Dictionary|blob_storage|Crashpad|Dictionaries|DIPS(-\w+)?|Trust Tokens(-\w+)?|declarative_performance_observer\.db(-\w+)?|Singleton\w+|LOCK|DevToolsActivePort)$/;
// And Pylon: small pictures, how pyl reaches the one that runs now, what it says to root (src/on-server.js),
// and agents at work now (src/holder.js): put back, they're cut off, and told so.
const OURS = new Set(['thumbs', 'connect.json', 'server', 'runs', 'maker']);
// Signed in to on a page, these are sign-ins to Claude and Codex too: their cookies stay behind.
const SIGN_INS = ['claude.ai', 'claude.com', 'anthropic.com', 'chatgpt.com', 'openai.com'];

const kind = (p) => { try { const s = fs.lstatSync(B(p)); return s.isDirectory() ? 'dir' : s.isFile() ? 'file' : s.isSymbolicLink() ? 'link' : 'other'; } catch (e) { return ''; } };
const gone = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR';
const list = (d) => { try { return fs.readdirSync(B(d), 'latin1'); } catch (e) { if (gone(e)) return []; throw e; } };
const inside = (p, d) => p.startsWith(d + '/');

// All that isn't hidden in the home folder (agents may work anywhere in it), Pylon's data, and the programs' own.
function parts() {
  const seen = list(home).filter((n) => !n.startsWith('.')).map((n) => path.join(home, n));
  const progs = Object.entries(PROGRAMS).flatMap(([d, l]) => l.map((n) => path.join(home, d, n)));
  return [...seen, DATA, ...progs].filter(kind);
}

/* ---------- Copies ---------- */
function begins(p) {
  const fd = fs.openSync(B(p), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const b = Buffer.alloc(16);
    fs.readSync(fd, b, 0, 16, 0);
    return { size: fs.fstatSync(fd).size, head: b.toString('latin1') };
  } finally { fs.closeSync(fd); }
}
const isDatabase = (p) => { const { size, head } = begins(p); return size > 0 && size % 512 === 0 && head === 'SQLite format 3\0'; }; // (its pages are)
// What SQLite keeps beside a database, by what it begins with too: "work-journal" beside "work" may be a folder of someone's.
const SIDES = { '-journal': /^\xd9\xd5\x05\xf9\x20\xa1\x63\xd7/, '-wal': /^\x37\x7f\x06[\x82\x83]/, '-shm': /^\x18\xe2\x2d\0/ };
const sides = (p) => Object.entries(SIDES).filter(([s, is]) => { try { return kind(p + s) === 'file' && is.test(begins(p + s).head); } catch (e) { return false; } }).map(([s]) => p + s);
// Read while it's written, a database is part old, part new. SQLite's own backup waits for its turn, page by page.
async function copyDatabase(from, to) {
  for (const until = Date.now() + 10000; ;) {
    clear(to);
    if (await byTurns(from, to) || asItIs(from, to)) break;
    if (Date.now() > until) throw new Error('it was in use');
    await new Promise((r) => setTimeout(r, 100));
  }
  const s = fs.statSync(B(from));
  fs.chmodSync(to, s.mode & 0o777); fs.utimesSync(to, s.atime, s.mtime);
}
const clear = (to) => { for (const p of [to, ...Object.keys(SIDES).map((s) => to + s)]) fs.rmSync(p, { recursive: true, force: true }); };
// → false when it's locked. (Asked with a question first: backup() says of a lock only "not an error".)
async function byTurns(from, to) {
  const { DatabaseSync, backup } = require('node:sqlite');
  const db = new DatabaseSync(B(from), { readOnly: true, timeout: 250 });
  try { db.prepare('select count(*) from sqlite_master').get(); await backup(db, to); } catch (e) {
    if ((e.errcode & 255) === 5 || e.message === 'not an error') return false;
    throw e;
  } finally { db.close(); }
  finish(from, to);
  return true;
}
// Chromium keeps some locked for as long as it runs (QuotaManager, the list of what websites keep), so a turn never comes.
// Then the file as it is, but only when nothing was being changed in it: no journal under way beside it, and it and its
// -wal the same before and after, by their times and read twice (a quick write may leave the time as it was).
// What's in a -wal belongs to it: copied with it, SQLite puts the two together, as after a power cut. → false when it isn't so now
function asItIs(from, to) {
  const was = still(from);
  if (!was) return false;
  const all = [[from, to]];
  if (kind(from + '-wal')) all.push([from + '-wal', to + '-wal']);
  try {
    for (const [a, b] of all) fs.copyFileSync(B(a), b);
    if (!all.every(([a, b]) => same(a, b)) || still(from) !== was) return false;
    finish(from, to);
    return true;
  } catch (e) { if (gone(e) || e.errcode || e.message === 'it’s broken') return false; throw e; }
}
// How it and what's beside it are now; '' when a change may be under way. With nothing beside it that can't be known: a
// program may have its journal in memory.
function still(p) {
  const beside = ['-journal', '-wal'].filter((s) => kind(p + s));
  if (!beside.length || beside.some((s) => kind(p + s) !== 'file')) return '';
  try {
    if (beside.includes('-journal') && SIDES['-journal'].test(begins(p + '-journal').head)) return '';
    return ['', ...beside].map((s) => { const x = fs.lstatSync(B(p + s), { bigint: true }); return [s, x.ino, x.size, x.mtimeNs, x.ctimeNs].join(); }).join(' ');
  } catch (e) { if (gone(e)) return ''; throw e; }
}
function same(a, b) {
  const open = [B(a), b].map((p) => fs.openSync(p, 'r')), [x, y] = [0, 0].map(() => Buffer.alloc(1 << 20));
  try {
    for (let at = 0; ;) {
      const n = fs.readSync(open[0], x, 0, x.length, at), m = fs.readSync(open[1], y, 0, y.length, at);
      if (n !== m || x.compare(y, 0, m, 0, n)) return false;
      if (!n) return true;
      at += n;
    }
  } finally { open.forEach((fd) => fs.closeSync(fd)); }
}
// A copy, before it counts as one.
function finish(from, to) {
  const c = new (require('node:sqlite').DatabaseSync)(to);
  try {
    if (path.basename(from) === 'Cookies' && inside(from, DATA)) {
      for (const h of SIGN_INS) c.prepare('delete from cookies where host_key = ? or host_key like ?').run(h, '%.' + h);
      c.exec('vacuum'); // (what's deleted stays in the file until then)
    }
    const said = c.prepare('pragma quick_check').get();
    if (Object.values(said)[0] !== 'ok') throw new Error('it’s broken');
    c.exec('pragma wal_checkpoint(truncate)'); // (all of it in the one file)
  } finally { c.close(); }
  for (const s of Object.keys(SIDES)) fs.rmSync(to + s, { force: true });
}
// What websites keep (LevelDB): files that are only added to, and a list of them. Whole when no file came or went
// meanwhile; a last line cut off is dropped when it's opened.
const isStore = (d, names) => names.includes('CURRENT') && names.some((n) => n.startsWith('MANIFEST-')) && names.every((n) => ['file', ''].includes(kind(path.join(d, n))));
function copyStore(from, to) {
  const names = () => list(from).sort();
  for (let i = 0; i < 50; i++) {
    const had = names();
    fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { mode: 0o700 });
    try { for (const n of had) fs.copyFileSync(B(path.join(from, n)), B(path.join(to, n))); } catch (e) { if (gone(e)) continue; throw e; }
    if (had.join('/') === names().join('/')) return;
  }
  throw new Error('it kept changing');
}

async function copy() {
  if (kind(DATA) !== 'dir') throw new Error(`There’s no Pylon in ${home}.`);
  fs.rmSync(COPIES, { recursive: true, force: true }); fs.mkdirSync(COPIES, { mode: 0o700 });
  const leave = [], made = [], wrong = [], take = parts();
  // Something of Pylon's that isn't right is said, and the backup isn't a good one. So is a database of anyone's that was
  // in use all the while: taken as it is, it may be half old, half new. One that's broken anyway is taken so, and what's
  // closed to this user (restic reads it): nothing of theirs writes in it.
  const note = (p, e, more = '') => {
    const broken = e.message === 'it’s broken' || e.code === 'EACCES' || [11, 26].includes(e.errcode & 255); // (SQLite's "corrupt" and "not a database")
    if (inside(p, DATA) || p.includes('/.pylon/') || (!broken && !AGAIN.test(path.basename(p)))) wrong.push(`${T(path.relative(home, p))} (${e.message}${more})`);
    else console.log(`Taken as it is: ${JSON.stringify(T(p))} (${e.message})`);
  };
  const one = async (p, make) => {
    const to = path.join(COPIES, String(made.length)), cookies = path.basename(p) === 'Cookies' && inside(p, DATA);
    // (In Pylon's data by name alone: what's beside its cookies has Claude's in it too.)
    const beside = () => (inside(p, DATA) ? Object.keys(SIDES).map((s) => p + s) : sides(p));
    try { await make(p, to); } catch (e) {
      clear(to);
      if (!kind(p)) return; // gone meanwhile
      if (cookies) leave.push(p, ...beside()); // (they'd be with sign-ins that may not be copied)
      note(p, e, cookies ? ', so it’s left out' : '');
      return;
    }
    made.push(path.relative(home, p));
    leave.push(p, ...beside());
  };
  const walk = async (d) => {
    const profile = d === DATA || path.dirname(d) === path.join(DATA, 'Partitions');
    let names;
    try { names = list(d); } catch (e) { return note(d, e); } // (restic may read it, but not its databases as they should be)
    if (isStore(d, names)) return one(d, copyStore);
    for (const n of names) {
      const p = path.join(d, n), k = kind(p);
      if (p === COPIES) continue;
      if ((profile && AGAIN.test(n)) || (d === DATA && OURS.has(n))) leave.push(p);
      else if (k === 'dir') await walk(p);
      else if (k === 'file') await file(p);
    }
  };
  const file = async (p) => {
    let db = false;
    try { db = isDatabase(p); } catch (e) { if (!gone(e) && e.code !== 'ELOOP') note(p, e); return; }
    if (db) await one(p, copyDatabase);
  };
  for (const p of take) { const k = kind(p); if (k === 'dir') await walk(p); else if (k === 'file') await file(p); }
  // Names, one after another with a zero between: what to take, and what not. Of the second, backup.sh makes restic's list of
  // patterns, one on a line, where spaces at the end don't count. A name that can't be said there isn't in it: it could
  // stand for another, and that one would be missing. It's then in the backup as it is too, and its copy goes over it when
  // it's put back.
  const can = (p) => !/[\r\n\ufffd]|[\s\u0085]$/.test(T(p)), sayable = leave.filter(can);
  for (const p of leave) if (!can(p) && path.basename(p) === 'Cookies') wrong.push(`${JSON.stringify(T(path.relative(home, p)))} (its name can’t be left out, so its sign-ins are in it)`);
  const write = (n, words) => fs.writeFileSync(path.join(COPIES, n), B(words));
  write('take', take.map((p) => p + '\0').join(''));
  write('left', sayable.map((p) => p + '\0').join(''));
  // (A name that isn't words: its bytes, in a list of one.)
  fs.writeFileSync(path.join(COPIES, 'made.json'), JSON.stringify(made.map((p) => (T(p).includes('\ufffd') ? [B(p).toString('base64')] : T(p)))));
  if (wrong.length) console.log(`Not whole: ${wrong.join('; ')}`);
  fs.writeFileSync(path.join(COPIES, 'wrong'), wrong.join('; '));
  console.log(`${made.length} databases copied.`);
}

/* ---------- Put back ---------- */
function put() {
  const made = JSON.parse(fs.readFileSync(path.join(COPIES, 'made.json'), 'utf8'));
  made.forEach((name, i) => {
    const rel = Array.isArray(name) ? Buffer.from(name[0], 'base64').toString('latin1') : Buffer.from(name).toString('latin1');
    const to = path.join(home, rel), copy = path.join(COPIES, String(i)), there = kind(to);
    if (!inside(to, home)) throw new Error(`Not in ${home}: ${T(rel)}`);
    if (there && there !== kind(copy)) return; // (something else took that name while the backup was made: that's newer)
    // (What a database had beside it belongs to the one before: opened with this one, it would break it.)
    for (const p of [to, ...sides(to)]) fs.rmSync(B(p), { recursive: true, force: true });
    fs.mkdirSync(B(path.dirname(to)), { recursive: true });
    fs.renameSync(copy, B(to));
  });
  // For Pylon's Devices (src/on-server.js): what was disconnected since that backup may be here again. ("server" is in none.)
  const from = Math.round(fs.statSync(path.join(COPIES, 'take')).mtimeMs), own = path.join(DATA, 'server');
  fs.mkdirSync(own, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(own, 'put-back'), JSON.stringify({ at: Date.now(), from }), { mode: 0o600 });
  fs.rmSync(COPIES, { recursive: true });
}

function opens() {
  const key = require('../src/key-place').place({ dir: '', own: false, platform: 'linux' }), [uid, gid] = process.argv.slice(4).map(Number);
  if (!(uid > 0 && gid > 0)) throw new Error('As which user?');
  process.setgroups([gid]); process.setgid(gid); process.setuid(uid);
  const read = (n, enc) => { try { return fs.readFileSync(path.join(DATA, n), enc); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  const vault = read('vault.bin');
  // (Never the error itself: it would quote what's inside.)
  const whole = (n, words) => { try { JSON.parse(words); } catch (e) { throw new Error(`${n} is broken.`); } };
  if (vault) whole('vault.bin', key.decryptString(vault));
  for (const n of ['devices.json', 'guests.json', 'joined.json']) { const t = read(n, 'utf8'); if (t) whole(n, key.decryptString(Buffer.from(t, 'base64'))); }
}

(async () => ({ copy, put, opens })[what]())().catch((e) => { console.error(e.message); process.exit(1); });
