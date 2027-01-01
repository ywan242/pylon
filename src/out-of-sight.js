'use strict';
// A page of Pylon's own out of sight, with a connection's sign-in: for a look at what a site shows them, while the page
// they're on stays as it is. As wide as a window (many pages fold up when narrow) and silent. It opens no window or dialog,
// takes no keys, and saves no file (one that starts a download as it opens gets none).
const pages = new WeakSet(); // (also once closed: a download can be told after)
const mark = (wc) => { pages.add(wc); return wc; }; // one made elsewhere, with nobody looking at it
const isOut = (wc) => !!wc && pages.has(wc);

// → { wc, close() }
function openOut(partition) {
  const { BrowserWindow } = require('electron');
  const w = new BrowserWindow({ show: false, focusable: false, width: 1440, height: 900, webPreferences: { partition, sandbox: true, contextIsolation: true, backgroundThrottling: false, disableDialogs: true } });
  const wc = mark(w.webContents);
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  return { wc, close: () => { try { w.destroy(); } catch (e) { /* gone */ } } };
}
module.exports = { openOut, mark, isOut };
