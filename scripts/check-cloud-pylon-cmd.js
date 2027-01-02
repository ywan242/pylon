'use strict';
// pyl cloud for a Pylon in the cloud (docs/CLOUD-PYLON.md): its commands and what the agent that ordered it hears, with a Cloud
// played here. Nothing is asked of a service.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Refused } = require('../src/account');
const { commands } = require('../src/cloud-cmd');
const { Events } = require('../src/cloud-events');
const { told, Waited } = require('../src/cloud-pylon-cmd');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-pylon-cmd-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SEALED = 'eyJ-sealed-for-a-device';
let files = 0;

// A Cloud with one Pylon in it. then: what comes of a change, a moment later. card: what the user says at a card.
function world({ state = 'running', then = () => {}, card = 'done', x = {} } = {}) {
  const w = { events: [], calls: [], cards: [], news: [], shown: 0, n: 0 };
  w.thing = { id: 'r1', name: 'home', kind: 'pylon', state, tier: 'Standard', month_micros: 15e6, ordered_by: { jkt: 'me', agent: 'Ann' },
    machine: { version: '0.2.12', disk: 0.16, memory: 0.41, backup: { last: '2027-01-02T08:00:00Z', bytes: 5e8, only_you_can_open: true } }, ...x };
  w.say = (what, more) => w.events.push({ n: ++w.n, what, id: 'r1', name: 'home', ...more });
  const cloud = {
    async get(which, what, q) {
      if (what === 'events') { const l = w.events.filter((e) => e.n > q.after); if (!l.length && q.wait) await sleep(5); return { events: l }; }
      if (what !== 'show') return { resources: [] };
      w.shown++; if (w.onShow) w.onShow(w.shown);
      if (w.gone || q.name !== w.thing.name) throw new Refused('not_found', 'No such thing.');
      return JSON.parse(JSON.stringify(w.thing));
    },
    async change(which, what, b) { w.calls.push({ what, ...b }); if (w.refuse) throw new Refused(w.refuse, 'No.'); setTimeout(() => then(w, what, b), 10); return { id: 'r1', name: 'home', fee_until: '2027-02-02', ...(b.keep_copy !== false && { copy_until: '2027-02-01T00:00:00Z' }) }; },
  };
  const account = { in: () => ({ iss: 'i', sub: 'ada' }), where: () => ({ cloud: 'https://cloud.test' }), key: () => ({ jkt: 'me' }), state: () => ({}) };
  // (As cloud-asks.js's: done once what the click does is done.)
  const asks = { signedIn: async () => {}, can: (ctx) => !!ctx.task, async stands(ctx, c) { w.cards.push(c.view()); if (w.card) return w.card(c); if (card !== 'done') return card; await c.open(); return c.ready() ? 'done' : 'later'; } };
  const waited = w.waited = new Waited(), pylons = { connectedTo: () => !!w.here, is: (n) => n === 'home', waited };
  w.events_ = new Events({ account, cloud, asks: {}, file: path.join(dir, `${++files}.json`), tell: (task, m) => w.news.push(m.text), look() {}, rest: 5, heard: (e) => waited.takes(e) });
  const run = commands({ account, cloud, asks, pylons, opener: { forget() {} }, open: async () => {}, reach: (p) => p, polls: 5, ordered: () => {} });
  w.pyl = (line, ctx = { task: 't1' }) => run(line.split(' '), 'Ann', ctx);
  w.close = () => { if (w.events_.stop) w.events_.stop.abort(); };
  return w;
}
const done = (w, what, b) => { if (what === 'machine') w.say('machine', { do: b.do, result: 'done' }); };
const failed = (w) => { w.thing.state = 'running'; w.say('remove_failed', { why: 'disk', last_backup: '2027-01-01' }); };

