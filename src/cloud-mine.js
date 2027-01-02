'use strict';
// All the user has at Pylon's cloud, for Settings (docs/ACCOUNT.md, "In Settings"): each thing with its health and fee, the next
// bill, the card, earlier bills and the limit. What a screen shows is view(), what it does is act(). Only a person changes the card
// and the limit, on Payment's page in their browser. What's true is always asked: Cloud's events only say when to look again.
// Payment is asked only once something was bought: its first call makes an account there, which sets the day of the bills.
const crypto = require('crypto');
const KEEP = require('./keep');
const { Refused } = require('./account');

const HOUR = 3600000, FRESH = 10000; // a page that asks gets what was seen this long ago, and no new look
const PAGE = 30 * 60000; // a page of Payment's is good for half an hour
const NEWS = ['missed', 'state', 'health', 'tier', 'tier_at_bill', 'move_stopped', 'held', 'card', 'confirm', 'data_goes_soon', 'ready', 'remove_failed', 'restored'];
const GONE = ['gone', 'failed'];
const UNPAID = ['failed', 'disputed'];
const FIRST = ['pylon', 'project'], place = (r) => (r.state === 'copy' ? 9 : FIRST.includes(r.kind) ? FIRST.indexOf(r.kind) : 5); // (a Pylon, the projects, the rest; what was removed last)

class Mine {
  // o: { account, cloud, asks: cloud-asks.js's, file: who bought something before, tell(): look again, title(r): its name here ('' none), opens(r), back(r), order: the commands that open its page, bring it back ('' none) and order a Pylon, mac(): this Mac's name, polls, hour: ms (tests) }
  constructor(o) {
    this.o = o; this.bought = KEEP.readJson(o.file, {}, (v) => !!v && typeof v === 'object' && !Array.isArray(v));
    this.me = ''; this.looking = null; this.next = null; this.timer = null; this.waits = null; this.clear();
  }
  clear() { this.at = 0; this.tried = 0; this.down = ''; this.things = []; this.offer = null; this.bill = null; this.limits = null; this.bills = new Map(); }
  who() { const i = this.o.account.in(); return i && this.o.account.where().cloud && this.o.account.where().payment ? crypto.createHash('sha256').update(JSON.stringify([i.iss, i.sub])).digest('base64url') : ''; }
  // The account changed, or Pylon started.
  changed() {
    const k = this.who();
    if (k === this.me) return;
    this.me = k; this.waits = null; clearTimeout(this.timer); this.clear();
    if (k) this.look(); else this.o.tell();
  }
  heard(e) { if (this.me && NEWS.includes(e.what)) this.look(); }

  /* ---------- Looking ---------- */
  // One look at a time; asked for meanwhile, another follows, and that's the one waited for.
  look() {
    if (this.looking) return this.next = this.next || this.looking.then(() => { this.next = null; return this.look(); });
    this.looking = this.lookNow().finally(() => { this.looking = null; if (!this.next) this.soon(); });
    return this.looking;
  }
  soon() {
    clearTimeout(this.timer);
    if (!this.me) return;
    this.timer = setTimeout(() => this.look(), this.waits ? this.o.polls || 4000 : this.o.hour || HOUR);
    if (this.timer.unref) this.timer.unref();
  }
  async lookNow() {
    const k = this.who(), { cloud } = this.o, here = () => this.who() === k;
    if (!k) return;
    this.tried = Date.now();
    try {
      const got = await cloud.get('cloud', 'list'), l = (got.resources || []).filter((r) => !GONE.includes(r.state)), things = [];
      for (const r of l) things.push(this.needsMore(r) ? { ...r, ...await this.show(r) } : r);
      const offer = l.length ? null : await this.pylonOffer();
      if ((l.length || got.ever) && here() && !this.bought[k]) { this.bought[k] = true; KEEP.writeJson(this.o.file, this.bought, { mode: 0o600 }); } // (ever: something was, and all of it is removed: its bills are still there)
      const [bill, limits] = this.bought[k] ? await Promise.all([cloud.get('payment', 'bills'), cloud.get('payment', 'limits')]) : [null, null];
      if (!here()) return;
      Object.assign(this, { things, offer, bill, limits, at: Date.now(), tried: Date.now(), down: '' });
      this.settled();
    } catch (e) { if (!here()) return; this.down = e.message; this.tried = Date.now(); if (this.waits && Date.now() > this.waits.until) this.waits = null; }
    this.o.tell();
  }
  // The list has no address, nor why something isn't well, nor what comes after its tier.
  needsMore(r) { return ['website', 'project'].includes(r.kind) || (r.state === 'running' && r.health && r.health !== 'ok') || r.used_percent >= 80 || !!r.move_stopped; }
  async show(r) { try { return await this.o.cloud.get('cloud', 'show', { name: r.name }); } catch (e) { if (e.word === 'not_found') return {}; throw e; } }
  async pylonOffer() { return ((await this.o.cloud.get('cloud', 'offers', {}, { open: true })).offers || []).find((x) => x.kind === 'pylon' && (x.tiers || []).length) || null; }

