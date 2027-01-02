'use strict';
// What's in a file of Files, as text in parts, and what is never read as it may hold a key. Used by Files (files.js) and
// by the thread that reads for it (files-reader.js): nothing here needs Pylon.
const fs = require('fs');
const path = require('path');

const PLAIN = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'yaml', 'yml', 'xml', 'html', 'htm', 'ini', 'toml', 'py', 'js', 'ts', 'sh', 'sql', 'tex', 'srt', 'vtt', 'eml']);
const SHEETS = new Set(['xlsx', 'xlsm', 'xls', 'ods', 'numbers']);
// Pictures: the agent looks at them (and at scanned PDF pages) and writes down what they show.
const IMAGES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'tif', 'tiff', 'bmp', 'avif']);
const TEXTUTIL = new Set(['doc', 'rtf', 'rtfd', 'odt', 'webarchive', 'wordml']);
const CHUNK = 1800; // characters in one part of the index
const MAX_TEXT = 3e6; // characters of one file worth indexing
const extOf = (name) => path.extname(name).slice(1).toLowerCase();
function chunks(text, label) {
  const out = [];
  text = String(text || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  for (let i = 0, n = 1; i < text.length && i < MAX_TEXT; n++) {
    let end = Math.min(text.length, i + CHUNK);
    if (end < text.length) { const br = text.lastIndexOf('\n', end); if (br > i + CHUNK / 2) end = br; }
    out.push({ loc: `${label} ${n}`, text: text.slice(i, end).trim() });
    i = end;
  }
  if (out.length === 1) out[0].loc = '';
  return out;
}
// Text as it was saved: UTF-8, or UTF-16 (what Windows' Notepad and Excel can write), from its first bytes.
function readText(abs, max) {
  const fd = fs.openSync(abs, 'r');
  let b;
  try { b = Buffer.alloc(Math.min(fs.fstatSync(fd).size, max)); b = b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)); } finally { fs.closeSync(fd); }
  const as = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(as).decode(b);
}
// What may hold a key or a password: kept and sorted by its name, never read, searched or shown to an
// agent. By its name, then by what's in it.
const SECRET_NAME = /^\.?env(\..*)?$|\.env$|^id_(rsa|dsa|ecdsa|ed25519)(?!.*\.pub$)|\.(pem|key|p12|pfx|ppk|kdbx?|jks|keystore|p8|asc|gpg|ovpn|agilekeychain|1pux|keychain(-db)?)$|^\.?(credentials?|secrets?|netrc|npmrc|pypirc|pgpass|htpasswd|git-credentials)(\.[a-z]+)?$|access_?keys?( \(\d+\))?\.csv$|^rootkey.*\.csv$/i;
const SECRET_TEXT = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----|PuTTY-User-Key-File|\bsecret access key\s*(?:[,|\t]|$)|\baws_secret_access_key\s*[=:]|\b(?:sk-(?:ant|proj)-|sk_live_|rk_live_|ghp_|github_pat_|glpat-|xox[abp]-|AIza)[\w-]{16,}/im;
// Types with no text to read here.
const NO_TEXT = new Set(['zip', 'gz', 'tar', 'dmg', 'pkg', 'mp3', 'm4a', 'wav', 'aiff', 'flac', 'mp4', 'mov', 'm4v', 'webm', 'psd', 'ai', 'sketch', 'fig', 'numbers', 'pages', 'ttf', 'otf', 'woff', 'woff2', 'glb', 'icns', 'eps', 'epub', 'rar', '7z', 'bz2', 'xz', 'avi', 'mkv', 'ogg', 'indd', 'xd', 'blend', 'stl', 'obj', 'fbx', 'usdz', 'ico', 'key']);
const KEPT_UNREAD = 'Not read: it may hold a key or a password';
const MAX_BOOK = 80e6; // bytes of one spreadsheet, Word file or slides opened whole to read it
// A folder the Mac shows as one file (an app, an older Pages document): its insides are never taken apart.
const PACKAGE = /\.(app|bundle|framework|photoslibrary|aplibrary|musiclibrary|tvlibrary|imovielibrary|fcpbundle|band|logicx|garageband|rtfd|pages|key|numbers|graffle|sketch|xcodeproj|xcworkspace|playground|workflow|sparsebundle|plugin|prefpane|kext|appex|download|scriv|bear|epub|ooutline|vbox|vmwarevm|pvm|utm)$/i;
// Read by another program, or by an agent who looks: what Pylon itself has to do.
const needsPylon = (ext) => IMAGES.has(ext) || ext === 'pdf' || TEXTUTIL.has(ext);
// Every other file's text, in parts: slides by slide, a spreadsheet by sheet, else in parts.
async function textOf(abs) {
  const ext = extOf(abs);
  try {
    const size = fs.statSync(abs).size;
    if (!size || ext === 'pages' || (size > MAX_BOOK && (ext === 'docx' || ext === 'pptx' || SHEETS.has(ext)))) return [];
    if (ext === 'docx') {
      const mammoth = require('mammoth');
      const r = await mammoth.extractRawText({ path: abs });
      return chunks(r.value, 'part');
    }
    if (ext === 'pptx') {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(fs.readFileSync(abs));
      const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10));
      const out = [];
      for (const n of names) {
        const xml = await zip.files[n].async('string');
        const text = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
        if (text.trim()) out.push({ loc: `slide ${n.replace(/\D/g, '')}`, text: text.trim() });
      }
      return out;
    }
    if (SHEETS.has(ext) || ext === 'csv' || ext === 'tsv') {
      if (ext === 'numbers') return [];
      const XLSX = require('xlsx');
      if (!SHEETS.has(ext) && size > MAX_TEXT) return chunks(readText(abs, MAX_TEXT), 'part'); // a very long list: its start, as text
      const book = XLSX.read(fs.readFileSync(abs), { type: 'buffer', dense: true });
      const out = [];
      for (const name of book.SheetNames) {
        const csv = XLSX.utils.sheet_to_csv(book.Sheets[name], { blankrows: false });
        for (const c of chunks(csv, 'part')) out.push({ loc: `${book.SheetNames.length > 1 || ext !== 'csv' ? `sheet ${name}` : ''}${c.loc ? (book.SheetNames.length > 1 || ext !== 'csv' ? ', ' : '') + c.loc : ''}`, text: c.text });
      }
      return out;
    }
    if (PLAIN.has(ext)) {
      let text = readText(abs, MAX_TEXT);
      if (ext === 'html' || ext === 'htm') text = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
      return chunks(text, 'part');
    }
    // Another type, or none (README, code): read when it is text after all.
    if (size < 1e6) { const text = readText(abs, size); if (!/[\u0000\ufffd]/.test(text.slice(0, 8192))) return chunks(text, 'part'); }
  } catch (e) { return []; }
  return [];
}

module.exports = { PACKAGE, PLAIN, SHEETS, IMAGES, TEXTUTIL, NO_TEXT, SECRET_NAME, SECRET_TEXT, KEPT_UNREAD, extOf, chunks, needsPylon, textOf };
