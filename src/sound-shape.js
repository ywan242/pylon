'use strict';
// A sound as the conversation shows it: how long it is and its shape (BARS loudness values, 0 to 1), worked out
// once per file with macOS's own afconvert (on a server: sound-linux.js); and a small copy of it for a phone.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const PLACE = require('./maker-place');

const BARS = 60, RATE = 8000, BIG = 200 * 1024 * 1024;
const SMALL = /\.(mp3|m4a|aac)$/i; // small already: a phone gets these as they are
const LINUX = process.platform === 'linux' ? require('./sound-linux') : null;
const convert = (args, fd) => new Promise((ok, no) => { const bad = () => no(new Error('It can’t be read as a sound.')); spawn('/usr/bin/afconvert', args, { timeout: 30000, stdio: ['ignore', 'ignore', 'ignore', fd] }).on('error', bad).on('close', (code) => (code === 0 ? ok() : bad())); });
const wave = (f, to) => (LINUX ? PLACE.lent(f, (file) => LINUX.wave(file, to, RATE)) : PLACE.opened(f, (file, dir, fd) => convert(['-f', 'WAVE', '-d', `LEI16@${RATE}`, '-c', '1', file, to], fd)));
const m4a = (f, to) => (LINUX ? PLACE.lent(f, (file) => LINUX.m4a(file, to, 128000)) : aac(f, to, ['-b', '128000']).catch(() => aac(f, to, [])));
const aac = (f, to, more) => PLACE.opened(f, (file, dir, fd) => convert(['-f', 'm4af', '-d', 'aac', ...more, file, to], fd));
// A .wav of 16-bit samples as it is, where nothing is there to convert it.
function asIs(b) {
  const at = b.length > 44 && b.toString('latin1', 0, 4) === 'RIFF' ? b.indexOf('fmt ', 12, 'latin1') : -1;
  if (at < 0 || at > 1000 || b.readUInt16LE(at + 8) !== 1 || b.readUInt16LE(at + 22) !== 16) throw new Error('It can’t be read as a sound.');
  const d = samples(b), a = b.readUInt32LE(at + 16);
  return d && d.length > 1 && a ? { seconds: Math.round(d.length / a * 100) / 100, bars: barsOf(d) } : nothing();
}

// A folder for what's made on the way, gone after.
async function aside(fn) {
  const dir = PLACE.folder('pylon-sound-');
  try { return await fn(path.join(dir, crypto.randomBytes(6).toString('hex'))); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// Where the samples are in a WAV file: past whatever else it says about itself.
function samples(b) {
  if (b.length < 12 || b.toString('latin1', 0, 4) !== 'RIFF') return null;
  for (let i = 12; i + 8 <= b.length;) {
    const n = b.readUInt32LE(i + 4);
    if (b.toString('latin1', i, i + 4) === 'data') return b.subarray(i + 8, Math.min(b.length, i + 8 + n));
    i += 8 + n + (n % 2);
  }
  return null;
}
function barsOf(d) {
  const n = Math.floor(d.length / 2), out = [];
  for (let k = 0; k < BARS; k++) {
    const from = Math.floor(n * k / BARS), to = Math.max(from + 1, Math.floor(n * (k + 1) / BARS));
    let sum = 0;
    for (let i = from; i < to && i < n; i++) { const v = d.readInt16LE(i * 2) / 32768; sum += v * v; }
    out.push(Math.sqrt(sum / (to - from)));
  }
  // Against its own loudest part: a quiet sound has a shape too. Silence stays flat.
  const top = Math.max(...out);
  return out.map((v) => (top < 0.0005 ? 0 : Math.round(v / top * 100) / 100));
}
// → { seconds, bars }; one that can't be read: { seconds: 0, bars: [] } (it may still play).
const seen = new Map();
const nothing = () => ({ seconds: 0, bars: [] });
function shapeOf(file, key) {
  const st = fs.statSync(file), k = key || `${file}|${st.size}|${st.mtimeMs}`;
  if (seen.has(k)) return seen.get(k);
  const p = st.size > BIG || !st.size ? Promise.resolve(nothing()) : aside(async (to) => {
    try { await wave(file, to); } catch (e) { if (e.missing) return asIs(await fs.promises.readFile(file)); throw e; }
    const d = samples(await fs.promises.readFile(to));
    return d && d.length > 1 ? { seconds: Math.round(d.length / 2 / RATE * 100) / 100, bars: barsOf(d) } : nothing();
  }).catch(nothing);
  seen.set(k, p);
  if (seen.size > 300) seen.delete(seen.keys().next().value);
  return p;
}
// The same sound in few bytes. One this Mac can't convert goes as it is.
async function small(file) {
  const as = { data: null, type: { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav' }[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream' };
  if (!SMALL.test(file)) {
    try { return await aside(async (to) => { await m4a(file, to); return { data: await fs.promises.readFile(to), type: 'audio/mp4' }; }); } catch (e) { /* as it is */ }
  }
  as.data = await fs.promises.readFile(file);
  return as;
}
module.exports = { shapeOf, small, BARS };
