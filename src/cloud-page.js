'use strict';
// What the screens of a Pylon in the cloud show, and what their buttons do (docs/CLOUD-PYLON.md, "The screens"): the device menu,
// ui/pages/cloud.js and the phone. What it is and can do at Cloud is cloud-pylon.js's. Here is what a person does over a while:
// ordering it, with what stands in the way done in the browser; the AIs there signed in; the chosen workspaces moved once it's ready;
// and everything moved back before it's removed. Only what the user pressed goes on by itself, and never at another price.
const { money, shownName } = require('./cloud-words');
const { SURE } = require('./moving-ws');

const LONG = 30 * 60000; // how long something begun in the browser is waited for
const PAGES = ['claude.ai', 'claude.com', 'anthropic.com', 'openai.com', 'chatgpt.com']; // where an AI's sign-in may be
const AIS = ['claude', 'codex'];
const NOT_THEIRS = 'That isn’t the AI’s own page, so Pylon didn’t open it.';
const STAYS = { leaving: undefined, left: undefined, leftProjects: undefined, leftFiles: undefined, leftLost: undefined, off: undefined, again: undefined, agreed: undefined }; // (it isn't being removed)
const NEXT = ['setting_up', 'starting', 'restoring']; // (on its way)
// A sign-in page that came from another machine: only ever the AI's own.
const mayOpen = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && !x.username && !x.password && !x.port && PAGES.some((h) => x.hostname === h || x.hostname.endsWith(`.${h}`)); } catch (e) { return false; } };

// What can't come from one that's being removed, each thing by itself: what the user is asked about, and says yes to.
const stuck = (m) => [...(m.left ? [`${m.left} agents`] : []), ...(m.leftProjects ? [`${m.leftProjects} projects`] : []), ...(m.leftFiles || []), ...(m.leftLost || []).flatMap((x) => x.what.map((w) => `${x.ws}: ${w}`))];

class CloudPage {
  // o: { pylons: cloud-pylon.js's, account, asks: cloud-asks.js's, open(url): in the browser, copy(text), ask(home, fn, arg): asks that Pylon,
  //   main(): the AI agents here use, mine(): a promise of the AIs signed in here, tell(): something changed, side(): what the left panel shows did, polls: ms (tests),
  //   move(cmd, arg): what carries workspaces there and back (moving-main.js, movePage) }
  constructor(o) {
    this.o = o; this.offers = null; this.offersAt = 0; this.offersFault = ''; this.want = null; this.said = ''; this.last = ''; // (the last one ordered here)
    this.ais = new Map(); this.going = new Map(); this.wrong = new Map(); this.timer = null; this.was = ''; this.stepping = false;
    this.starting = new Map(); // '<connection> <ai>': a press that's being passed on
    this.notTheirs = new Set(); // '<connection> <ai>': its sign-in gave a page that isn't the AI's own
    this.mute = new Map(); // one being removed → since when it doesn't answer
    this.myAis = null; this.mineAt = 0; // the AIs signed in on this Mac, once known
    this.count = new Map(); // a connection → how many agents are there
  }
  movable() { return this.o.move('move-able'); }
  moves(home) { return this.o.move('moves', home); }
  carry(home, ids, dir, keysSeen, names) { return ids.length || (names || []).length ? this.o.move('move-ws', { home, ws: ids, dir, keysSeen, ...(names && { names }) }) : null; }
  async lookThere(home) { const n = await this.o.move('move-there', home); this.count.set(home, n); return n; }
  // What is only there, the workspaces to bring back (back) and what no move takes along (lost), by its own answer: without one it throws.
  async leftThere(home) { const n = await this.o.move('move-left', home); if (!n || !(n.agents >= 0) || !(n.projects >= 0) || !Array.isArray(n.back) || !Array.isArray(n.lost)) throw new Error('no answer'); return n; }
  rows() { return this.o.pylons.view().list; }
  row(id) { return this.rows().find((r) => r.id === id) || null; }
  // What this Mac keeps about one (the sealed file, cloud-keys.js).
  kept(id) { return this.o.pylons.of(id) || null; }
  keep(m, x) { Object.assign(m, x); for (const k of Object.keys(x)) if (x[k] === undefined) delete m[k]; this.o.pylons.save(); }

