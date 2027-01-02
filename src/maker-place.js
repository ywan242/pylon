'use strict';
// Where, on a server, a picture or a sound for an agent is made (maker-linux.js), and a file Pylon makes of another on its
// way (a note's picture made smaller, a PDF's pages to be looked at): a folder in Pylon's own data, which every agent's
// sandbox closes, and not among the temporary files, which all of them read and write. In it is a copy of the AI's sign-in,
// and what Pylon saves next: read or changed there, it would be an agent's, and a link put there would take Pylon to a file
// that's closed to who put it. Each time gets folders of its own, taken away after; what a Pylon that was cut off left goes
// when the next one starts.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { server } = require('./where');

let at = '';
function setUp(data) {
  if (!server) return;
  try {
    const d = path.join(fs.realpathSync(data), 'maker');
    gone(d);
    fs.mkdirSync(d, { mode: 0o700 }); // (still there: an error, and nothing is made)
    at = d;
  } catch (e) { console.error('The folder pictures and sounds are made in:', e.message); }
}
// A new folder, for its owner alone. On a Mac among the temporary files, as ever: its sandbox closes those.
function folder(name) {
  if (server && !at) throw new Error('There’s no place to make it in.');
  return fs.mkdtempSync(path.join(server ? at : os.tmpdir(), name));
}
// One that stays while Pylon runs, for what's made once and shown again.
function kept(name) {
  if (server && !at) throw new Error('There’s no place to make it in.');
  const d = path.join(server ? at : os.tmpdir(), name);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
// A folder taken away: also one that was closed to everybody by who wrote in it.
function gone(d) {
  try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); return; } catch (e) { /* below */ }
  try { execFileSync('/bin/chmod', ['-R', 'u+rwx', d], { stdio: 'ignore' }); } catch (e) { /* as far as it got */ }
  try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch (e) { console.error('Taking away a picture’s folder:', e.message); }
}

// closed(): for a sandbox that doesn't close all of Pylon's data.
module.exports = { setUp, folder, kept, gone, closed: () => (at ? [at] : []) };
