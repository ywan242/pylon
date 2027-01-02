'use strict';
// The user's cloud on a phone without a window (npm run check): what a phone may ask of it, what it's told, and that its words speak
// of the right place (src/phone-cloud.js). What's known of the cloud is made up here.
const assert = require('assert');
const { PhoneCloud, mayPage, mayMine } = require('../src/phone-cloud');

const SIZE = { processors: 2, memory_gb: 8, disk_gb: 80 };
const ROW = { id: 'r1', name: 'pylon-cloud', title: 'Pylon Cloud', state: 'running', step: '', tier: 'Small', month: 39e6, pausedFor: [], confirm: null, health: 'ok', why: '', help: '', includes: SIZE, backup: { last: '2027-02-02T04:00:00Z', failed: '' }, home: 'h1', needs: 0, paperAt: 0, keys: 1, said: null, fault: '', keptUntil: '', nextBill: '', feeUntil: '', fee: '$39', ais: { claude: {}, codex: {} }, chosen: [], moves: [], there: 2, leaving: null, wrong: '' };
const V = (r, more) => ({ on: true, down: '', at: 1, main: 'claude', offers: [{ offer: 'pylon', rate: 'r1', tiers: [{ tier: 'Small', fee: '$39', includes: SIZE }] }], movable: [{ ws: 'w1', name: 'Home', agents: ['A'], projects: [], stays: '' }, { ws: 'w2', name: 'Trips', agents: ['B'], projects: [], stays: 'B uses folders on this Mac' }], said: '', order: null, last: '', list: r ? [{ ...ROW, ...r }] : [], ...more });
const MINE = { on: true, browser: true, mac: '', known: true, at: 1, down: '', offer: null, things: [{ id: 'r1', name: 'Pylon Cloud', kind: 'pylon', state: 'running', health: 'ok', pausedFor: [], month: 39e6, used: null, stopped: null, held: '', why: '', help: '' }], pay: { state: 'fine', card: { last4: '4417', brand: 'Visa' }, next: null, unpaid: null, past: [] }, limit: { limit: 100e6, used: 39e6 }, waits: null };

function made(page, mine = MINE) {
  const w = { page, mine, did: [], ai: null, answer: {}, side: { offer: true, list: page.list.map((r) => ({ id: r.id, name: r.title, home: r.home, state: '', needs: false })) } };
  w.C = new PhoneCloud({ page: () => w.page, pageDo: async (a) => { if (a.do !== 'look') w.did.push(a); return w.answer; }, side: () => w.side, aiPage: () => w.ai, mine: () => w.mine, mineDo: async (a) => { w.did.push(a); return w.answer; }, mac: () => 'Studio', project: () => null });
  w.said = []; w.p = { link: { event: (n, d) => w.said.push(d) } };
  w.at = (at, id) => w.C.open(w.p, { at, id }).page;
  return w;
}
const has = (x, t) => JSON.stringify(x).includes(t), rest = (ms) => new Promise((r) => setTimeout(r, ms));

