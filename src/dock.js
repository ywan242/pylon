'use strict';
// Pylon's icon in the Dock: with how many things wait for the user (Needs you) in a red dot on its corner, here and in the
// other Mac's Pylon it shows. Drawn into the icon: macOS shows a badge (dock.setBadge) only for an app that's allowed to
// notify, and one that's signed on the user's own Mac isn't in its list of those.
const { app, nativeImage } = require('electron');
const path = require('path');

const pic = (n) => path.join(__dirname, '..', 'assets', n);
const SOURCE = /\/Electron\.app\//.test(process.execPath); // run from its source, macOS shows Electron's icon: Pylon's own instead
const BADGES = { size: 176, row: 5, x: 336, y: 0 }; // assets/icon-badges.png: 1 to 9 and 9+ in two rows, and where one goes on icon.png (scripts/render-icon.js)
const waits = { here: 0, there: 0 };
const made = new Map(); // number -> its picture
let on = 0; // the number it shows

// icon.png with a number on it (10: 9+). Both pictures' pixels are four bytes, the colour already times the last one, its alpha.
function withNumber(n) {
  if (made.has(n)) return made.get(n);
  const icon = nativeImage.createFromPath(pic('icon.png')), all = nativeImage.createFromPath(pic('icon-badges.png'));
  const { size: s, row, x, y } = BADGES, { width, height } = icon.getSize(), wide = all.getSize().width;
  const to = Buffer.from(icon.toBitmap()), from = all.toBitmap();
  const fx = ((n - 1) % row) * s, fy = Math.floor((n - 1) / row) * s;
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
    const a = ((fy + j) * wide + fx + i) * 4, b = ((y + j) * width + x + i) * 4, left = 255 - from[a + 3];
    for (let k = 0; k < 4; k++) to[b + k] = Math.min(255, from[a + k] + Math.round(to[b + k] * left / 255));
  }
  const img = nativeImage.createFromBitmap(to, { width, height });
  made.set(n, img);
  return img;
}

function draw() {
  if (!app.dock) return;
  // (No picture: macOS shows the app's own icon again.)
  try { app.dock.setIcon(on ? withNumber(on) : SOURCE ? pic('icon.png') : nativeImage.createEmpty()); } catch (e) { console.error('The Dock icon:', e.message); }
}
function count(where, n) {
  waits[where] = Number(n) || 0;
  const now = Math.min(10, waits.here + waits.there);
  if (on === now) return;
  on = now;
  draw();
}
// As Pylon starts. A test copy says so, as it's not the Pylon in use.
function start(test) {
  if (!app.dock) return;
  if (SOURCE) draw();
  if (test) app.dock.setBadge('Test');
}

module.exports = { count, start };