  /* ---------- The limit ---------- */
  // The limits an order of that Pylon counts against, as Payment looks at them: the one all Pylons share whose limit no person set,
  // its own (lowered, it counts beside the shared one), its agent's. → [{ agent, limit (null: none), used }]
  gates(jkt, agent) {
    const L = this.limits || {}, own = (L.limits || []).filter((x) => x.jkt === jkt), me = own.find((x) => !x.agent), its = agent && own.find((x) => x.agent === agent), is = (x) => ({ agent: x.agent || '', limit: x.limit_micros, used: x.used_micros });
    return [L.shared && (!me || me.shared) && is(L.shared), me && is(me), its && is(its)].filter(Boolean);
  }
  // This Pylon's, as a person sees and changes it: the shared one until its own is lower.
  limitHere() { const g = this.gates(this.jkt), me = g[g.length - 1]; return g.length > 1 && me.limit >= g[0].limit ? g[0] : me || null; }
  get jkt() { return (this.o.account.key() || {}).jkt; }
  // What a thing that may not move up needs of the limit: { more, left, limit, to }, or null.
  over(r) {
    const s = r.move_stopped, by = r.ordered_by || {};
    if (!s || s.why !== 'limit_reached') return null;
    const more = s.month_micros - r.month_micros, x = this.gates(by.jkt, by.agent).find((y) => y.limit !== null && y.used + more > y.limit);
    if (x) return { jkt: by.jkt, agent: x.agent, more, left: Math.max(0, x.limit - x.used), limit: x.limit, to: x.used + more };
    return null;
  }
  // Another account by the time there's an answer: its page isn't opened, and nothing is waited for.
  async setLimit({ jkt, agent, to, id }) {
    const k = this.who(), r = await this.o.cloud.change('payment', 'limits', { jkt, ...(agent && { agent }), limit_micros: to });
    if (this.who() !== k) return { opened: false };
    this.waits = r.page ? { jkt, agent, to, id: id || '', until: Date.now() + PAGE } : null;
    if (r.page) await this.o.asks.open(r);
    this.look(); this.o.tell();
    return { opened: !!r.page };
  }
  // What the card's page may change.
  paid() { const b = this.bill || {}; return JSON.stringify([b.card || null, b.state || '', !!b.confirm, this.things.some((r) => r.confirm)]); }
  // It's as high as was asked for, something changed about the card, or its page is over.
  settled() {
    const w = this.waits; if (!w) return;
    const x = w.to !== undefined && ((this.limits || {}).limits || []).find((y) => y.jkt === w.jkt && (y.agent || '') === w.agent && !y.shared); // (set by a person, it isn't the shared one any more)
    if (Date.now() > w.until || (w.to === undefined ? this.paid() !== w.was : x && (x.limit_micros === null || x.limit_micros >= w.to))) this.waits = null;
  }

