'use strict';
// Pylon on a server of its own (docs/SERVER-SETUP.md): what nobody sits there to click. Its service starts it with
// PYLON_SERVER, the folder with its versions (/opt/pylon). That's root's, as is what puts a new version in
// (server/pylon-root): Pylon only reads it. They tell each other through small files:
//   <data>/server/up     Pylon is up, and which version: the service waits for it, or goes back to the version before
//   <data>/server/idle   a restart now cuts nothing off (new each half minute; not there while someone's at work)
//   <data>/server/state  for root's daemon on a rented machine (server/daemon): { at (new each half minute),
//                        device (it knows some), last (when one was here last), added (when the newest was) }
//   /opt/pylon/cloud.json   from that daemon: { server (its number), name (it was ordered under: own-name.js), link (since when a
//                        link is wanted though devices are known) }
//   <data>/server/link   the link the first device connects with, as long as none is connected
//   <data>/server/put-back   from server/backup-parts.js, when a backup was put back: { at, from (when the backup was made) }.
//                        Settings › Devices says so, until the user has seen it (the folder itself is in no backup)
//   <data>/server/look   someone clicked Check for updates: root's looks now
//   /opt/pylon/state.json   what root's found: { at, latest, ready, error }
// Pylon's data folder is closed to agents, so none of this comes from one.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.PYLON_SERVER || '';
const on = process.platform === 'linux' && !!ROOT;
const EVERY = 30 * 1000, LOOK = 5 * 60 * 1000, DAY = 24 * 3600 * 1000; // LOOK: a download is 110 MB

// dir: Pylon's data. seen: the user saw it. → when the backup was made that this Pylon was brought back from, or 0
function putBack(dir, seen) {
  if (!on) return 0;
  const f = path.join(dir, 'server', 'put-back');
  if (seen) fs.rmSync(f, { force: true });
  try { return Number(JSON.parse(fs.readFileSync(f, 'utf8')).from) || 0; } catch (e) { return 0; } // (most were never brought back)
}

// o: { dir (Pylon's data), busy() → something a restart would cut off, devices, changed(state) }
function setUp({ dir, busy, devices, changed }) {
  const own = path.join(dir, 'server');
  fs.mkdirSync(own, { recursive: true, mode: 0o700 });
  const put = (name, words) => { const f = path.join(own, name); fs.writeFileSync(f + '.new', words, { mode: 0o600 }); fs.renameSync(f + '.new', f); };
  const gone = (name) => fs.rmSync(path.join(own, name), { force: true });
  const state = { installed: true, version: app.getVersion(), latest: '', ready: '', restarting: false, checking: false, downloading: false, progress: 0, error: '' };
  const tell = () => { try { changed(Object.assign({}, state)); } catch (e) { /* the window may be gone */ } };
  let at = 0;
  function read() {
    let s;
    try { s = JSON.parse(fs.readFileSync(path.join(ROOT, 'state.json'), 'utf8')); } catch (e) { return; } // not looked yet
    if (s.at === at) return;
    at = s.at;
    Object.assign(state, { latest: String(s.latest || ''), ready: s.ready && s.ready !== state.version ? String(s.ready) : '', error: String(s.error || '') });
    tell();
  }
  let checking = null;
  const check = () => checking || (checking = look().finally(() => { checking = null; }));
  async function look() {
    const was = at, until = Date.now() + LOOK;
    state.checking = true; state.error = ''; tell();
    put('look', String(Date.now()));
    while (at === was && Date.now() < until) { await new Promise((r) => setTimeout(r, 500)); read(); }
    state.checking = false;
    if (at === was) state.error = 'The server didn’t look for updates. Try again later.';
    tell();
    return Object.assign({}, state);
  }
  // Quitting is enough: the service starts the version that's ready.
  function restart() { state.restarting = true; tell(); app.quit(); }
  async function updateNow(go) {
    if (go) { if (!state.ready) return { ok: false, message: 'Check for updates first.' }; restart(); return { ok: true }; }
    if (!state.ready) await check();
    return state.ready ? { ok: true } : { ok: false, message: state.error || 'Pylon is up to date.' };
  }

  const wanted = () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'cloud.json'), 'utf8')) || {}; } catch (e) { return {}; } };
  // The first device's link: a new one each time one has run out, until a device is connected.
  let linking = false;
  const left = () => { try { return fs.readFileSync(path.join(own, 'link'), 'utf8'); } catch (e) { return ''; } };
  async function link() {
    if (linking) return;
    linking = true;
    try {
      const v = devices.view();
      // (Put back with the key on paper, all its devices lost: one more may come in, docs/SERVER-CLOUD.md.)
      const at = Number(wanted().link) || 0, more = at && Date.now() - at < DAY && !devices.data.devices.some((d) => d.added > at);
      if (v.devices.length && !more) gone('link');
      // (The same link says another name once the server has heard its own.)
      else { const url = (await devices.link()).url + '\n'; if (url !== left()) put('link', url); }
    } catch (e) { console.error('The first device’s link:', e.message); } finally { linking = false; }
  }
  // Said at least each half minute, and within a few seconds when someone connects.
  let said = '';
  function seen(again) {
    try {
      const l = devices.data.devices, top = (k) => Math.max(0, ...l.map((d) => Number(d[k]) || 0)), now = { device: l.length > 0, last: top('last'), added: top('added') };
      if (!again && JSON.stringify(now) === said) return;
      said = JSON.stringify(now); put('state', JSON.stringify({ at: Date.now(), ...now }));
    } catch (e) { console.error('State:', e.message); }
  }
  function tick() {
    read();
    try { if (busy()) gone('idle'); else put('idle', String(Date.now())); } catch (e) { console.error('Idle:', e.message); }
    seen(true);
    link();
  }
  gone('idle');
  return { check, updateNow, state: () => Object.assign({}, state), restart: () => (state.ready ? (restart(), true) : false),
    up() { put('up', state.version); tick(); setInterval(tick, EVERY).unref(); setInterval(() => { seen(); if (wanted().link) link(); }, 3000).unref(); } };
}

module.exports = { on, setUp, putBack };
