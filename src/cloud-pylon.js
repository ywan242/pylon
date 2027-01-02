'use strict';
// The user's own Pylons in the cloud, from the Pylon that orders them (docs/CLOUD-PYLON.md): ordering one, connecting with it once
// it's there, how it is, and bringing it back with a key only the user has. What a screen shows is view(), what it does is act().
// For each one ordered here there's a key pair, made before the order goes out: the machine seals its first link to it, so Cloud
// passes on what it can't read. The half stays in the sealed file (cloud-keys.js, Kept) until this Pylon is connected.
// Cloud's events only say that something changed: what's true is always asked (show), so none that's missed does harm.
const crypto = require('crypto');
const { Refused } = require('./account');
const SEAL = require('./cloud-seal');
const { Waited } = require('./cloud-pylon-cmd');
const { Entries } = require('./cloud-entry');
const { shownName } = require('./cloud-words');

const COMING = ['creating', 'starting'], GONE = ['gone', 'failed'];
const RETRY = 30000, LOST = 10 * 60000; // LOST: a new link was asked for; until this is over the old one may still be shown
const NEWS = ['ready', 'needs_key', 'machine', 'remove_failed', 'start_failed'];
const TRIES = 10 * 60000; // a key was just given: Cloud may not say so yet
const KEPT = 7 * 86400000; // an order nothing was heard of (cloud.js keeps its number as long)

class Pylons {
  // o: { account, cloud, asks: cloud-asks.js's, kept, keys: cloud-keys.js's, tell(), toast(text), listen(): Cloud's events are wanted now,
  //   open(r): a page of Payment's in the browser, retry: ms (tests),
  //   devices: { read(text) → a link or null, join(link, id, name) → the connection, throws with code, has(home), by(id): made for that thing, show(home),
  //     aside(home): out of the list, hidden(home), back(home), drop(home): for good, mark(home, id, name): it's that thing } }
  constructor(o) {
    this.o = o; this.seen = new Map(); this.said = new Map(); this.going = new Map(); this.joins = new Set(); this.waited = new Waited(); this.entries = new Entries(this);
    this.down = ''; this.at = 0; this.timer = null; this.looking = null; this.again = false; this.me = '';
  }
  who() { const i = this.o.account.in(); return i && this.o.account.where().cloud ? crypto.createHash('sha256').update(JSON.stringify([i.iss, i.sub])).digest('base64url') : ''; }
  get all() { return this.o.kept.data.machines; }
  mine() { const k = this.who(); return k ? this.all.filter((m) => m.of === k) : []; }
  of(id) { return id && this.mine().find((m) => m.id === id); }
  save() { this.o.kept.save(); }
  // Whether Cloud's events are wanted for these, too.
  also() { return this.mine().some((m) => !m.gone) || this.seen.size > 0; }

  /* ---------- Ordering ---------- */
  // x: { offer, rate, name, tier, choices, from: a kept backup's number, was: what that one was at Cloud, agent, move: the workspaces that go there
  // once it's ready (cloud-page.js) }. → Cloud's answer
  order(x, ctx = {}) {
    const k = String(x.name);
    if (!this.going.has(k)) this.going.set(k, this.ordered(x, ctx).finally(() => this.going.delete(k)));
    return this.going.get(k);
  }
  async ordered({ offer, rate, name, tier, choices, from, was, agent = 'You', move }, ctx) {
    const of = this.who();
    if (!of) throw new Refused('signed_out', 'Sign in to your Pylon account first.');
    this.o.kept.anew();
    // Asked again after an answer that was lost: the same key, or it would be another order. lost: until the answer is here (cloud-page.js, found).
    let m = this.mine().find((y) => !y.id && y.name === name);
    if (!m) this.all.push(m = { of, name });
    Object.assign(m, { at: Date.now(), from: from || '', was: was || '', lost: true }, move && { move }, m.pub ? null : this.half());
    this.save();
    let made;
    try {
      made = await this.o.asks.buy('new', { agent, offer, rate, name, choices: { ...choices, to: m.pub }, ...(tier && { tier }), ...(from && { from }) }, ctx);
    } catch (e) {
      if (!m.id && !e.down && !['stopped', 'try_later', 'signed_out', 'busy', 'no_payer', 'not_in', 'not_yet', 'wrong_answer'].includes(e.word)) this.drop(m); // (as cloud.js: a refusal did nothing)
      throw e;
    }
    m.id = made.id; delete m.lost; this.save();
    this.o.listen(); this.look();
    return made;
  }
  half() { const p = SEAL.pair(); return { pub: p.pub, priv: p.priv }; }
  drop(m) { this.o.kept.data.machines = this.all.filter((x) => x !== m); this.save(); }

