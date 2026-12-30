'use strict';
// Renders assets/icon.svg to a 1024 px PNG with the Electron that ships with the app, so building
// the icon needs nothing else installed. Run by scripts/make-app.sh:
//   Electron scripts/render-icon.js <out.png>
// With BADGES=1, assets/icon-badges.png: the numbers src/dock.js puts on icon.png (512 px), 1 to 9 and 9+, five in a row,
// each 176 px. The icon itself isn't in it.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const out = process.argv[process.argv.length - 1];
const S = 352; // one number, drawn at twice its size
const badge = (n, i) => {
  const x = (i % 5) * S + S / 2, y = Math.floor(i / 5) * S + S / 2, font = n.length > 1 ? 205 : 260;
  return `<circle cx="${x}" cy="${y}" r="${S / 2 - 4}" fill="#FF3B30"/><text x="${x}" y="${y + font * 0.352}" font-size="${font}" font-weight="600" fill="#fff" text-anchor="middle" font-family="-apple-system, system-ui">${n}</text>`;
};
const badges = !!process.env.BADGES;
const [w, h] = badges ? [S * 5, S * 2] : [1024, 1024];
const svg = badges
  ? `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" style="display:block">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '9+'].map(badge).join('')}</svg>`
  : fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.svg'), 'utf8');

app.dock && app.dock.hide();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: w, height: h, show: false, transparent: true, frame: false,
    useContentSize: true, webPreferences: { offscreen: true } });
  const html = `<html><body style="margin:0;background:transparent">${svg}</body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 300));
  const img = (await win.webContents.capturePage()).resize({ width: badges ? w / 2 : w, height: badges ? h / 2 : h, quality: 'best' });
  fs.writeFileSync(out, img.toPNG());
  app.exit(0);
});
