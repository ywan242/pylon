'use strict';
// One phone with two Pylons (docs/PHONE-PYLONS.md): the real devices.js of a Mac and of a Pylon in the cloud, the real relay, and a
// phone played here. Electron is a stand-in; nothing leaves this Mac.
const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const Module = require('module');
const { EventEmitter } = require('events');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-pylons-'));
const any = () => new Proxy(function () {}, { get: (t, k) => (k === 'prototype' ? {} : k === 'on' || k === 'once' ? () => {} : k === 'isSupported' || k === 'isOnBatteryPower' ? () => false : k === Symbol.toPrimitive ? () => '' : any()), apply: () => any() });
require('../src/net-hint');
const load = Module._load;
Module._load = function (what, ...a) { return what === 'electron' ? { app: Object.assign(new EventEmitter().setMaxListeners(0), { getVersion: () => '0', getPath: () => dir, isPackaged: false }), Menu: class {}, Notification: any(), powerMonitor: any(), powerSaveBlocker: any(), nativeTheme: {}, dialog: {}, clipboard: {}, shell: {}, webContents: any(), nativeImage: any(), BaseWindow: class {}, WebContentsView: class {}, session: any(), systemPreferences: any(), ipcMain: any(), screen: any() } : load.call(this, what, ...a); };
const { Devices } = require('../src/devices');
const { Link, LinkOffer, joinLink, deviceName } = require('../src/link');
const { MailOut } = require('../src/mailbox');
void deviceName;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, what, ms = 8000) { for (const end = Date.now() + ms; ;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`${what} didn’t happen`); await sleep(20); } }
const port = () => new Promise((yes) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => yes(p)); }); });
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() };

const relays = {}; // each group’s own: one relay lets one address keep only 64 connections open
function pylon(name, cloud, where = '') {
  const file = path.join(dir, `${where}${name}.json`), sent = [];
  const D = new Devices({ file, safe, cloud, settings: { get: () => false }, relay: () => relays[where], win: () => null, changed: () => { if (D.pylons) D.pylons.tell(); }, say: (t) => sent.push(t), shut: () => false, leave: async () => {}, outside: (f) => f(), waitsDir: dir,
    home: { far: any(), gone() {}, outside: (f) => f() }, there: { files: { put: () => '' } },
    phone: { name: () => name, rows: () => [], spaces: () => [], projects: () => [], pins: () => [], pastNew: () => '', task: () => null, steps: () => [], limits: () => [], ai: { needs: () => [] }, looked() {}, seen() {}, talk: () => ({}), voice: () => null, off: () => null, far: () => any() } });
  // (phones' own options are laid over devices.js's: these mustn't take the place of its.)
  D.start();
  return Object.assign(D, { title: name, quit() { D.over = true; clearTimeout(D.pylons.timer); D.phones.quit(); for (const s of D.home.seats.values()) s.link.end(); for (const w of D.waits.values()) w.end(); } });
}
// The phone's side of one connection.
async function connect(L) { const r = await joinLink(L, { name: 'iPhone', kind: 'phone' }); return Object.assign(on(r), r); }
function on(r) {
  const o = { got: [], bye: false, gone: false }, l = new Link({ key: r.key, room: r.room, relay: r.relay });
  l.on('event', (n, d) => { o.got.push([n, d]); if (n === 'bye') o.bye = true; }); l.on('gone', () => { o.gone = true; });
  l.start(); o.link = l; o.call = (fn, a) => l.call(fn, a || {}); o.up = () => until(() => l.isOpen, 'The connection'); return o;
}
// A phone scans a Pylon's QR code; a Mac connects with the cloud's link.
async function scan(D) { const L = await LinkOffer.make(D.o.relay()); new LinkOffer({ link: L, name: D.title, done: (d) => D.added(Object.assign({}, d, { kind: 'phone' })) }).start(); const p = await connect(L); await p.up(); return p; }
async function mac(M, C) { const L = await LinkOffer.make(C.o.relay()); new LinkOffer({ link: L, name: C.title, done: (d) => C.added(d) }).start(); return M.cloudJoin({ ...L, name: C.title }, 'r_1', C.title); }
const phonesOf = (D) => D.data.devices.filter((d) => d.kind === 'phone').map((d) => d.name);

