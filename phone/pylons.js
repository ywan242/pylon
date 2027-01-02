'use strict';
// This phone's Pylons (docs/PHONE-PYLONS.md): the one it scanned, and the user's Pylon in the cloud, which it gets from that one by
// itself (src/phone-pylons.js). One is shown at a time. What's kept of each stays apart: what waits to go, what's being written, what
// was last seen; so nothing of one shows, or is sent, in the other. A phone with one keeps all where it always was.
const { Link, Room, joinLink } = require('../src/link.js');
const { Waiting, MailOut } = require('../src/mailbox.js');
const { kept: lastSeen } = require('./kept.js');
const { aiAt } = require('./aicard.js');

const MAC = 'pylon', MORE = 'pylon-more'; // the first as a phone page from before this one has it: it goes on with that one alone
const AGAIN = 5 * 60000, REACH = 7000;

// One kept in S.out: as the Mac takes it, from the relay.
const packed = (rand) => async (m) => {
  const files = m.files.map((f) => ({ f: rand(6), name: f.name, type: f.type, b: Buffer.from(f.data) }));
  return { fn: 'say', a: { id: m.id, text: m.text, q: m.q, files: files.map((x) => x.f), ...(m.own ? { picked: m.picked, own: true } : {}) }, files };
};
const sized = (m) => m.files.reduce((n, f) => n + f.data.byteLength, m.text.length);

// The store of what waits to go in one Pylon.
function store(id) {
  const DB = new Promise((yes) => { try { const r = indexedDB.open(id ? `pylon-${id}` : 'pylon', 1); r.onupgradeneeded = () => r.result.createObjectStore('out', { keyPath: 'mid' }); r.onsuccess = () => yes(r.result); r.onerror = () => yes(null); } catch (e) { yes(null); } });
  return async (how, fn) => { const d = await DB; if (!d) return undefined; return new Promise((yes) => { try { const t = d.transaction('out', how), x = fn(t.objectStore('out')); t.oncomplete = () => yes(x.result); t.onerror = t.onabort = () => yes(undefined); } catch (e) { yes(undefined); } }); };
}

