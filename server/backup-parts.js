'use strict';
// What's in a backup of a Pylon on a server, and copies of its databases that are whole (docs/SERVER-BACKUP.md).
// Run as Pylon's user, never as root: these folders are that user's, who could put a link in one. ("opens" begins as root,
// for the key, and is that user before it reads anything there.)
//   node backup-parts.js copy <home>   makes ~/.config/Pylon/backup-copies: the copies, and for restic what to take and leave
//   node backup-parts.js put <home>    in a backup put back: each copy to its place, and that folder gone
//   node backup-parts.js opens <home> <uid> <gid>   does the key in $CREDENTIALS_DIRECTORY open what's sealed there?
const fs = require('fs');
const path = require('path');

const [, , what, home] = process.argv;
const DATA = path.join(home, '.config', 'Pylon'), COPIES = path.join(DATA, 'backup-copies');

// Of the agents' programs only this, by name: their sign-ins may not be copied, and what a new version of one keeps, or
// where, isn't known here. So a list of what's left out would miss one.
const PROGRAMS = {
  '.claude': ['projects', 'plans', 'skills', 'agents', 'commands', 'CLAUDE.md'],
  '.codex': ['sessions', 'archived_sessions', 'session_index.jsonl', 'memories', 'skills', 'prompts', 'AGENTS.md'],
  '.gemini': ['antigravity-cli/conversations', 'antigravity-cli/brain', 'GEMINI.md'],
};
// What Chromium makes again, in Pylon's data folder and in each of its Partitions. (DIPS and the performance one can't be
// copied while it runs either: it keeps them locked.)
const AGAIN = /^(Cache|Code Cache|GPUCache|GPUPersistentCache|Dawn\w*Cache|Shared Dictionary|blob_storage|Crashpad|Dictionaries|DIPS(-\w+)?|Trust Tokens(-\w+)?|declarative_performance_observer\.db(-\w+)?|Singleton\w+|LOCK|DevToolsActivePort)$/;
// And Pylon: small pictures, how pyl reaches the one that runs now, what it says to root (src/on-server.js),
// and agents at work now (src/holder.js): put back, they're cut off, and told so.
const OURS = new Set(['thumbs', 'connect.json', 'server', 'runs']);
// Signed in to on a page, these are sign-ins to Claude and Codex too: their cookies stay behind.
const SIGN_INS = ['claude.ai', 'claude.com', 'anthropic.com', 'chatgpt.com', 'openai.com'];

const kind = (p) => { try { const s = fs.lstatSync(p); return s.isDirectory() ? 'dir' : s.isFile() ? 'file' : s.isSymbolicLink() ? 'link' : 'other'; } catch (e) { return ''; } };
const list = (d) => { try { return fs.readdirSync(d); } catch (e) { return []; } };
const inside = (p, d) => p.startsWith(d + '/');

// All that isn't hidden in the home folder (agents may work anywhere in it), Pylon's data, and the programs' own.
function parts() {
  const seen = list(home).filter((n) => !n.startsWith('.')).map((n) => path.join(home, n));
  const progs = Object.entries(PROGRAMS).flatMap(([d, l]) => l.map((n) => path.join(home, d, n)));
  return [...seen, DATA, ...progs].filter(kind);
}

/* ---------- Copies ---------- */
const SIDES = ['-journal', '-wal', '-shm'];
function isDatabase(p) {
  const fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).size || fs.fstatSync(fd).size % 512) return false; // (its pages are)
    const b = Buffer.alloc(16);
    fs.readSync(fd, b, 0, 16, 0);
    return b.toString('latin1') === 'SQLite format 3\0';
  } finally { fs.closeSync(fd); }
}
// Read while it's written, a database is part old, part new. SQLite's own backup waits for its turn, page by page.
async function copyDatabase(from, to) {
  const { DatabaseSync, backup } = require('node:sqlite');
  const db = new DatabaseSync(from, { readOnly: true, timeout: 10000 });
  try { await backup(db, to); } finally { db.close(); }
  const c = new DatabaseSync(to);
  try {
    if (path.basename(from) === 'Cookies' && inside(from, DATA)) {
      for (const h of SIGN_INS) c.prepare('delete from cookies where host_key = ? or host_key like ?').run(h, '%.' + h);
      c.exec('vacuum'); // (what's deleted stays in the file until then)
    }
    const said = c.prepare('pragma quick_check').get();
    if (Object.values(said)[0] !== 'ok') throw new Error('it’s broken');
  } finally { c.close(); }
  fs.chmodSync(to, fs.statSync(from).mode & 0o777);
}
// What websites keep (LevelDB): files that are only added to, and a list of them. Whole when no file came or went
// meanwhile; a last line cut off is dropped when it's opened.
const isStore = (names) => names.includes('CURRENT') && names.some((n) => n.startsWith('MANIFEST-'));
function copyStore(from, to) {
  const names = () => list(from).filter((n) => !/^(LOCK|LOG|LOG\.old)$/.test(n)).sort();
  for (let i = 0; i < 50; i++) {
    const had = names();
    fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { mode: 0o700 });
    try { for (const n of had) fs.copyFileSync(path.join(from, n), path.join(to, n)); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    if (had.join('/') === names().join('/')) return;
  }
  throw new Error('it kept changing');
}

