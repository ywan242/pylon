'use strict';
// One kind of file made into another, by the system's own programs: a picture's size and kind (sips), the words of a PDF
// (PDFKit) and of an older Word file (textutil), a note as a Word file. On Linux by others: convert-linux.js.
const { execFile } = require('child_process');

const SIPS = '/usr/bin/sips', TEXTUTIL = '/usr/bin/textutil';
const run = (cmd, args, opts) => new Promise((resolve) => execFile(cmd, args, Object.assign({ maxBuffer: 64e6, timeout: 120000 }, opts || {}), (err, out) => resolve(err ? null : out)));

/* ---------- Pictures: each gives [program, arguments], for the caller to run ---------- */
const info = (file) => [SIPS, ['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', file]];
// What info's program printed → { w, h, alpha }; w 0: not a picture.
function readInfo(out) {
  const num = (k) => Number((new RegExp(k + ':\\s*(\\d+)').exec(out || '') || [])[1]) || 0;
  return { w: num('pixelWidth'), h: num('pixelHeight'), alpha: /hasAlpha:\s*yes/i.test(out || '') };
}
// kind: png | jpeg | webp | heic | tiff | pdf; quality: a JPEG's; side: at most so many px on its long side.
const picture = (from, to, { kind, quality, side }) => [SIPS, ['-s', 'format', kind, ...(quality ? ['-s', 'formatOptions', String(quality)] : []), ...(side ? ['-Z', String(side)] : []), from, '--out', to]];

/* ---------- Words ---------- */
// A PDF's text, page by page → [text]; null when it can't be read.
const pdfText = async (file) => { const out = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDF_JXA, file]); return out ? JSON.parse(out) : null; };
// Pages of a PDF as PNG pictures (about 1600 px on the long side) in dir, page-<n>.png → their paths.
const pdfPages = async (file, dir, pages) => JSON.parse(await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PAGES_JXA, file, dir, JSON.stringify(pages)]) || '[]');
// The text of an older Word file, RTF, OpenDocument or a web archive; null when it can't be read.
const wordText = (file) => run(TEXTUTIL, ['-convert', 'txt', '-stdout', file]);
// A web page (a file) as a Word file.
const toWord = (html, out) => new Promise((res, rej) => execFile(TEXTUTIL, ['-convert', 'docx', '-output', out, html], (e) => (e ? rej(e) : res())));

const PDF_JXA = `ObjC.import('PDFKit');
function run(argv) {
  const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!d || d.isNil()) return '[]';
  const out = [];
  for (let i = 0; i < d.pageCount; i++) { const s = d.pageAtIndex(i).string; out.push(s && !s.isNil() ? ObjC.unwrap(s) : ''); }
  return JSON.stringify(out);
}`;
const PAGES_JXA = `ObjC.import('PDFKit'); ObjC.import('AppKit');
function run(argv) {
  const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!d || d.isNil()) return '[]';
  const out = [];
  for (const n of JSON.parse(argv[2])) {
    const pg = d.pageAtIndex(n - 1);
    if (!pg || pg.isNil()) continue;
    const b = pg.boundsForBox(0);
    const sc = 1600 / Math.max(b.size.width, b.size.height, 1);
    const img = pg.thumbnailOfSizeForBox($.NSMakeSize(b.size.width * sc, b.size.height * sc), 0);
    const rep = $.NSBitmapImageRep.imageRepWithData(img.TIFFRepresentation);
    const png = rep.representationUsingTypeProperties(4, $({}));
    const f = argv[1] + '/page-' + n + '.png';
    if (png.writeToFileAtomically(f, true)) out.push(f);
  }
  return JSON.stringify(out);
}`;

module.exports = process.platform === 'linux' ? require('./convert-linux') : { info, readInfo, picture, pdfText, pdfPages, wordText, toWord };