  /* ---------- How they are ---------- */
  // The account changed, or Pylon started.
  changed() {
    const k = this.who();
    if (k === this.me) return;
    this.me = k; this.seen.clear(); this.said.clear(); this.down = ''; clearTimeout(this.timer);
    if (k) this.look(); else this.o.tell();
  }
  // All of them. One look at a time; asked for meanwhile, another follows.
  look() {
    if (this.looking) { this.again = true; return this.looking; }
    this.looking = this.lookNow().finally(() => { this.looking = null; if (this.again) { this.again = false; this.look(); } });
    return this.looking;
  }
  async lookNow() {
    const k = this.who();
    if (!k) return;
    try {
      const l = ((await this.o.cloud.get('cloud', 'list')).resources || []).filter((r) => r.kind === 'pylon');
      if (this.who() !== k) return;
      for (const id of this.seen.keys()) if (!l.some((r) => r.id === id)) this.seen.delete(id);
      for (const r of l) await this.one(r.name, k);
      for (const m of this.mine()) if (m.id ? !m.gone && !l.some((r) => r.id === m.id) && !this.going.has(m.name) : Date.now() - m.at > KEPT) this.over(m);
      this.entries.look(l);
      this.down = '';
    } catch (e) { if (this.who() === k) this.down = e.message; }
    this.at = Date.now();
    this.o.listen(); this.o.tell();
    const mine = (r) => !!this.of(r.id) || this.here(r);
    if (this.down || [...this.seen.values()].some((r) => COMING.includes(r.state) && mine(r) && !this.home(this.of(r.id) || { id: r.id }))) this.soon();
  }
  async one(name, k) {
    let r;
    try { r = await this.o.cloud.get('cloud', 'show', { name }); } catch (e) { if (e.word !== 'not_found') throw e; return; }
    if (this.who() !== k) return;
    this.seen.set(r.id, r);
    try { this.goOn(r); } catch (e) { console.error('A Pylon in the cloud:', e.message); }
  }
  soon(ms = this.o.retry || RETRY) { clearTimeout(this.timer); this.timer = setTimeout(() => this.look(), ms); if (this.timer.unref) this.timer.unref(); }
  // An event of Cloud's (cloud-events.js). → true: an agent's command answers it
  heard(e) {
    if (e.what !== 'missed' && !NEWS.includes(e.what) && !this.seen.has(e.id) && !this.of(e.id)) return;
    if (e.what === 'machine' && e.do === 'key' && e.result && e.result !== 'done') { const m = this.of(e.id); if (m) { delete m.gave; delete m.tried; this.save(); } } // (that key didn't open it: nothing is known from it)
    if (e.what === 'machine' && e.result) this.said.set(e.id, { do: e.do, result: e.result, why: e.why || '', at: Date.now() });
    if (['remove_failed', 'start_failed'].includes(e.what)) this.said.set(e.id, { do: e.what === 'remove_failed' ? 'remove' : 'start', result: 'failed', why: e.why || '', at: Date.now() });
    this.look();
    return this.waited.takes(e);
  }
  connectedTo(id) { return !!this.home(this.of(id) || { id }); }
  is(name) { return [...this.seen.values()].some((r) => r.name === name); }
  home(m) { const h = (this.o.devices.has(m.home) && m.home) || this.o.devices.by(m.id); return h || ''; }
  here(r) { return (r.ordered_by || {}).jkt === (this.o.account.key() || {}).jkt; }
  // What's next for one, from how it is.
  goOn(r) {
    const coming = COMING.includes(r.state), here = this.here(r);
    let m = this.of(r.id);
    if (!m && here) { // ordered here, and the answer was lost
      m = this.mine().filter((x) => !x.id && x.name === r.name).pop();
      if (m) { m.id = r.id; this.save(); }
    }
    if (GONE.includes(r.state)) { if (m) this.over(m); return; }
    if (m && m.tried && this.opened(r)) this.settle(m, r).catch((e) => console.error('A Pylon in the cloud:', e.message));
    if (m && this.home(m)) {
      this.connected(m, this.home(m));
      if (r.state === 'running' && ((r.machine || {}).backup || {}).only_you_can_open === false) this.o.keys.again(this.home(m));
      return;
    }
    if (!r.link) return;
    // Its half is lost (the file couldn't be opened, or is of before): a new one. Cloud shows a link only to the Pylon that ordered.
    if (!m && (!coming || this.o.kept.shut)) return;
    if (!m) { m = { of: this.who(), id: r.id, name: r.name, at: Date.now() }; this.all.push(m); }
    const to = SEAL.sealedTo(r.link.sealed); // (a seal needn't say for whom it is: then opening it tells)
    if (m.priv && (!to || to === SEAL.thumb(m.pub))) this.connect(m, r.link).catch((e) => console.error('A Pylon in the cloud:', e.message));
    else this.relink(m).catch((e) => console.error('A new link to a Pylon in the cloud:', e.message));
  }
  // It has its contents: no key is waited for, or not any more.
  opened(r) { return !!r && !r.needs_key && r.setup !== 'restoring' && r.state !== 'removing'; }
  // The key this Mac gave opened it. So it's that Pylon, and knows this Mac; its machine is another one, without this Mac's key yet.
  async settle(m, r) {
    const id = m.tried, k = this.o.keys.all.find((x) => x.id === id);
    // (Only a guess, and another device may have given the right one since: the machine at that connection says which it is.)
    if (k && !this.o.keys.sure([m.id, m.was]).includes(k)) {
      if (this.asking === m.id) return;
      this.asking = m.id; let at; try { at = await this.o.keys.server(k.home); } finally { this.asking = ''; }
      if (m.tried !== id || !at) return; // (not there yet: at the next look)
      if (at !== m.id && !at.startsWith(`${m.id}-`)) { delete m.tried; delete m.gave; this.save(); return; }
      this.soon(0); // (its entry comes back with the next look)
    }
    delete m.tried; delete m.gave;
    if (k && (this.o.devices.has(k.home) || this.o.devices.hidden(k.home))) { m.home = k.home; this.o.keys.tie(k.home, m.id); if (this.o.devices.has(k.home)) this.o.keys.again(k.home, true); }
    this.save();
  }
  // A key was given, and how it went isn't known yet.
  trying(r) { const m = this.of(r.id) || {}; return !!r.needs_key && (r.setup === 'restoring' || (!!m.gave && m.gave === (r.key_for || {}).server && Date.now() - (m.gaveAt || 0) < TRIES)); }
  // Gone at Cloud. (Its keys stay as long as a backup may be kept: cloud-entry.js.)
  over(m) { if (!m.id) { this.drop(m); return; } if (m.gone) return; m.gone = Date.now(); delete m.priv; delete m.pub; this.save(); }

