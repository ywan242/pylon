'use strict';
// What happens to the things an agent ordered at Pylon's cloud, for that agent (docs/ACCOUNT.md): one nears the end of its tier,
// moved to the next, or needs one it may not have, which is put to the user at a card too. Cloud is asked only while signed in,
// and only once this Pylon ordered something: one call that waits there until there's news. In the file: the last one heard, whose
// each thing is, and the cards still open. So each is told once, and a card is there again after Pylon reopens.
const crypto = require('crypto');
const KEEP = require('./keep');
const { wait } = require('./cloud');
const { told } = require('./cloud-words');

const WAITS = 25; // seconds (a call of account.js ends after 30)
const FOR_AGENTS = ['near_tier', 'tier', 'move_stopped', 'tier_full', 'held', 'data_goes_soon'];

class Events {
  // o: { account, cloud, asks: cloud-asks.js's, file, tell(task, { text, full }): false when that agent is gone, look(): open cards look again, rest: ms after no answer (tests) }
  constructor(o) {
    this.o = o; this.on = ''; this.early = []; this.full = new Set();
    this.all = KEEP.readJson(o.file, {}, (v) => !!v && typeof v === 'object' && !Array.isArray(v));
  }
  who() { const i = this.o.account.in(); return i ? crypto.createHash('sha256').update(JSON.stringify([i.iss, i.sub])).digest('base64url') : ''; }
  save() { KEEP.writeJson(this.o.file, this.all, { mode: 0o600 }); }
  // That conversation ordered it: it's the one to hear of it.
  ordered(id, task) {
    const k = this.who();
    if (!k || !id) return;
    const me = this.all[k] = this.all[k] || { of: {}, stops: {} };
    me.of[id] = task; this.save();
    for (const e of this.early.filter((x) => x.id === id)) this.take(me, e);
    this.look();
  }
  // Signed in or out, or the first order: listens, or stops. Called as often as anything of the account changes.
  look() {
    const k = this.who(), on = k && this.o.account.where().cloud && this.all[k] && Object.keys(this.all[k].of).length ? k : '';
    if (on === this.on) return;
    if (this.stop) this.stop.abort();
    this.on = on; this.stop = null;
    if (!on) return;
    this.stop = new AbortController();
    this.listen(this.all[on], this.stop.signal).catch((e) => { if (e.word !== 'stopped') console.error('The cloud’s events:', e.message); if (this.on === on) this.on = ''; });
  }
  async listen(me, signal) {
    for (const e of Object.values(me.stops)) this.card(me, e);
    while (!signal.aborted && Object.keys(me.of).length) {
      try {
        const l = (await this.o.cloud.get('cloud', 'events', { after: me.n || 0, wait: WAITS }, { signal })).events || [];
        if (signal.aborted) return;
        for (const e of l) { this.take(me, e); me.n = e.n; this.save(); }
      } catch (e) {
        if (signal.aborted || e.word === 'stopped') return;
        if (e.word === 'signed_out') { this.on = ''; return; } // (signing in again begins it anew)
        if (e.word === 'too_old') { me.n = (e.needs || {}).last || 0; this.save(); await this.missed(me, signal).catch(() => {}); } else await wait(this.o.rest || 60000, signal);
      }
    }
    if (!signal.aborted) this.on = ''; // (nothing of this Pylon's is left there)
  }
  take(me, e) {
    if (e.what === 'state' && ['gone', 'failed'].includes(e.state)) { delete me.of[e.id]; delete me.stops[e.id]; }
    const task = me.of[e.id];
    this.o.look(); // (a card that waits for just this is done now, not in a minute)
    if (!FOR_AGENTS.includes(e.what)) return;
    if (!task) { this.early = [...this.early, e].slice(-50); return; } // (an order's answer may come after its first news)
    // (What the end of the top tier leads to was said with it.)
    if (e.what === 'tier_full') this.full.add(e.id); else if (e.what === 'held' && this.full.delete(e.id) && e.held) return;
    const asked = e.what === 'move_stopped' && this.card(me, e), words = told(e, !!asked);
    if (words) this.o.tell(task, words);
  }
  // It needs a tier it may not have: the user's to settle, until it's settled or they say Not now.
  card(me, e) {
    const k = this.on, task = me.of[e.id], has = async () => {
      try { const x = await this.o.cloud.get('cloud', 'show', { name: e.name }); return x.id !== e.id || !x.move_stopped || x.move_stopped.tier !== (e.next_tier || {}).tier; } catch (x) { if (x.word === 'not_found') return true; throw x; }
    };
    const w = task && this.o.asks.move(task, e, has, () => this.who() !== k);
    if (!w) return false;
    me.stops[e.id] = e; this.save();
    w.then((how) => { if (how !== 'gone' && me.stops[e.id] === e) { delete me.stops[e.id]; this.save(); } }, (x) => console.error('A move’s card:', x.message));
    return true;
  }
  // Too long away: Cloud no longer has the events since. What still stands in the way of something is told from how it is now.
  async missed(me, signal) {
    const { resources: l } = await this.o.cloud.get('cloud', 'list', {}, { signal });
    for (const r of l.filter((x) => me.of[x.id] && x.move_stopped && !me.stops[x.id])) {
      const x = await this.o.cloud.get('cloud', 'show', { name: r.name }, { signal }), s = x.move_stopped;
      if (!s) continue;
      const over = s.why !== 'limit_reached' ? [] : (await this.o.asks.limits({ signal })).filter((y) => y.jkt === (x.ordered_by || {}).jkt && (!y.agent || y.agent === x.ordered_by.agent) && y.limit_micros !== null)
        .map((y) => ({ limit: y, missing_micros: y.used_micros - x.month_micros + s.month_micros - y.limit_micros })).filter((y) => y.missing_micros > 0);
      this.take(me, { what: 'move_stopped', id: x.id, name: x.name, tier: x.tier, next_tier: { tier: s.tier, month_micros: s.month_micros }, why: s.why, needs: over[0], until: s.date, then: x.when_full === 'nothing_new' ? 'nothing_new' : 'paused' });
    }
  }
}

module.exports = { Events };
