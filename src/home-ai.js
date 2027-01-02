'use strict';
// The AIs on a rented machine, for the devices of its owner (docs/SERVER-SIGNIN.md, "From the Mac"): is Claude or ChatGPT signed in there, and
// signing one in from here. Asked over the connection (home.js, 'ai'), which only the owner's own Macs have: a guest comes another way.
// It's the same sign-in as the one on that Pylon's pages and on a phone's card (signin-far.js): two who press at once share it.
// Its page's address and the codes go to the Mac that asks for them, and nowhere else: no log, no state, no error's words.
const FAR = require('./signin-far');

// o: { signIns, status(): ai-main's agentStatus, installed(id), outside(fn): not as part of what asked, on: it's a server (tests) }
function makeAi(o) {
  const ids = Object.keys(FAR.NAMES), getting = new Map(), failed = new Map();
  const on = () => (o.on === undefined ? FAR.on : o.on);
  async function look() {
    const st = await o.status(), out = {};
    for (const id of ids) {
      const s = o.signIns[id], x = st[id] || {}, signedIn = !!(x.auth || {}).signedIn;
      const going = getting.has(id) || (!!s.busy && !s.quiet);
      out[id] = { signedIn, installed: !!x.found, going, way: s.way || '', page: going && !!s.url, note: going ? s.note || '' : '', checking: going && !!s.checking, said: going || signedIn ? '' : failed.get(id) || s.said || FAR.SAID[s.end] || '' };
    }
    return out;
  }
  async function begin(id, mine) {
    const r = await o.installed(id);
    if (!r.ok) { failed.set(id, String(r.message || 'It didn’t install.')); return; }
    if (getting.get(id) !== mine) return; // (cancelled while it was installed)
    if (r.installing) return; // (another press is signing in already)
    const b = await o.signIns[id].start(false, true); // (pressed: if its code runs out, it says so)
    if (!b.ok) failed.set(id, String(b.message || 'It didn’t start.'));
  }
  // a: { do: 'look' } → { claude, codex }: { signedIn, installed, going, way, page: its page can be opened, note, checking, said }
  //   { do: 'start', id }: begins (installed first when it isn't there), { do: 'page', id } → { url, type } once there, { do: 'code', id, code } → { took }, { do: 'cancel', id }
  return async function answer(a) {
    if (!on()) return { takes: false };
    const id = String(a.id || ''), s = o.signIns[id];
    if (a.do === 'look') return { takes: true, ais: await look() };
    if (!ids.includes(id) || !s) throw new Error('No such AI.');
    if (a.do === 'start') {
      failed.delete(id);
      if (!getting.has(id)) { const mine = {}; getting.set(id, mine); o.outside(() => begin(id, mine)).catch(() => failed.set(id, 'It didn’t start. Try again.')).finally(() => { if (getting.get(id) === mine) getting.delete(id); }); }
      return { takes: true };
    }
    if (a.do === 'page') return { takes: true, going: getting.has(id) || !!s.busy, url: (s.busy && s.url) || '', type: (s.busy && s.type) || '' };
    if (a.do === 'code') return { takes: true, took: s.code(String(a.code || '').slice(0, 2000)) };
    if (a.do === 'cancel') { getting.delete(id); if (!s.quiet) s.cancel(); return { takes: true }; }
    throw new Error('Not a question of this.');
  };
}

module.exports = { makeAi };