  /* ---------- Connecting ---------- */
  // With no question: the user ordered it.
  async connect(m, link) {
    const mark = crypto.createHash('sha256').update(link.sealed).digest('base64url');
    if (this.joins.has(m.id) || m.used === mark) return;
    this.joins.add(m.id);
    try {
      let L = null, got = {};
      try { got = JSON.parse(SEAL.open(link.sealed, m.priv)) || {}; L = this.o.devices.read(String(got.link || '')); } catch (e) { /* changed on its way */ }
      if (!L) { if (Date.now() - (m.relinked || 0) >= LOST) m.fault = 'bad_link'; await this.relink(m); return; } // (after a new link was asked for, the old one may show a while)
      m.fault = '';
      try { this.connected(m, await this.o.devices.join(L, m.id, shownName(m.name))); this.o.toast(`${shownName(m.name)} is ready.`); } catch (e) {
        if (!e.code) throw e;
        m.fault = e.code; if (e.code === 'used') m.used = mark; // (not answering yet, no internet here, or its day is over and a new one comes: again)
        this.save();
      }
    } finally { this.joins.delete(m.id); this.o.tell(); if (!this.home(m) && m.fault !== 'used') this.soon(); }
  }
  connected(m, home) {
    if (m.home === home && !m.priv) return;
    m.home = home; m.fault = '';
    delete m.priv; delete m.pub; // (there's no other link, ever: nothing more to open with it)
    this.save();
    this.o.keys.reached({ id: home, name: m.name }).then(() => this.o.keys.tie(home, m.id)).catch((e) => console.error('A key to the backups:', e.message));
  }
  // A new link, to a new key. Refused for good once a device is connected.
  async relink(m, now) {
    if (!now && Date.now() - (m.relinked || 0) < LOST) return;
    Object.assign(m, this.half(), { relinked: Date.now() });
    this.save();
    try { await this.tells(m.name, { do: 'link', to: m.pub }); } catch (e) {
      if (e.word === 'has_device') m.fault = 'has_device'; else m.relinked = 0;
      this.save();
      if (now) throw e.word !== 'has_device' ? e : new Refused('has_device', `A device was connected with ${m.name} already, so it lets no other in this way. Connect this Mac from that device. If there is none, remove ${m.name} and order it again.`);
      if (e.word !== 'has_device') this.soon();
    }
  }
  tells(name, what, more) { return this.o.cloud.change('cloud', 'machine', { agent: 'You', name, ...what }, more); }

