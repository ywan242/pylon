'use strict';
// Pylon in the menu bar, whenever it runs: the crystal, with how many things wait for the user (Needs you) beside it.
// A click shows its menu: what needs them, how many agents are at work, Open Pylon, Quit Pylon. Only on a Mac.
const { Menu, Tray, nativeImage } = require('electron');
const path = require('path');

let tray = null, was = '', o = null, items = [];
// does: { needs(), open(), quit() }
function start(does) {
  if (process.platform !== 'darwin' || tray) return;
  o = does;
  const img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'menubarTemplate.png')); // (its @2x comes along)
  img.setTemplateImage(true);
  tray = new Tray(img);
  tray.setToolTip('Pylon');
  show(0, 0);
}
function show(needs, working) {
  if (!tray || was === `${needs} ${working}`) return;
  was = `${needs} ${working}`;
  tray.setTitle(needs ? ` ${needs}` : '', { fontType: 'monospacedDigit' });
  items = [
    ...(needs ? [{ label: needs === 1 ? '1 needs you' : `${needs} need you`, click: o.needs }] : []),
    ...(working ? [{ label: working === 1 ? '1 agent at work' : `${working} agents at work`, enabled: false }] : []),
    { label: 'Open Pylon', click: o.open },
    { type: 'separator' },
    { label: 'Quit Pylon', accelerator: 'CmdOrCtrl+Q', click: o.quit },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(items));
}
// What it shows now (a test's: another program's menu bar can't be read).
const now = () => (tray ? { title: was.split(' ')[0], menu: items.map((i) => i.label || '-') } : null);
const press = (label) => { const i = items.find((x) => x.label === label && x.click); if (i) i.click(); return !!i; };

module.exports = { start, show, now, press };
