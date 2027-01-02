'use strict';
// This Mac goes (it sleeps, Pylon closes) and comes back: every device, guest and other Mac it's connected with hears so at
// once (Link.goes, src/link.js), rather than finding out by itself after a while.
const { powerMonitor } = require('electron');
const { Link } = require('./link');
const { use } = require('./ways');
const { Far } = require('./direct');
let trace = () => {};

// Nobody sees which way is in use, so Pylon's log says it (pyl pylon log --grep direct): with which device, begun, there, over,
// and why (ui/direct-peer.js, src/ways.js). Never an address.
const WHY = {
  none: 'this Mac didn’t learn its address from outside', farnone: 'the other device gave no address from outside', same: 'both are in the same network',
  noanswer: 'no answer came to the offer', kinds: 'one has only IPv4 from outside, the other only IPv6',
  nothing: 'no way through: addresses exchanged, but nothing came through to this Mac', mixed: 'no way through: a router on one side gives a new port towards some devices, and no connection of several fitted', half: 'no way through: the other device gets through to this Mac, but no answer to this Mac does', slow: 'they reached each other, but it didn’t open in time',
  cut: 'nothing gets through any more', closed: 'the other device closed it (little to carry, or it’s gone)', rest: 'little to carry', anew: 'the other device began anew', link: 'the connection over the relay ended',
  page: 'the page for it is gone', failed: 'it failed on this Mac', farfailed: 'it failed on the other device',
};
function far(o) {
  const who = `${String(o.who || 'a device').replace(/\s+/g, ' ').slice(0, 60)}${o.offers ? ', offered from here' : ', offered from there'}`;
  const at = Date.now(), sec = () => Math.round((Date.now() - at) / 1000); let there = false;
  trace('direct', `${who}: begun`);
  return new Far(Object.assign({}, o, {
    open: (d) => { there = true; trace('direct', `${who}: there, after ${sec()} s`); o.open(d); },
    over: (why) => { trace('direct', `${who}: ${there ? 'over' : 'didn’t come'}, after ${sec()} s, by the relay: ${WHY[why] || 'not known why'}`); o.over(why); },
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
