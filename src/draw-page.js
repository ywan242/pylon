'use strict';
// A page of HTML put in a hidden window to be pictured or printed: an artboard, a note, a sheet.
// It goes through a file, not a data: address: Chromium takes no address over 2 MB, which a design
// with a few pictures or a long sheet passes. The page loads nothing but that file and what's in it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const open = new Set(); // the files being drawn now
async function loadHtml(w, html) {
  const f = path.join(os.tmpdir(), `pyl-page-${process.pid}-${crypto.randomBytes(6).toString('hex')}.html`);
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
