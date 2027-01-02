'use strict';
// The open pages of the apps made for Pylon, on every screen (screens.js): this Mac's and each device's that uses this
// Pylon. What changed in an app reaches those of its own workspace, and no other's: the same name can be another app
// there. Not an agent's own window: an app's page does nothing in it (operate-main.js, uiAsked).
const SCR = require('./screens');
const { loadAgain } = require('./old-page');

// o: { wsNow() (the workspace of the screen it's called in), hostIn(url) → the app's cmd ('' when it's no app's page) }
function makeAppPages(o) {
  const showing = (ws) => SCR.open().filter((s) => s.tabs && !(s.seat && s.seat.agent) && s.run(o.wsNow) === ws);
  // Whether some screen shows this workspace.
  const shown = (ws) => showing(ws).length > 0;
  function each(ws, cmd, fn) {
    for (const s of showing(ws)) for (const t of s.tabs.all().slice()) if (!t.wc.isDestroyed() && o.hostIn(t.wc.getURL()) === cmd) fn(t.wc, s, t);
  }
  // (A device's goes over the connection: wc.send finds the copy in use, home.js.)
  const send = (ws, cmd, ch, msg) => each(ws, cmd, (wc) => wc.send(ch, msg));
  // On a device the page there takes the picture of itself (there.js): the copy here isn't what anyone sees.
  const load = (wc, s, t) => loadAgain(wc, !!t && !s.seat && t.view.getVisible());
  const again = (ws, cmd) => each(ws, cmd, load);
  // The one page that asked for it, in its own screen.
  function againOne(wc) { const s = SCR.now(); return load(wc, s, s.tabs && s.tabs.all().find((t) => t.wc === wc)); }
  return { shown, send, again, againOne };
}
module.exports = { makeAppPages };