async function copy() {
  if (kind(DATA) !== 'dir') throw new Error(`There’s no Pylon in ${home}.`);
  fs.rmSync(COPIES, { recursive: true, force: true }); fs.mkdirSync(COPIES, { mode: 0o700 });
  const leave = [], made = [], wrong = [], take = parts();
  const one = async (p, make) => {
    const to = path.join(COPIES, String(made.length));
    if (/[\r\n]/.test(p)) { console.log(`Taken as it is, for its name: ${JSON.stringify(p)}`); return; } // (restic's list has one on each line)
    try { await make(p, to); } catch (e) {
      fs.rmSync(to, { recursive: true, force: true });
      const cookies = path.basename(p) === 'Cookies' && inside(p, DATA); // (left out: they'd be with sign-ins that may not be copied)
      if (cookies) leave.push(p, ...SIDES.map((s) => p + s));
      // Still better as it is than no backup at all; but one of Pylon's is said, and the backup isn't a good one.
      if (inside(p, DATA) || p.includes('/.pylon/')) wrong.push(`${path.relative(home, p)} (${e.message}${cookies ? ', so it’s left out' : ''})`);
      else console.log(`Taken as it is: ${p} (${e.message})`);
      return;
    }
    made.push(path.relative(home, p));
    leave.push(p, ...SIDES.map((s) => p + s));
  };
  const walk = async (d) => {
    const profile = d === DATA || path.dirname(d) === path.join(DATA, 'Partitions');
    const names = list(d);
    if (isStore(names)) return one(d, copyStore);
    for (const n of names) {
      const p = path.join(d, n), k = kind(p);
      if (p === COPIES) continue;
      if ((profile && AGAIN.test(n)) || (d === DATA && OURS.has(n)) || k === 'other') leave.push(p);
      else if (k === 'dir') await walk(p);
      else if (k === 'file') await file(p);
    }
  };
  const file = async (p) => {
    let db = false;
    try { db = isDatabase(p); } catch (e) { return; } // gone, or closed: restic says so
    if (db) await one(p, copyDatabase);
  };
  for (const p of take) { const k = kind(p); if (k === 'dir') await walk(p); else if (k === 'file') await file(p); else if (k === 'other') leave.push(p); }
  // As restic reads them: names one after another with a zero between, and patterns, where these mean something.
  fs.writeFileSync(path.join(COPIES, 'take'), take.map((p) => p + '\0').join(''));
  fs.writeFileSync(path.join(COPIES, 'leave'), leave.map((p) => p.replace(/[\\*?[]/g, '\\$&').replace(/\$/g, '$$$$') + '\n').join(''));
  fs.writeFileSync(path.join(COPIES, 'made.json'), JSON.stringify(made));
  if (wrong.length) console.log(`Not whole: ${wrong.join('; ')}`);
  fs.writeFileSync(path.join(COPIES, 'wrong'), wrong.join('; '));
  console.log(`${made.length} databases copied.`);
}

/* ---------- Put back ---------- */
function put() {
  const made = JSON.parse(fs.readFileSync(path.join(COPIES, 'made.json'), 'utf8'));
  made.forEach((rel, i) => {
    const to = path.join(home, rel);
    if (!inside(to, home)) throw new Error(`Not in ${home}: ${rel}`);
    // (What a database had beside it belongs to the one before: opened with this one, it would break it.)
    for (const s of ['', ...SIDES]) fs.rmSync(to + s, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(path.join(COPIES, String(i)), to);
  });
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