  /* ---------- What's shown ---------- */
  // Whether Cloud offers one, and for how much. Asked at the start, and again when a page is opened an hour later.
  async offered(now) {
    if (this.asking || (!now && Date.now() - this.offersAt < 3600000)) return this.asking;
    this.asking = (async () => {
      const r = await this.o.pylons.offers().then((l) => ({ l }), (e) => ({ e }));
      this.offersAt = r.l ? Date.now() : 0; this.offersFault = r.e ? r.e.message : '';
      if (r.l) this.offers = r.l.map((x) => ({ offer: x.offer, rate: x.rate, tiers: (x.tiers || []).map((t) => ({ tier: t.tier, month: t.month_micros, fee: money(t.month_micros), includes: t.includes || {} })) })).filter((x) => x.tiers.length);
    })().finally(() => { this.asking = null; this.told(); });
    return this.asking;
  }
  // → { on, down, at, signedIn, main, offers, offersFault, movable, order, said, list }. No code, key or address of a sign-in is in it.
  // order: { name, from, waits: '' (on its way), 'account', 'card', 'bill' or 'limit' (to: of how much), opened }
  view() {
    const v = this.o.pylons.view(), w = this.want;
    return { on: true, down: v.down, at: v.at, signedIn: !!this.o.account.in(), main: this.main(), offers: this.offers, offersFault: this.offersFault, movable: this.movable(), said: this.said, last: this.last,
      order: w ? { title: shownName(w.name), from: w.was || '', waits: w.waits, to: w.to ? money(w.to) : '', opened: !!w.opened } : null,
      list: v.list.map((r) => this.more(r)) };
  }
  more(r) {
    const m = this.kept(r.id) || {};
    return { ...r, fee: money(r.month || 0), ais: this.aisOf(r), chosen: this.choice(m), moves: r.home ? this.moves(r.home) : [], there: this.count.get(r.home) || 0, leaving: m.leaving ? { left: m.left || 0, projects: m.leftProjects || 0, files: m.leftFiles || [], lost: m.leftLost || [], off: !!m.off } : null, wrong: this.wrong.get(r.id) || '' };
  }
  choice(m) { if (!(m.move || []).length) return []; const l = this.movable(); return (m.move || []).map((id) => l.find((x) => x.ws === id)).filter(Boolean).map((w) => ({ ...w, needs: this.needs(w) })); }
  main() { const a = this.o.main(); return AIS.includes(a) ? a : 'claude'; }
  // The AIs a workspace waits for: those its agents run on. Not one that isn't signed in on this Mac either: they can't work here as
  // it is, and the others needn't wait for that. None left (or an AI that can't be signed in there): either of the two will do.
  needs(w) { return AIS.filter((id) => (w.ais || []).includes(id) && (!this.myAis || this.myAis.includes(id))); }
  async lookMine() { if (Date.now() - this.mineAt < 60000) return; this.mineAt = Date.now(); try { this.myAis = await this.o.mine(); } catch (e) { /* (then all of them count) */ } }
  aiReady(home, w) { const x = this.ais.get(home) || {}, l = this.needs(w), ok = (id) => !!(x[id] || {}).signedIn; return l.length ? l.every(ok) : AIS.some(ok); }
  aisOf(r) {
    const x = this.ais.get(r.home);
    if (!x) return null;
    return Object.fromEntries(AIS.map((id) => [id, { ...(x[id] || {}), here: !!this.going.get(`${r.home} ${id}`), ...(this.notTheirs.has(`${r.home} ${id}`) && { said: NOT_THEIRS }) }]));
  }
  // For the left panel and the menu of devices. state: '' (it runs), 'setup', 'paused', 'down' or 'back' (it waits for the key).
  side() {
    const w = this.want;
    const list = this.rows().filter((r) => !['copy', 'removing', 'failed', 'gone'].includes(r.state)).map((r) => {
      const x = this.more(r), state = r.state === 'needs_key' ? 'back' : r.state === 'restoring' || NEXT.includes(r.state) ? 'setup' : ['paused', 'pausing'].includes(r.state) ? 'paused' : r.health === 'down' ? 'down' : '';
      return { id: r.id, name: r.title, home: r.home, state, needs: state === 'back' || !!r.confirm || this.stuck(x) || (r.needs || 0) > 0 };
    });
    if (w && !w.was) list.push({ id: '', name: shownName(w.name), home: '', state: 'setup', needs: !!w.waits });
    return { offer: !!(this.offers && this.offers.length), list };
  }
  // Its workspaces wait for the user: to sign an AI in there, or to say whether files that may hold keys go too.
  stuck(x) { return !!x.home && x.state === 'running' && (x.moves.some((m) => m.state !== 'done' && SURE.test(m.err)) || this.unsigned(x)); }
  unsigned(x) { return !!x.ais && x.chosen.some((w) => !this.aiReady(x.home, w)) && !AIS.some((id) => x.ais[id].going); }
  told() {
    this.o.tell();
    const s = JSON.stringify(this.side());
    if (s !== this.was) { this.was = s; this.o.side(); }
  }

