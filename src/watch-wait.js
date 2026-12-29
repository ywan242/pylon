'use strict';
// When a watch (src/watch.js) finds the user signed out, or its key refused: nobody is there to ask, so the
// user is told once and waited for, for as long as it takes; then the watch looks again by itself.
// The wait is the agent's whose watch it is (its card, in Needs you and on the phone, and one message), or the
// connection's when there's none. It's kept on the watch, so that a restart brings the card back, not the message:
// watch.out = { at, kind: 'signin' | 'key' | 'server', told, stopped (the user said no), looked (no page of the site asks for a sign-in) }.

// o: conns, owner(conn) → the agent whose watch it is, or null; tell(conn, agent, kind) the one message;
// wait(conn, kind, { agent, signal, still, asked }) → 'in', 'other' (in, as another account than before), 'stop', 'fine' (they are signed in), 'shut' (they seem not to
// be, and no page asks) or '' (not now); asked() once the card is there; run(conn, why) the watch, again
function makeWatchWaits(o) {
  const open = new Map(); // connection id → { agent, stop() }
  const outOf = (id) => { const c = o.conns.get(id); return (c && c.watch && c.watch.out) || null; };
  function mark(id, m) {
    const c = o.conns.get(id);
    if (!c || !c.watch) return;
    const W = Object.assign({}, c.watch);
    if (m) W.out = Object.assign({}, W.out, m); else delete W.out;
    o.conns.update(id, { watch: W });
  }
  // A look was refused. maybe: the site didn't say why, so its pages are asked.
  async function refused(id, kind, maybe) {
    const c = o.conns.get(id);
    if (!c || !c.watch) return;
    if (!outOf(id)) mark(id, { at: Date.now(), kind });
    else if (outOf(id).kind !== kind) mark(id, { kind });
    const m = outOf(id);
    // (looked: its pages would only be loaded again, every few minutes, to say the same.)
    if (!c.watch.on || open.has(id) || m.stopped || (m.looked && maybe)) return;
    const agent = o.owner(c), off = new AbortController(), w = { agent: agent ? agent.id : '', stop: () => off.abort() };
    const told = (k) => { const n = outOf(id); if (!n || n.told) return; mark(id, { told: Date.now() }); o.tell(o.conns.get(id), agent, k); };
    open.set(id, w);
    let r = '';
    try { r = await o.wait(c, kind, { agent, signal: off.signal, still: !!m.told, asked: () => told(kind) }); }
    catch (e) { console.error('Watch, waiting:', e.message); }
    finally { open.delete(id); }
    if (off.signal.aborted || !outOf(id)) return;
    if (r === 'stop') mark(id, { stopped: true });
    else if (r === 'fine') mark(id, { looked: true });
    else if (r === 'shut') { mark(id, { looked: true }); told('shut'); }
    else if (r === 'in') { mark(id, null); again(id); }
    // Another account's things aren't new to anyone: a first look again, which only remembers them.
    else if (r === 'other') { const n = o.conns.get(id); mark(id, null); o.conns.update(id, { watch: Object.assign({}, o.conns.get(id).watch, { seen: [], last: null }) }); o.tell(n, agent, 'other'); again(id); }
  }
  function again(id) { const c = o.conns.get(id); if (c && c.watch && c.watch.on) o.run(c, 'signed in'); }
  return {
    refused,
    // A look went through: whatever was open is over. called: it was answered by the site, so its sign-in or key works.
    worked(id, called) {
      const w = open.get(id), c = o.conns.get(id);
      if (w) w.stop();
      if (outOf(id)) mark(id, null);
      if (called && c && c.state === 'needs') o.conns.setState(id, { state: 'ok', note: { api: 'Key works', ssh: 'Session open' }[c.kind] || 'Signed in' });
    },
    // The connection was removed: its card goes too.
    gone(id) { const w = open.get(id); if (w) w.stop(); },
    // Whether a look has to wait for the user. Its watch turned off, or its agent gone: that wait ends (the next look begins its own).
    waiting(c) {
      const w = open.get(c.id);
      if (!w) return false;
      const a = c.watch && c.watch.on && c.watch.out ? o.owner(c) : undefined;
      if (a !== undefined && (a ? a.id : '') === w.agent) return true;
      w.stop();
      return false;
    },
    // Signed in some other way (on its page, for another agent). While a sign-in's card is open its own wait sees that.
    signedIn(c) { const m = outOf(c.id); if (m && (m.kind !== 'signin' || !open.has(c.id))) again(c.id); },
    // As Pylon starts: the cards that were open.
    start() { for (const c of o.conns.list()) { const m = c.watch && c.watch.on && c.watch.out; if (m && m.told && !m.stopped && !m.looked) refused(c.id, m.kind); } },
    open: (id) => open.has(id),
  };
}

// What its agent is told, once. There's nothing for it to do, but where only it can find the page.
function wordsOf(name, kind) {
  if (kind === 'other') return { text: `Pylon: signed in to ${name} as another account, so its watch starts afresh.`,
    full: `[From Pylon, not the user] The user signed in to ${name} as another account than before. Your watch on it goes on with that one: what's there now is taken as seen, and nothing of it was sent to you. If your watch was about the other account, say so to the user in a line.` };
  const text = kind === 'key' ? `Pylon: ${name} refused its key, so its watch waits.` : kind === 'shut' ? `Pylon: ${name} no longer answers its watch: its sign-in has probably run out.` : `Pylon: signed out of ${name}, so its watch waits for a sign-in.`;
  const what = kind === 'key' ? `${name} refused its key while your watch on it ran. The user has a card for a new one`
    : kind === 'shut' ? '' : `The sign-in to ${name} ran out while your watch on it ran. The user has a card for it`;
  const full = kind === 'shut'
    ? `[From Pylon, not the user] ${name} refuses what your watch on it reads, as if its sign-in had run out, but none of its pages asks for one. If it has a sign-in page of its own, open that (pyl web <conn> open <address>): the user is asked there, and the watch goes on by itself once they're in. If the watch's function is what's wrong, fix it.`
    : `[From Pylon, not the user] ${what}, and the watch goes on by itself after, with what it missed. Nothing for you to do: don't ask them too, and don't try it meanwhile. You aren't told again for this one.`;
  return { text, full };
}

module.exports = { makeWatchWaits, wordsOf };
