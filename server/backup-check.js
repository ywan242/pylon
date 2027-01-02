'use strict';
// Is anything missing in a backup? (docs/SERVER-BACKUP.md) Whatever the reason: what was left out for its name, by a
// mistake in the lists, or by restic. It compares lists only, and opens nothing in the home folder.
//   restic ls --json <id> | node backup-check.js <before> <after> <left> <made.json> <home>
// before, after: what was there just before and after it was made, each "<which file it is> <path>" and a zero. left: what's
// left out on purpose, by its name. made.json: of which databases there's a copy, which must all be in it. Outside Pylon's own
// data only those may be left out, and what SQLite keeps beside them, so that list alone can't hide anyone's work.
// Says what's missing, a few by name; nothing when all is there.
const fs = require('fs');
const [before, after, left, made, home] = process.argv.slice(2);
const DATA = `${home}/.config/Pylon`;

// restic says each byte that isn't part of a letter as U+FFFD, Node sometimes several as one: so one for all in a row.
const words = (b) => b.toString('utf8').replace(/\ufffd+/g, '\ufffd');
function* parts(file) {
  const b = fs.readFileSync(file);
  for (let i = 0, j; (j = b.indexOf(0, i)) >= 0; i = j + 1) yield words(b.subarray(i, j));
}

(async () => {
  const copied = JSON.parse(fs.readFileSync(made, 'utf8')).map((n) => (Array.isArray(n) ? '' : `${home}/${n}`)), known = new Set(copied);
  const may = (p) => p.startsWith(DATA + '/') || known.has(p) || known.has(p.replace(/-(journal|wal|shm)$/, ''));
  const meant = new Set([...parts(left)].filter(may)), had = new Set(parts(before)), want = new Set();
  const onPurpose = (p) => { for (let i = p.length; i > 0; i = p.lastIndexOf('/', i - 1)) if (meant.has(p.slice(0, i))) return true; return false; };
  // Gone, made or replaced meanwhile is no fault: only what was there all the time has to be in it.
  for (const e of parts(after)) if (had.has(e)) { const p = e.slice(e.indexOf(' ') + 1); if (!onPurpose(p)) want.add(p); }
  had.clear();
  if (!want.size) throw new Error('There’s nothing to compare it with.');
  copied.forEach((n, i) => want.add(`${DATA}/backup-copies/${i}`));
  for await (const line of require('readline').createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const { path } = JSON.parse(line);
    if (path) want.delete(path.replace(/\ufffd+/g, '\ufffd'));
  }
  if (!want.size) return;
  const some = [...want].filter((p) => !want.has(p.slice(0, p.lastIndexOf('/')))); // (a folder, not all that's in it)
  console.log(`${want.size} missing: ${some.slice(0, 5).map((p) => JSON.stringify(p)).join(', ')}${some.length > 5 ? ' …' : ''}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
