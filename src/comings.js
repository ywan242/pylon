'use strict';
// This Mac goes (it sleeps, Pylon closes) and comes back: every device, guest and other Mac it's connected with hears so at
// once (Link.goes, src/link.js), rather than finding out by itself after a while.
const { powerMonitor } = require('electron');
const { Link } = require('./link');
const { use } = require('./ways');
const { Far } = require('./direct');

function start() {
  use((o) => new Far(o)); // (they also talk straight to each other, beside the relay)
  powerMonitor.on('suspend', () => { Link.asleep = true; for (const l of Link.all) l.goes(); });
  const back = () => { if (!Link.asleep) return; Link.asleep = false; for (const l of Link.all) l.now(true); };
  // (Whichever is said first. Awake for a moment in between, as a Mac with its lid shut is, says none, and it stays away.)
  for (const ev of ['resume', 'unlock-screen', 'user-did-become-active']) powerMonitor.on(ev, back);
}
const any = () => [...Link.all].some((l) => l.isOpen);
const quit = () => { Link.asleep = true; return Promise.race([Promise.all([...Link.all].map((l) => l.goes())), new Promise((r) => setTimeout(r, 1500))]); };
module.exports = { start, any, quit };