  /* ---------- Bringing one back ---------- */
  async waiting(name, more) {
    const r = await this.o.cloud.get('cloud', 'show', { name }, more);
    if (r.kind !== 'pylon') throw new Refused('not_this_kind', `“${name}” isn’t a Pylon.`);
    if (!r.needs_key) throw new Refused('not_ready', `${name} doesn’t wait for a key.`);
    return r;
  }
  // The key of this device that opens its backup. id: the one that was picked, where it can't be told. guess: the only one there is will do, though it may be another's.
  keyOf(r, id, guess) {
    const ids = [r.id, (this.of(r.id) || {}).was], sure = this.o.keys.sure(ids), l = this.o.keys.fits(ids), k = id ? this.o.keys.all.find((x) => x.id === id) : sure.length === 1 || (guess && l.length === 1) ? l[0] : null;
    if (k) return k;
    if (!l.length) throw new Refused('no_key', 'This Mac has no key to its backup. One of your devices that was connected with it has one, or the paper you wrote it on.');
    throw new Refused('which', l.length > 1 ? 'This Mac has keys to several Pylons.' : `This Mac only has the key of ${l[0].name}. It may not be the one.`, { needs: { keys: l.map((x) => ({ id: x.id, name: x.name })) } });
  }
  // Gives the new machine the key to its backup. Only ever from the user's own click (act, and the card in bringBack): whoever gets it can
  // read the backup, and that this machine is theirs is Cloud's word. It's sealed, so Cloud can't read it.
  // thing: the one it was asked for; another may have its name by now.
  async give(name, { paper, id, thing } = {}, more) {
    const r = await this.waiting(name, more), to = SEAL.sealOf(r.key_for);
    if (thing && r.id !== thing) throw new Refused('changed', `${name} is another one by now.`);
    if (!to) throw new Refused('bad_seal', 'The new machine didn’t prove which one it is, so Pylon gave it no key.');
    const k = paper === undefined ? this.keyOf(r, id) : null, key = k ? k.key : SEAL.typed(paper);
    if (!key) throw new Refused('bad_paper', 'That isn’t a whole key: it has 28 letters and digits.');
    this.o.kept.anew();
    let m = this.of(r.id);
    if (!m) this.all.push(m = { of: this.who(), id: r.id, name: r.name, at: Date.now() });
    // This device isn't among that Pylon's (every device was lost, and this is the paper): it gets a link, sealed to this key.
    const known = k && (this.o.devices.has(k.home) || this.o.devices.hidden(k.home));
    if (!known) { delete m.home; if (!m.priv) Object.assign(m, this.half()); }
    delete m.tried;
    m.fault = ''; m.relinked = Date.now();
    this.save();
    this.said.delete(r.id); // (before: its answer may come first)
    await this.tells(name, { do: 'key', sealed: SEAL.seal(JSON.stringify({ key, server: r.key_for.server, ...(!known && { to: m.pub }) }), to) }, more);
    // (Whose it is, is only known once it opened: settle.)
    Object.assign(m, { gave: r.key_for.server, gaveAt: Date.now() }, known && { tried: k.id });
    this.save();
    this.o.tell(); this.soon();
    return { given: true };
  }
  // pyl cloud bring-back: an agent may ask for it, and only the user can do it, on a card.
  async bringBack(name, ctx) {
    const { asks } = this.o, r = await this.waiting(name, { signal: ctx.signal });
    if (!SEAL.sealOf(r.key_for)) throw new Refused('bad_seal', 'The new machine didn’t prove which one it is. Pylon gives it no key.');
    if (this.trying(r)) return; // (the user did, after the command that asked was over)
    const k = this.keyOf(r, '', true), sure = this.o.keys.sure([r.id, (this.of(r.id) || {}).was]).includes(k);
    if (!asks.can(ctx)) throw new Refused('not_yet', 'Only the user can do this, on a card in a conversation.');
    let given = false, gone = false;
    const how = await asks.stands(ctx, { what: `bring back ${r.id} ${r.key_for.server}`, still: true, said: `Brought ${name} back`, done: `You brought ${name} back`,
      view: () => ({ title: `Bring ${name} back?`, detail: `A new machine in the cloud is ready for it. ${sure ? 'This Mac has the key to its backup.' : `This Mac only has the key of ${k.name}, and tries that one.`}`, label: 'Bring it back' }),
      open: async () => { try { await this.give(name, { id: k.id, thing: r.id }); given = true; } catch (e) { gone = ['changed', 'not_found', 'not_ready'].includes(e.word); throw e; } }, ready: () => given, gone: () => gone });
    if (how === 'done') return;
    if (how === 'gone') throw new Refused('not_ready', `${name} no longer waits for a key. pyl cloud show ${name} says how it is.`);
    throw how === 'no' ? new Refused('not_in', `The user doesn’t want ${name} back now. Don’t ask again.`) : new Refused('not_yet', `The user hasn’t answered yet. ${name} waits.`);
  }