const TESTS = {
  async 'show: in words, and nothing sealed'() {
    const w = world({ x: { link: { sealed: SEALED }, key_for: { server: 'r1', key: { kty: 'EC' }, seal: SEALED } } }); w.here = true;
    let r = await w.pyl('show home'); assert.strictEqual(r.code, 0); assert(!/eyJ|kty|sealed|key_for/.test(r.out), r.out);
    for (const t of ['This Mac is connected', 'Pylon 0.2.12 runs there, disk 16% full, memory 41% used.', 'Last backup: 2027-01-02, 500 MB.']) assert(r.out.includes(t), `${t}: ${r.out}`);
    w.here = false; Object.assign(w.thing, { state: 'creating', needs_key: true }); r = await w.pyl('show home'); assert.match(r.out, /pyl cloud bring-back home/); assert(!/eyJ|This Mac is connected/.test(r.out), r.out);
  },
  async 'restart and update: what came of it, not what came before'() {
    let w = world({ then: done }); w.say('machine', { do: 'restart', result: 'no_answer' });
    let r = await w.pyl('restart home --machine'); assert.strictEqual(r.code, 0, r.out); assert.strictEqual(w.calls[0].what + w.calls[0].do, 'machinerestart'); assert.strictEqual(JSON.stringify(w.calls[0]).includes('"what":"machine"'), true);
    w.thing.machine.update = { ready: '0.2.13' }; r = await w.pyl('update home'); assert.match(r.out, /updates to Pylon 0\.2\.13/);
    // Restarted by itself meanwhile: not the answer to this.
    w = world({ then: (v, what, b) => { v.say('machine', { do: 'restart', result: 'done', by_itself: true }); v.say('machine', { do: b.do, result: 'no_answer' }); } });
    r = await w.pyl('restart home'); assert.strictEqual(r.code, 1); assert.match(r.out, /doesn’t answer/);
    w = world(); r = await w.pyl('restart home'); assert.strictEqual(r.code, 0); assert.match(r.out, /hasn’t said yet/);
  },
  async 'remove: with a last backup'() {
    let w = world({ then: (v) => { v.thing.state = 'copy'; } }), r = await w.pyl('remove home');
    assert.strictEqual(r.code, 0, r.out); assert.match(r.out, /paid until 2027-02-02.*kept until 2027-02-01/); assert.deepStrictEqual([w.calls[0].keep_copy, w.cards.length], [true, 0]);
    w = world({ then: failed }); w.events_.ordered('r1', 't1'); r = await w.pyl('remove home'); await sleep(40);
    assert.strictEqual(r.code, 1); assert.match(r.out, /wasn’t removed.*\(disk\).*2027-01-01.*--copy last/); assert.deepStrictEqual(w.news, [], 'told twice'); w.close();
    w = world(); w.refuse = 'no_key'; r = await w.pyl('remove home'); assert.notStrictEqual(r.code, 0); assert.match(r.out, /--copy none/); assert.strictEqual(w.cards.length, 0);
  },
  async 'what’s in an answer isn’t told again, whichever comes first'() {
    const w = new Waited(), e = (what, id = 'r1') => w.takes({ what, id, name: 'home' });
    let done = w.for('home'); assert.strictEqual(e('remove_failed'), true); done.said('r1', 'remove_failed'); done(); assert.strictEqual(e('remove_failed'), false, 'the next one was kept back');
    done = w.for('home'); done.said('r1', 'remove_failed'); done(); assert.deepStrictEqual([e('ready'), e('remove_failed', 'r2'), e('remove_failed'), e('remove_failed')], [false, false, true, false]);
    done = w.for('home'); assert.strictEqual(e('machine'), false); done(); assert.strictEqual(e('ready'), false, 'it gave up waiting');
  },
  async 'remove without a new backup: only on the user’s click'() {
    for (const [copy, keep] of [['last', 'last'], ['none', false]]) {
      let w = world({ card: 'no' }), r = await w.pyl(`remove home --copy ${copy}`); assert.strictEqual(r.code, 2, r.out); assert.strictEqual(w.calls.length, 0, 'removed after a no');
      w = world({ card: 'later' }); r = await w.pyl(`remove home --copy ${copy}`); assert.notStrictEqual(r.code, 0); assert.strictEqual(w.calls.length, 0);
      w = world(); r = await w.pyl(`remove home --copy ${copy}`, {}); assert.notStrictEqual(r.code, 0); assert.deepStrictEqual([w.calls.length, w.cards.length], [0, 0]);
      w = world({ then: (v) => { v.thing.state = 'copy'; } }); r = await w.pyl(`remove home --copy ${copy}`); assert.strictEqual(r.code, 0, r.out); assert.deepStrictEqual([w.calls[0].keep_copy, w.cards.length], [keep, 1]);
      if (!keep) assert.match(r.out, /Nothing of it is kept/);
    }
    // Another has its name by the time it's clicked: nothing goes. Done from the card of an earlier command: said as it is.
    let g = world(); g.card = async (c) => { g.thing.id = 'r2'; await assert.rejects(c.open(), (e) => e.word === 'not_found'); return c.gone() ? 'gone' : 'done'; }; let q = await g.pyl('remove home --copy none'); assert.notStrictEqual(q.code, 0); assert.strictEqual(g.calls.length, 0);
    g = world(); g.card = async () => { g.thing.state = 'copy'; g.thing.fee_until = '2027-02-02'; return 'done'; }; q = await g.pyl('remove home --copy last'); assert.strictEqual(q.code, 0); assert.match(q.out, /is removed.*2027-02-02/);
    let w = world(), r = await w.pyl('remove home --copy some'); assert.strictEqual(r.code, 64); assert.strictEqual(w.calls.length, 0);
    w = world({ x: { kind: 'server' } }); r = await w.pyl('remove home --copy none'); assert.notStrictEqual(r.code, 0); assert.strictEqual(w.calls.length + w.cards.length, 0);
  },
  async 'the agent that ordered it hears what matters, once'() {
    const w = world(); w.events_.ordered('r1', 't1');
    w.say('ready'); w.say('needs_key'); w.say('machine', { do: 'restart', result: 'done' }); w.say('machine', { do: 'restart', result: 'done', by_itself: true }); w.say('machine', { do: 'key', result: 'wrong_key' }); w.say('start_failed', { why: 'no room' }); w.say('remove_failed', { why: 'disk' });
    await sleep(60); w.close();
    assert.deepStrictEqual(w.news, ['home is ready', 'home waits for the key to its backup', 'home was restarted', 'The key didn’t open the backup of home', 'home couldn’t be started', 'home wasn’t removed']);
    assert.match(told({ what: 'ready', name: 'home' }, 'Ann').full, /Ann \(archived/); assert.strictEqual(told({ what: 'machine', name: 'home', do: 'update', result: 'done' }), null);
  },
};

(async () => {
  let bad = 0;
  await Promise.all(Object.entries(TESTS).map(async ([name, f]) => { try { await f(); } catch (e) { bad++; console.error(`${name}: ${e.stack}`); } }));
  fs.rmSync(dir, { recursive: true, force: true });
  if (!bad) console.log(`pyl cloud for a Pylon: ${Object.keys(TESTS).length} ways, all right.`);
  process.exit(bad ? 1 : 0);
})();