// o: { keep, kept (app.js), rand, name (this phone's), changed() (which there are), sub() (where its notifications go, or null) }
function pylons({ keep, kept, rand, name, changed, sub }) {
  const all = new Map(); // id ('': the Mac that was scanned) → { dev, db, seen, out, drafts, files }
  const P = { shown: '', off: [] };
  const draftsAt = (id) => (id ? `pylon-drafts-${id}` : 'pylon-drafts');
  const add = (dev) => { const id = dev.id || '', p = { dev, id, db: store(id), seen: lastSeen(id), out: [], drafts: kept(draftsAt(id)) || {}, files: {} }; all.set(id, p); return p; };
  const others = () => [...all.values()].filter((p) => p.id);
  // (off: those the user took this phone out of, on that Pylon: not asked for again.)
  const saveMore = () => keep(MORE, others().length || P.off.length ? { shown: P.shown, list: others().map((p) => p.dev), off: P.off } : null);
  const save = (dev) => { if (dev.id) saveMore(); else keep(MAC, dev); };
  const pyOf = (dev) => String(dev.room).slice(0, 12); // as a notification says it (src/phone.js, ping)

  // A connection to one that isn't on screen, for a moment. fn(call) → its answer; null: it isn't there.
  async function visit(dev, fn, ms = REACH) {
    const l = new Link({ key: dev.key, room: dev.room, relay: dev.relay });
    try {
      const up = await new Promise((yes) => { l.on('open', () => yes(true)); l.on('gone', () => yes(false)); setTimeout(() => yes(false), ms); l.start(); });
      return up ? { got: await fn((f, a) => l.call(f, a), l) } : null;
    } catch (e) { return null; } finally { l.goes(); l.end(); }
  }
  // Where its notifications go, said to the others too: each tells this phone itself.
  let telling = null;
  const tellOthers = () => { telling = telling || (async () => {
    const s = await sub();
    for (const p of [...all.values()]) {
      const at = s ? s.endpoint : '';
      if (p.id === P.shown || (p.dev.sub || '') === at || (!at && !p.dev.sub)) continue;
      const r = await visit(p.dev, (call) => call('push', { sub: s }));
      if (r && all.get(p.id) === p) { p.dev.sub = at; save(p.dev); }
    }
  })().catch(() => {}).finally(() => { telling = null; }); return telling; };

  // The Mac on screen says which others there are: one this phone hasn't got yet is asked for, and one the user removed goes.
  // (at: its number at the Mac now. Connected with anew there it has another, and stays what it was here: cloud says it's the same one.)
  let asked = 0, joining = null, again = null;
  const atMac = (p) => p.dev.at || p.id, of = (id, cloud) => others().find((p) => atMac(p) === id) || (cloud && others().find((p) => p.dev.cloud === cloud)) || null;
  async function came(call, { list, gone }) {
    let any = false;
    for (const { id, name: n, cloud } of list || []) { const p = of(id, cloud); if (p && (p.dev.name !== n || atMac(p) !== id || (cloud && p.dev.cloud !== cloud))) { Object.assign(p.dev, { name: n, at: id, cloud: cloud || '' }); any = true; } }
    for (const id of gone || []) { const p = of(id); if (p) { await drop(p.id); any = true; } }
    if (any) { saveMore(); changed(); }
    const mac = all.get('');
    for (const { id, name: n, cloud } of list || []) {
      const p = of(id);
      // (Its key for notifications is the Mac's: with another it's asked to take that one again.)
      if (!mac || P.off.includes(id) || (p && !p.dev.lost && (!p.dev.vapid || p.dev.vapid === mac.dev.vapid))) continue;
      const r = await call('pylon-join', { id, room: p ? p.dev.room : '' });
      if (r.fault === 'off') { P.off.push(id); if (p) await drop(p.id); saveMore(); changed(); continue; }
      if (r.known && p) { p.dev.vapid = mac.dev.vapid; p.dev.lost = false; saveMore(); continue; }
      if (!r.link || r.link.relay.replace(/\/+$/, '') !== location.origin) continue;
      const x = await joinLink(r.link, { name, kind: 'phone' });
      if (all.get('') !== mac) return; // (disconnected meanwhile)
      const dev = { id: p ? p.id : id, at: id, cloud: cloud || '', key: x.key, room: x.room, relay: x.relay, name: n, last: Date.now(), offs: true, vapid: mac.dev.vapid };
      if (p) Object.assign(p.dev, dev, { lost: false, sub: '' }); else add(dev);
      saveMore(); changed(); tellOthers();
    }
  }
  const look = (call, said) => {
    if (joining) { again = said ? [call, said] : again; return joining; } // (what's said meanwhile comes after)
    if (!said && Date.now() - asked < AGAIN) return null;
    asked = Date.now();
    joining = (async () => { const l = said || await call('pylons', {}); await came(call, l); })().catch(() => { /* asked again later */ }).finally(() => { joining = null; const a = again; again = null; if (a) look(...a); });
    return joining;
  };

  // What was written to one that isn't on screen any more goes to its place on the relay: that Pylon takes it from there.
  function away(p) {
    const room = new Room(p.dev.relay, p.dev.room), left = () => p.out.filter((m) => !m.gone && !m.why);
    if (p.w) { p.w.end(); p.w = null; }
    if (!left().some((m) => m.box !== 'in')) return;
    const w = p.w = new Waiting({ dev: p.dev, up: () => false, room: () => ({ up: false, post: (x) => room.post(x) }), all: left, size: sized, pack: packed(rand),
      mark: (m, patch) => { Object.assign(m, patch); if (p.out.includes(m)) p.db('readwrite', (s) => s.put(m)); } });
    w.from = 0; w.go();
  }
  async function load(p) {
    if (p.in) return p;
    const l = ((await p.db('readonly', (s) => s.getAll())) || []).sort((a, b) => a.at - b.at), has = new Set(p.out.map((m) => m.mid));
    for (const m of l) m.safe = true;
    if (!p.in) { p.out = l.filter((m) => !has.has(m.mid)).concat(p.out); p.in = true; }
    return p;
  }
  // Nothing of it is left on this phone.
  async function drop(id) {
    const p = all.get(id);
    if (!p) return;
    all.delete(id);
    if (p.w) p.w.end();
    keep(draftsAt(id), null); keep(aiAt(id), null);
    if (id) { if (P.shown === id) P.shown = all.has('') ? '' : (others()[0] || { id: '' }).id; saveMore(); } else { keep(MAC, null); if (!P.shown && others().length) P.shown = others()[0].id; saveMore(); }
    await Promise.all([p.seen.clear(), p.db('readwrite', (s) => s.clear())]);
  }

  return {
    begin() {
      const m = kept(MAC), more = kept(MORE) || {};
      if (m) add(m);
      for (const d of Array.isArray(more.list) ? more.list : []) if (d && d.id && d.key) add(d);
      P.off = Array.isArray(more.off) ? more.off : [];
      P.shown = all.has(more.shown || '') ? more.shown || '' : (all.keys().next().value || '');
      return all.get(P.shown) || null;
    },
    // The one that was scanned, or whose code was typed. It takes the place of an earlier one; those in the cloud stay, and that Mac takes them over.
    async scanned(dev) { const old = all.get(''); if (old) await drop(''); for (const p of others()) p.dev.lost = true; P.off = []; P.shown = ''; keep(MAC, dev); saveMore(); asked = 0; const p = add(dev); p.in = true; return p; },
    list: () => [...all.values()].map((p) => ({ id: p.id, at: p.id ? atMac(p) : '', name: p.dev.name, on: p.id === P.shown })),
    count: () => all.size, save, load, away, drop, look, tellOthers, visit, draftsAt,
    // → that one, for the page to show
    show(id) { const p = all.get(id); if (p) { P.shown = id; saveMore(); if (p.w) { p.w.end(); p.w = null; } } return p || null; },
    shown: () => all.get(P.shown) || null,
    byPy: (py) => (py ? [...all.values()].find((p) => pyOf(p.dev) === py) : all.get('')) || null, // (one from before this says none: the Mac's)
    pyOf,
    // The key its notifications are signed with: one for all, the Mac's while it has one.
    vapid(own) { const m = all.get(''); return m ? m.dev.vapid || (P.shown ? '' : own) : own; },
    mac: () => all.has(''), first: () => all.get('') || null,
    // What others of them have waiting when the page opens: on its way, too.
    async rest() { for (const p of all.values()) if (p.id !== P.shown) { await load(p); away(p); } },
    // Out of all of them. call: to the one on screen, or null. → the names of those that can't be told now; then nothing was done.
    async leaveAll(call) {
      const ways = await Promise.all([...all.values()].map(async (p) => {
        if (p.id === P.shown && call) return { p, go: () => call('off', {}) };
        let end = () => {};
        const there = await new Promise((yes) => { visit(p.dev, (c, l) => new Promise((done) => { end = done; yes(() => Promise.resolve(c('off', {})).finally(() => { l.goes(); done(); })); })).then(() => yes(null)); });
        if (there) return { p, go: there, end };
        // (Not there: its place on the relay keeps the word, where that Pylon is new enough to read it.)
        const box = new MailOut(p.dev);
        return { p, go: p.dev.offs && await box.after(0).then(() => true, () => false) ? () => box.off() : null, end };
      }));
      const no = ways.filter((w) => !w.go).map((w) => w.p.dev.name);
      if (no.length) { for (const w of ways) if (w.end) w.end(); return no; }
      const left = [];
      for (const w of ways) { try { await w.go(); } catch (e) { if (!e.lost && !/Disconnected/.test(e.message)) { left.push(w.p.dev.name); continue; } } await drop(w.p.id); }
      return left;
    },
  };
}
module.exports = { pylons, packed, sized };
