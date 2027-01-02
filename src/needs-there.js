'use strict';
// How many things wait for the user on a Pylon that isn't shown here: another Mac of theirs, or theirs in the cloud. Only the
// number comes, never a word of what it is. No connection is open for it and nothing is drawn there: a sealed note is passed each
// time the number changes, at the place on the relay the two have anyway (link.js), and one is asked for now and then, which is
// how it shows that the other is off. An older Pylon never answers: that's 0 too.
const { EventEmitter } = require('events');
const { Link, Room, seals: S } = require('./link');

const AGAIN = 5 * 60000, WAIT = 15000;
// Each note has a key of its own, from the two's key and what it begins with.
const shut = (key, what, o) => { const r = S.b64u(S.rand(12)); return { r, d: S.seal(S.derive(S.un(key), r, `pylon ${what}`), 1, JSON.stringify(o)) }; };
const opened = (key, what, m) => { const d = S.open(S.derive(S.un(key), String(m.r || ''), `pylon ${what}`), 1, m.d); try { return d && JSON.parse(d.toString()); } catch (e) { return null; } };

// The side that has them: answers a device, and says it when the number changed, to one that asked lately.
class Tells {
  constructor(key, room) {
    this.key = key; this.room = room; this.n = null; this.said = null; this.asked = 0; this.at = 0;
    room.on('note', (m) => { if (m.t === 'needs?' && !Link.asleep && opened(key, 'needs?', m)) { this.asked = Date.now(); this.say(m.r); } });
  }
  now(n) { this.n = n; if (n !== this.said && Date.now() - this.asked < 2 * AGAIN + WAIT) this.say(''); }
  say(re) {
    if (this.n === null) return;
    this.said = this.n; this.at = Math.max(Date.now(), this.at + 1);
    // (As long whatever the number is, and whether it was asked for: the relay can't tell them apart.)
    const o = { n: String(Math.min(this.n, 9999)).padStart(4, '0'), at: this.at, re: re || S.b64u(S.rand(12)) };
    this.room.post({ t: 'needs', ...shut(this.key, 'needs', o) }).catch(() => {});
  }
}

// The side that wants to know. 'change' (n).
class Asks extends EventEmitter {
  // h: the Pylon, as devices.js keeps it.
  constructor(h, o = {}) {
    super();
    this.key = h.key; this.n = 0; this.at = 0; this.o = { again: AGAIN, wait: WAIT, ...o };
    this.room = new Room(h.relay, h.room);
    this.room.on('up', () => this.ask());
    this.room.on('down', () => { clearTimeout(this.t); this.t = setTimeout(() => this.is(0), this.o.wait); });
    this.room.on('gone', () => this.is(0));
    this.room.on('note', (m) => {
      if (m.t === 'back') { if (Date.now() - (this.asked || 0) > 1000) this.ask(); return; } // (that Pylon opened again)
      if (m.t !== 'needs') return;
      const a = opened(this.key, 'needs', m);
      // One kept back and passed on later is no news: it's the answer, or newer than the last.
      if (!a || (a.re !== this.re && !(a.at > this.at))) return;
      if (a.re === this.re) { this.re = ''; this.later(); }
      this.at = a.at; this.is(Number(a.n) || 0);
    });
    this.room.listen();
  }
  ask(second) {
    const m = shut(this.key, 'needs?', { at: Date.now() });
    this.re = m.r; this.asked = Date.now();
    this.room.post({ t: 'needs?', ...m }).catch(() => {});
    clearTimeout(this.t);
    this.t = setTimeout(() => { if (!second) { this.ask(true); return; } this.is(0); this.later(); }, this.o.wait);
  }
  later() { clearTimeout(this.t); this.t = setTimeout(() => { if (this.room.up) this.ask(); }, this.o.again); }
  // This Mac was asleep: what was open may be dead.
  woke() { this.room.soon(true); }
  is(n) { if (n === this.n) return; this.n = n; this.emit('change', n); }
  end() { clearTimeout(this.t); this.room.end(); this.removeAllListeners(); }
}

module.exports = { Tells, Asks };
