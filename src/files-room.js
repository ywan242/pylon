'use strict';
// How much memory reading a file of Files may take. The thread that reads (files-reader.js) has a limit, but it counts only
// what its own code makes: the file itself and what it unpacks to come on top. So both are weighed before it's opened, by what
// there is in this machine: a small server leaves out what a Mac reads. One left out is still found by its name.
const fs = require('fs');
const os = require('os');
const { Readable } = require('stream');
const { createInflateRaw } = require('zlib');

const MB = 1 << 20;
const MAX_BOOK = 80e6; // bytes of one spreadsheet, Word file or slides, however much room there is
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
// and kept nowhere, until it's too much.
async function fits(abs, ext, R) {
  const f = await fs.promises.open(abs, 'r');
  try {
    const { size } = await f.stat(), at = async (from, n) => { const b = Buffer.alloc(Math.max(0, Math.min(n, size - from))); return b.subarray(0, (await f.read(b, 0, b.length, from)).bytesRead); };
    if (size > Math.min(MAX_BOOK, R.file) && !/^[ct]sv$/.test(ext)) return false; // (of a long list only the start is read)
    if (size * 1033 <= R.file || (await at(0, 2)).toString('latin1') !== 'PK') return true; // (nothing packed this way grows more than that)
    const end = await at(Math.max(0, size - 65557), 65557), e = end.lastIndexOf('PK\x05\x06', undefined, 'latin1');
    if (e < 0 || e + 22 > end.length) return false;
    const list = await at(end.readUInt32LE(e + 16), end.readUInt32LE(e + 12));
    let left = R.file - size;
    for (let i = 0; i + 46 <= list.length && list.readUInt32LE(i) === 0x02014b50;) {
      const how = list.readUInt16LE(i + 10), packed = list.readUInt32LE(i + 20), n = list.readUInt16LE(i + 28), from = list.readUInt32LE(i + 42);
      const name = list.toString('utf8', i + 46, i + 46 + n);
      i += 46 + n + list.readUInt16LE(i + 30) + list.readUInt16LE(i + 32);
      if (!packed || (/^(docx|pptx)$/.test(ext) && PACKED.test(name))) continue;
      if (!how) left -= packed;
      else {
        const head = await at(from, 30);
        if (head.length < 30) return false;
        const start = from + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
        left = await unpack(at, start, Math.min(size, start + packed), left);
      }
      if (left < 0) return false;
    }
    return true;
  } finally { await f.close(); }
}
// → what's left of the room after a part. (One that's broken counts as far as it goes: nobody gets more out of it.)
function unpack(at, start, end, left) {
  if (end <= start) return left;
  const read = async function* () { for (let i = start; i < end; i += 1 << 16) yield await at(i, Math.min(1 << 16, end - i)); };
  return new Promise((ok) => {
    const from = Readable.from(read()), z = createInflateRaw();
    const done = () => { from.destroy(); z.destroy(); ok(left); };
    from.on('error', done);
    z.on('error', done).on('end', done).on('data', (b) => { left -= b.length; if (left < 0) done(); });
    from.pipe(z);
  });
}
module.exports = { room, fits, WHOLE };
