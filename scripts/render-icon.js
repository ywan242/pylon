'use strict';
// Renders assets/icon.svg to a 1024 px PNG with the Electron that ships with the app, so building
// the icon needs nothing else installed. Run by scripts/make-app.sh:
//   Electron scripts/render-icon.js <out.png>
// With DOT=1, assets/icon-dot.png: the same with the red dot (src/dock.js), at 512 px as icon.png.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const out = process.argv[process.argv.length - 1];
const svg = fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.svg'), 'utf8')
  .replace('</svg>', process.env.DOT ? '<circle cx="846" cy="178" r="150" fill="#FF3B30"/></svg>' : '</svg>');
const size = process.env.DOT ? 512 : 1024;

app.dock && app.dock.hide();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false,
    useContentSize: true, webPreferences: { offscreen: true } });
  const html = `<html><body style="margin:0;background:transparent">${svg}</body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 300));
  const img = (await win.webContents.capturePage()).resize({ width: size, height: size, quality: 'best' });
  fs.writeFileSync(out, img.toPNG());
  app.exit(0);
});
