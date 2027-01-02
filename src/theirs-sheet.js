'use strict';
// Someone else's sheet, read in a process of its own (src/theirs.js, sheet): a small file can unpack to more than this Mac
// holds, or have cells and formulas without end. It gets what's asked, says one answer and ends; one that takes too much is
// ended, and only that sheet doesn't open.
const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');
const ORDER = require('./memory-order');

const MEMORY = 2048, TIME = 60000, UNPACKED = 400 * 1024 * 1024;
const NOT = 'That sheet can’t be shown here.';

// a: { file, op: 'table' (tab, want: as src/phone-view.js shows one) or how it goes out: 'xlsx', 'csv', 'tsv', 'pdf' (sheet: its
// name, title: the file's) }. → the table, or { sheet, many, data } with the file's contents, for a PDF the page it's printed from
function read(a) {
  return new Promise((ok, no) => {
    const [execPath, execArgv] = ORDER.command([process.execPath, [`--max-old-space-size=${MEMORY}`]]);
    const kid = fork(__filename, [], { execPath, execArgv, env: { ELECTRON_RUN_AS_NODE: '1', TZ: process.env.TZ || '', LANG: process.env.LANG || '' }, serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const done = (fn, x) => { clearTimeout(timer); kid.kill('SIGKILL'); fn(x); };
    const timer = setTimeout(() => done(no, new Error(NOT)), TIME);
    kid.once('message', (r) => (r.error ? done(no, new Error(NOT)) : done(ok, r.is)));
    kid.once('error', () => done(no, new Error(NOT)));
    kid.once('exit', () => done(no, new Error(NOT)));
    kid.send(a, (e) => { if (e) done(no, new Error(NOT)); });
  });
}

// What a zip says of its own size can be untrue: each part is unpacked once, up to what there's room for.
async function weigh(file) {
  const zip = await require('jszip').loadAsync(fs.readFileSync(file)), { inflateRawSync } = require('zlib');
  let left = UNPACKED;
  for (const f of Object.values(zip.files)) {
    const d = f._data;
    if (!d || !d.compressedContent) continue;
    left -= d.compression && d.compression.magic === '\x00\x00' ? d.compressedContent.length : inflateRawSync(d.compressedContent, { maxOutputLength: Math.max(1, left) }).length;
    if (left <= 0) throw new Error('too large');
  }
}
async function answer(a) {
  const SH = require('./sheets'), b = new SH.Book(a.file);
  if (b.ext === 'xlsx') await weigh(a.file);
  await SH.load(b); b.recalc();
  if (a.op === 'table') return require('./phone-view').table(b, a.tab, a.want);
  const sh = b.sheets.find((x) => x.name === a.sheet) || b.sheets[0], many = b.sheets.length > 1;
  if (a.op === 'pdf') return { sheet: sh.name, many, wide: b.extent(sh).c2 > 6, data: SH.toHtml(b, sh, many ? `${a.title} · ${sh.name}` : a.title) };
  const out = path.join(path.dirname(a.file), 'out');
  await SH.exportBook(b, out, a.op, sh.name);
  return { sheet: sh.name, many, data: fs.readFileSync(out) };
}
if (require.main === module) process.once('message', (a) => answer(a).then((is) => ({ is }), (e) => ({ error: e.message })).then((r) => process.send(r)));
module.exports = { read };
