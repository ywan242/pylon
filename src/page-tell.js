'use strict';
// What Pylon tells its own pages (sendPages in main.js), kept back from those that aren't on screen. A page can't tell
// by itself: with backgroundThrottling off, one behind another still calls itself visible, and draws. With 50 designs
// open, each asked for its design again whenever an agent did something: up to 600 times a minute, seen by nobody.
// Back on screen a page gets what was kept, the last of each kind, and then `seen`, when it looks again at once.

// Kept back: what comes with every step of every agent, or says only that something changed somewhere. What names one
// thing (a design, a note, a memo) goes on to a page behind too: few come, and its tab shows the name from it.
const KEPT = new Set(['tasks', 'pyl', 'hooks', 'gate', 'needs', 'share']);
// (one that names nothing, as when a share changed, is of that sort as well)
const LISTS = new Set(['designs', 'notes', 'sheets']);
const kept = (channel, data) => KEPT.has(channel) || (LISTS.has(channel) && !!data && Object.keys(data).every((k) => k === 'list'));
const waits = new WeakMap(); // tab → Map(channel → the last it wasn't told)
const told = new WeakMap(); // tab → whether its page was told that it's on screen
const soon = new WeakSet();

const seen = (t) => !!t.away || !t.view || typeof t.view.getVisible !== 'function' || t.view.getVisible();
const out = (t, channel, data) => { if (!t.wc.isDestroyed()) t.wc.send('page:' + channel, data); };

function tell(t, channel, data) {
  if (!kept(channel, data) || (seen(t) && !waits.has(t))) { out(t, channel, data); return; }
  if (!waits.has(t)) waits.set(t, new Map());
  waits.get(t).set(channel, data);
  if (seen(t)) look(t); // (shown this moment: after what was kept)
}
// What it wasn't told, now.
function give(t) {
  const l = waits.get(t);
  waits.delete(t);
  if (l) for (const [channel, data] of l) out(t, channel, data);
}
// Shown or hidden (tabs.js). Looked at once that's done: a page is also shown and hidden again at once, to learn its size.
function look(t) {
  if (soon.has(t)) return;
  soon.add(t);
  setImmediate(() => {
    soon.delete(t);
    const on = seen(t);
    if (on) give(t);
    if (told.get(t) === on || !t.isInternal() || t.wc.isDestroyed()) return;
    told.set(t, on);
    out(t, 'seen', on);
  });
}
// Its page is loading: it asks for everything itself, and doesn't know yet whether it's on screen.
const loading = (t) => { waits.delete(t); told.delete(t); };

module.exports = { tell, give, look, loading };