  /* ---------- Going on by itself ---------- */
  // Something changed at Cloud, in the account or in a move (account-main.js). What's next, if anything.
  changed() {
    if (!this.want || !this.want.busy) this.found();
    this.told();
    if (this.stepping) return;
    this.stepping = true;
    this.steps().catch((e) => console.error('A Pylon in the cloud:', e.message)).finally(() => { this.stepping = false; this.later(); });
  }
  async steps() {
    for (const r of this.rows()) {
      const m = this.kept(r.id);
      if (!m || !r.home || r.state !== 'running') continue;
      if (m.leaving) { await this.leave(r, m); continue; }
      if (!(m.move || []).length) continue;
      await this.lookMine(); await this.lookAi(r.home);
      // Each one once the AIs of its agents are there. (Once begun it goes on by itself, also after a new start: moving-ws.js.)
      const l = this.choice(m), ids = l.filter((w) => this.aiReady(r.home, w)).map((w) => w.ws), rest = l.map((w) => w.ws).filter((id) => !ids.includes(id));
      if (l.length && !ids.length) continue;
      this.keep(m, { move: rest.length ? rest : undefined });
      this.carry(r.home, ids, 'to');
      this.told();
    }
  }
  // Asked again while there's something to wait for; otherwise Cloud's events and the user say when.
  later() {
    clearTimeout(this.timer);
    const waits = this.want && this.want.waits && this.want.opened && Date.now() - this.want.opened < LONG;
    const own = this.rows().some((r) => { const m = this.kept(r.id) || {}; return r.home && r.state === 'running' && ((m.move || []).length || m.leaving); });
    if (!waits && !own && !this.going.size) return;
    this.timer = setTimeout(() => this.again(), this.o.polls || (waits || this.going.size ? 3000 : 15000));
    if (this.timer.unref) this.timer.unref();
  }
  async again() {
    for (const k of [...this.going.keys()]) await this.follow(k);
    if (this.want && this.want.waits) await this.ready();
    this.changed();
  }

