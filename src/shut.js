'use strict';
// Pylon's window closed, and Pylon still there: its agents, the phone, guests and hooks go on. The window isn't gone, only
// hidden (its pages are where agents work), and comes back as it was: from the Dock, a notification, a link. Kept in
// window.json while it's closed, so a Pylon that opens again by itself (an update, the watchdog) does so without it.
// Only on a Mac: on a server closing it quits, and its service opens Pylon again (on-server.js).
const { app, systemPreferences } = require('electron');
const fs = require('fs');
const path = require('path');

const BACK = 10 * 60000; // it was to open again by itself: until then (an update that doesn't start is taken back first, boot.js)
const ALONE = 5 * 60000; // closed for this long before an update goes in by itself: they may have closed it by mistake
const HELD = 60000; // a start that has gone on this long has held
const on = process.platform === 'darwin';

let file = '', since = 0; // since when it's closed; 0: it's open
let waits = []; // what goes on once it's open again
const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { return {}; } };
const put = (x) => { try { if (x) fs.writeFileSync(file, JSON.stringify(x), { mode: 0o600 }); else fs.rmSync(file, { force: true }); } catch (e) { console.error('The closed window:', e.message); } };

// Before the window is made. dir: Pylon's data. → it starts without it
function start(dir) {
  file = path.join(dir, 'window.json');
  if (!on) return false;
  // macOS slows down a program with no window on screen (App Nap): its agents' commands and the phone would wait on it.
  try { if (!systemPreferences.getUserDefault('NSAppSleepDisabled', 'boolean')) systemPreferences.setUserDefault('NSAppSleepDisabled', 'boolean', true); } catch (e) { console.error('App Nap:', e.message); }
  const was = read(), byItself = was.since && (Date.now() - (was.back || 0) < BACK || fs.existsSync(path.join(dir, 'stood-still.json'))); // (still.js: read and gone a little later in the start)
  let login = false;
  try { login = app.getLoginItemSettings().wasOpenedAtLogin; } catch (e) { /* not known: with its window */ }
  if (login || byItself) { since = (byItself && was.since) || Date.now(); put(byItself ? was : { since }); } else if (was.since) put(null); // (it ended with its window closed, and someone opened it)
  // (`back` stays until this start has held: one that ends at once is followed by another, without its window too.)
  if (byItself) setTimeout(() => { if (since && read().back === was.back) put({ since }); }, HELD).unref();
  return !!since;
}
function set(yes) {
  if (!!since === !!yes) return;
  since = yes ? Date.now() : 0; put(since ? { since } : null);
  if (!since) for (const go of waits.splice(0)) go();
}
// Resolves once the window is open: at once when it is.
const opened = () => (since ? new Promise((r) => { waits.push(r); }) : Promise.resolve());
// A page opened since the window was hidden isn't drawn: a picture of it never comes (macOS 27, Electron 44). So while
// one is needed (an agent's picture or click, a phone looking) the window is there, but see-through, and takes no click
// and no key; hidden again a moment after the last.
const DRAWN = 6000;
let over = null;
const clear = (w, yes) => { w.setOpacity(yes ? 0 : 1); w.setIgnoreMouseEvents(yes); w.setHiddenInMissionControl(yes); w.setFocusable(!yes); };
async function draws(w) {
  if (!since || !w || w.isDestroyed()) return;
  clearTimeout(over);
  over = setTimeout(() => { over = null; if (since && !w.isDestroyed()) w.hide(); }, DRAWN);
  if (w.isVisible()) return;
  clear(w, true);
  w.showInactive();
  await new Promise((r) => setTimeout(r, 150));
}
// Before it's shown to the user again.
function seen(w) { clearTimeout(over); over = null; set(false); clear(w, false); }

// Pylon quits. again: to open again by itself.
function quits(again) { if (since) put(again ? { since, back: Date.now() } : null); }

// Opening Pylon at login is macOS's own list (System Settings › General › Login Items): the user may turn it off there too.
// Only the app (not a test copy, nor one run from its source: that would open Electron).
const APP = on && !/\/Electron\.app\//.test(process.execPath) && !process.env.PYLON_DATA_DIR;
let pretend = 'enabled'; // a test copy's, to try the switch with
const loginIs = () => { if (!APP) return pretend; try { return app.getLoginItemSettings().status; } catch (e) { return 'not-found'; } };
// → { on, off: turned off in System Settings, so only there it's turned on again }
const atLogin = () => { const s = loginIs(); return { on: s === 'enabled', off: s === 'requires-approval' }; };
function setLogin(yes) {
  if (!APP) { if (!yes || pretend !== 'requires-approval') pretend = yes ? 'enabled' : 'not-registered'; return atLogin(); }
  try { app.setLoginItemSettings({ openAtLogin: !!yes }); } catch (e) { console.error('Opening at login:', e.message); }
  return atLogin();
}

module.exports = { on, start, set, opened, draws, seen, quits, atLogin, setLogin, pretend: (s) => { pretend = s; }, get is() { return !!since; }, long: () => !!since && Date.now() - since > ALONE };