// Each group has a Mac, a cloud Pylon and a phone of its own, and they go side by side.
const groups = [{
  async 'a phone gets the cloud Pylon from the Mac, once, and keeps it without the Mac'(w) {
    const { M, C, p } = w, { list } = await p.call('pylons');
    assert.deepStrictEqual(list, [{ id: w.id, name: 'Cloud', cloud: 'r_1' }]);
    const r = await p.call('pylon-join', { id: w.id }); assert(r.link, JSON.stringify(r));
    const c = w.c = await connect(r.link); await c.up();
    const look = await c.call('look'); assert.strictEqual(look.offs, true); assert.strictEqual(look.key, M.data.push.pub, 'one key for the phone’s notifications');
    const e = C.data.devices.find((d) => d.kind === 'phone'); assert.strictEqual(e.of, M.data.devices[0].id); assert.strictEqual(e.room, c.room);
    assert(!JSON.stringify(M.data).includes(c.key), 'the Mac has the phone’s key to the cloud');
    assert.deepStrictEqual(await p.call('pylon-join', { id: w.id, room: c.room }), { known: true });
    await assert.rejects(joinLink(r.link, { name: 'x', kind: 'phone' }), /used|old/);
    // (the phone asks the cloud for more Pylons: it has none, and a phone may not bring one)
    assert.deepStrictEqual((await c.call('pylons')).list, []);
    await assert.rejects(c.call('phone-let', {}), /Unknown/);
  },
  async 'a new link takes the old connection’s place'(w) {
    const r = await w.p.call('pylon-join', { id: w.id }); const c2 = await connect(r.link); await c2.up();
    await until(() => w.c.bye || w.c.gone, 'The old one’s end'); w.c.link.end(); w.c = c2;
    assert.strictEqual(w.C.data.devices.filter((d) => d.kind === 'phone').length, 1);
  },
  async 'disconnected on the cloud: out there, not brought again, still on the Mac'(w) {
    const { C, p } = w;
    C.disconnect(C.data.devices.find((d) => d.kind === 'phone').id);
    await until(() => w.c.bye || w.c.gone, 'Its end'); w.c.link.end();
    assert.deepStrictEqual(await p.call('pylon-join', { id: w.id }), { fault: 'off' });
    assert(p.link.isOpen);
  },
  async 'scanned anew on the Mac, it comes again; the Mac’s word about its phones cleans up'(w) {
    const p2 = w.p2 = await scan(w.M), r = await p2.call('pylon-join', { id: w.id }); w.c = await connect(r.link); await w.c.up();
    w.M.disconnect(w.M.data.devices[1].id);
    await until(() => w.c.bye || w.c.gone, 'Out of the cloud too'); w.c.link.end(); p2.link.end();
    await until(() => !w.M.data.homes[0].phonesOut.length, 'The cloud’s yes');
  },
}, {
  async 'disconnected on the Mac while it joins: the link is over'(w) {
    const p = await scan(w.M), r = await p.call('pylon-join', { id: w.id }); assert(r.link);
    w.M.disconnect(w.M.data.devices.find((d) => d.room === p.room).id); p.link.end();
    await until(() => !w.M.data.homes[0].phonesOut.length, 'The cloud’s yes');
    await assert.rejects(connect(r.link), /used|old|offline/);
    assert(!w.C.data.devices.some((d) => d.kind === 'phone'));
  },
}, {
  async 'disconnected on the Mac while the cloud is off, and the Mac is off when it’s back'(w) {
    const p = await scan(w.M), r = await p.call('pylon-join', { id: w.id }), c = await connect(r.link); await c.up();
    w.C.quit(); await sleep(300);
    w.M.disconnect(w.M.data.devices.find((d) => d.room === p.room).id); p.link.end();
    assert.deepStrictEqual(w.M.view().homes[0].out, ['iPhone 2'], 'Settings says it’s still let in there');
    await until(async () => (await new MailOut(w.M.data.homes[0]).after(0)).some((x) => x.h.phones), 'Its word on the relay');
    w.M.quit();
    let opened = false; c.link.on('open', () => { opened = true; });
    const C2 = w.C = pylon('Cloud', true, w.at);
    await until(() => !C2.data.devices.some((d) => d.kind === 'phone'), 'The phone’s end'); await sleep(500);
    assert(!opened, 'the phone was let in first'); c.link.end();
    w.M = pylon('Mac', false, w.at); w.M.pylons.say();
    await until(() => !w.M.data.homes[0].phonesOut.length, 'The cloud’s yes');
  },
}, {
  async 'the phone’s own word, left on the relay'(w) {
    const p = await scan(w.M), r = await p.call('pylon-join', { id: w.id }), c = await connect(r.link); await c.up(); c.link.end();
    w.C.quit(); await new MailOut(c).off();
    w.C = pylon('Cloud', true, w.at);
    await until(() => !w.C.data.devices.some((d) => d.kind === 'phone'), 'Its end');
    p.link.end();
  },
}, {
  async 'a list that waited is no news after a later one'(w) {
    const { M, C } = w, d = C.data.devices.find((x) => x.kind !== 'phone'), phone = M.data.devices.find((x) => x.kind === 'phone');
    const { p } = w;
    C.data.phonesOff = []; const r = await p.call('pylon-join', { id: w.id }); const c = await connect(r.link); await c.up();
    C.pylons.are(d, { of: [], n: d.phonesN - 1 }); assert(C.data.devices.some((x) => x.of === phone.id));
    await assert.rejects(async () => C.pylons.are(C.data.devices.find((x) => x.kind === 'phone'), { of: [], n: Infinity }), /Unknown/);
    // The Mac is out: its phone stays, or goes with it. (First with another key for notifications: its own.)
    assert.strictEqual((await c.call('look', { own: true })).key, C.data.push.pub);
    assert.deepStrictEqual(C.view().devices.find((x) => x.id === d.id).phones, ['iPhone']);
    C.disconnect(d.id, false, true);
    assert.strictEqual(C.data.devices.length, 0); c.link.end(); p.link.end();
  },
}, {
  async 'the phone’s own word while it’s connected; another Mac of theirs brings it, and it’s that one’s then'(w) {
    const r = await w.p.call('pylon-join', { id: w.id }), c = await connect(r.link); await c.up();
    await w.p.call('off'); await until(() => !w.M.data.devices.length, 'Out of the Mac’s list'); w.p.link.end();
    await until(() => !w.C.data.devices.some((d) => d.kind === 'phone'), 'Out of the cloud’s'); c.link.end();
    const p = await scan(w.M), c1 = await connect((await p.call('pylon-join', { id: w.id })).link); await c1.up();
    const B = pylon('Mac B', false, w.at), id = await mac(B, w.C), b = await scan(B), r2 = await b.call('pylon-join', { id, room: c1.room });
    const c2 = await connect(r2.link); await c2.up();
    await until(() => c1.bye || c1.gone, 'The old one’s end');
    const l = w.C.data.devices.filter((d) => d.kind === 'phone'); assert.deepStrictEqual(l.map((d) => d.of), [B.data.devices[0].id]);
    B.disconnect(B.data.devices[0].id); await until(() => !w.C.data.devices.some((d) => d.kind === 'phone'), 'One click is enough');
    for (const x of [p, b, c1, c2]) x.link.end();
    B.quit();
  },
}, {
  async 'an older Pylon in the cloud'(w) {
    const O = pylon('Old', false, w.at), id = await mac(w.M, O), p = await scan(w.M);
    assert.deepStrictEqual(await p.call('pylon-join', { id }), { fault: 'old' });
    assert(!w.M.homeOf(id).phones); p.link.end(); O.quit();
  },
}, {
  async 'a new phone joins while an old one is disconnected: the old one is out, whichever word gets there first'(w) {
    const c = await connect((await w.p.call('pylon-join', { id: w.id })).link); await c.up();
    const fresh = await scan(w.M), id = w.M.data.devices.find((d) => d.room === w.p.room).id, ask = w.M.ask.bind(w.M);
    w.M.ask = async (h, fn, ...r) => { if (fn === 'phones-are') await sleep(500); return ask(h, fn, ...r); };
    w.M.disconnect(id); const r = await fresh.call('pylon-join', { id: w.id }); assert(r.link, JSON.stringify(r));
    await until(() => !(w.M.data.homes[0].phonesOut || []).length, 'The cloud’s yes');
    assert.deepStrictEqual(phonesOf(w.C), []); await until(() => c.bye || c.gone, 'The old one’s bye');
    c.link.end(); fresh.link.end();
  },
}, {
  async 'the Mac disconnected from the cloud and connected anew: the same phone, once, and out when it’s disconnected'(w) {
    const c = await connect((await w.p.call('pylon-join', { id: w.id })).link); await c.up();
    w.M.forget(w.id);
    const id = await mac(w.M, w.C), { list } = await w.p.call('pylons');
    assert.deepStrictEqual(list, [{ id, name: 'Cloud', cloud: 'r_1' }]); assert.notStrictEqual(id, w.id);
    await until(() => w.C.data.devices.some((d) => d.kind === 'phone' && d.by === w.C.data.devices.filter((x) => x.kind === 'mac').pop().id), 'It’s the Mac’s again');
    assert.deepStrictEqual(await w.p.call('pylon-join', { id, room: c.room }), { known: true });
    w.M.disconnect(w.M.data.devices[0].id); await until(() => !phonesOf(w.C).length, 'It’s out'); await until(() => c.bye || c.gone, 'Its bye');
    c.link.end(); w.p.link.end();
  },
  async 'a copied Mac (another Pylon that says it’s the same one) leaves the first one its phones'(w) {
    const p = await scan(w.M), id = w.M.data.homes[0].id, c = await connect((await p.call('pylon-join', { id })).link); await c.up();
    const by = w.C.data.devices.find((d) => d.kind === 'phone').by, K = pylon('Copy', false, w.at);
    await mac(K, w.C); const d = w.C.data.devices.filter((x) => x.kind !== 'phone').pop(), first = w.C.data.devices.find((x) => x.id === by);
    await w.M.ask(id, 'phones-are', { of: w.M.pylons.ours(), n: w.M.pylons.next(w.M.data.homes[0]), mac: w.M.pylons.me() });
    await sleep(20); w.C.pylons.adopt(d, first.mac); assert.strictEqual(w.C.data.devices.find((x) => x.kind === 'phone').by, by);
    c.link.end(); p.link.end(); K.quit(); w.M.disconnect(w.M.data.devices[0].id); await until(() => !phonesOf(w.C).length, 'It’s out');
  },
  async 'a phone that forgot it had one joins it anew: the old one makes room'(w) {
    const p = w.p = await scan(w.M), id = w.M.data.homes[0].id, c = await connect((await p.call('pylon-join', { id })).link); await c.up();
    const c2 = await connect((await p.call('pylon-join', { id, room: '' })).link); await c2.up();
    await until(() => phonesOf(w.C).length === 1, 'One phone'); c.link.end(); c2.link.end(); p.link.end();
  },
}, {
  async 'the cloud removed, the phone disconnected, the cloud brought back: it’s out'(w) {
    const c = await connect((await w.p.call('pylon-join', { id: w.id })).link); await c.up();
    await w.M.aside(w.id); w.M.disconnect(w.M.data.devices[0].id); await sleep(300); assert.strictEqual(phonesOf(w.C).length, 1);
    w.M.back(w.id); await until(() => !phonesOf(w.C).length, 'It’s out'); c.link.end(); w.p.link.end();
  },
}, {
  async 'the cloud back from an old backup: a Mac connected anew takes its old entry with it, and nobody else’s'(w) {
    const { M, p } = w, file = path.join(dir, `${w.at}Cloud.json`), macs = (D) => D.data.devices.filter((d) => d.kind !== 'phone');
    const c = await connect((await p.call('pylon-join', { id: w.id })).link); await c.up();
    // A copy of this Mac, which says the same of who it is, and hasn't been heard from for long: it stays.
    const K = pylon('Copy', false, w.at); await mac(K, w.C); K.quit();
    const [first, copy] = macs(w.C); copy.mac = first.mac; w.C.save();
    const old = fs.readFileSync(file);
    w.C.disconnect(first.id); M.byeOf(M.data.homes[0]); assert.deepStrictEqual(M.data.left.map((x) => x.room), [first.room]);
    await mac(M, w.C); assert.strictEqual(macs(w.C).length, 2); const mid = macs(w.C)[1]; assert(!mid.before);
    M.forget(M.data.homes[0].id); w.C.quit(); await sleep(200);
    fs.writeFileSync(file, old); w.C = pylon('Cloud', true, w.at); const offs = []; w.C.on('off', (d, again) => offs.push([d.id, again]));
    assert.deepStrictEqual(macs(w.C).map((d) => d.id), [first.id, copy.id]);
    w.id = await mac(M, w.C);
    const now = macs(w.C); assert.deepStrictEqual([now.length, now[0].id, now[1].name, now[1].before], [2, copy.id, first.name, [first.id]]);
    assert.deepStrictEqual(offs, [[first.id, true]], 'its key to the backups stays');
    assert.strictEqual(w.C.data.devices.find((d) => d.kind === 'phone').by, now[1].id, 'its phone is its own again');
    assert.deepStrictEqual(await p.call('pylon-join', { id: w.id, room: c.room }), { known: true }); c.link.end();
  },
  async 'given up while the cloud was off: the same'(w) {
    const n = w.C.data.devices.length; w.C.quit(); await sleep(200); w.M.forget(w.id); w.C = pylon('Cloud', true, w.at);
    w.id = await mac(w.M, w.C); assert.strictEqual(w.C.data.devices.length, n);
  },
  async 'a copied Mac gives up the connection it has from the first and connects anew: the first one keeps its entry'(w) {
    const { M } = w, K = pylon('Copy', false, w.at), h = M.data.homes[0], macs = () => w.C.data.devices.filter((d) => d.kind !== 'phone').map((d) => d.room);
    K.data.homes.push({ ...h }); K.forget(h.id); assert.deepStrictEqual(K.data.left.map((x) => x.room), [h.room]);
    await sleep(1200); await M.ask(h.id, 'phones-are', { of: M.pylons.ours(), n: M.pylons.next(h), mac: M.pylons.me() });
    const n = macs().length; await mac(K, w.C); K.quit();
    assert.strictEqual(macs().length, n + 1); assert(macs().includes(h.room), 'the first one is out');
    await M.ask(h.id, 'phones-are', { of: M.pylons.ours(), n: M.pylons.next(h), mac: M.pylons.me() });
  },
  async 'a phone takes nobody’s entry out, nor does anyone on a Mac’s own Pylon'(w) {
    const places = (D) => D.data.devices.map((d) => ({ room: d.room, ago: -5000 })), was = places(w.C); assert.strictEqual(w.C.pylons.before({ kind: 'phone', room: 'x', was }).length, 0);
    assert(w.C.pylons.before({ kind: 'mac', room: 'x', was }).length); assert.strictEqual(w.M.pylons.before({ kind: 'mac', room: 'x', was: places(w.M) }).length, 0);
    w.p.link.end();
  },
  async 'on a server, it says which backup it came from until that was seen'() {
    const at = require.resolve('../src/on-server'), own = Object.getOwnPropertyDescriptor(process, 'platform'), f = path.join(dir, 'server', 'put-back');
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ at: 2000, from: 1000 }));
    try {
      Object.defineProperty(process, 'platform', { ...own, value: 'linux' }); process.env.PYLON_SERVER = dir; delete require.cache[at];
      const S = require(at); assert.deepStrictEqual([S.putBack(dir), S.putBack(dir, true), S.putBack(dir)], [1000, 0, 0]);
    } finally { Object.defineProperty(process, 'platform', own); delete process.env.PYLON_SERVER; delete require.cache[at]; }
  },
}];

