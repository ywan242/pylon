'use strict';
// A screen is one window's worth of Pylon: its tabs, the workspace it shows, the page beside a task,
// its cards. This Mac has one; each device that uses this Pylon has its own, kept here in a window
// that's never shown (home.js shows it there). So everyone works at the same time, and what they
// share is what's behind the screens: agents, connections, files.
//
// main.js is written for one screen: `tabs`, `pane`, `ui` and the rest (NAMES) always mean those of
// the screen that asked. Which one that is follows the work, over every await and timer
// (AsyncLocalStorage): what a page asks runs in its screen (run). What no screen asked for (an
// agent's command, a timer, a file that changed) runs in none: there, the names mean this Mac's.
const { AsyncLocalStorage } = require('async_hooks');

const scope = new AsyncLocalStorage();

class Screen {
  // seat: the device's (home.js); null for this Mac's own.
  constructor(id, seat) {
    this.id = id; this.seat = seat || null;
    this.ws = ''; // the workspace it shows ('': this Mac's, kept in workspaces.js)
    this.apps = {}; // the notes, sheets, designs… of the workspace it works in now (main.js, useWs)
    this.held = null; // the conversation before, on screen until the new one has drawn (main.js, holdOver)
    this.went = null; // the switch going on, for the log: { t, at, kept, late }
    this.sideHidden = null; // null: as this Mac's setting
    Object.assign(this, {
      win: null, ui: null, note: null, tabs: null,
      vbar: null, vbarBox: { visible: false, w: 0, h: 0 }, // the voice bar, over the page while voice is on (ui/voicebar.html)
      overlay: false, // a window of Pylon's own is open over the page
      noteBox: { visible: false, height: 0, mode: 'modal' }, // the note: cards over the page
      inNote: new Set(), // ids of app cards the note view has now
      lastTab: {}, // source → the tab last shown in it (never a task)
      curSrc: 'home', prevSrc: 'home', keysTo: '', connsFilter: '',
      slide: null, // { from, to, at, timer } while the side panel moves
      pane: null, // the page beside a task: { owner: the task page's tab id, tab, rect, open }
      inPane: null, // the tab laid over it now
      floatView: null, floatFor: '', floatSize: { w: 0, h: 0 }, // the conversation over an expanded page
      lastFocus: null, // the page the keyboard was on last, of those the user can see
      lastPage: null, // the same, Pylon's own layer (the side panel, a dialog, a card) left out
      overFrom: null, // where that was as a dialog opened: { wc, tab, on show then }
    });
  }
  run(fn) { return scope.run(this, fn); }
}
const NAMES = ['win', 'ui', 'note', 'tabs', 'vbar', 'vbarBox', 'overlay', 'noteBox', 'inNote', 'lastTab', 'curSrc', 'prevSrc', 'keysTo', 'connsFilter', 'slide', 'pane', 'inPane', 'floatView', 'floatFor', 'floatSize', 'lastFocus', 'lastPage', 'overFrom'];
const APPS = ['notes', 'hooks', 'calendar', 'files', 'sheets', 'designs', 'dashboards', 'videos'];

const here = new Screen('');
const others = new Map(); // device id → its screen
const asked = () => scope.getStore() || null; // the screen that asked, if one did
const now = () => scope.getStore() || here;
const all = () => [here, ...others.values()];
// Those someone has open: this Mac's, and each device's while it uses this Pylon.
const open = () => [here, ...[...others.values()].filter((s) => s.seat.on)];
const each = (fn, list) => { for (const s of list || open()) s.run(() => fn(s)); };

for (const n of NAMES) Object.defineProperty(globalThis, n, { configurable: true, get: () => now()[n], set: (v) => { now()[n] = v; } });
for (const n of APPS) Object.defineProperty(globalThis, n, { configurable: true, get: () => now().apps[n] });

module.exports = { Screen, here, others, asked, now, all, open, each, outside: (fn) => scope.exit(fn) };