  /* ---------- Ordering ---------- */
  freeName(from = 1) {
    const has = (n) => this.rows().some((r) => r.name === n);
    for (let n = from; ; n++) { const s = n === 1 ? 'pylon-cloud' : `pylon-cloud-${n}`; if (!has(s)) return { s, n }; }
  }
  // The user pressed the button beside the price. What it needs of them first is opened in their browser, and it goes on after that.
  async order(x) {
    if (this.want && this.want.busy) return {};
    const there = this.found(String(x.was || ''));
    if (there) return { id: there };
    const old = x.was ? this.row(x.was) : null, o = (this.offers || []).find((y) => y.offer === x.offer), t = o && o.tiers.find((y) => y.tier === x.tier);
    if (x.was && !old) return this.no('Its backup isn’t there any more.');
    if (!t) return this.no('That isn’t offered now.');
    const free = this.freeName();
    this.want = { offer: o.offer, rate: o.rate, tier: t.tier, move: (Array.isArray(x.move) ? x.move : []).map(String), name: old ? old.name : free.s, n: free.n, from: old ? old.name : '', was: old ? old.id : '', waits: '', opened: 0 };
    return this.go(true);
  }
  // An order of this Mac whose answer was lost, and that is there now: its page, or the next press would order a second one. → its number
  found(was) {
    for (const r of this.rows()) {
      const m = this.kept(r.id);
      if (!m || !m.lost || (was !== undefined && (m.was || '') !== was)) continue;
      this.keep(m, { lost: undefined });
      if (['failed', 'gone'].includes(r.state)) continue;
      this.last = r.id; this.said = ''; if (this.want && !this.want.busy) this.want = null;
      return r.id;
    }
    return '';
  }
  no(say) { this.said = say; this.told(); return { fault: { word: 'no', say, needs: null } }; }
  // Who is signed in. An order is one person's: with another signed in meanwhile it ends, and no page of the first one's opens.
  who() { const i = this.o.account.in(); return i ? JSON.stringify([i.iss, i.sub]) : ''; }
  mine(w) { const k = this.who(); if (this.want !== w) return false; if (!w.who || !k || w.who === k) { w.who = w.who || k; return true; } this.want = null; this.said = ''; this.told(); return false; }
  async go(pressed) {
    const w = this.want;
    if (!w || w.busy || !this.mine(w)) return {};
    w.busy = true; this.said = ''; w.waits = ''; w.opened = 0; this.told();
    let r;
    try {
      for (let i = 0; i < 20; i++) {
        r = await this.o.pylons.act({ do: 'order', offer: w.offer, rate: w.rate, tier: w.tier, name: w.name, move: w.move, ...(w.from && { from: w.from, was: w.was }) });
        if (!r.fault || r.fault.word !== 'name_taken' || w.from) break;
        const f = this.freeName(w.n + 1); w.n = f.n; w.name = f.s;
      }
    } finally { w.busy = false; }
    if (!this.mine(w)) return {};
    if (!r.fault) { this.want = null; this.last = r.id || ''; this.told(); return { id: r.id || '' }; }
    const { word, say } = r.fault, l = (r.fault.needs || {}).limit || {}, missing = Number((r.fault.needs || {}).missing_micros ?? l.missing_micros);
    const waits = { signed_out: 'account', no_card: 'card', card_failed: 'bill' }[word] || (word === 'limit_reached' && missing > 0 && (!l.jkt || l.jkt === (this.o.account.key() || {}).jkt) ? 'limit' : '');
    if (!waits) {
      this.want = null;
      if (word === 'rate_changed') { await this.offered(true); return this.no('The price changed. It’s the new one now.'); }
      return this.no(say);
    }
    Object.assign(w, { waits, to: waits === 'limit' ? Number(l.limit_micros) + missing : 0, agent: l.agent || '' });
    if (pressed) await this.openIt(); else this.told();
    return {};
  }
  async openIt() {
    const w = this.want;
    if (!w || !w.waits || !this.mine(w)) return {};
    try {
      if (w.waits === 'account') await this.o.account.begin();
      else {
        const p = w.waits === 'limit' ? await this.o.asks.setLimit(w.agent, w.to) : await this.o.asks.cardPage();
        if (!this.mine(w)) return {};
        if (w.waits !== 'limit' || p.page) await this.o.asks.open(p);
      }
      w.opened = Date.now();
    } catch (e) { if (this.want === w) this.said = e.message; }
    this.told(); this.later();
    return {};
  }
  // Did they do it?
  async ready() {
    const w = this.want, { asks, account } = this.o;
    let ok = false;
    if (!this.mine(w)) return;
    try {
      if (w.waits === 'account') ok = !!account.in();
      else if (w.waits === 'limit') ok = await asks.allowed(w.agent, w.to);
      else { const b = await asks.bills(); ok = !!b.card && (w.waits === 'card' || b.state === 'fine'); }
    } catch (e) { return; } // (again in a moment)
    if (this.mine(w) && ok && w.opened && Date.now() - w.opened < LONG) await this.go(true);
  }
  cancel() { const w = this.want; if (w && w.waits === 'account') this.o.account.cancel(); if (w && !w.busy) this.want = null; this.said = ''; this.told(); return {}; }