  /* ---------- For a screen ---------- */
  // { on, down: why Cloud can't be asked now (what's below is from `at`), at, list: […] }
  view() {
    return { on: !!this.who(), down: this.down, at: this.at, list: [...this.seen.values()].map((r) => this.row(r)) };
  }
  // state: 'setting_up' (step: system, pylon, starting, connecting), 'needs_key', 'restoring', 'running', 'pausing', 'paused', 'starting', 'changing',
  // 'backing_up', 'removing', 'copy' (removed, its backup kept until keptUntil). health: ok, care, down (why, help: Cloud's words; healthSince).
  row(r) {
    const m = this.of(r.id) || {}, c = r.machine || {}, b = c.backup || {}, said = this.said.get(r.id), coming = COMING.includes(r.state);
    const gave = this.trying(r);
    const state = !coming ? r.state : r.needs_key ? (gave ? 'restoring' : 'needs_key') : r.setup === 'restoring' ? 'restoring' : r.state === 'starting' ? 'starting' : 'setting_up';
    let keys = 0; if (state === 'needs_key') keys = this.o.keys.fits([r.id, m.was]).length;
    const home = state === 'copy' ? '' : this.home({ ...m, id: r.id }), paper = this.o.keys.paperOf(r.id);
    return { id: r.id, name: r.name, title: shownName(r.name), state, step: state !== 'setting_up' ? '' : r.link || !['system', 'pylon', 'starting'].includes(r.setup) ? 'connecting' : r.setup,
      tier: r.tier, month: r.month_micros, pausedFor: r.paused_for || [], confirm: r.confirm || null, keptUntil: r.copy_until || '',
      keepDays: r.copy_days > 0 ? r.copy_days : 0, // how long its last backup is kept once it's removed, 0: none would be
      health: r.health || '', why: r.health_why || '', help: r.health_help || '', healthSince: r.health_since || '',
      includes: r.includes || null, nextBill: r.next_bill || '', feeUntil: r.fee_until || '',
      version: c.version || '', update: (c.update || {}).ready || '', updateFailed: (c.update || {}).error || '', disk: c.disk, memory: c.memory, processor: c.processor,
      // onlyYou: a device of the user's has a key, so "only you can open them" is true. Before that they can't be relied on.
      backup: { last: b.last || '', bytes: b.bytes || 0, failed: b.error || '', onlyYou: b.only_you_can_open === true },
      // needs: how many things wait for the user there. paperAt: when they wrote its paper key down, 0: not yet.
      home, needs: home ? this.o.devices.needs(home) : 0, paperAt: (paper && paper.paperAt) || 0, fault: m.fault || '', orderedHere: !!m.id && !m.other, keys, // keys: how many of this device's may open it
      said: said || null };
  }
  // Those that can be ordered, also by who isn't signed in yet.
  async offers() { return ((await this.o.cloud.get('cloud', 'offers', {}, { open: true })).offers || []).filter((y) => y.kind === 'pylon'); }
  // What a screen asks for. → its answer, or { fault: { word, say, needs } }. No agent can call this (operate.js).
  async act(a) {
    const x = a || {}, name = String(x.name || ''), who = { agent: 'You', name };
    try {
      if (!this.who()) throw new Refused('signed_out', 'Sign in to your Pylon account first.');
      const r = await this.does(x, name, who);
      if (!['offers', 'copies', 'paper', 'open', 'card', 'limit'].includes(x.do)) this.look();
      return r || {};
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      return { fault: { word: e.word, say: e.message, needs: e.needs || null } };
    }
  }
  async does(x, name, who) {
    const { cloud, asks, keys, devices } = this.o, r = [...this.seen.values()].find((y) => y.name === name);
    switch (x.do) {
      case 'offers': return { offers: await this.offers() };
      case 'copies': return { copies: ((await cloud.get('cloud', 'backups')).backups || []).filter((b) => b.kind === 'pylon') };
      case 'order': return this.order({ offer: x.offer, rate: x.rate, name, tier: x.tier, from: x.from, was: x.was, move: x.move });
      // What stands in an order's way, on Payment's page in the browser: then the order again.
      case 'card': await asks.open(await asks.cardPage()); return {};
      case 'limit': { const p = await asks.setLimit('', Number(x.to)); if (p.page) await asks.open(p); return { opened: !!p.page }; }
      case 'connect': { const m = r && this.of(r.id); if (!r || !COMING.includes(r.state)) throw new Refused('not_ready', 'It makes no link now.'); const y = m || { of: this.who(), id: r.id, name, at: Date.now() }; if (!m) { this.o.kept.anew(); this.all.push(y); } await this.relink(y, true); return {}; }
      case 'key': return this.give(name, { paper: x.paper, id: x.key });
      case 'paper': return keys.paper(r ? r.id : String(x.id || ''));
      case 'paper-kept': keys.paperKept(r ? r.id : String(x.id || '')); return {}; // they wrote it down, or printed it
      case 'open': { const h = r && this.home(this.of(r.id) || { id: r.id }); if (!h) throw new Refused('not_connected', 'This Mac isn’t connected with it.'); await devices.show(h); return {}; }
      case 'restart': case 'update': if (r) this.said.delete(r.id); return this.tells(name, { do: x.do, ...(x.do === 'restart' && { what: x.what === 'machine' ? 'machine' : 'pylon' }) });
      case 'back-up': return cloud.change('cloud', 'backup', who);
      case 'pause': return cloud.change('cloud', 'pause', { ...who, on: true });
      case 'go-on': return asks.buy('pause', { ...who, on: false }, {});
      // keep: its backup is kept for a while ('last': the last good one, when no new one can be made); false: nothing is.
      case 'remove': if (![true, false, 'last'].includes(x.keep)) throw new Refused('misuse', 'Say whether its backup is kept.'); if (r) this.said.delete(r.id); return cloud.change('cloud', 'remove', { ...who, keep_copy: x.keep });
      default: throw new Refused('misuse', `No ${x.do}.`);
    }
  }
}

module.exports = { Pylons };
