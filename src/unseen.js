'use strict';
// A test copy (pyl pylon test) runs out of the user's sight: agents start and restart several an hour, and each one came
// up over what the user was doing, took their keys, and Option-Space with them. Its windows are open for real, so its
// pages draw, are clicked and pictured as ever, but see-through, behind everything and never the one with the keys.
// What macOS itself would show (menus, file dialogs, notifications, a page in the user's browser) is written in the
// test copy's log in place of coming up. PYLON_TEST_SHOW=1 (pyl pylon test start --show): seen, for a test that needs the user.
// Pylon starts a test copy with its own file of this first (improve.js, -r): one of older source, without it, is out of sight too.
const { app, BaseWindow, BrowserWindow, Menu, Notification, clipboard, dialog, shell, systemPreferences, webContents, globalShortcut } = require('electron');
const CP = require('child_process'), Module = require('module'), fs = require('fs'), path = require('path');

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

// On a server nobody sees its screen, and Electron's box on an error nobody caught (one in a watched folder, say) waits for
// its Ok: all of Pylon stood still behind it. So it's a line in the log, and Pylon goes on, as it does on a Mac after the Ok.
// (Not ended for its service to start again: an error that comes back would do that over and over.)
if (process.env.PYLON_SERVER) dialog.showErrorBox = (title, text) => console.error(`${title}: ${text}`);

const on = process.env.PYLON_TEST_COPY === '1' && process.env.PYLON_TEST_SHOW !== '1' && process.platform === 'darwin';

if (on) {
  app.setActivationPolicy('accessory'); // (started with another Electron than the test copies' own: out of the Dock as soon as can be)
  const inactive = BaseWindow.prototype.showInactive;
  const up = function up() {
    if (this.isDestroyed()) return;
    this.setOpacity(0); this.setIgnoreMouseEvents(true); this.setHiddenInMissionControl(true);
    inactive.call(this);
  };
  // (Nor may Pylon itself make one seen: src/shut.js.)
  for (const [k, v] of [['setOpacity', 0], ['setIgnoreMouseEvents', true], ['setHiddenInMissionControl', true]]) { const real = BaseWindow.prototype[k]; for (const P of [BaseWindow.prototype, BrowserWindow.prototype]) P[k] = function () { return real.call(this, v); }; }
  // The window that would be in front counts as such: what Pylon does only there (the keyboard, cards) is tested too.
  let first = null;
  const front = (w) => { if (first === w || w.isDestroyed()) return; const was = first; first = w; if (was && !was.isDestroyed()) was.emit('blur'); w.emit('focus'); };
  for (const P of [BaseWindow.prototype, BrowserWindow.prototype]) Object.assign(P, { show() { up.call(this); front(this); }, showInactive: up, focus() { front(this); }, moveTop() {}, isFocused() { return !this.isDestroyed() && first === this; } });

  // Full screen is a space of its own, and the Mac goes there: only said to be.
  const full = new WeakSet();
  const fill = function (yes) { if (this.isDestroyed() || full.has(this) === !!yes) return; if (yes) full.add(this); else full.delete(this); setImmediate(() => { if (!this.isDestroyed()) this.emit(yes ? 'enter-full-screen' : 'leave-full-screen'); }); };
  for (const P of [BaseWindow.prototype, BrowserWindow.prototype]) Object.assign(P, { setFullScreen: fill, setSimpleFullScreen: fill, setKiosk: fill, isFullScreen() { return full.has(this); } });

  // One that's made on show comes up as it's made, before any of this has a say: made hidden, then shown as above.
  const E = require('electron'), load = Module._load, made = {};
  for (const [n, W] of Object.entries({ BaseWindow, BrowserWindow })) made[n] = new Proxy(W, { construct(T, [o], by) { const w = Reflect.construct(T, [Object.assign({}, o, { show: false })], by === made[n] ? T : by); if (!o || o.show !== false) w.show(); return w; } });
  // The menu bar is the user's: an icon of a test copy's is only said to be there (src/menubar.js, now).
  made.Tray = class { constructor() { said('an icon in the menu bar'); } setTitle() {} setToolTip() {} setContextMenu() {} destroy() {} };
  const seen = Object.create(E, Object.fromEntries(Object.entries(made).map(([n, value]) => [n, { value, enumerable: true }])));
  Module._load = function (what, ...rest) { return what === 'electron' || what === 'electron/main' ? seen : load.call(this, what, ...rest); };

  app.focus = app.show = () => {};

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
  // What another program would bring up: a page or a folder, a browser with a window, the Keychain's question, Touch ID's.
  const shows = (file, args) => { const n = String(file).split('/').pop(), a = (Array.isArray(args) ? args : []).map(String); return (n === 'open' && !a.includes('--headless=new')) || (n === 'osascript' && a.some((x) => /activate/i.test(x))) || (n === 'security' && /^find-/.test(a[0] || '')); };
  const LIB = path.resolve(process.execPath, '..', '..', '..', '..', 'unseen.dylib');
  for (const k of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
    const real = CP[k];
    CP[k] = Object.assign(function (file, args, ...rest) {
      const o = rest[0] && typeof rest[0] === 'object' ? rest[0] : {}, env = o.env || process.env;
      // Another Pylon that a test starts (a guest's), of any source, is as much out of sight.
      if (file === process.execPath && Array.isArray(args) && !env.ELECTRON_RUN_AS_NODE) return real.call(this, file, args[0] === '-r' ? args : ['-r', __filename, ...args], Object.assign({}, o, { env: Object.assign({}, env, fs.existsSync(LIB) ? { DYLD_INSERT_LIBRARIES: LIB } : {}) }), ...rest.slice(rest[0] === o ? 1 : 0));
      if (!shows(file, args)) return real.apply(this, arguments);
      said('another program', [file].concat(args).join(' '));
      return real.call(this, /security$/.test(file) ? '/usr/bin/false' : '/usr/bin/true', args, ...rest);
    }, real);
  }
  systemPreferences.promptTouchID = async (why) => { said('Touch ID', why); throw new Error('Canceled'); };
  systemPreferences.askForMediaAccess = async (what) => { said('asking for the', what); return systemPreferences.getMediaAccessStatus(what) === 'granted'; };
  // What's copied stays in the test copy: the user's clipboard is theirs. What a page copies itself macOS does get: when
  // Pylon cleared it, let a page copy and read that (tools.js readSecret), what the user had is put back for real.
  const paste = clipboard.readText.bind(clipboard), put = clipboard.writeText.bind(clipboard), wipe = clipboard.clear.bind(clipboard);
  let copied = null, was = null, at = 0, undo = null; // copied: null: nothing yet, so what macOS has · was: what macOS had when it was cleared here, at that time (0: that's over: written or cleared again since) · undo: puts that back
  const back = () => { const open = Date.now() - at < 30000; if (undo && open) undo(); undo = null; at = 0; return open; }; // (longer ago, it can be the user's own copying since)
  clipboard.writeText = (t) => { back(); copied = String(t); };
  clipboard.clear = () => { const over = back(); copied = ''; was = Promise.resolve(paste()); if (!over) at = Date.now(); };
  clipboard.readText = async () => {
    if (copied) return copied;
    const mine = was, now = await paste();
    if (copied === null) return now;
    const had = await mine;
    if (now === had) return '';
    if (at && mine === was && !copied) undo = () => (had ? put(had) : wipe());
    return now;
  };
  globalShortcut.register = () => false; // (the user's Pylon has it)
}

module.exports = { on };
