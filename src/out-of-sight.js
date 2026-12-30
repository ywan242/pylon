'use strict';
// A page of Pylon's own out of sight, with a connection's sign-in: for a look at what a site shows them, while the page
// they're on stays as it is. As wide as a window (many pages fold up when narrow) and silent. It opens no window or dialog,
// takes no keys, never opens a sign-in page (some send a code when it opens), and saves no file (one that starts a download
// as it opens gets none).
const pages = new WeakSet(); // (also once closed: a download can be told after)
const mark = (wc) => { pages.add(wc); return wc; }; // one made elsewhere, with nobody looking at it
const isOut = (wc) => !!wc && pages.has(wc);

// guard: guardSignIn (src/sites-main.js) → { wc, held(): the sign-in page it was sent to, or '', close() }
function openOut(partition, guard) {
  const { BrowserWindow } = require('electron');
  const w = new BrowserWindow({ show: false, focusable: false, width: 1440, height: 900, webPreferences: { partition, sandbox: true, contextIsolation: true, backgroundThrottling: false, disableDialogs: true } });
  const wc = mark(w.webContents);
  let held = '';
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('did-start-navigation', (e) => { if (e.isMainFrame) held = ''; });
  const unguard = guard(wc, (url) => { held = url; return true; });
  return { wc, held: () => held, close: () => { unguard(); try { w.destroy(); } catch (e) { /* gone */ } } };
}
module.exports = { openOut, mark, isOut };
