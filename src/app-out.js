'use strict';
// An app's page (app://<cmd>/) without "net" sends nothing out by itself: its rules (csp in apps-main.js) keep it from the
// network, and this from what they don't cover, an address with its data in it that it goes to, opens, reloads itself
// to or downloads. What the user clicks opens as ever: a click, a tap, Enter or Space lets one address out
// (not while they type: a page would send each word as it's written).
// (src/there.js uses it too: an app's page shown on another Mac.)
const CLICK_MS = 5000; // as long as Chromium itself counts a click for (a link may come after a call to its functions)

// The app an address is of. (blob: a page it made itself.)
const appOf = (url) => { const m = /^(?:blob:)?app:\/\/([a-z0-9-]+)(?:[/?#]|$)/i.exec(String(url || '')); return m ? m[1].toLowerCase() : ''; };

const nets = new WeakMap(); // session → the apps whose page came with "net", as its rules say
function served(ses, url, rules) {
  const cmd = appOf(url);
  if (!ses || !cmd) return;
  if (!nets.has(ses)) nets.set(ses, new Set());
  if (/connect-src[^;]* https:/.test(String(rules || ''))) nets.get(ses).add(cmd); else nets.get(ses).delete(cmd);
}
const hasNet = (ses, cmd) => !!(nets.get(ses) && nets.get(ses).has(cmd));
const far = new WeakSet(); // sessions with another Mac's pages: this Mac's own apps say nothing about those there
let sends = () => true; // (ses, cmd) → that app may have "net", also when it isn't open yet. One nobody here knows: yes

const clicks = new WeakMap(); // session → app → { at, url: what it let out }
const typing = new WeakSet(); // pages where the user has typed since their last click or Tab: Enter and Space are part of the text
const born = new WeakMap(); // a window an app's page opened → the app, until it shows a page of its own
const shut = new WeakSet(); // pages nobody sees: nobody clicks there
const said = new WeakMap(); // page → what was held back last (one that keeps trying is told once)
let held = () => {};

// The app whose page wc shows ('' when it's another page).
function shows(wc) {
  let o = '';
  try { o = wc.mainFrame.origin; } catch (e) { /* closing */ }
  return appOf(wc.getURL()) || appOf(o) || born.get(wc) || '';
}
// It shows an app's page without "net".
const closed = (wc) => { const cmd = shows(wc); return !!cmd && !hasNet(wc.session, cmd); };
// Who asked for it. A frame may have no address and no origin (sandboxed), or be gone already: then the page it's in counts.
function asker(wc, frame) {
  for (const f of [() => frame.origin, () => frame.url, () => frame.top.origin]) { try { const c = appOf(f()); if (c) return c; } catch (e) { /* gone */ } }
  return shows(wc);
}
// Stays in Pylon: its own pages, Pylon's, and an app's that can't send either. (away: Pylon's page that opens a website.)
function inside(ses, cmd, url) {
  const to = appOf(url);
  if (to) return to === cmd || !sends(ses, to);
  return /^about:/i.test(url) || (/^browser:/i.test(url) && !/^browser:\/\/away(?:[/?#:]|$)/i.test(url));
}
// May this page go there, or open it?
function may(wc, url, frame) {
  url = String(url || 'about:blank');
  const cmd = asker(wc, frame), ses = wc.session;
  if (!cmd || hasNet(ses, cmd) || inside(ses, cmd, url)) return true;
  const c = !shut.has(wc) && clicks.get(ses) && clicks.get(ses).get(cmd);
  // (The same address again: a new tab asks once more as it goes there.)
  if (c && Date.now() - c.at < CLICK_MS && (!c.url || c.url === url)) { c.url = url; return true; }
  let where = '';
  try { const u = new URL(url); where = u.host || u.protocol; } catch (e) { /* no address */ }
  const was = said.get(wc);
  if (!was || was.where !== where || Date.now() - was.at > 2000) { said.set(wc, { where, at: Date.now() }); held(wc, cmd, where.slice(0, 100)); }
  return false;
}
// child: a window that one opened. Until it has a page of its own, it's still the app's.
function opened(wc, child) {
  const cmd = shows(wc);
  if (!cmd) return;
  born.set(child, cmd);
  child.on('did-navigate', (e, url) => { if (/^(https?|browser|made):/i.test(url)) born.delete(child); });
}

const isPress = (i) => (/^(mouseDown|mouseUp)$/.test(i.type) ? i.button !== 'right' : i.type === 'gestureTap' || i.type === 'touchEnd');
const keyOf = (i) => (/^(rawKeyDown|keyDown)$/.test(i.type) ? String(i.key || i.code || '') : '');
// By the keys and not by what has the focus: a page can move that, or listen without a text field. (Process, Dead:
// a letter still being put together, as in Japanese or é.)
function isClick(wc, i) {
  const key = keyOf(i);
  if (isPress(i) || key === 'Tab') typing.delete(wc);
  else if ((key.length === 1 && key !== ' ') || /^(Process|Dead|Unidentified)$/.test(key)) typing.add(wc);
  return isPress(i) || (/^(Enter| |Space)$/.test(key) && !typing.has(wc));
}
// told(wc, cmd, where): something was held back. net(ses, cmd): has that app "net"?
function watch(app, told, net) {
  held = told;
  sends = (ses, cmd) => far.has(ses) || hasNet(ses, cmd) || net(ses, cmd);
  app.on('web-contents-created', (e, wc) => {
    wc.on('input-event', (ev, i) => {
      if (!i || !isClick(wc, i)) return;
      const cmd = shows(wc);
      if (!cmd) return;
      const ses = wc.session, m = clicks.get(ses) || new Map();
      clicks.set(ses, m);
      const was = m.get(cmd), now = Date.now();
      // (Letting go is the same click as pressing.)
      if (i.type === 'mouseUp' && was && was.url && was.down) { was.down = false; return; }
      m.set(cmd, { at: now, url: '', down: i.type === 'mouseDown' });
    });
    // Links, scripts, reloads to an address, downloads and other apps' addresses all come by here, in new windows too.
    wc.on('will-frame-navigate', (ev) => { if (!may(wc, ev.url, ev.initiator)) ev.preventDefault(); });
  });
}

module.exports = { watch, served, may, opened, unseen: (wc) => shut.add(wc), closed, typed: (wc) => typing.add(wc), away: (ses) => far.add(ses), isAway: (ses) => far.has(ses) };