(async () => {
  let bad = 0;
  await Promise.all(groups.map(async (tests, i) => {
    const w = { at: `${i}-` };
    let name = 'The start', server;
    try {
      // A port given back may be taken by another check before the relay has it: it ends then, and begins again on others.
      for (let n = 1, up; !up; n++) {
        const at = await port(), relay = relays[w.at] = `http://127.0.0.1:${at}`; let over = false;
        server = spawn(process.execPath, [path.join(__dirname, '..', 'relay', 'server.js')], { env: { ...process.env, PORT: at, STUN_PORT: await port(), RELAY_DIR: path.join(dir, `relay${i}`) }, stdio: 'ignore' });
        server.on('exit', () => { over = true; });
        await until(() => over || fetch(`${relay}/phone/`).then(() => true, () => false), 'The relay', 20000);
        await sleep(100); up = !over;
        if (!up && n === 5) throw new Error('The relay ended five times');
      }
      w.M = pylon('Mac', false, w.at); w.C = pylon('Cloud', true, w.at); w.id = await mac(w.M, w.C); w.p = await scan(w.M);
      for (const [n, f] of Object.entries(tests)) { const t = Date.now(); name = n; await f(w); if (process.argv[2]) console.log(`ok  ${n} (${Date.now() - t} ms)`); }
    } catch (e) { bad++; console.error(`NO  ${name}\n${e.stack}`); }
    if (server) server.kill();
  }));
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
})();
