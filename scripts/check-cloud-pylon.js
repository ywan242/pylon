'use strict';
// The buyer's side of a Pylon in the cloud (docs/CLOUD-PYLON.md), with a Cloud and machines played here: ordering, connecting,
// the keys to the backups, and bringing one back. Nothing is asked of a service, and no Keychain is used.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Refused } = require('../src/account');
const { makeAsks } = require('../src/cloud-asks');
const { Kept, Keys } = require('../src/cloud-keys');
const { Pylons } = require('../src/cloud-pylon');
const { makeKeys } = require('../src/on-server-keys');
const SEAL = require('../src/cloud-seal');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-pylon-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, what) { for (const end = Date.now() + 8000; ;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`${what} didn’t happen`); await sleep(5); } }
const sealedAs = Buffer.from('sealed:'); // (so a secret in a file shows as one that isn't sealed)
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.concat([sealedAs, Buffer.from([...Buffer.from(s)].map((b) => b ^ 90))]), decryptString: (b) => { if (!b.subarray(0, 7).equals(sealedAs)) throw new Error('another Keychain'); return Buffer.from([...b.subarray(7)].map((x) => x ^ 90)).toString(); } };

// As the machine seals: without saying for whom (kid), when the key it got had no number.
function nameless(text, jwk) {
  const once = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), { kty, crv, x, y } = once.publicKey.export({ format: 'jwk' }), iv = crypto.randomBytes(12), n = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; };
  const key = crypto.createHash('sha256').update(Buffer.concat([n(1), crypto.diffieHellman({ privateKey: once.privateKey, publicKey: crypto.createPublicKey({ key: jwk, format: 'jwk' }) }), n(7), Buffer.from('A256GCM'), n(0), n(0), n(256)])).digest();
  const head = Buffer.from(JSON.stringify({ alg: 'ECDH-ES', epk: { kty, crv, x, y }, enc: 'A256GCM' })).toString('base64url'), c = crypto.createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(head)), body = Buffer.concat([c.update(text), c.final()]);
  return [head, '', ...[iv, body, c.getAuthTag()].map((b) => b.toString('base64url'))].join('.');
}