const TESTS = {
  async 'only what’s on the list, with nothing else in it'() {
    for (const a of [null, {}, { do: 'open', id: 'r1' }, { do: 'sell', id: 'r1' }, { do: 'pause' }, { do: 'pause', id: '../x' }, { do: 'remove', id: 'r1' }, { do: 'remove', id: 'r1', keep: false }, { do: 'remove', id: 'r1', keep: 'none' }, { do: 'ai', id: 'r1', ai: 'claude', what: 'again' }]) assert.strictEqual(mayPage(a), null, JSON.stringify(a));
    for (const a of [null, {}, { do: 'look' }, { do: 'page', url: 'https://x' }]) assert.strictEqual(mayMine(a), null, JSON.stringify(a));
    assert.deepStrictEqual(mayPage({ do: 'pause', id: 'r1', home: 'h9' }), { id: 'r1', do: 'pause' });
    assert.deepStrictEqual(mayPage({ do: 'remove', id: 'r1', keep: 'last', now: true, name: 'x' }), { id: 'r1', do: 'remove', keep: 'last', now: true });
    assert.strictEqual(mayPage({ do: 'move', id: 'r1', dir: 'back' }), null);
    assert.deepStrictEqual(mayPage({ do: 'move', id: 'r1', name: 'Garden', dir: 'back' }), { id: 'r1', do: 'move', ws: '', name: 'Garden', dir: 'back' });
    // (A paper key isn't typed there, and its AI's page opens there.)
    assert.deepStrictEqual(mayPage({ do: 'key', id: 'r1', paper: 'MKTR WQHB' }), { id: 'r1', do: 'key' });
    assert.deepStrictEqual(mayPage({ do: 'ai', id: 'r1', ai: 'claude', what: 'start', far: false }), { id: 'r1', do: 'ai', ai: 'claude', what: 'start', far: true });
    assert.deepStrictEqual(mayMine({ do: 'limit', to: '$1,500.50', jkt: 'other' }), { do: 'limit', to: 1500.5e6 });
  },
  async 'what isn’t on the list isn’t done'() {
    const w = made(V({})); w.at('page', 'r1');
    for (const x of [{ do: 'open', id: 'r1' }, { do: 'remove', id: 'r1', keep: false }, { mine: { do: 'look' } }]) assert.ok((await w.C.press(w.p, { x })).say);
    assert.strictEqual((await w.C.press(w.p, { x: { mine: { do: 'limit', to: 'lots' } } })).say, 'Type an amount.'); assert.deepStrictEqual(w.did, []);
    await w.C.press(w.p, { x: { do: 'pause', id: 'r1' } }); assert.deepStrictEqual(w.did, [{ id: 'r1', do: 'pause' }]);
    // (Nothing is pressed on a page that isn't open.)
    w.at('', ''); await w.C.press(w.p, { x: { do: 'pause', id: 'r1' } }); assert.strictEqual(w.did.length, 1);
  },
  async 'without the cloud nothing of it is told, and an open page closes'() {
    const w = made(V({})); assert.ok(w.at('bills'));
    Object.assign(w, { side: { offer: false, list: [] }, mine: { on: false }, page: { on: false, list: [] } });
    assert.strictEqual(w.C.brief(), null); w.C.tell(() => [w.p]); await rest(200);
    assert.strictEqual(w.said.pop().page, null); assert.strictEqual(w.at('page', ''), null);
  },
  async 'its words speak of the Mac, by name'() {
    const states = [V(null), V(null, { order: { title: 'Pylon Cloud', from: '', waits: 'card', opened: true } }), V({ chosen: [{ ws: 'w1', name: 'Home', agents: ['A'], projects: [] }] }), V({ moves: [{ ws: 'w1', name: 'Home', dir: 'to', state: 'off', done: 1, total: 2, waits: [], now: [], missing: [], left: [], err: 'There may be keys or passwords in files that were saved earlier: .env. Look at them first' }] }),
      V({ leaving: { off: true } }), V({ state: 'needs_key', home: '' }), V({ state: 'needs_key', home: '', keys: 0 }), V({ state: 'paused' }), V({ home: '', ais: null, state: 'setting_up', fault: 'x' })];
    for (const v of states) { const t = JSON.stringify(made(v).at('page', v.list.length ? 'r1' : '')); assert.ok(!/[Tt]his Mac|your browser/.test(t), t); }
    const moved = JSON.stringify(made(V({ moves: [{ ws: 'w1', name: 'Home', dir: 'to', state: 'done', done: 2, total: 2, waits: [], now: [], missing: [{ name: 'Gmail' }], left: ['a.env'], err: '' }] })).at('page', 'r1'));
    assert.ok(moved.includes('Left on Studio, may hold keys: a.env') && moved.includes('Not connected there: Gmail'));
    assert.strictEqual(made(V({})).C.here('Not connected here: Gmail\nLeft there, may hold keys: a.env\nPaused here: Site'), 'Not connected on Studio: Gmail\nLeft there, may hold keys: a.env\nPaused on Studio: Site');
    const w = made(V({ state: 'needs_key', home: '', keys: 0 })), page = w.at('page', 'r1'); assert.ok(has(page, 'Type it on Studio.')); assert.ok(!page.sections.some((x) => x.rows.some((r) => r.field)));
  },
  async 'a box is ticked for this phone, and what’s ticked is ordered'() {
    const w = made(V(null)), boxes = (p) => p.sections.flatMap((x) => x.rows).filter((r) => r.box !== undefined).map((r) => r.box);
    assert.deepStrictEqual(boxes(w.at('page', '')), [true, false]);
    assert.deepStrictEqual(boxes((await w.C.press(w.p, { ui: ['move', 'w2'] })).page), [true, true]);
    assert.deepStrictEqual((await w.C.press(w.p, { ui: ['move', 'w1'] })).page.pay.act.x.move, ['w2']);
    await w.C.press(w.p, { ui: ['move', 'nowhere'] }); assert.deepStrictEqual(Object.keys(w.p.cloud.ui.move).sort(), ['w1', 'w2']);
  },
  async 'without any backup it’s removed on the Mac only'() {
    const w = made(V({ said: { do: 'remove', result: 'failed', at: 1 } })), rows = w.at('page', 'r1').sections[0].rows;
    assert.deepStrictEqual(rows[0].acts.map((a) => (a.x ? a.x.keep : a.ui[0])), ['sure', 'last']); assert.ok(rows[0].d.includes('only be removed on Studio'));
  },
  async 'an AI’s page and code only for a sign-in that was begun on a phone'() {
    const w = made(V({ ais: { claude: { going: true, page: true, way: 'paste' }, codex: {} } })); let t = w.at('page', 'r1');
    assert.ok(has(t, 'Finish on Studio.') && !has(t, '"field"') && !has(t, 'https://'));
    w.ai = { url: 'https://claude.ai/x', type: '' }; t = w.at('page', 'r1'); assert.ok(has(t, 'https://claude.ai/x') && has(t, '"what":"code"'));
  },
  async 'the paper key is in the answer to its own button, and in nothing that comes after'() {
    const w = made(V({})); w.at('page', 'r1'); w.answer = { paper: 'MKTRWQHBZNDFPXGACJVERLSKTBYM', works: true };
    const r = await w.C.press(w.p, { x: { do: 'paper', id: 'r1' } }); assert.strictEqual(r.paper.groups.join(''), w.answer.paper); assert.ok(!has(r, 'nobody'));
    w.page = V({ title: 'Other' }); w.C.tell(() => [w.p]); await rest(200);
    assert.ok(w.said.length); assert.ok(!has(w.said, 'MKTR') && !has(w.p.cloud, 'MKTR'));
  },
  async 'only what’s new goes out'() {
    const w = made(V({})); w.at('page', 'r1'); w.C.tell(() => [w.p]); await rest(200); assert.strictEqual(w.said.length, 0);
    w.page = V({ health: 'down', help: 'Cloud restarts it by itself' }); w.C.tell(() => [w.p]); await rest(200); assert.strictEqual(w.said.length, 1); assert.ok(has(w.said, 'being restarted'));
  },
};
(async () => {
  let bad = 0;
  for (const [n, f] of Object.entries(TESTS)) { try { await f(); } catch (e) { bad++; console.log(`NO  ${n}\n${e.stack}`); } }
  if (bad) process.exit(1);
  console.log('The cloud on a phone: what it may ask, what it’s told.');
})();
