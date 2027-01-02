'use strict';
// Files' index (.pylon/index.sqlite): what each file is, and its text in parts, to be searched. Two have it open: Pylon,
// which reads it and changes a row at most, and the thread that writes the texts (files-reader.js). SQLite's log beside it
// (-wal) lets one read while the other writes.
//
// A file's parts are found by its number (files.num, part_of), not by its name: a full-text table has no index for that,
// and each look went through all of it. A file read again gets a new number, in the same step as its new row: so what was
// written halfway when Pylon ended belongs to no file, is found by nobody, and is taken away later (loose, drop).
const { KEPT_UNREAD, SECRET_NAME, NO_TEXT, IMAGES } = require('./files-text');

const NUM = 'abs(random() % 4503599627370496)';
const newNum = () => require('crypto').randomInt(1, 2 ** 47);
// All in a folder: between “Bills/” and “Bills0”, the character after “/”. It goes by the index, as “like” doesn't.
const IN = 'rel >= ? and rel < ?', within = (rel) => [`${rel}/`, `${rel}0`];

function connect(file) {
  const { DatabaseSync } = require('node:sqlite');
  return new DatabaseSync(file, { timeout: 10000 });
}
function all(db, fn) {
  db.exec('begin immediate');
  try { const r = fn(); db.exec('commit'); return r; } catch (e) { try { db.exec('rollback'); } catch (err) { /* it did */ } throw e; }
}

// Opened by Pylon, made or brought up to date first.
function open(file) {
  const db = connect(file);
  db.exec(`pragma journal_mode = wal;
    create table if not exists files (rel text primary key, name text, ext text, size int, mtime int, summary text default '', parts int default 0, added int);
    create table if not exists folders (rel text primary key, about text default '', pinned int default 0);
    create virtual table if not exists parts using fts5(rel unindexed, loc unindexed, name, text, tokenize='porter unicode61');
    create table if not exists part_of (row integer primary key, num int);
    create index if not exists part_of_num on part_of (num);`);
  // secret: it may hold a key, 1 for what's in it (judged again when it changes), 2 for a name it has
  // or had (for good); seen: when it was last read here; by: the task that put it here then.
  const cols = new Set(db.prepare('pragma table_info(files)').all().map((c) => c.name));
  if (!cols.has('seen')) all(db, () => {
    for (const c of ['secret int default 0', 'seen int default 0', "by text default ''"]) if (!cols.has(c.split(' ')[0])) db.exec(`alter table files add column ${c}`);
    // From before: one without text may have been left unread for a key, under a name it no longer has.
    // Taken as one, never read again to find out; but for types that never have text.
    for (const f of db.prepare('select rel, name, ext, size, parts, summary from files').all()) {
      const k = SECRET_NAME.test(f.name) || f.summary === KEPT_UNREAD ? 2 : f.parts || !f.size || NO_TEXT.has(f.ext) ? 0 : IMAGES.has(f.ext) || f.ext === 'pdf' ? 1 : 2;
      if (k) db.prepare('update files set secret = ? where rel = ?').run(k, f.rel);
    }
  });
  if (!cols.has('num')) db.exec('alter table files add column num int');
  db.exec('create unique index if not exists files_num on files (num)');
  if (db.prepare('pragma user_version').get().user_version < 1) all(db, () => {
    db.exec("delete from parts where text like '%PRIVATE KEY-----%'; pragma user_version = 1"); // read before keys were left out
  });
  number(db);
  return db;
}
// From before parts had a number, or after an older Pylon wrote here: each part gets its file's.
function number(db) {
  const one = (q) => db.prepare(q).get(), a = one('select count(*) n, max(row) m from part_of'), b = one('select count(*) n, max(id) m from parts_docsize');
  if (a.n === b.n && a.m === b.m && !one('select 1 from files where num is null limit 1')) return;
  all(db, () => db.exec(`update files set num = ${NUM} where num is null;
    delete from part_of where row not in (select id from parts_docsize) or num not in (select num from files);
    insert into part_of (row, num) select p.rowid, coalesce((select f.num from files f where f.rel = p.rel), 0) from parts p where p.rowid not in (select row from part_of);`));
}

// Numbers that are no file's (any more), but for those being written now.
const loose = (db, busy) => db.prepare('select distinct num from part_of where num not in (select num from files)').all().map((r) => r.num).filter((n) => !busy.has(n));
// Up to n parts of a number gone; false once there were no more.
function drop(db, num, n) {
  const rows = db.prepare('select row from part_of where num = ? limit ?').all(num, n);
  if (rows.length) all(db, () => { for (const { row } of rows) { db.prepare('delete from parts where rowid = ?').run(row); db.prepare('delete from part_of where row = ?').run(row); } });
  return rows.length === n;
}

module.exports = { connect, open, all, loose, drop, newNum, IN, within };
