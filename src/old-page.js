'use strict';
// An app's page that loads again (its files changed) shows what it showed until the new one is drawn: a picture of it,
// which the new page lays over itself from its start and fades out (page-preload.js). Nothing else sees it.
const { ipcMain } = require('electron');

const kept = new Map(); // a page's id → { of: whose app's, w, h, px }, until its new one asks for it
const appOf = (u) => { try { return new URL(u).host; } catch (e) { return ''; } };
const going = new Set();
ipcMain.on('app:was', (e) => {
  const f = e.senderFrame, was = f && !f.parent && kept.get(e.sender.id);
  if (was) kept.delete(e.sender.id);
  e.returnValue = was && was.of === appOf(f.url) ? was : null; // (another app was opened there just then)
});
// shown: it's on screen. One that isn't just loads: nobody sees it.
async function loadAgain(wc, shown) {
  const id = wc.id, of = appOf(wc.getURL());
  if (going.has(id)) return; // (about to: what changed since comes with it)
  if (shown) {
    going.add(id);
    let t;
    try {
      // (A page too busy to be drawn isn't waited for.)
      const img = await Promise.race([wc.capturePage(), new Promise((r) => { t = setTimeout(r, 300); })]);
      if (img && !img.isEmpty()) {
        const { width: w, height: h } = img.getSize(), was = { of, w, h, px: img.toBitmap() };
        kept.set(id, was);
        setTimeout(() => { if (kept.get(id) === was) kept.delete(id); }, 5000);
      }
    } catch (e) { /* it loads without */ } finally { clearTimeout(t); going.delete(id); }
  }
  if (!wc.isDestroyed()) wc.reloadIgnoringCache();
}
module.exports = { loadAgain };