  /* ---------- The AIs there ---------- */
  async lookAi(home) {
    try {
      const r = await this.o.ask(home, 'ai', { do: 'look' });
      this.ais.set(home, r && r.takes === true && r.ais ? Object.fromEntries(AIS.map((id) => [id, plain(r.ais[id])])) : { old: true });
    } catch (e) { if (!this.ais.has(home)) this.ais.set(home, { off: true }); }
    this.told();
  }
  // Begins there, and its page opens here as soon as there is one. A code to type there is put on the clipboard.
  // far: it was begun on a phone, so the page opens there (aiPage), and not here.
  // (Two presses at once: one sign-in, and one page.)
  signIn(r, ai, far) {
    const k = `${r.home} ${ai}`;
    if (!this.starting.has(k)) this.starting.set(k, this.signInNow(r, ai, k, far).finally(() => this.starting.delete(k)));
    return this.starting.get(k);
  }
  async signInNow(r, ai, k, far) {
    this.notTheirs.delete(k);
    await this.o.ask(r.home, 'ai', { do: 'start', id: ai });
    this.going.set(k, { home: r.home, ai, at: Date.now(), opened: false, far: !!far, page: null });
    await this.follow(k);
    this.later();
    return {};
  }
  async follow(k) {
    const g = this.going.get(k);
    if (!g) return;
    try {
      if (!g.opened) await this.openPage(g);
      await this.lookAi(g.home);
      const x = (this.ais.get(g.home) || {})[g.ai] || {};
      // (It was under way there and isn't any more: over, also without a word. Another one begun there later isn't ours to open.)
      if (x.going) g.seen = true;
      if (x.signedIn || (!x.going && (g.opened || g.seen || x.said || Date.now() - g.at > 30000)) || Date.now() - g.at > LONG) this.going.delete(k);
    } catch (e) { if (Date.now() - g.at > LONG) this.going.delete(k); }
    this.told();
  }
  // again: the user asked for it once more.
  async openPage(g, again) {
    const p = await this.o.ask(g.home, 'ai', { do: 'page', id: g.ai });
    if (!p || !p.url) return false;
    if (!mayOpen(p.url)) {
      const k = `${g.home} ${g.ai}`;
      this.going.delete(k); this.notTheirs.add(k);
      await this.o.ask(g.home, 'ai', { do: 'cancel', id: g.ai }).catch(() => {});
      return true; // (said in its row)
    }
    const type = /^[A-Z0-9-]{4,20}$/.test(String(p.type || '')) ? p.type : '';
    if (g.far) { g.page = { url: p.url, type }; g.opened = true; return true; }
    if (g.opened && !again) return true;
    if (type) this.o.copy(type);
    if (g.opening) return true; // (a press and the timer at once: one page)
    g.opening = true;
    try { await this.o.open(p.url); g.opened = true; } finally { g.opening = false; }
    return true;
  }
  // The page of a sign-in that was begun on a phone: { url, type: what to type there }, or null. Only for a phone that shows it.
  aiPage(home, ai) { const g = this.going.get(`${home} ${ai}`); return (g && g.far && g.page) || null; }
  async ai(x) {
    const r = this.row(String(x.id || '')), ai = String(x.ai || '');
    if (!r || !r.home) return this.no('This Mac isn’t connected with it.');
    if (x.what === 'look') { await this.lookAi(r.home); return {}; }
    if (!AIS.includes(ai)) return {};
    try {
      if (x.what === 'start') return await this.signIn(r, ai, x.far === true);
      if (x.what === 'again') { const k = `${r.home} ${ai}`, g = this.going.get(k) || { home: r.home, ai, at: Date.now() }; g.far = false; g.page = null; this.going.set(k, g); if (!await this.openPage(g, true)) return await this.signIn(r, ai); }
      if (x.what === 'code') { const a = await this.o.ask(r.home, 'ai', { do: 'code', id: ai, code: String(x.code || '') }); await this.lookAi(r.home); this.later(); if (a && a.took === false) return { fault: { word: 'ended', say: 'That sign-in had ended, so the code wasn’t used. Start it again.', needs: null } }; }
      if (x.what === 'cancel') { this.going.delete(`${r.home} ${ai}`); await this.o.ask(r.home, 'ai', { do: 'cancel', id: ai }); await this.lookAi(r.home); }
    } catch (e) { return { fault: { word: 'not_reached', say: x.what === 'code' ? 'The code didn’t get there. Try again.' : e.message, needs: null } }; } // (never words that came with the code)
    return {};
  }

