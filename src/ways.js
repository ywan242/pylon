'use strict';
// The two ways a link's notes go (src/link.js): over the relay, where every connection begins, and straight to the other device
// once that's there (ui/direct-peer.js). Both carry the same sealed, numbered notes, and each side takes them from either: what
// went one way and didn't get there goes the other, and what comes twice counts once. So nobody sees which is in use.
//
// The side that comes offers, the home answers, both inside the link: the relay sees neither's words nor addresses. An older
// Pylon or phone never says it can (`had`, dw), and all stays on the relay.
const STUCK_MS = 2000; // sent straight, not said to have come, and nothing moved: that way is over
const HELD_MS = 1500; // looked no more often than this: the device stood still (a page out of sight looks once a second)
// It costs a Mac a page out of sight (some 90 MB), so it's there while there's much to carry: from this much in a minute (another
// Mac's Pylon opened, a website shown), until there was less than a little in every minute for a while.
const WORTH = 200 * 1024, LITTLE = 30 * 1024, MINUTE = 60000, CALM_MS = 180000;
const AGAIN = [4000, 15000, 60000, 300000], SAME_MS = 600000;

// What makes a direct connection, where there's one to be had: set by src/main.js on a Mac and by the phone's app.
let make = null;
const use = (fn) => { make = fn; };
// Where a device learns its own address from outside: the relay's own machine, on two ports (ui/direct-peer.js says why).
const stunOf = (relay) => [3478, 3479].map((p) => `stun:${new URL(relay).hostname}:${p}`);

class Ways {
  constructor(link) { this.l = link; this.p = null; this.on = false; this.can = false; this.tries = 0; this.n = 0; this.ended = false; this.moved = 0; this.from = 0; this.sum = 0; this.busy = 0; }
  says() { return make ? { dw: 1 } : {}; }
  up() { return this.on || this.l.room.up; }
  // The other side said what it can, on a new connection or again.
  hears(h) { this.can = !!h.dw; this.start(); }
  // What went or came, either way.
  count(n) {
    const t = Date.now();
    if (t - this.from > MINUTE) { this.from = t; this.sum = 0; }
    this.sum += n;
    if (this.sum > LITTLE) this.busy = t;
    this.start();
  }
  worth() { return this.sum >= WORTH && Date.now() - this.from <= MINUTE; }
  start() { if (this.can && !this.l.home && !this.p && !this.timer && this.worth()) this.try(); }
  post(o) { return this.on ? this.p.send(JSON.stringify(o)) : this.l.room.post(o); }

  peer() {
    const n = ++this.n, mine = (fn) => (x) => { if (this.n === n && !this.ended) fn(x); };
    return make({ stun: stunOf(this.l.room.base), who: this.l.who, offers: !this.l.home,
      open: mine(() => { this.on = true; this.tries = 0; this.moved = this.busy = this.looked = Date.now(); clearInterval(this.watch); this.watch = setInterval(() => this.look(), 500); this.l.emit('way', 'direct'); this.l.flush(); }),
      note: mine((s) => { this.moved = Date.now(); this.l.heardBy(s); }), moved: mine(() => { this.moved = Date.now(); }), over: mine(() => this.fell()) });
  }
  async try() {
    clearTimeout(this.timer); this.timer = null;
    if (this.ended || this.p || !make || !this.can || !this.l.isOpen) return;
    let why = '';
    const p = this.p = this.peer();
    try {
      const d = await p.offer();
      if (this.p !== p) return;
      if (d.no) why = d.no; else this.l.send({ dw: { o: d.sdp, m: d.more, k: this.n } });
      this.k = this.n;
    } catch (e) { why = 'failed'; }
    if (why && this.p === p) { this.drop(why); this.later(why); }
  }
  // What the other side says of it, inside the link.
  async got(d) {
    if (!make || this.ended || !d || typeof d !== 'object') return;
    if (this.l.home && typeof d.o === 'string') {
      this.drop('anew'); // (its one before, if there was any: they begin anew)
      const p = this.p = this.peer();
      const a = await p.answer({ sdp: d.o, more: d.m }).catch(() => ({ no: 'failed' }));
      if (this.p !== p && !a.no) return;
      if (a.no && this.p === p) this.drop(a.why || a.no);
      this.l.send({ dw: a.no ? { no: a.no, k: d.k } : { a: a.sdp, m: a.more, k: d.k } });
    } else if (!this.l.home && this.p && d.k === this.k && !this.on && (d.a || d.m || d.no)) {
      const p = this.p, r = await p.take(d.no ? { no: String(d.no) } : { sdp: String(d.a || ''), more: d.m }).catch(() => ({ no: 'failed' }));
      if (r.no && (this.p === p || !this.p)) { this.drop(r.why || r.no); this.later(r.no); }
    } else if (d.rest && this.l.home) this.drop('rest');
    else if (!this.l.home && d.off && !this.on && !this.p) this.soon();
  }
  // Something went straight and isn't said to have come: on a slow line it still moves; else it goes over the relay.
  look() {
    const S = this.l.S, t = Date.now(), held = t - this.looked > HELD_MS;
    this.looked = t;
    if (held) this.moved = t; // (this device itself stood still, as at its start: what came meanwhile isn't read yet)
    if (S && t - this.moved > STUCK_MS) for (const x of S.sent.values()) if (x.at && x.straight && t - x.at > STUCK_MS) { this.fell('cut'); return; }
    // Little to carry for a while: the other side is told, and closes it.
    if (!this.l.home && t - this.busy > CALM_MS && !this.rests) { this.rests = true; this.l.send({ dw: { rest: 1 } }); }
  }
  // That way is over: all that went by it and isn't said to have come goes again. The network may have changed, so the relay's
  // stream is asked too.
  fell(why) {
    const was = this.on, rests = this.rests;
    this.drop(why);
    if (rests) { this.l.again(0); return; }
    if (was) { this.l.emit('way', 'relay'); if (this.l.home) this.l.send({ dw: { off: 1 } }); this.l.again(0); this.l.now(true, true); }
    this.later('');
  }
  // (Why goes to whoever made it, for Pylon's log: src/comings.js.)
  drop(why) { const p = this.p; this.p = null; this.on = this.rests = false; this.n++; clearInterval(this.watch); if (p) p.end(why); }
  later(why) {
    clearTimeout(this.timer); this.timer = null;
    if (this.l.home || this.ended) return;
    this.timer = setTimeout(() => { this.timer = null; this.start(); }, why === 'same' ? SAME_MS : AGAIN[Math.min(this.tries++, AGAIN.length - 1)]);
    if (this.timer.unref) this.timer.unref();
  }
  // Another network: what didn't work may now.
  soon() { this.tries = 0; if (!this.l.home && !this.p && this.can) { clearTimeout(this.timer); this.timer = setTimeout(() => { this.timer = null; this.start(); }, 1000); } }
  lost() { this.drop('link'); clearTimeout(this.timer); this.timer = null; this.can = false; }
  end() { this.ended = true; this.lost(); }
}
module.exports = { Ways, use, stunOf };
