'use strict';
// This Mac goes (it sleeps, Pylon closes) and comes back: every device, guest and other Mac it's connected with hears so at
// once (Link.goes, src/link.js), rather than finding out by itself after a while.
const { powerMonitor } = require('electron');
const { Link } = require('./link');
const { use } = require('./ways');
const { Far } = require('./direct');
let trace = () => {};

// Nobody sees which way is in use, so Pylon's log says it (pyl pylon log --grep direct): begun, there, over. Never an address.
function far(o) {
  const at = Date.now(), sec = () => Math.round((Date.now() - at) / 1000); let there = false;
  trace('direct', 'begun');
  return new Far(Object.assign({}, o, {
    open: (d) => { there = true; trace('direct', `there, after ${sec()} s`); o.open(d); },
    over: (d) => { trace('direct', there ? `over, after ${sec()} s: by the relay again` : `didn’t come, after ${sec()} s: by the relay`); o.over(d); },
  }));
}
function start(say) {
  trace = say;
  use(far); // (they also talk straight to each other, beside the relay)
  powerMonitor.on('suspend', () => { Link.asleep = true; for (const l of Link.all) l.goes(); });
  const back = () => { if (!Link.asleep) return; Link.asleep = false; for (const l of Link.all) l.now(true); };
  // (Whichever is said first. Awake for a moment in between, as a Mac with its lid shut is, says none, and it stays away.)
  for (const ev of ['resume', 'unlock-screen', 'user-did-become-active']) powerMonitor.on(ev, back);
}
const any = () => [...Link.all].some((l) => l.isOpen);
const quit = () => { Link.asleep = true; return Promise.race([Promise.all([...Link.all].map((l) => l.goes())), new Promise((r) => setTimeout(r, 1500))]); };
module.exports = { start, any, quit };
