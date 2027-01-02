'use strict';
// What convert.js does on a Mac, on Linux: ImageMagick (with libheif's plugin for an iPhone's HEIC), poppler, catdoc and
// pandoc (server/packages). A file can come from anyone, and these programs do much more than is asked of them, so each
// runs shut in: no network, nothing of the user's to read, nothing to write. It gets the file as its input and gives the
// other as its output, so a file's name never reaches it (ImageMagick reads commands in names), and it's told
// what kind the file is, by its first bytes: one that says .png and is something else isn't handed to another reader.
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const BELT = require('./bubble');

const MAX = 64e6, WAIT = 120000;
// $1: the file read; $2: the one made ('': printed). A file that wasn't made whole isn't left.
const PIPE = 'from=$1 to=$2; shift 2; [ -n "$to" ] || exec "$@" < "$from"; "$@" < "$from" > "$to" && [ -s "$to" ] || { rm -f -- "$to"; exit 1; }';
const pipe = (from, to, cmd, args) => ['/bin/sh', ['-c', PIPE, 'pipe', from, to, ...shut(cmd, args)]];
// (ImageMagick keeps its input in a file while it works: in the sandbox's own /dev/shm, gone with it.)
const shut = (cmd, args) => { const [c, a] = BELT.wrapHelper('/usr/bin/env', ['TMPDIR=/dev/shm', 'MAGICK_TMPDIR=/dev/shm', cmd, ...args], { closed: [os.homedir(), os.tmpdir(), ...require('./maker-place').closed()], open: [], writes: [] }); return [c, ...a]; };
const run = (argv, opts) => new Promise((resolve) => execFile(...argv, Object.assign({ maxBuffer: MAX, timeout: WAIT }, opts || {}), (err, out) => resolve(err ? null : out)));

/* ---------- Pictures ---------- */
function kindOf(file) {
  const b = Buffer.alloc(16);
  try { const fd = fs.openSync(file, 'r'); try { fs.readSync(fd, b, 0, 16, 0); } finally { fs.closeSync(fd); } } catch (e) { return ''; }
  const s = b.toString('latin1');
  if (s.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (s.startsWith('\x89PNG')) return 'png';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp';
  if (s.startsWith('II*\0') || s.startsWith('MM\0*')) return 'tiff';
  if (s.startsWith('BM')) return 'bmp';
  if (s.slice(4, 8) === 'ftyp') return /^avi[fs]/.test(s.slice(8, 12)) ? 'avif' : 'heic';
  return '';
}
const none = (words) => ['/bin/sh', ['-c', 'printf "%s\\n" "$1" >&2; exit 1', 'picture', words]];
// The first picture in it, as it stands when looked at (a phone writes "turn me" beside it).
const input = (kind) => `${kind}:-[0]`;
const info = (file) => { const k = kindOf(file); return k ? pipe(file, '', '/usr/bin/identify', ['-ping', '-format', '%w %h %A %[orientation]\n', input(k)]) : none('That isn’t a picture that can be read here.'); };
function readInfo(out) {
  const m = /^(\d+) (\d+) (\w+) ?(\w*)/.exec(out || '');
  if (!m) return { w: 0, h: 0, alpha: false };
  const lies = /^(LeftTop|RightTop|RightBottom|LeftBottom)$/.test(m[4]);
  return { w: Number(m[lies ? 2 : 1]), h: Number(m[lies ? 1 : 2]), alpha: !/^(False|Undefined)$/.test(m[3]) };
}
function picture(from, to, { kind, quality, side }) {
  const k = kindOf(from);
  if (!k) return none('That isn’t a picture that can be read here.');
  if (kind === 'heic') return none('A server can’t make a HEIC picture. Choose PNG or JPEG.');
  return pipe(from, to, '/usr/bin/convert', [
    ...(k === 'jpeg' && side ? ['-define', `jpeg:size=${side * 2}x${side * 2}`] : []), // (read no larger than needed: much quicker)
    input(k), '-auto-orient',
    ...(kind === 'jpeg' || kind === 'pdf' ? ['-background', 'white', '-alpha', 'remove'] : []),
    ...(side ? ['-thumbnail', `${side}x${side}>`] : []), ...(quality ? ['-quality', String(quality)] : []), `${kind}:-`]);
}

/* ---------- Words ---------- */
async function pdfText(file) {
  const out = await run(pipe(file, '', '/usr/bin/pdftotext', ['-enc', 'UTF-8', '-', '-']));
  return out === null ? null : out.replace(/\f$/, '').split('\f');
}
async function pdfPages(file, dir, pages) {
  const made = [];
  for (const n of pages) {
    const to = `${dir}/page-${n}.png`;
    if (await run(pipe(file, to, '/usr/bin/pdftoppm', ['-png', '-singlefile', '-f', String(n), '-l', String(n), '-scale-to', '1600', '-'])) !== null) made.push(to);
  }
  return made;
}
const pandoc = (from) => ['/usr/bin/pandoc', ['--sandbox', '-f', from, '-t', 'plain', '--wrap=none']];
// (.rtfd is a folder with the text in TXT.rtf. A web archive is a Mac's own: nothing here reads one.)
async function wordText(file) {
  let f = file;
  try { if (fs.statSync(f).isDirectory()) f += '/TXT.rtf'; } catch (e) { return null; }
  const b = Buffer.alloc(8);
  try { const fd = fs.openSync(f, 'r'); try { fs.readSync(fd, b, 0, 8, 0); } finally { fs.closeSync(fd); } } catch (e) { return null; }
  const s = b.toString('latin1');
  // By what it is, not by its name: many a .doc is RTF, or a newer Word file.
  const how = s.startsWith('{\\rtf') ? pandoc('rtf') : s.startsWith('\xd0\xcf\x11\xe0') ? ['/usr/bin/catdoc', ['-w', '-d', 'utf-8']] : s.startsWith('PK') ? pandoc(/\.odt$/i.test(f) ? 'odt' : 'docx') : null;
  return how && run(pipe(f, '', ...how));
}
// Its title is the note's name, already its first line: pandoc would write it twice. A picture that isn't in the page itself
// is somewhere the sandbox closes, and pandoc makes nothing at all without it: its words stand there instead.
const forWord = (h) => h.replace(/<title>[\s\S]*?<\/title>/i, '').replace(/<\/?(?:iframe|video|audio|source|embed|object)\b[^>]*>/gi, '')
  .replace(/<img\b[^>]*>/gi, (t) => (/\ssrc\s*=\s*["']?data:/i.test(t) ? t : (/\salt="([^"]*)"/i.exec(t) || [])[1] || ''));
async function toWord(html, out) {
  const plain = html + '.plain';
  fs.writeFileSync(plain, forWord(fs.readFileSync(html, 'utf8')), { mode: 0o600 });
  try { if (await run(pipe(plain, out, '/usr/bin/pandoc', ['-f', 'html', '-t', 'docx', '-o', '-'])) === null) throw new Error('The Word file couldn’t be made. Export it as PDF instead.'); } finally { fs.rmSync(plain, { force: true }); }
}

module.exports = { kindOf, info, readInfo, picture, pdfText, pdfPages, wordText, toWord };
