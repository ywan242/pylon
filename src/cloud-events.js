'use strict';
// What happens to the things an agent ordered at Pylon's cloud, for that agent (docs/ACCOUNT.md): one nears the end of its tier,
// moved to the next, or needs one it may not have, which is put to the user at a card too. Cloud is asked only while signed in,
// and only once this Pylon ordered something: one call that waits there until there's news or, where Cloud keeps none open, one as
// often as it says (again_ms). In the file: the last one heard, whose each thing is, the cards still open, and what nobody was there
// to hear. So each is told once, and a card is there again after Pylon reopens. The one that ordered is archived: its lead hears it,
// else another agent (hears), and the card is there.
const crypto = require('crypto');
const KEEP = require('./keep');
const { wait } = require('./cloud');
const { told } = require('./cloud-words');
const PYLON = require('./cloud-pylon-cmd');
const PROJECT = require('./cloud-project-cmd');

const WAITS = 25; // seconds (a call of account.js ends after 30)
const EARLY = 5000; // ms: an answer without news that came sooner than this didn't wait for any
const SOON = 1000, LATE = 10 * 60000; // ms: again_ms is taken within these
const FOR_AGENTS = ['near_tier', 'tier', 'move_stopped', 'tier_full', 'held', 'data_goes_soon', 'confirm', 'backup_failed', 'restore_failed', ...PYLON.HEARS, ...PROJECT.HEARS];