  both(home) { this.lookAi(home); this.lookThere(home).then(() => this.told(), () => {}); }

  /* ---------- Removing ---------- */
  // All that's there comes back first: agents, projects, and what they made. Only then is it removed, and its last backup is kept a while.
  async remove(x) {
    const r = this.row(String(x.id || '')), m = r && this.kept(r.id);
    if (!r) return this.no('It isn’t there any more.');
    this.wrong.delete(r.id);
    if (m && r.home && r.state === 'running' && x.keep === true && !x.now) {
      this.keep(m, { ...STAYS, leaving: Date.now(), move: undefined });
      this.changed();
      return {};
    }
    // Yes to what was asked: what was made there while the question stood comes first, then it goes without asking that again.
    // (Also when it's silent just then: the page still shows that question, not yet that it doesn't answer.)
    if (m && m.leaving && r.home && r.state === 'running' && x.keep === true && stuck(m).length) {
      this.keep(m, { ...STAYS, leaving: Date.now(), agreed: stuck(m) });
      this.changed();
      return {};
    }
    if (m) this.keep(m, STAYS);
    this.stopMoves(r.home, 'to'); this.stopMoves(r.home, 'back');
    const a = await this.o.pylons.act({ do: 'remove', name: r.name, keep: x.keep });
    // (It may never answer again: an agent that was on its way there mustn't rest here for good.)
    if (r.home && !(a && a.fault)) this.o.move('move-forget', r.home);
    return a;
  }
  // It may have stopped answering, and then what's on its way never ends: asked about, until it answers again.
  async heard(r, m, patient) {
    const ok = await this.leftThere(r.home).then(() => true, () => false), since = ok ? 0 : this.mute.get(r.id) || Date.now();
    if (since) this.mute.set(r.id, since); else this.mute.delete(r.id);
    const off = !ok && (!patient || Date.now() - since > 60000);
    if (m.leaving && off !== !!m.off) { this.keep(m, { off: off || undefined, again: true }); this.told(); }
  }
  // left, leftProjects, leftFiles, leftLost: agents, projects, files that may hold keys and what no move takes along: the user says whether it goes all the same (now).
  // again: everything is fetched once more before it's removed. agreed: what they said yes to, not asked again.
  async leave(r, m) {
    // Nothing goes there any more. One under way is waited for: the two ways of one workspace can't be at once.
    const to = this.moves(r.home).filter((y) => y.dir === 'to' && (y.state === 'on' || y.step));
    if (to.length) { this.stopMoves(r.home, 'to'); return this.heard(r, m, false); }
    const on = this.moves(r.home).filter((y) => y.dir === 'back');
    const going = on.filter((y) => y.state === 'on');
    if (going.length) return this.heard(r, m, going.some((y) => (y.now || []).length)); // (one on its way is given a minute)
    const no = on.find((y) => y.state === 'off' && y.err && y.began >= m.leaving);
    if (no) { this.keep(m, STAYS); this.wrong.set(r.id, 'Not everything came back, so it wasn’t removed.'); this.told(); return; }
    // Asked of it itself: what's only known here isn't enough to remove it by.
    let n;
    try { n = await this.leftThere(r.home); } catch (e) { if (m.leaving && !m.off) this.keep(m, { off: true, again: true }); this.told(); return; }
    if (!m.leaving) return; // (stopped meanwhile)
    // What isn't back since then is fetched, each workspace once, also one that's only there.
    const back = on.filter((y) => y.state === 'done' && y.began >= m.leaving), names = n.back.filter((s) => !back.some((y) => y.name.toLowerCase() === s.toLowerCase()));
    if (names.length) { this.keep(m, { off: undefined }); this.carry(r.home, [], 'back', false, names); this.told(); return; }
    const files = [...new Set(back.flatMap((y) => y.left || []))];
    const lost = n.lost.concat(back.filter((y) => (y.unread || []).length).map((y) => ({ ws: y.name, what: y.unread.map((f) => `${f}, which couldn’t be read`) })));
    const left = { left: n.agents, leftProjects: n.projects, leftFiles: files, leftLost: lost };
    if (stuck(left).some((y) => !(m.agreed || []).includes(y))) { this.keep(m, { ...left, off: undefined, agreed: undefined, again: true }); this.told(); return; }
    // (again) It was asked about or silent since it was fetched, maybe for hours: what was made there meanwhile comes too, before it goes.
    if (m.again) { this.keep(m, { ...STAYS, leaving: Date.now(), agreed: m.agreed }); this.told(); return; }
    this.keep(m, STAYS);
    const a = await this.o.pylons.act({ do: 'remove', name: r.name, keep: true });
    if (a.fault) this.wrong.set(r.id, a.fault.say);
    this.told();
  }
  // Nothing moves that way any more.
  stopMoves(home, dir) { const l = home ? this.moves(home).filter((y) => y.dir === dir && y.state === 'on') : []; if (l.length) this.o.move('move-stop', { home, names: l.map((y) => y.name) }); }
  stay(x) { const m = this.kept(String(x.id || '')); if (m && m.leaving) { this.keep(m, STAYS); this.stopMoves((this.row(String(x.id)) || {}).home, 'back'); } this.told(); return {}; }

