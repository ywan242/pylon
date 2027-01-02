'use strict';
// What afconvert does on a Mac (sounds.js, sound-shape.js), on Linux: ffmpeg, which is fetched when it's first needed
// (pyl tools install ffmpeg, setup-linux.js). Shut in as convert-linux.js' programs are: no network, nothing of the user's to read or write; the sound is its
// input and its output. Without ffmpeg a plain .wav still has its shape.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const BELT = require('./bubble');

const ffmpeg = () => [path.join(os.homedir(), '.local/bin/ffmpeg'), '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].map((p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.realpathSync(p); } catch (e) { return ''; } }).find(Boolean) || '';
const NONE = 'Saving it as .m4a needs ffmpeg: pyl tools install ffmpeg, then again. Or save it as .wav.';
// Both are opened anew by their number, as .m4a is written and read back and forth; the name isn't there in the sandbox.
const PIPE = 'from=$1 to=$2; shift 2; "$@" < "$from" > "$to" && [ -s "$to" ] || { rm -f -- "$to"; exit 1; }';
function make(from, to, as) {
  return new Promise((ok, no) => {
    const f = ffmpeg();
    if (!f) { no(Object.assign(new Error(NONE), { missing: true })); return; }
    const [c, a] = BELT.wrapHelper(f, ['-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file', '-i', '/proc/self/fd/0', '-map', '0:a:0', '-map_metadata', '-1', ...as, '/proc/self/fd/1'], { closed: [os.homedir(), os.tmpdir(), ...require('./maker-place').closed()], open: [f], writes: [] });
    execFile('/bin/sh', ['-c', PIPE, 'sound', from, to, c, ...a], { timeout: 60000 }, (e) => (e ? no(new Error('It can’t be read as a sound.')) : ok()));
  });
}
const m4a = (from, to, bits) => make(from, to, ['-c:a', 'aac', '-b:a', String(bits), '-movflags', '+faststart', '-f', 'ipod']);
const wave = (from, to, rate) => make(from, to, ['-ac', '1', '-ar', String(rate), '-c:a', 'pcm_s16le', '-f', 'wav']);

module.exports = { m4a, wave, ready: () => !!ffmpeg(), NONE };