class Events {
  // o: { account, cloud, asks: cloud-asks.js's, file, tell(task, { text, full }),
  //   hears(task): who hears what that one ordered → { task, by: the name of the one that ordered, when it's another }, null: there's no agent at all, look(): open cards look again,
  //   also(): they're wanted without an agent's order, heard(e): each one ({ what: 'missed' }: some were; → true: a command waits for it, so its agent isn't told): cloud-pylon.js's; rest: ms after no answer (tests) }
  constructor(o) {
    this.o = o; this.hears = o.hears || ((task) => ({ task })); this.on = ''; this.early = []; this.full = new Set();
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
    const mine = this.early.filter((x) => x.id === id);
    this.early = this.early.filter((x) => x.id !== id);
    for (const e of mine) this.take(me, e);
    this.look();
  }
  wanted(me) { return (!!me && Object.keys(me.of).length > 0) || (!!this.o.also && this.o.also()); }
  // Signed in or out, or the first order: listens, or stops. Called as often as anything of the account changes.
  look() {
    const k = this.who(), on = k && this.o.account.where().cloud && this.wanted(this.all[k]) ? k : '';
    if (on === this.on) return;
    if (this.stop) this.stop.abort();
    this.on = on; this.stop = null;
    if (!on) return;
    this.stop = new AbortController();
    this.all[on] = this.all[on] || { of: {}, stops: {} };
    this.listen(this.all[on], this.stop.signal).catch((e) => { if (e.word !== 'stopped') console.error('The cloud’s events:', e.message); if (this.on === on) this.on = ''; });
  }
  async listen(me, signal) {
    for (const e of Object.values(me.stops)) this.again(me, e);
    while (!signal.aborted && this.wanted(me)) {
      this.late(me);
      const began = Date.now(); let none = false;
      try {
        const r = await this.o.cloud.get('cloud', 'events', { after: me.n || 0, wait: WAITS }, { signal }), l = r.events || [];
        if (signal.aborted) return;
        for (const e of l) { this.take(me, e); me.n = e.n; this.save(); }
        none = !l.length;
        if (r.again_ms > 0) { await wait(Math.min(Math.max(r.again_ms, SOON), LATE), signal).catch(() => {}); continue; }
      } catch (e) {
        if (signal.aborted || e.word === 'stopped') return;
        if (e.word === 'signed_out') { this.on = ''; return; } // (signing in again begins it anew)
        // (The new number only once what was missed is told: no answer to that, and it's looked at again.)
        if (e.word === 'too_old' && await this.missed(me, signal).then(() => true, () => false)) { none = true; me.n = (e.needs || {}).last || 0; this.save(); } else await wait(this.o.rest || 60000, signal).catch(() => {});
      }
      if (none && Date.now() - began < EARLY) await wait(this.o.rest || EARLY, signal).catch(() => {}); // (not hundreds of calls a second)
    }
    if (!signal.aborted) this.on = ''; // (nothing of this Pylon's is left there)
  }
  take(me, e) {
    const waited = !!this.o.heard && this.o.heard(e) === true;
    if (e.what === 'state' && ['gone', 'failed'].includes(e.state)) { delete me.of[e.id]; delete me.stops[e.id]; this.drop(me, (x) => x.id === e.id); }
    if (e.what === 'tier') this.drop(me, (x) => x.id === e.id && x.what === 'move_stopped'); // (it moved after all)
    const task = me.of[e.id];
    this.o.look(); // (a card that waits for just this is done now, not in a minute)
    if (!FOR_AGENTS.includes(e.what)) return;
    if (!task) { this.early = [...this.early, e].slice(-50); return; } // (an order's answer may come after its first news)
    // (What the end of the top tier leads to was said with it.)
    if (e.what === 'tier_full') this.full.add(e.id); else if (e.what === 'held' && this.full.delete(e.id) && e.held) return;
    if (!waited) this.say(me, e);
  }
  say(me, e) {
    const to = this.hears(me.of[e.id]);
    if (!to) { this.drop(me, (x) => x.id === e.id && x.what === e.what); me.left = [...(me.left || []), e].slice(-50); delete me.stops[e.id]; this.save(); return; }
    const asked = ['move_stopped', 'confirm'].includes(e.what) && this.card(me, e, to.task), own = [PYLON, PROJECT].find((x) => x.HEARS.includes(e.what)), words = own ? own.told(e, to.by) : told(e, !!asked, to.by);
    if (words) this.o.tell(to.task, words);
  }
  // No agent was there to hear it: told once there is one.
  late(me) {
    const l = me.left || [];
    if (!l.length || !this.hears(me.of[l[0].id])) return;
    me.left = []; this.save();
    for (const e of l) this.say(me, e);
  }
  drop(me, which) { if (me.left) me.left = me.left.filter((x) => !which(x)); }
  // A card that was there already: back, or with another agent by now, which then hears of it too.
  again(me, e) {
    const to = this.hears(me.of[e.id]);
    if (to && [e.at, me.of[e.id]].includes(to.task)) this.card(me, e, to.task); else this.say(me, e);
  }
  // It needs a tier it may not have, or the bank wants its payment confirmed: the user's to settle, until it's settled or they say Not now.
  // at: the conversation it's in. That one archived meanwhile: it goes to the next.
  card(me, e, at) {
    const k = this.on, it = this.o.asks.about(e, (x) => (e.what === 'confirm' ? !x.confirm : !x.move_stopped || x.move_stopped.tier !== (e.next_tier || {}).tier));
    const gone = () => it.lost() || this.who() !== k || (!!me.of[e.id] && (this.hears(me.of[e.id]) || {}).task !== at), w = e.what === 'confirm' ? this.o.asks.bank({ task: at }, e, it.ready, gone, true) : this.o.asks.move(at, e, it.ready, gone), s = { ...e, at };
    if (!w) return false;
    me.stops[e.id] = s; this.save();
    w.then((how) => {
      if (me.stops[e.id] !== s) return;
      if (how !== 'gone' || it.lost()) { delete me.stops[e.id]; this.save(); } else if (this.on === k && this.who() === k) this.again(me, s);
    }, (x) => console.error('A move’s card:', x.message));
    return true;
  }
  // Too long away: Cloud no longer has the events since. What still stands in the way of something is told from how it is now.
  async missed(me, signal) {
    if (this.o.heard) this.o.heard({ what: 'missed' });
    const found = []; // (told once all of it is known: what fails halfway is looked at again, and nothing twice)
    const { resources: l } = await this.o.cloud.get('cloud', 'list', {}, { signal });
    for (const r of l.filter((x) => me.of[x.id] && x.move_stopped && !me.stops[x.id])) {
      const x = await this.o.cloud.get('cloud', 'show', { name: r.name }, { signal }), s = x.move_stopped;
      if (!s) continue;
      const over = s.why !== 'limit_reached' ? [] : (await this.o.asks.limits({ signal })).filter((y) => y.jkt === (x.ordered_by || {}).jkt && (!y.agent || y.agent === x.ordered_by.agent) && y.limit_micros !== null)
        .map((y) => ({ limit: y, missing_micros: y.used_micros - x.month_micros + s.month_micros - y.limit_micros })).filter((y) => y.missing_micros > 0);
      found.push({ what: 'move_stopped', id: x.id, name: x.name, tier: x.tier, next_tier: { tier: s.tier, month_micros: s.month_micros }, why: s.why, needs: over[0], until: s.date, then: x.when_full === 'nothing_new' ? 'nothing_new' : 'paused' });
    }
    for (const e of found) this.take(me, e);
  }
}

module.exports = { Events };
