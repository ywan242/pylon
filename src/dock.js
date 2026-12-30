'use strict';
// Pylon's icon in the Dock: with a red dot on its corner while something waits for the user (Needs you), here or in the
// other Mac's Pylon it shows. Drawn into the icon: macOS shows a badge (dock.setBadge) only for an app that's allowed to
// notify, and one that's signed on the user's own Mac isn't in its list of those.
const { app, nativeImage } = require('electron');
const path = require('path');

const pic = (n) => path.join(__dirname, '..', 'assets', n);
const SOURCE = /\/Electron\.app\//.test(process.execPath); // run from its source, macOS shows Electron's icon: Pylon's own instead
const who = new Set(); // where something waits: 'here', 'there'
let on = false;

function draw() {
  if (!app.dock) return;
  // (No picture: macOS shows the app's own icon again.)
  try { app.dock.setIcon(on ? pic('icon-dot.png') : SOURCE ? pic('icon.png') : nativeImage.createEmpty()); } catch (e) { console.error('The Dock icon:', e.message); }
}
function dot(where, yes) {
  if (yes) who.add(where); else who.delete(where);
  if (on === who.size > 0) return;
  on = !on;
  draw();
}
// As Pylon starts. A test copy says so, as it's not the Pylon in use.
function start(test) {
  if (!app.dock) return;
  if (SOURCE) draw();
  if (test) app.dock.setBadge('Test');
}

module.exports = { dot, start };