  /* ---------- What a button does ---------- */
  // → its answer, or { fault: { word, say, needs } }. What isn't here is cloud-pylon.js's act, by the thing's id. No agent can call it (operate.js).
  async act(a) {
    const x = a || {};
    switch (x.do) {
      case 'look': this.offered().catch(() => {}); if (this.o.account.in()) this.o.pylons.look(); for (const r of this.rows()) if (r.home && (!x.id || x.id === r.id) && r.state === 'running') this.both(r.home); return {};
      case 'order': return this.order(x);
      case 'open-again': return this.openIt();
      case 'cancel': return this.cancel();
      case 'ai': return this.ai(x);
      case 'remove': return this.remove(x);
      case 'stay': return this.stay(x);
      case 'move': { const r = this.row(String(x.id || '')); if (r && r.home) this.carry(r.home, x.ws ? [String(x.ws)] : [], x.dir === 'back' ? 'back' : 'to', x.keysSeen === true, x.ws ? undefined : [String(x.name)]); this.told(); return {}; }
      case 'keep-here': { const r = this.row(String(x.id || '')), k = r && this.kept(r.id), m = r && r.home && this.moves(r.home).find((y) => y.ws === String(x.ws) && y.dir === 'to'); if (k && (k.move || []).includes(String(x.ws))) this.keep(k, { move: k.move.filter((id) => id !== String(x.ws)) }); else if (m) this.o.move('move-stop', { home: r.home, names: [m.name] }); this.told(); return {}; }
      default: { const r = this.row(String(x.id || '')); if (!r) return { fault: { word: 'not_found', say: 'It isn’t there any more.', needs: null } }; return this.o.pylons.act({ ...x, name: r.name, id: r.id }); }
    }
  }
}
// What another machine said of an AI: only what's shown, and no more of it.
const plain = (x) => { const y = x || {}, s = (v) => String(v || '').slice(0, 300); return { signedIn: y.signedIn === true, installed: y.installed === true, going: y.going === true, way: y.way === 'type' ? 'type' : 'paste', page: y.page === true, checking: y.checking === true, note: s(y.note), said: s(y.said) }; };

module.exports = { CloudPage, mayOpen };
