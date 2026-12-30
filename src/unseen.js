'use strict';
// A test copy (pyl pylon test) runs out of the user's sight: agents start and restart several an hour, and each one came
// up over what the user was doing, took their keys, and Option-Space with them. Its windows are open for real, so its
// pages draw, are clicked and pictured as ever, but see-through, behind everything and never the one with the keys.
// What macOS itself would show (menus, file dialogs, notifications, a page in the user's browser) is written in the
// test copy's log in place of coming up. PYLON_TEST_SHOW=1 (pyl pylon test start --show): seen, for a test that needs the user.
const { app, BaseWindow, BrowserWindow, Menu, Notification, dialog, shell, webContents, globalShortcut } = require('electron');

// Whatever runs from a builder's folder, or on its test data, is one too, also when a test started it without saying so.
if ([__dirname, process.env.PYLON_DATA_DIR || ''].some((p) => /[\\/]\.Builders[\\/]/.test(p))) process.env.PYLON_TEST_COPY = '1';
const said = (what, x) => console.log(`[not shown, a test copy: ${what}] ${String(x || '').slice(0, 200)}`);

// The Pylon that started it is gone (it was updated, say): what the test copy prints goes nowhere, and each line would be
// an error box over the user's work. Nobody can use it any more either, so it closes.
if (process.env.PYLON_TEST_COPY === '1') {
  let gone = false;
  for (const s of [process.stdout, process.stderr]) s.on('error', () => { if (gone) return; gone = true; app.quit(); setTimeout(() => app.exit(0), 8000); });
  dialog.showErrorBox = (title, text) => said('an error', `${title}: ${text}`); // (Electron's own, on an error nobody caught, too; also in one that's shown)
}

const on = process.env.PYLON_TEST_COPY === '1' && process.env.PYLON_TEST_SHOW !== '1' && process.platform === 'darwin';

if (on) {
  const inactive = BaseWindow.prototype.showInactive;
  const up = function up() {
    if (this.isDestroyed()) return;
    this.setOpacity(0); this.setIgnoreMouseEvents(true); this.setHiddenInMissionControl(true);
    inactive.call(this);
  };
  // The window that would be in front counts as such: what Pylon does only there (the keyboard, cards) is tested too.
  let first = null;
  const front = (w) => { if (first === w || w.isDestroyed()) return; const was = first; first = w; if (was && !was.isDestroyed()) was.emit('blur'); w.emit('focus'); };
  for (const P of [BaseWindow.prototype, BrowserWindow.prototype]) Object.assign(P, { show() { up.call(this); front(this); }, showInactive: up, focus() { front(this); }, moveTop() {}, isFocused() { return !this.isDestroyed() && first === this; } });

  // A page's focus() would bring its window to the front of the Mac: who has the keys is kept here instead.
  let keys = null;
  app.on('web-contents-created', (e, wc) => {
    wc.focus = () => { if (keys === wc || wc.isDestroyed()) return; const was = keys; keys = wc; if (was && !was.isDestroyed()) was.emit('blur'); wc.emit('focus'); };
    wc.isFocused = () => keys === wc;
    wc.once('destroyed', () => { if (keys === wc) keys = null; });
  });
  webContents.getFocusedWebContents = () => keys;

  Menu.prototype.popup = function popup(o) { said('a menu', this.items.map((i) => i.label).filter(Boolean).join(' · ')); if (o && o.callback) setImmediate(o.callback); };
  Notification.prototype.show = function show() { said('a notification', `${this.title}: ${this.body}`); };
  const o = (a) => a.find((x) => x && !(x instanceof BaseWindow)) || {};
  dialog.showOpenDialog = async (...a) => { said('choosing a file', o(a).title); return { canceled: true, filePaths: [] }; };
  dialog.showSaveDialog = async (...a) => { said('saving a file', o(a).defaultPath); return { canceled: true, filePath: '' }; };
  dialog.showMessageBox = async (...a) => { said('a question', o(a).message); return { response: o(a).cancelId || 0, checkboxChecked: false }; };
  for (const k of ['openExternal', 'openPath']) shell[k] = async (u) => { said('opened outside', u); return ''; };
  shell.showItemInFolder = (p) => said('shown in Finder', p);
  globalShortcut.register = () => false; // (the user's Pylon has it)
}

module.exports = { on };
