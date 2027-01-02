'use strict';
// A Mac's direct connections to other devices (ui/direct-peer.js), for src/ways.js. A browser's page has them and Electron's
// main process doesn't, so they're in one page out of sight, there only while there are any.
const { BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const { netOf, AT_ONCE } = require('../ui/direct-peer.js');

const REST_MS = 30000; // the last one over: the page stays this long, for one that comes back
const MOST = 300; // a page may begin some 500 connections, and closed ones count until its memory is cleared: a new page before that
let made = 0, win = null, ready = null, n = 0, rest = null;
const peers = new Map(), asked = new Map();

const fail = (e) => { for (const a of asked.values()) a.no(e); asked.clear(); for (const p of [...peers.values()]) p.ended('page'); };
function page() {
  clearTimeout(rest);
  if (made > MOST && peers.size < 2 && win) { const w = win; win = ready = null; if (!w.isDestroyed()) w.destroy(); }
  if (ready) { made += AT_ONCE; return ready; }
  made = AT_ONCE;
  const w = win = new BrowserWindow({ show: false, focusable: false, width: 100, height: 100, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false, partition: 'direct', preload: path.join(__dirname, 'direct-preload.js') } });
  const gone = () => { if (win !== w) return; win = null; ready = null; fail(new Error('Not connected')); };
  // Its address on the internet only, and no name for it is called out in the network it's in: macOS would ask (ui/direct-peer.js).
  w.webContents.setWebRTCIPHandlingPolicy('default_public_interface_only');
  w.webContents.on('render-process-gone', () => { gone(); if (!w.isDestroyed()) w.destroy(); });
  w.on('closed', gone);
  ready = new Promise((yes, no) => {
    const late = setTimeout(() => { no(new Error('The page for direct connections didn’t load')); if (!w.isDestroyed()) w.destroy(); }, 15000);
    w.webContents.ipc.on('direct', (e, m) => {
      if (m.what === 'ready') { clearTimeout(late); yes(w); return; }
      if (m.ask) { const a = asked.get(m.ask); asked.delete(m.ask); if (a) { if (m.err) a.no(new Error(m.err)); else a.yes(m.d); } return; }
      const p = peers.get(m.id);
      if (p) p.got(m.what, m.d);
    });
  });
  ready.catch(() => {});
  w.loadFile(path.join(__dirname, '..', 'ui', 'direct.html')).catch(() => {});
  return ready;
}
// The networks this Mac is in now, as their IPv6 addresses say.
const nets = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv6' && !a.internal).map((a) => netOf(a.address));
// One connection, as ui/direct-peer.js has it. o: { stun, open, note, moved, over(why) }
class Far {
  constructor(o) {
    this.o = o; this.id = ++n; this.over = false;
    peers.set(this.id, this);
    this.made = page().then((w) => { w.webContents.send('direct', { id: this.id, does: 'new', d: { stun: o.stun, nets: nets() } }); return w; });
    this.made.catch(() => this.ended('page'));
  }
  async ask(does, d) {
    const w = await this.made;
    if (this.over || w.isDestroyed()) throw new Error('Not connected');
    return new Promise((yes, no) => { const ask = ++n; asked.set(ask, { yes, no, id: this.id }); w.webContents.send('direct', { id: this.id, does, d, ask }); });
  }
  offer() { return this.ask('offer'); }
  answer(d) { return this.ask('answer', d); }
  take(d) { return this.ask('take', d); }
  send(text) { return this.ask('send', text); }
  got(what, d) { if (what === 'over') this.ended(d); else if (!this.over) this.o[what](d); }
  end(why) { if (!this.over && win && !win.isDestroyed()) win.webContents.send('direct', { id: this.id, does: 'end' }); this.ended(why); }
  ended(why) {
    if (this.over) return;
    this.over = true; peers.delete(this.id);
    for (const [k, a] of asked) if (a.id === this.id) { asked.delete(k); a.no(new Error('Not connected')); }
    if (!peers.size) { clearTimeout(rest); rest = setTimeout(() => { if (!peers.size && win && !win.isDestroyed()) win.destroy(); }, REST_MS); }
    this.o.over(why);
  }
}
module.exports = { Far };
