'use strict';
// How much memory reading a file of Files may take. The thread that reads (files-reader.js) has a limit, but it counts only
// what its own code makes: the file itself and what it unpacks to come on top. So both are weighed before it's opened, by what
// there is in this machine: a small server leaves out what a Mac reads. One left out is still found by its name.
const fs = require('fs');
const os = require('os');
const { Readable } = require('stream');
const { createInflateRaw } = require('zlib');
const { MAX_TEXT } = require('./files-text');

const MB = 1 << 20;
const MAX_BOOK = 80e6; // bytes of one spreadsheet, Word file or slides, however much room there is
const MAX_LIST = 16e6; // bytes of a zip's list of parts
// → bytes. heap: the thread's own limit; file: a file and what is unpacked of it, together.
function room() {
  const held = process.constrainedMemory ? process.constrainedMemory() : 0; // (a server's Pylon may be given less than the machine has)
  const heap = Math.min(2048 * MB, Math.min(os.totalmem(), held || Infinity) / 4);
  return { heap, file: heap / 3 };
}
// Read by opening them whole.
const WHOLE = /^(xlsx|xlsm|xls|ods|docx|pptx|csv|tsv)$/;
// A Word file's pictures and films stay packed when its text is read.
const PACKED = /^(word|ppt)\/(media|embeddings|fonts)\//;

// Whether there's room for it. What a zip says of its own size can be untrue: each part is unpacked once, a little at a time
// and kept nowhere, until it's too much. The parts are looked for just as what reads them does: JSZip for Word files and
// slides, SheetJS for the rest.
async function fits(abs, ext, R) {
  const f = await fs.promises.open(abs, 'r');
  try {
    const { size } = await f.stat(), list = /^[ct]sv$/.test(ext), slides = /^(docx|pptx)$/.test(ext);
    const at = async (from, n) => { const b = Buffer.alloc(Math.max(0, Math.min(n, size - from))); return b.subarray(0, (await f.read(b, 0, b.length, from)).bytesRead); };
    if (list && size > MAX_TEXT) return true; // (only its start is read)
    if (size > Math.min(MAX_BOOK, R.file)) return false;
    if (size * 1033 <= R.file) return true; // (nothing packed this way grows more than that)
    const head = await at(0, 4);
    if (!slides && !(head.toString('latin1', 0, 2) === 'PK' && head[2] < 9 && head[3] < 9)) return true; // (a list may begin with a column PK)
    const dir = await directory(at, size, slides);
    if (!dir) return false;
    const { b, shift, count } = dir;
    let left = R.file - size;
    for (let i = 0, k = 0; i + 46 <= b.length && (slides ? b.readUInt32LE(i) === 0x02014b50 : k < count); k++) {
      const said = b.readUInt16LE(i + 10), n = b.readUInt16LE(i + 28), more = b.readUInt16LE(i + 30), name = b.toString('utf8', i + 46, i + 46 + n);
      const [, packed, from] = wide(b.subarray(i + 46 + n, i + 46 + n + more), [24, 20, 42].map((x) => b.readUInt32LE(i + x)));
      i += 46 + n + more + b.readUInt16LE(i + 32);
      if (slides && PACKED.test(name)) continue;
      const own = await at(shift + from, 30);
      if (own.length < 30) return false;
      if (!(slides ? said : own.readUInt16LE(8))) left -= Math.min(packed, size); // (whether it's packed: JSZip goes by the list, SheetJS by the part itself)
      else left = await unpack(at, shift + from + 30 + own.readUInt16LE(26) + own.readUInt16LE(28), size, left); // (to its own end: the length it says isn't always looked at)
      if (left < 0) return false;
    }
    return true;
  } finally { await f.close(); }
}
// A zip's list of parts: { b: the list, shift: how far all of it is from where it says, count }. null: none.
async function directory(at, size, slides) {
  const last = async (sig) => { for (let to = size; to > 0; to -= 1 << 20) { const from = Math.max(0, to - (1 << 20)), k = (await at(from, to - from + 3)).lastIndexOf(sig, undefined, 'latin1'); if (k >= 0) return from + k; } return -1; };
  const e = await last('PK\x05\x06'), end = e < 0 ? '' : await at(e, 22);
  if (end.length < 22) return null;
  let count = end.readUInt16LE(8), long = end.readUInt32LE(12), from = end.readUInt32LE(16), after = 0;
  // The newer kind, for big ones: its own record, a little before.
  if (slides && (end.readUInt16LE(10) === 0xffff || count === 0xffff || long === 0xffffffff || from === 0xffffffff)) {
    const l = await last('PK\x06\x07'), loc = l < 0 ? '' : await at(l, 20);
    if (loc.length < 20) return null;
    let r = Number(loc.readBigUInt64LE(8));
    if (r > size || (await at(r, 4)).toString('latin1') !== 'PK\x06\x06') r = await last('PK\x06\x06');
    const rec = r < 0 ? '' : await at(r, 56);
    if (rec.length < 56) return null;
    long = Number(rec.readBigUInt64LE(40)); from = Number(rec.readBigUInt64LE(48)); after = Number(rec.readBigUInt64LE(4)) + 32;
  }
  const shift = slides ? e - from - long - after : 0, start = from + shift;
  if (shift < 0 || start > e || e - start > MAX_LIST) return null;
  return { b: await at(start, e - start), shift, count };
}
// A part's sizes and place where they don't fit in 32 bits: among what's added after its name.
function wide(more, l) {
  for (let i = 0; i + 4 <= more.length; i += 4 + more.readUInt16LE(i + 2)) {
    if (more.readUInt16LE(i) !== 1) continue;
    let k = i + 4;
    return l.map((x) => { if (x !== 0xffffffff || k + 8 > more.length) return x; k += 8; return Number(more.readBigUInt64LE(k - 8)); });
  }
  return l;
}
// → what's left of the room after a part. (One that's broken counts as far as it goes: nobody gets more out of it.)
function unpack(at, start, size, left) {
  const read = async function* () { for (let i = start; i < size; i += 1 << 16) yield await at(i, 1 << 16); };
  return new Promise((ok) => {
    const from = Readable.from(read()), z = createInflateRaw();
    const done = () => { from.destroy(); z.destroy(); ok(left); };
    from.on('error', done);
    z.on('error', done).on('end', done).on('data', (b) => { left -= b.length; if (left < 0) done(); });
    from.pipe(z);
  });
}
module.exports = { room, fits, WHOLE };