// ---- a machine: its own key, what others seal to, its first link, and the real half that takes the devices' keys ----
class Machine {
  constructor(server, { to, from }) {
    Object.assign(this, { server, to, from, devices: new Set(), once: '', opens: new Set(), links: 0 });
    this.own = SEAL.pair(); this.sealKey = SEAL.pair();
    this.at = path.join(dir, server); this.root = path.join(this.at, 'opt'); this.data = path.join(this.at, 'data');
    fs.mkdirSync(this.root, { recursive: true }); fs.writeFileSync(path.join(this.root, 'cloud.json'), JSON.stringify({ server }));
    this.keys = makeKeys({ dir: this.data, root: this.root, waits: 300 });
  }
  statement({ as = this.own.priv, server = this.server, until: u = Date.now() + 1e7, typ = 'pylon-seal+jwt' } = {}) {
    const b = (x) => Buffer.from(JSON.stringify(x)).toString('base64url'), t = `${b({ alg: 'ES256', typ })}.${b({ iss: server, seal: { kid: SEAL.thumb(this.sealKey.pub), ...this.sealKey.pub }, until: new Date(u).toISOString() })}`;
    return `${t}.${crypto.sign('sha256', Buffer.from(t), { key: crypto.createPrivateKey({ key: as, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  }
  link(to = this.to) { this.to = to; this.once = `link-${this.server}-${++this.links}`; this.sealed = nameless(JSON.stringify({ link: this.once, server: this.server }), to); }
  // What root does with the files: takes the keys into the backups.
  root_() {
    const d = path.join(this.data, 'server', 'keys'), f = path.join(this.root, 'keys.json');
    const now = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {};
    for (const who of fs.existsSync(d) ? fs.readdirSync(d) : []) {
      if (who.endsWith('.new')) continue;
      assert.strictEqual(fs.statSync(path.join(d, who)).mode & 0o77, 0, 'a key anybody on the machine can read');
      const key = fs.readFileSync(path.join(d, who), 'utf8').trim();
      for (const k of this.opens) if (k.startsWith(`${who} `)) this.opens.delete(k);
      if (key) { this.opens.add(`${who} ${key}`); now[who] = new Date().toISOString(); } else delete now[who];
      fs.writeFileSync(f, JSON.stringify(now)); fs.unlinkSync(path.join(d, who));
    }
  }
}

// ---- Cloud ----
class Cloud {
  constructor() { this.things = []; this.orders = new Map(); this.calls = []; this.machines = {}; this.n = 0; this.lose = false; this.backups = {}; }
  thing(name) { const t = this.things.find((x) => x.name === name && !['gone', 'copy'].includes(x.state)); if (!t) throw new Refused('not_found', 'No such thing.'); return t; }
  shown(t, me) { const { m, link_for, ...r } = t, key = m && { key_for: { server: m.server, key: m.own.pub, seal: m.forged || m.statement() } }; return { ...r, ...(t.state === 'creating' && m && m.sealed && link_for === me && { link: { sealed: m.sealed, until: 'x' } }), ...(t.needs_key && key) }; }
  for(jkt) {
    const c = this;
    return {
      async get(which, what, q = {}) {
        if (c.off) throw new Refused('down', 'It doesn’t answer now.', { down: true });
        if (what === 'list') return { resources: c.things.filter((t) => t.state !== 'gone').map(({ id, name, kind, state }) => ({ id, name, kind, state })) };
        if (what === 'show') return JSON.parse(JSON.stringify(c.shown(c.things.find((x) => x.name === q.name && x.state === 'copy') || c.thing(q.name), jkt)));
        throw new Error(what);
      },
      async buy(what, x) {
        c.calls.push({ what, x }); const k = JSON.stringify(x);
        if (c.refuse) { const e = c.refuse; c.refuse = null; throw e; }
        if (!c.orders.has(k)) {
          const id = `r_${++c.n}`, t = { id, name: x.name, kind: 'pylon', state: 'creating', setup: 'system', ordered_by: { jkt, agent: x.agent }, link_for: jkt, machine: {}, tier: 'Small' };
          t.m = c.machines[id] = new Machine(id, { to: x.choices.to, from: x.from }); c.things.push(t); c.orders.set(k, { id, name: x.name, state: 'creating' });
        }
        if (c.lose) { c.lose = false; throw new Refused('down', 'It doesn’t answer now.', { down: true }); }
        return c.orders.get(k);
      },
      async change(which, what, x) {
        c.calls.push({ what, x }); const t = c.thing(x.name);
        if (what !== 'machine') return {};
        if (x.do === 'link') { if (t.m.devices.size) throw new Refused('has_device', 'A device is connected.'); t.link_for = jkt; t.m.link(x.to); }
        if (x.do === 'key') { const got = JSON.parse(SEAL.open(x.sealed, t.m.sealKey.priv)); assert.strictEqual(got.server, t.m.server); t.m.got = got; }
        return {};
      },
    };
  }
}

// ---- a Mac with Pylon ----
function mac(cloud, name, { at = path.join(dir, name), cards } = {}) {
  fs.mkdirSync(at, { recursive: true });
  const jkt = `jkt-${name}`, file = path.join(at, 'cloud-pylons.sealed'), homesFile = path.join(at, 'homes.json');
  const homes = fs.existsSync(homesFile) ? JSON.parse(fs.readFileSync(homesFile)) : [], away = [], toasts = [], it = { jkt, file, homes, away, toasts, at, asked: 0 };
  const account = { in: () => (it.out ? null : { iss: 'i', sub: 'ada' }), where: () => ({ cloud: 'https://cloud.test' }), key: () => ({ jkt }), state: () => ({}) };
  const api = cloud.for(jkt), kept = new Kept({ file, safe }), m = (h) => cloud.machines[h.server];
  const keys = new Keys({ kept, again: 30, tell() {}, has: (id) => homes.some((h) => h.id === id), ask: async (id, fn, a) => { it.asked++; const h = homes.concat(away).find((x) => x.id === id); if (!m(h).devices.has(h.device)) throw new Error('not reached'); return m(h).keys.answer({ id: h.device }, a); } });
  const pylons = new Pylons({ account, cloud: api, asks: makeAsks({ account, cloud: api, open: async () => {}, cards }), kept, keys, tell() {}, toast: (t) => toasts.push(t), listen() {}, retry: 20,
    devices: { read: (t) => (/^link-/.test(t) ? t : null), has: (id) => homes.some((h) => h.id === id), by: (id) => (id && (homes.find((h) => h.cloud === id) || {}).id) || '', show() {}, needs: (id) => (homes.find((h) => h.id === id) || {}).needs || 0,
      hidden: (id) => away.some((h) => h.id === id), aside(id) { const i = homes.findIndex((h) => h.id === id); if (i >= 0) away.push(...homes.splice(i, 1)); }, back(id) { const i = away.findIndex((h) => h.id === id); if (i >= 0) homes.push(...away.splice(i, 1)); },
      drop(id) { for (const l of [homes, away]) { const i = l.findIndex((h) => h.id === id); if (i >= 0) l.splice(i, 1); } }, mark(id, cloud, name) { Object.assign(homes.concat(away).find((h) => h.id === id), { cloud, name }); },
      async join(once, id, name) {
        if (it.noNet) throw Object.assign(new Error('no answer'), { code: 'silent' });
        const c = Object.values(cloud.machines).find((x) => x.once === once);
        if (!c) throw Object.assign(new Error('used'), { code: 'used' });
        c.once = ''; c.sealed = ''; const h = { id: crypto.randomBytes(6).toString('hex'), name, cloud: id, server: c.server, device: crypto.randomBytes(6).toString('hex') };
        c.devices.add(h.device); homes.push(h); fs.writeFileSync(homesFile, JSON.stringify(homes)); return h.id;
      } } });
  // (Closed: its clocks stop too.)
  return Object.assign(it, { kept, keys, pylons, close() { clearTimeout(pylons.timer); clearTimeout(keys.timer); pylons.soon = () => {}; keys.later = () => {}; it.out = true; } });
}
const row = (p, name) => p.pylons.view().list.find((r) => r.name === name);
const order = (p, name, more) => p.pylons.act({ do: 'order', name, offer: 'pylon', rate: 'r', tier: 'Small', ...more });
const word = async (p) => { const r = await p; return r.fault ? r.fault.word : 'fine'; };
// Nothing secret in what a screen gets.
function plain(p, ...secrets) { const t = JSON.stringify(p.pylons.view()); for (const s of [...p.kept.data.keys.flatMap((k) => [k.key, k.paper]), ...p.kept.data.machines.map((m) => m.priv && m.priv.d), ...secrets]) if (s) assert(!t.includes(s), 'a secret in view()'); }
const running = (cloud, name) => { const t = cloud.thing(name); t.state = 'running'; return t; };

const TESTS = {
  async 'ordered, connected by itself, and its key given'() {
    const c = new Cloud(), a = mac(c, 'a1');
    assert.deepStrictEqual(Object.keys((await order(a, 'home'))).includes('fault'), false);
    const t = c.thing('home'), sent = c.calls[0].x.choices.to;
    assert.deepStrictEqual(Object.keys(sent).sort(), ['crv', 'kty', 'x', 'y'], 'only the public half goes');
    const d = a.kept.data.machines[0].priv.d;
    assert(!fs.readFileSync(a.file, 'utf8').includes(d)); assert.strictEqual(fs.statSync(a.file).mode & 0o77, 0);
    await until(() => row(a, 'home'), 'the look'); assert.deepStrictEqual([row(a, 'home').state, row(a, 'home').step], ['setting_up', 'system']); plain(a);
    t.m.link(); a.pylons.heard({ what: 'ready', id: t.id });
    await until(() => a.homes.length, 'connecting'); await until(() => a.toasts.length, 'the toast');
    assert(!a.kept.data.machines[0].priv, 'the half is thrown away'); assert.strictEqual(a.homes[0].name, 'Home', 'the name it was ordered with'); running(c, 'home');
    await until(() => a.kept.data.keys.length, 'a key'); assert.strictEqual(a.kept.data.keys[0].given, '');
    t.m.root_(); await until(() => a.kept.data.keys[0].given, 'the key taken');
    assert.deepStrictEqual([...t.m.opens], [`mac-${a.homes[0].device} ${a.kept.data.keys[0].key}`]);
    assert.deepStrictEqual(a.kept.data.keys[0].things, [t.id]);
    const r = a.pylons.act({ do: 'paper', name: 'home' }); await sleep(30); t.m.root_(); const p = await r;
    assert.match(p.paper, /^([A-HJ-NP-Z2-9]{4}-){6}[A-HJ-NP-Z2-9]{4}$/); assert.strictEqual(p.works, true);
    assert.deepStrictEqual(await a.pylons.act({ do: 'paper', name: 'home' }), p, 'the same one again'); assert.strictEqual(t.m.opens.size, 2); plain(a);
    // How long its last backup would be kept: Cloud's word, and none where it says none.
    assert.strictEqual(a.pylons.view().list[0].keepDays, 0); c.thing('home').copy_days = 30; await a.pylons.look(); assert.strictEqual(a.pylons.view().list[0].keepDays, 30);
    // Written down: said once, and kept. How many things wait for the user there comes with the row.
    assert.deepStrictEqual([a.pylons.view().list[0].paperAt, a.pylons.view().list[0].needs], [0, 0]); await a.pylons.act({ do: 'paper-kept', name: 'home' }); a.homes[0].needs = 2;
    assert(Date.now() - a.pylons.view().list[0].paperAt < 5000); assert.strictEqual(a.pylons.view().list[0].needs, 2); assert(a.kept.data.keys[0].paperAt);
    // This Mac is taken off: its key goes, the one on paper stays.
    // (Brought back from a backup it no longer knows what it was given: root's list does. And a Mac that was connected twice has two.)
    { const id = 'abcdefabcdef'; t.m.opens.add(`mac-${id} K`); const f = path.join(t.m.root, 'keys.json'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), [`mac-${id}`]: 'then' })); fs.rmSync(path.join(t.m.data, 'server', 'keys-given.json')); t.m.keys.off({ id: '000000000000', before: [id] }); t.m.root_(); assert(![...t.m.opens].some((x) => x.startsWith(`mac-${id}`))); }
    t.m.keys.off({ id: a.homes[0].device }); t.m.root_(); assert.deepStrictEqual([...t.m.opens], [`paper-${a.homes[0].device} ${p.paper}`]);
    a.close();
  },
  async 'an answer that was lost: the same order again, and one machine'() {
    const c = new Cloud(), a = mac(c, 'a2'); c.lose = true;
    assert.strictEqual(await word(order(a, 'home')), 'down'); assert.strictEqual(await word(order(a, 'home')), 'fine');
    assert.strictEqual(c.things.length, 1); assert.deepStrictEqual(c.calls[0].x, c.calls[1].x);
    // Lost for good: the thing is known by its name.
    c.lose = true; assert.strictEqual(await word(order(a, 'two')), 'down'); await a.pylons.look();
    assert.strictEqual(a.kept.data.machines.find((m) => m.name === 'two').id, c.thing('two').id);
    c.refuse = new Refused('name_taken', 'Taken.'); assert.strictEqual(await word(order(a, 'three')), 'name_taken'); assert(!a.kept.data.machines.some((m) => m.name === 'three'));
    a.close();
  },
  async 'off when it was ready: it goes on at the next start'() {
    const c = new Cloud(), a = mac(c, 'a3'); await order(a, 'home'); await a.pylons.look(); a.close();
    c.thing('home').m.link(); const b = mac(c, 'a3'); assert.strictEqual(b.homes.length, 0); b.pylons.changed();
    await until(() => b.homes.length === 1, 'connecting after a start'); b.close();
    const again = mac(c, 'a3'); again.pylons.changed(); await again.pylons.look(); assert.strictEqual(again.homes.length, 1); assert.strictEqual(c.calls.filter((x) => x.what === 'machine').length, 0); again.close();
  },
  async 'no internet at that moment: tried again'() {
    const c = new Cloud(), a = mac(c, 'a4'); a.noNet = true; await order(a, 'home'); c.thing('home').m.link(); a.pylons.heard({ what: 'ready', id: c.thing('home').id });
    await until(() => (row(a, 'home') || {}).fault === 'silent', 'the fault'); c.off = true; await until(() => a.pylons.view().down, 'Cloud away'); c.off = false; a.noNet = false;
    await until(() => a.homes.length, 'connecting'); await until(() => row(a, 'home').fault === '', 'no fault'); a.close();
  },
  async 'its half is lost: a new link to a new key; another Mac of theirs asks for nothing'() {
    const c = new Cloud(), a = mac(c, 'a5'); await order(a, 'home'); const t = c.thing('home'), was = t.m.to; await a.pylons.look(); a.close(); t.m.link(); fs.unlinkSync(a.file);
    const other = mac(c, 'a5-other'); other.pylons.changed(); await other.pylons.look(); await sleep(50); assert.strictEqual(other.homes.length, 0); assert.strictEqual(c.calls.filter((x) => x.what === 'machine').length, 0);
    const b = mac(c, 'a5'); b.pylons.changed(); await until(() => b.homes.length, 'connecting with a new half'); assert.notDeepStrictEqual(t.m.to, was);
    // From there on nobody gets another.
    t.state = 'creating'; await other.pylons.look(); assert.strictEqual(await word(other.pylons.act({ do: 'connect', name: 'home' })), 'has_device'); b.close(); other.close();
  },
  async 'a link changed on its way is not followed'() {
    const c = new Cloud(), a = mac(c, 'a6'); await order(a, 'home'); const t = c.thing('home'); t.m.link(); const p = t.m.sealed.split('.'); p[3] = (p[3][0] === 'A' ? 'B' : 'A') + p[3].slice(1); t.m.sealed = p.join('.');
    await a.pylons.look(); await until(() => a.homes.length, 'a new link'); assert.strictEqual(t.m.links, 2); a.close();
  },
  async 'a file that can’t be opened: nothing is written over, and an order puts it aside'() {
    const at = path.join(dir, 'a7'); fs.mkdirSync(at); fs.writeFileSync(path.join(at, 'cloud-pylons.sealed'), 'b3RoZXI=');
    const quiet = console.error; console.error = () => {}; const c = new Cloud(), a = mac(c, 'a7'); console.error = quiet;
    await a.pylons.look(); assert.throws(() => a.kept.save(), /Keychain/); await order(a, 'home');
    assert(fs.readdirSync(at).some((f) => f.includes('.shut-') && fs.readFileSync(path.join(at, f), 'utf8') === 'b3RoZXI=')); assert.strictEqual(new Kept({ file: a.file, safe }).data.machines.length, 1); a.close();
  },
  async 'brought back: only to a machine that proves itself, and only on the user’s click'() {
    let card = null; const c = new Cloud(), cards = { where: () => '', wait: (x) => new Promise((done) => { card = { x, done }; }) }, a = mac(c, 'a8', { cards });
    await order(a, 'home'); const old = c.thing('home'); old.m.link(); await a.pylons.look(); await until(() => a.homes.length, 'connecting'); await until(() => a.kept.data.keys.length, 'the key'); old.m.root_(); await until(() => a.kept.data.keys[0].given, 'given');
    const key = a.kept.data.keys[0].key; old.state = 'gone'; await a.pylons.look();
    await order(a, 'home', { from: 'bk_1', was: old.id }); const t = c.thing('home'); t.needs_key = true; await a.pylons.look();
    assert.deepStrictEqual([row(a, 'home').state, row(a, 'home').keys], ['needs_key', 1]); await sleep(60); assert.strictEqual(t.m.got, undefined, 'never by itself');
    const stranger = SEAL.pair();
    for (const bad of [{ as: stranger.priv }, { server: 'r_99' }, { until: Date.now() - 1 }, { typ: 'dpop+jwt' }]) { t.m.forged = t.m.statement(bad); assert.strictEqual(await word(a.pylons.act({ do: 'key', name: 'home' })), 'bad_seal', JSON.stringify(Object.keys(bad))); }
    t.m.forged = ''; assert.strictEqual(t.m.got, undefined);
    // By an agent: a card, and nothing before its click.
    await assert.rejects(a.pylons.bringBack('home', {}), (e) => e.word === 'not_yet');
    let asked = a.pylons.bringBack('home', { task: 't1' }); await until(() => card, 'the card'); await sleep(30); assert.strictEqual(t.m.got, undefined); card.done('no'); await assert.rejects(asked, (e) => e.word === 'not_in'); assert.strictEqual(t.m.got, undefined);
    card = null; asked = a.pylons.bringBack('home', { task: 't1' }); await until(() => card, 'the card'); assert(!JSON.stringify(card.x.view()).includes(key)); await card.x.open(); assert.strictEqual(card.x.ready(), true); card.done('done'); await asked;
    assert.deepStrictEqual(t.m.got, { key, server: t.m.server }); assert(!JSON.stringify(c.calls).includes(key), 'Cloud could read it');
    await a.pylons.look(); assert.strictEqual(row(a, 'home').state, 'restoring'); a.pylons.heard({ what: 'machine', id: t.id, do: 'key', result: 'wrong_key' }); assert.deepStrictEqual([row(a, 'home').state, row(a, 'home').said.result], ['needs_key', 'wrong_key']);
    assert.strictEqual(await word(a.pylons.act({ do: 'key', name: 'home' })), 'fine');
    t.needs_key = false; t.state = 'running'; await until(async () => { await a.pylons.look(); return a.homes.length; }, 'the entry back'); assert.strictEqual(row(a, 'home').home, a.homes[0].id); assert(a.kept.data.keys[0].things.includes(t.id)); plain(a); a.close();
  },
  async 'removed: its entry leaves the menu, and comes back with it'() {
    const c = new Cloud(), a = mac(c, 'a11'), ready = async (x) => { await x.pylons.look(); await until(() => x.homes.length, 'connecting'); await until(() => x.kept.data.keys.length, 'the key'); };
    await order(a, 'home'); const old = c.thing('home'); old.m.link(); await ready(a); old.m.root_(); const home = a.homes[0].id, key = a.kept.data.keys[0].key, seen = () => [a.homes.length, a.away.length];
    // Another Mac of theirs, connected with it as with any Mac.
    const o = mac(c, 'a11-other'), h = { id: 'feedfeedfeed', server: old.m.server, device: 'abcdabcdabcd', name: 'srv-1' }; old.m.devices.add(h.device); o.homes.push(h); await o.keys.reached({ id: h.id, name: h.name });
    o.pylons.changed(); await o.pylons.look(); assert.deepStrictEqual([o.homes[0].cloud, row(o, 'home').home, row(o, 'home').orderedHere], [old.id, h.id, false]);
    for (const s of ['paused', 'pausing', 'removing', 'running']) { old.state = s; await a.pylons.look(); assert.deepStrictEqual(seen(), [1, 0], s); }
    Object.assign(old, { state: 'starting', needs_key: true }); await a.pylons.look(); assert.deepStrictEqual(seen(), [1, 0], 'its disk is lost'); Object.assign(old, { state: 'copy', needs_key: false });
    await a.pylons.look(); await o.pylons.look(); assert.deepStrictEqual([...seen(), o.homes.length, o.away.length], [0, 1, 0, 1]); assert.deepStrictEqual([row(a, 'home').state, row(a, 'home').home], ['copy', '']);
    // Brought back: what's left of the old one is there beside it.
    await order(a, 'home', { from: 'bk_1', was: old.id }); old.name = 'home-copy'; const t = c.thing('home'); t.needs_key = true; await a.pylons.look(); assert.deepStrictEqual(seen(), [0, 1], 'not before it has its key');
    assert.strictEqual(await word(a.pylons.act({ do: 'key', name: 'home' })), 'fine'); assert.deepStrictEqual(t.m.got, { key, server: t.m.server }, 'it asks for no link: that Pylon knows this Mac');
    await a.pylons.look(); assert.deepStrictEqual(seen(), [0, 1]); Object.assign(t, { needs_key: false, setup: 'restoring' }); await a.pylons.look(); assert.deepStrictEqual(seen(), [0, 1]);
    for (const d of old.m.devices) t.m.devices.add(d); o.away[0].server = a.away[0].server = t.m.server; t.setup = 'starting'; await until(async () => { await a.pylons.look(); return a.homes.length; }, 'the entry back'); assert.deepStrictEqual([a.homes[0].id, a.away.length], [home, 0], 'the same entry');
    t.state = 'running'; await a.pylons.look(); await a.pylons.look(); assert.deepStrictEqual(seen(), [1, 0]); await o.pylons.look(); await until(() => o.homes.length, 'the other Mac has it back'); assert.strictEqual(o.homes[0].id, h.id);
    old.state = 'gone'; await a.pylons.look(); await o.pylons.look(); assert.deepStrictEqual([...seen(), o.homes.length], [1, 0, 1], 'the old backup goes, this one stays');
    a.close(); o.close();
  },
  async 'its backup is gone: the rest goes, though not on one wrong answer'() {
    const c = new Cloud(), a = mac(c, 'a12'); await order(a, 'home'); const t = c.thing('home'); t.m.link(); await a.pylons.look(); await until(() => a.kept.data.keys.length, 'the key'); t.state = 'running'; await a.pylons.look();
    t.state = 'gone'; await a.pylons.look(); await a.pylons.look(); assert.deepStrictEqual([a.homes.length, a.away.length, a.kept.data.keys.length], [0, 1, 1]);
    t.state = 'running'; await a.pylons.look(); assert.deepStrictEqual([a.homes.length, a.away.length], [1, 0], 'Cloud was wrong');
    a.out = true; t.state = 'gone'; a.pylons.changed(); await a.pylons.look(); assert.strictEqual(a.homes.length, 1, 'signed out'); a.out = false; a.pylons.changed(); await a.pylons.look(); await a.pylons.look(); assert.strictEqual(a.away.length, 1);
    a.kept.data.machines[0].gone -= 8 * 86400000; c.off = true; await a.pylons.look(); assert.strictEqual(a.kept.data.keys.length, 1, 'no answer isn’t gone'); c.off = false;
    await a.pylons.look(); assert.deepStrictEqual([a.homes.length, a.away.length, a.kept.data.keys.length, a.kept.data.machines.length], [0, 0, 1, 0]); assert.deepStrictEqual(a.keys.fits(['r_x']), [], 'kept, and never a guess'); a.close();
  },
  async 'the wrong key says nothing about whose it is, and the right one can still be given'() {
    let card; const c = new Cloud(), a = mac(c, 'a13', { cards: { where: () => '', wait: (x) => new Promise((done) => { card = { x, done }; }) } });
    for (const n of ['one', 'two']) { await order(a, n); const t = c.thing(n); t.m.link(); await a.pylons.look(); await until(() => a.kept.data.keys.some((k) => k.things.includes(t.id)), 'its key'); t.m.root_(); await until(() => a.kept.data.keys.find((k) => k.things.includes(t.id)).given === t.id, 'given'); t.state = 'running'; }
    const [one, two] = a.kept.data.keys; await order(a, 'back', { from: 'bk_9' }); const t = c.thing('back'), give = (key) => a.pylons.act({ do: 'key', name: 'back', ...(key && { key }) }); t.needs_key = true; await a.pylons.look();
    assert.deepStrictEqual((await give()).fault.needs.keys.map((k) => k.name), ['one', 'two']); assert.strictEqual(await word(give(one.id)), 'fine'); a.pylons.heard({ what: 'machine', id: t.id, do: 'key', result: 'wrong_key' }); await a.pylons.look();
    assert.deepStrictEqual([row(a, 'back').home, row(a, 'back').keys, one.things.includes(t.id)], ['', 2, false]); assert.strictEqual(await word(give(two.id)), 'fine'); assert.strictEqual(t.m.got.key, two.key);
    // One key only, and another's: it's said so, and it isn't given without a pick.
    a.pylons.heard({ what: 'machine', id: t.id, do: 'key', result: 'wrong_key' }); a.kept.data.keys = [one]; await a.pylons.look(); assert.strictEqual(await word(give()), 'which');
    const p = a.pylons.bringBack('back', { task: 't1' }); await until(() => card, 'the card'); assert.match(card.x.view().detail, /only has the key of one/); const sent = c.calls.length;
    // Another has its name by the time it's clicked.
    t.state = 'gone'; const n = { ...t, id: 'r_new', state: 'creating' }; c.things.push(n); await assert.rejects(card.x.open(), (e) => e.word === 'changed'); assert.strictEqual(card.x.gone(), true); card.done('gone'); await assert.rejects(p, (e) => e.word === 'not_ready'); assert.strictEqual(c.calls.length, sent); a.close();
  },
  async 'a guess, and the right key came from elsewhere: nothing is tied to it'() {
    const c = new Cloud(), a = mac(c, 'a17'); for (const n of ['one', 'two']) { await order(a, n); const t = c.thing(n); t.m.link(); await a.pylons.look(); await until(() => a.kept.data.keys.some((k) => k.things.includes(t.id)), 'its key'); t.m.root_(); t.state = 'running'; }
    const one = a.kept.data.keys[0]; await order(a, 'back', { from: 'bk_9' }); const t = c.thing('back'); t.needs_key = true; await a.pylons.look(); assert.strictEqual(await word(a.pylons.act({ do: 'key', name: 'back', key: one.id })), 'fine');
    t.needs_key = false; t.state = 'running'; await a.pylons.look(); await until(() => !a.pylons.of(t.id).tried, 'asked which machine it is'); await a.pylons.look();
    assert.deepStrictEqual([row(a, 'back').home, one.things.includes(t.id)], ['', false]); assert.strictEqual(await word(a.pylons.act({ do: 'paper', name: 'back' })), 'not_connected'); a.close();
  },
  async 'another machine gets the keys too, and is tried again until it has them'() {
    const c = new Cloud(), a = mac(c, 'a14'); await order(a, 'home'); const t = c.thing('home'); t.m.link(); await a.pylons.look(); await until(() => a.kept.data.keys.length, 'the key'); t.m.root_(); await until(() => a.kept.data.keys[0].given === t.id, 'given'); t.state = 'running'; await a.pylons.look();
    const pp = a.pylons.act({ do: 'paper', name: 'home' }); await sleep(30); t.m.root_(); await pp; const h = a.homes[0], m2 = c.machines['r_1-2'] = new Machine('r_1-2', {}); m2.devices.add(h.device); h.server = 'r_1-2';
    await a.keys.reached({ id: h.id, name: 'home' }); assert.strictEqual(a.kept.data.keys[0].given, '', 'not taken yet'); await sleep(50); m2.root_(); await until(() => { m2.root_(); return a.kept.data.keys[0].paperGiven === 'r_1-2'; }, 'both given again'); assert.strictEqual(m2.opens.size, 2);
    // Nobody connects, but Cloud says that nobody could open its backups.
    a.keys.asked.clear(); const n = a.asked; t.machine = { backup: { only_you_can_open: false } }; await a.pylons.look(); await until(() => a.asked > n, 'asked again'); a.close();
  },
  async 'another Mac of theirs: no other Mac is taken for it; a file that opens later isn’t put aside'() {
    const c = new Cloud(), a = mac(c, 'a15'); await order(a, 'home'); const t = c.thing('home'); t.m.link(); await a.pylons.look(); await until(() => a.kept.data.keys.length, 'the key'); t.state = 'running';
    const b = mac(c, 'a15-other'); b.homes.push({ id: '0rdinary', name: 'Mac mini' }); b.pylons.changed(); await b.pylons.look(); assert.strictEqual(row(b, 'home').home, ''); assert.strictEqual(await word(b.pylons.act({ do: 'open', name: 'home' })), 'not_connected'); b.close(); a.close();
    const real = safe.decryptString, say = console.error; console.error = () => {}; safe.decryptString = () => { throw new Error('not now'); }; const d = mac(c, 'a15'); safe.decryptString = real; console.error = say; assert(d.kept.shut);
    await order(d, 'two'); assert.strictEqual(d.kept.data.keys.length, 1); assert(!fs.readdirSync(d.at).some((f) => f.includes('.shut-'))); d.close();
  },
  async 'every device lost: the paper opens it, and the new Mac gets the link'() {
    const c = new Cloud(), a = mac(c, 'a9'); await order(a, 'home', { from: 'bk_1' }); const t = c.thing('home'); t.needs_key = true; await a.pylons.look(); const paper = SEAL.newKey();
    assert.strictEqual(await word(a.pylons.act({ do: 'key', name: 'home' })), 'no_key'); assert.strictEqual(await word(a.pylons.act({ do: 'key', name: 'home', paper: 'ABCD' })), 'bad_paper'); assert.strictEqual(await word(a.pylons.act({ do: 'key', name: 'home', paper: '' })), 'bad_paper');
    assert.strictEqual(await word(a.pylons.act({ do: 'key', name: 'home', paper: paper.toLowerCase().replace(/-/g, ' ') })), 'fine');
    assert.strictEqual(t.m.got.key, paper); assert(t.m.got.to); plain(a, paper); t.needs_key = false; t.m.link(t.m.got.to); a.pylons.heard({ what: 'ready', id: t.id });
    await until(() => a.homes.length, 'connecting'); assert(!fs.readFileSync(a.file, 'utf8').includes(paper)); a.close();
  },
  async 'gone, signed out, and what a screen may ask'() {
    const c = new Cloud(), a = mac(c, 'a10'); await order(a, 'home'); await a.pylons.look(); c.thing('home').state = 'gone'; await a.pylons.look();
    assert(a.kept.data.machines[0].gone && !a.kept.data.machines[0].priv); assert.strictEqual(a.pylons.view().list.length, 0);
    assert.strictEqual(await word(a.pylons.act({ do: 'remove', name: 'home' })), 'misuse'); assert.strictEqual(await word(a.pylons.act({ do: 'nothing' })), 'misuse'); assert.strictEqual(await word(a.pylons.act({ do: 'paper', name: 'home' })), 'not_connected');
    await order(a, 'two'); await a.pylons.look(); a.pylons.changed(); a.out = true; a.pylons.changed(); assert.deepStrictEqual(a.pylons.view().list, []); assert.strictEqual(a.pylons.view().on, false); assert.strictEqual(await word(order(a, 'three')), 'signed_out'); a.close();
  },
  async 'the machine takes no key that isn’t one, and a Mac that isn’t rented takes none'() {
    const m = new Machine('r_77', {}); await assert.rejects(m.keys.answer({ id: '../../etc/x' }, { key: SEAL.newKey() })); await assert.rejects(m.keys.answer({ id: 'abcdefabcdef' }, { key: 'x\ny' }));
    fs.unlinkSync(path.join(m.root, 'cloud.json')); assert.deepStrictEqual(await m.keys.answer({ id: 'abcdefabcdef' }, {}), { takes: false, server: '' });
  },
  async 'no agent and no guest presses it'() {
    const { NEVER } = require('../src/operate');
    assert(NEVER.has('account-pylons-do'));
  },
};

(async () => {
  let bad = 0;
  for (const [name, f] of Object.entries(TESTS)) try { await f(); } catch (e) { bad++; console.error(`${name}: ${e.stack}`); }
  fs.rmSync(dir, { recursive: true, force: true });
  if (!bad) console.log(`A Pylon in the cloud: ${Object.keys(TESTS).length} ways, all right.`);
  process.exit(bad ? 1 : 0);
})();
