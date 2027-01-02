'use strict';
// A page of HTML put in a hidden window to be pictured or printed: an artboard, a note, a sheet.
// It goes through a file, not a data: address: Chromium takes no address over 2 MB, which a design
// with a few pictures or a long sheet passes. The page loads nothing but that file and what's in it.
// The file lies in Pylon's own data, closed to agents: among the temporary files one could read it, or put a link there to
// a closed file, and have that in its picture.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const open = new Set(); // the files being drawn now
let dir = '';
function place() {
  if (dir) return dir;
  const d = path.join(require('electron').app.getPath('userData'), 'drawn');
  fs.rmSync(d, { recursive: true, force: true }); // (what a Pylon that was cut off left)
  fs.mkdirSync(d, { mode: 0o700 });
  return (dir = d);
}
async function loadHtml(w, html) {
  const f = path.join(place(), `${crypto.randomBytes(6).toString('hex')}.html`);
  const url = pathToFileURL(f).href;
  // Its letters said outright: a file has no header to say it, as the address did.
  fs.writeFileSync(f, '\ufeff' + html, { mode: 0o600 });
  open.add(url);
  try {
    w.webContents.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(data|blob|about):/.test(d.url) && !open.has(d.url) }));
    await w.loadURL(url);
  } finally { open.delete(url); try { fs.unlinkSync(f); } catch (e) { /* gone */ } }
}
module.exports = { loadHtml };
