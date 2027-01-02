'use strict';
// One kind of file made into another, by the system's own programs: a picture's size and kind (sips), the words of a PDF
// (PDFKit) and of an older Word file (textutil), a note as a Word file. On Linux by others: convert-linux.js.
const fs = require('fs');
const path = require('path');
const { execFile, spawnSync } = require('child_process');
const PLACE = require('./maker-place');

const SIPS = '/usr/bin/sips', TEXTUTIL = '/usr/bin/textutil';
const run = (cmd, args, opts) => new Promise((resolve) => execFile(cmd, args, Object.assign({ maxBuffer: 64e6, timeout: 120000 }, opts || {}), (err, out) => resolve(err ? null : out)));

/* ---------- Pictures: each gives [program, arguments] ---------- */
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

const AS = process.platform === 'linux' ? require('./convert-linux') : { info, readInfo, picture, pdfText, pdfPages, wordText, toWord };

/* ---------- For the rest of Pylon: the program never gets the file by its own path, nor writes where it's wanted (maker-place.js, lent) ---------- */
// A program's own line has a path of ours in it: it goes in the log (raw), the person gets plain words, or those convert-linux.js chose (said).
const LONG = 60000, why = (e, err, said) => Object.assign(new Error(said || 'This picture can’t be converted. The file may be damaged.'), { raw: said ? '' : String(err || (e && e.message) || 'nothing was made').trim() });
const told = (e) => { if (e.raw) console.error('Converting a picture:', e.raw); throw e; };
const now = ([cmd, args, said]) => { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: LONG }); if (r.error || r.status) throw why(r.error, r.stderr, said); return r.stdout; };
const later = ([cmd, args, said]) => new Promise((res, rej) => execFile(cmd, args, { timeout: LONG }, (e, out, err) => (e ? rej(why(e, err, said)) : res(String(out)))));
const made = (f) => { if (!fs.existsSync(f)) throw why(); return f; }; // (sips can fail and say nothing)
// How big a picture is: { w, h, alpha }; w 0: not one.
const look = (file) => PLACE.lent(file, async (f) => AS.readInfo(await later(AS.info(f)))).catch(() => AS.readInfo(''));
const lookNow = (file) => { try { return PLACE.lentNow(file, (f) => AS.readInfo(now(AS.info(f)))); } catch (e) { return AS.readInfo(''); } };
// A picture made into another, at to. o: picture's. An error when it can't be.
const make = (file, to, o) => PLACE.lent(file, async (f, dir) => { const out = path.join(dir, 'out.' + o.kind); await later(AS.picture(f, out, o)); await fs.promises.copyFile(made(out), to); }).catch(told);
const makeNow = (file, to, o) => { try { PLACE.lentNow(file, (f, dir) => { const out = path.join(dir, 'out.' + o.kind); now(AS.picture(f, out, o)); fs.copyFileSync(made(out), to); }); } catch (e) { told(e); } };
// (.rtfd is a folder with the text in TXT.rtf.)
const wordsIn = (file) => (fs.statSync(file).isDirectory() ? path.join(file, 'TXT.rtf') : file);

module.exports = { look, lookNow, make, makeNow, toWord: AS.toWord,
  pdfText: (file) => PLACE.lent(file, AS.pdfText), pdfPages: (file, dir, pages) => PLACE.lent(file, (f) => AS.pdfPages(f, dir, pages)), wordText: async (file) => PLACE.lent(wordsIn(file), (f) => AS.wordText(f)) };