  /* ---------- For a screen ---------- */
  // Something only the user can settle, for the dot on the gear: a bill that isn't paid, or a payment the bank wants confirmed.
  needs() { return this.me && ((this.bill && (this.bill.state !== 'fine' || this.bill.confirm)) || this.things.some((r) => r.confirm)) ? 1 : 0; }
  // there: seen on another Mac's screen, where the browser that would open is this one's.
  view(there) {
    if (!this.who()) return { on: false };
    if (Date.now() - this.tried > FRESH && !this.looking) this.look();
    const b = this.bill, l = b && this.limitHere(), unpaid = b && b.state !== 'fine' ? (b.past || []).filter((x) => UNPAID.includes(x.state)) : [], w = this.waits;
    return { on: true, browser: !there, mac: there ? this.o.mac() : '', known: this.at > 0, at: this.at, down: this.down, offer: this.offer && { month: this.offer.tiers[0].month_micros, opens: this.o.order },
      things: [...this.things].sort((a, b) => place(a) - place(b)).map((r) => this.row(r)),
      pay: b && { state: b.state, pauseAt: b.pause_at || '', confirm: !!b.confirm || this.things.some((r) => r.confirm), card: b.card ? { last4: b.card.last4, brand: b.card.brand || '' } : null, pretend: b.money === 'pretend', next: b.next && b.next.total_micros > 0 ? b.next : null,
        unpaid: unpaid.length ? { number: unpaid[0].number, date: unpaid[0].charge_date, total: unpaid.reduce((n, x) => n + x.total_micros, 0), disputed: unpaid[0].state === 'disputed' } : null,
        past: (b.past || []).filter((x) => x.state !== 'void' && !unpaid.includes(x)).map((x) => ({ number: x.number, date: x.charge_date, state: x.state, total: x.total_micros, tax: x.tax_micros })) },
      limit: l && { limit: l.limit, used: l.used }, waits: w && w.to !== undefined ? { id: w.id, to: w.to } : null };
  }
  row(r) {
    const s = r.move_stopped;
    return { id: r.id, name: this.o.title(r) || r.name, kind: r.kind, opens: this.o.opens(r), back: r.state === 'copy' ? this.o.back(r) : '', state: r.state, health: r.health || '', why: r.health_why || '', help: r.health_help || '', since: r.health_since || '', pausedFor: r.paused_for || [], held: r.held || '',
      tier: r.tier || '', month: r.month_micros || 0, used: r.used_percent ?? null, next: r.next_tier ? { tier: r.next_tier.tier, month: r.next_tier.month_micros } : null, whenFull: r.when_full || '',
      atBill: r.at_next_bill ? { tier: r.at_next_bill.tier, month: r.at_next_bill.month_micros, date: r.at_next_bill.date } : null,
      stopped: s ? { tier: s.tier, month: s.month_micros, why: s.why, date: s.date || '', over: this.over(r) } : null,
      address: /^https?:\/\//.test(r.address || '') ? r.address : '', feeUntil: r.fee_until || '', keptUntil: r.copy_until || '', dataGoes: r.data_goes || '' };
  }
  // What a screen asks for. → its answer, or { fault }. No agent can call this (operate.js).
  async act(a, there) {
    const x = a || {};
    try {
      if (!this.who()) throw new Refused('signed_out', 'Sign in to your Pylon account first.');
      return await this.does(x, there) || {};
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      return { fault: e.message };
    }
  }
  async does(x, there) {
    if (there && !['bill', 'look', 'not-now'].includes(x.do)) throw new Refused('elsewhere', 'This goes on in the browser of the Mac this Pylon is on. Do it there.');
    switch (x.do) {
      case 'look': await this.look(); return {};
      case 'bill': return this.oneBill(String(x.number || ''));
      case 'card': {
        const k = this.who(), p = await this.o.asks.cardPage();
        if (this.who() === k) await this.o.asks.open(p);
        if (this.who() !== k) return {};
        this.waits = { until: Date.now() + PAGE, was: this.paid() }; this.soon(); return {};
      }
      case 'limit': {
        const to = Number(x.to);
        if (!Number.isSafeInteger(to) || to < 0) throw new Refused('misuse', 'Type an amount.');
        return this.setLimit({ jkt: this.jkt, agent: '', to });
      }
      // As much as that thing needs.
      case 'raise': { const r = this.things.find((y) => y.id === x.id), o = r && this.over(r); if (!o) { await this.look(); return {}; } return this.setLimit({ ...o, id: r.id }); }
      case 'again': { const w = this.waits; return w && w.to !== undefined ? this.setLimit(w) : {}; } // (its page is good once: a new one)
      case 'not-now': this.waits = null; this.soon(); this.o.tell(); return {};
      default: throw new Refused('misuse', `No ${x.do}.`);
    }
  }
  // An earlier bill with its lines. A paid one never changes, save for what's given back: asked once while its state is the same.
  async oneBill(number) {
    const p = ((this.bill || {}).past || []).find((y) => y.number === number), k = `${number} ${p && p.state}`;
    if (!this.bills.has(k)) { const had = this.bills, b = await this.o.cloud.get('payment', 'bills', { number }); had.set(k, b.bill || b); }
    return { bill: this.bills.get(k) };
  }
}

module.exports = { Mine };
