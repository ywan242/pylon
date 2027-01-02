'use strict';
// How many things wait for the user on a Pylon that isn't shown here (src/needs-there.js), over a relay on this Mac.
//   node scripts/check-needs-there.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const { Link, Room, seals: S } = require('../src/link'), { Tells, Asks } = require('../src/needs-there');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'needs-')), PORT = 20000 + Math.floor(Math.random() * 20000), relay = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 300; i++) { if (fn()) return; await sleep(20); } assert.fail(`didn’t happen: ${what}`); };
const r = spawn(process.execPath, [path.join(__dirname, '../relay/server.js')], { env: { PATH: process.env.PATH, PORT, RELAY_DIR: dir, STUN_PORT: PORT + 1 }, stdio: 'ignore' });
process.on('exit', () => { r.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
(async () => {
  for (let i = 0; i < 100 && !await fetch(relay).then(() => true, () => false); i++) await sleep(50);
  const h = { key: S.b64u(S.rand(32)), room: S.b64u(S.rand(32)), relay }, notes = [], heard = [];
  const spy = new Room(relay, h.room); await spy.make('owner'); spy.on('note', (m) => notes.push(m)); spy.listen();
  const home = () => { const l = new Link({ ...h, home: true }).start(); return { l, t: new Tells(h.key, l.room) }; };
  let a = home(); a.t.now(2);
  const q = new Asks(h, { again: 400, wait: 300 }); q.on('change', (n) => heard.push(n));
  await until(() => q.n === 2, 'the number');
  a.t.now(3); await until(() => q.n === 3, 'a new number, unasked'); a.t.now(0); await until(() => q.n === 0, 'none'); a.t.now(12); await until(() => q.n === 12, 'twelve');
  assert.deepStrictEqual(heard, [2, 3, 0, 12]); assert.strictEqual(a.l.isOpen, false, 'no connection is open for it');
  // The relay sees notes of one length, and no number; one passed on again, or made by somebody else, is nothing.
  const said = notes.filter((m) => m.t === 'needs'); assert(said.length >= 4); assert.strictEqual(new Set(said.map((m) => JSON.stringify(m).length)).size, 1);
  const { f, ...first } = said[0]; await spy.post(first); await spy.post({ t: 'needs', r: 'x', d: first.d }); await spy.post({ t: 'needs', r: 'x' }); await spy.post({ t: 'needs?', r: 'x', d: 'y' }); await sleep(150); assert.strictEqual(q.n, 12);
  // A connection beside it isn't disturbed, nor is the count.
  const l = new Link({ ...h, home: false }).start(); let lost = 0; a.l.handle('hi', () => 'yes'); l.on('lost', () => lost++); await until(() => l.isOpen, 'a connection'); assert.strictEqual(await l.call('hi'), 'yes'); a.t.now(1); await until(() => q.n === 1, 'one'); await sleep(900); assert.strictEqual(lost, 0); l.end();
  // That Pylon closes: it can't be told. Open again, it's asked at once.
  a.l.end(); await until(() => q.n === 0, 'off'); a = home(); await sleep(50); a.t.now(4); await until(() => q.n === 4, 'back');
  // An older one never answers.
  a.l.end(); const old = new Link({ ...h, home: true }).start(); await until(() => q.n === 0, 'an older one'); await sleep(1000); assert.strictEqual(q.n, 0); old.end();
  q.end(); spy.end(); const k = notes.length; assert(k); console.log('What waits for the user elsewhere: all right.'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
