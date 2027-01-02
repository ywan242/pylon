'use strict';
// "Cloud" in Settings (docs/ACCOUNT.md, In Settings): what's known of the things, bills, card and limit (src/cloud-mine.js), and
// what a screen says of it (ui/pages/cloud-say.js), with a Cloud and a Payment played here.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Refused } = require('../src/account');
const { Mine } = require('../src/cloud-mine');
const SAY = require('../ui/pages/cloud-say');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-mine-')), now = Date.parse('2027-02-03T12:00:00Z'), $ = (n) => n * 1e6;
const thing = (kind, name, more) => ({ id: `id-${name}`, name, kind, state: 'running', health: 'ok', month_micros: $(14), tier: 'Basic', used_percent: 20, paused_for: [], ordered_by: { jkt: 'me', agent: '' }, ...more });
const BILL = { state: 'fine', pause_at: null, money: 'pretend', card: { last4: '4417' }, confirm: null, past: [], later: [],
  next: { number: 'n', state: 'open', charge_date: '2027-02-14', total_micros: $(57.77), tax_micros: $(4.77), lines: [{ type: 'fee', name: 'pylon-cloud', ref: 'id-pylon-cloud', tier: 'Pylon', amount_micros: $(39), from: '2027-02-14', to: '2027-03-13' }] } };
const LIMITS = { limits: [{ jkt: 'me', limit_micros: $(100), used_micros: $(53) }] };

function made(name, { things = [], bill = BILL, limits = LIMITS, who = 'ann', offers = [{ kind: 'pylon', tiers: [{ month_micros: $(39) }] }] } = {}) {
  const w = { things, bill, limits, who, offers, asked: [], pages: [], told: 0, fault: null, page: false };
  const get = async (at, what, q) => {
    w.asked.push(`${at} ${what}`);
    if (w.fault) throw w.fault;
    if (what === 'list') return { resources: w.things, ...(w.ever && { ever: true }) };
    if (what === 'show') { const r = w.things.find((x) => x.name === q.name); if (!r) throw new Refused('not_found', 'Gone.'); return r; }
    if (what === 'offers') return { offers: w.offers };
    if (what === 'bills') return q && q.number ? { number: q.number, charge_date: '2027-01-20', total_micros: $(12.31), lines: [] } : w.bill;
    return w.limits;
  };
  w.mine = new Mine({ account: { in: () => (w.who ? { iss: 'i', sub: w.who } : null), where: () => ({ identity: 'i', payment: 'p', cloud: 'c' }), key: () => ({ jkt: 'me' }) },
    cloud: { get, change: async (at, what, c) => { w.asked.push(`change ${what}`); w.set = c; return w.page ? { page: 'https://pay/x' } : {}; } },
    asks: { open: async (r) => { w.pages.push(r.page); }, cardPage: async () => ({ page: 'https://pay/card' }) },
    file: path.join(dir, `${name}.json`), tell: () => { w.told++; }, title: (r) => (r.kind === 'pylon' ? 'Pylon Cloud' : ''), opens: (r) => (r.kind === 'pylon' ? 'open-it' : ''), back: (r) => (r.kind === 'pylon' ? 'back-it' : ''), order: 'order-it', mac: () => 'Studio', polls: 5, hour: 1e6 });
  w.look = async () => { w.mine.changed(); await w.mine.look(); return w.mine.view(); };
  return w;
}
const one = async (kind, more, o) => SAY.cloudThing((await made('one', { ...o, things: [thing(kind, kind === 'pylon' ? 'pylon-cloud' : 'shop', more)] }).look()).things[0], now);

(async () => {
  // Signed out: nothing, and nobody is asked.
  let w = made('out', { who: '' });
  assert.deepStrictEqual(w.mine.view(), { on: false }); w.mine.changed(); await w.mine.look();
  assert.strictEqual(w.asked.length, 0); assert.ok((await w.mine.act({ do: 'card' })).fault); assert.strictEqual(w.mine.needs(), 0);

  // Nothing bought: what a Pylon costs, and Payment isn't asked (that would make an account there).
  w = made('none'); let v = await w.look();
  assert.deepStrictEqual(v.offer, { month: $(39), opens: 'order-it' }); assert.strictEqual(v.pay, null); assert.ok(!w.asked.some((x) => x.startsWith('payment')));
  // All of it removed since, perhaps from another Mac: its bills are there.
  w = made('ever'); w.ever = true; v = await w.look(); assert.ok(v.pay); assert.strictEqual(v.things.length, 0);
  w = made('no-offer', { offers: [{ kind: 'server', tiers: [{}] }] }); assert.strictEqual((await w.look()).offer, null);

  // Bought: the whole of it. Removed since: its bills are still asked for.
  w = made('two', { things: [thing('pylon', 'pylon-cloud', { month_micros: $(39) }), thing('project', 'shop', { address: 'https://shop.example/' }), thing('server', 'old', { state: 'gone' })] }); v = await w.look();
  assert.deepStrictEqual(v.things.map((x) => [x.name, x.opens]), [['Pylon Cloud', 'open-it'], ['shop', '']]);
  assert.deepStrictEqual(SAY.cloudNext(v, now), { t: 'Next bill, February 14', d: '$53 in fees and $4.77 tax', total: '$57.77' });
  assert.deepStrictEqual(SAY.cloudLimit(v), { text: '$53 of $100', part: 53 });
  assert.strictEqual(SAY.cloudCard(v.pay.card), 'Card ending 4417'); assert.deepStrictEqual(SAY.cloudAsks(v, now), []);
  assert.deepStrictEqual(SAY.cloudThing(v.things[1], now), { id: 'id-shop', kind: 'project', t: 'shop', d: 'shop.example', state: { cls: 'ok', text: 'Running well' }, fee: '$14 a month', used: null, back: false });
  w.things = []; assert.ok((await w.look()).pay);
  // Another account: nothing of the first one's.
  w.who = 'ben'; w.mine.changed(); v = w.mine.view(); assert.ok(!v.known && !v.pay && !v.things.length); await w.mine.look(); assert.strictEqual(w.mine.view().pay, null);

  // No answer: what was known stays, with its time.
  w = made('down', { things: [thing('server', 'shop')] }); await w.look(); w.fault = new Refused('down', 'No answer.'); await w.mine.look(); v = w.mine.view();
  assert.ok(v.things.length === 1 && v.down && /^Pylon’s cloud doesn’t answer now\. This is from \d/.test(SAY.cloudOff(v)));
  const n = w.asked.length; w.mine.view(); assert.strictEqual(w.asked.length, n); // (a screen that asks again starts no look by itself)

  // Each moment of a thing.
  let t = await one('server', { health: 'down', health_why: 'It doesn’t answer', health_help: 'Restart it.' });
  assert.deepStrictEqual([t.state.text, t.state.cls, t.d], ['Down', 'bad', 'It doesn’t answer. Restart it.']);
  const at = new Date(now); at.setHours(0, 5); const since = at.toISOString(); // (today, wherever this runs)
  t = await one('pylon', { health: 'down', health_why: 'the machine doesn’t answer', health_help: 'Cloud restarts it by itself.', health_since: since }); assert.strictEqual(t.d, 'Down since 12:05 AM. Cloud restarts it by itself.');
  t = await one('project', { health: 'down', health_why: 'web doesn’t run: it stopped', health_help: 'Look at its log.', health_since: '2027-01-30T12:00:00Z' }); assert.strictEqual(t.d, 'Down since January 30. Web doesn’t run: it stopped.');
  t = await one('server', { health: 'care', health_why: 'disk 93% full', health_help: 'free space, or change its size' }); assert.strictEqual(t.d, 'Disk 93% full. Free space, or change its size.');
  t = await one('website', { used_percent: 86, next_tier: { tier: 'tier 2', month_micros: $(29) } }); assert.deepStrictEqual([t.used, t.state, t.d], [86, null, 'Full, it moves to tier 2: $29 a month.']);
  t = await one('database', { used_percent: 90, when_full: 'nothing_new' }); assert.ok(/nothing new/.test(t.d));
  t = await one('server', { at_next_bill: { tier: 'Small', month_micros: $(7), date: '2027-02-14' } }); assert.strictEqual(t.d, 'Small, $7 a month, from February 14');
  t = await one('pylon', { state: 'paused', paused_for: ['user'] }); assert.deepStrictEqual([t.state.cls, t.state.text, t.d], ['off', 'Paused', 'Its agents wait. The fee goes on.']);
  t = await one('pylon', { state: 'paused', paused_for: ['card'], data_goes: '2027-03-21' }); assert.strictEqual(t.d, 'Until the bill is paid. Its data goes on March 21.');
  t = await one('server', { state: 'creating', health: null }); assert.deepStrictEqual(t.state, { cls: '', text: 'Setting up' });
  t = await one('pylon', { state: 'copy', copy_until: '2027-03-03' }); assert.deepStrictEqual([t.t, t.d, t.back, t.fee], ['Pylon Cloud was removed', 'Its last backup is kept until March 3.', true, '']);
  t = await one('project', { state: 'copy', copy_until: '2027-03-03' }); assert.strictEqual(t.back, false);
  t = await one('website', { month_micros: 0, address: 'javascript:alert(1)' }); assert.deepStrictEqual([t.fee, t.d], ['Free', 'Website']);

  // The limit is in the way: what it needs, Payment's page, and it's over once the limit is there.
  w = made('over', { things: [thing('website', 'Shop', { move_stopped: { tier: 'Plus', month_micros: $(29), why: 'limit_reached' } })], limits: { limits: [{ jkt: 'me', limit_micros: $(60), used_micros: $(53) }] } }); v = await w.look();
  let [a] = SAY.cloudAsks(v, now); assert.deepStrictEqual([a.t, a.d, a.label], ['Shop needs $15 more', 'The limit of $60 leaves $7.', 'Raise to $68']);
  w.page = true; assert.deepStrictEqual(await w.mine.act({ do: 'raise', id: 'id-Shop' }), { opened: true }); assert.deepStrictEqual([w.pages.length, w.set.limit_micros], [1, $(68)]);
  [a] = SAY.cloudAsks(w.mine.view(), now); assert.strictEqual(a.t, 'Finish in your browser');
  w.limits = { limits: [{ jkt: 'me', limit_micros: $(68), used_micros: $(53) }] }; await w.mine.look(); assert.strictEqual(w.mine.view().waits, null);
  w.page = false; assert.deepStrictEqual(await w.mine.act({ do: 'limit', to: $(50) }), { opened: false }); assert.strictEqual(w.mine.view().waits, null);
  // Nobody set this Pylon's limit: it shares one, and its own lowered one counts too. Raised by a person, it has its own.
  const shared = { limit_micros: $(50), used_micros: $(47) }, mine = (limit, used) => ({ jkt: 'me', limit_micros: $(limit), used_micros: $(used), shared: true });
  w.limits = { limits: [mine(50, 7)], shared }; await w.mine.look(); assert.deepStrictEqual(SAY.cloudLimit(w.mine.view()), { text: '$47 of $50', part: 94 }); assert.strictEqual(w.mine.view().things[0].stopped.over.to, $(62));
  w.page = true; await w.mine.act({ do: 'raise', id: 'id-Shop' }); await w.mine.look(); assert.ok(w.mine.view().waits);
  w.limits = { limits: [{ ...mine(62, 7), shared: undefined }], shared: { limit_micros: $(50), used_micros: $(40) } }; await w.mine.look(); assert.strictEqual(w.mine.view().waits, null); assert.strictEqual(SAY.cloudLimit(w.mine.view()).text, '$7 of $62');
  w.limits = { limits: [mine(45, 0)], shared: { limit_micros: $(50), used_micros: $(20) } }; await w.mine.look(); assert.strictEqual(SAY.cloudLimit(w.mine.view()).text, '$0 of $45'); // (what was typed is what's seen)
  w.limits = { limits: [mine(8, 7)], shared: { limit_micros: $(50), used_micros: $(7) } }; await w.mine.look(); assert.strictEqual(SAY.cloudLimit(w.mine.view()).text, '$7 of $8'); assert.strictEqual(w.mine.view().things[0].stopped.over.to, $(22));
  for (const to of [-1, NaN, 'x', 1.5, undefined]) assert.ok((await w.mine.act({ do: 'limit', to })).fault);
  // From another Mac's screen nothing opens here, and no limit is changed.
  const c = w.asked.length; for (const x of ['card', 'limit', 'raise', 'again']) assert.ok((await w.mine.act({ do: x, to: $(1) }, true)).fault); assert.strictEqual(w.asked.length, c); assert.strictEqual(w.mine.view(true).browser, false);

  // A refused card: the gear's dot, the day it pauses, the bill that isn't paid. After its page, it's asked until something changed.
  const past = [{ number: 'b2', state: 'failed', charge_date: '2027-02-14', total_micros: $(57.77), tax_micros: $(4.77) }, { number: 'b0', state: 'void', charge_date: '2027-01-25', total_micros: 0 }, { number: 'b1', state: 'paid', charge_date: '2027-01-20', total_micros: $(12.31), tax_micros: 0 }];
  w = made('card', { things: [thing('server', 'shop')], bill: { ...BILL, state: 'card_failed', pause_at: '2027-02-21T00:00:00Z', next: null, past } }); v = await w.look();
  [a] = SAY.cloudAsks(v, now); assert.deepStrictEqual([a.t, a.d, a.label], ['Your card was refused', 'Everything in the cloud pauses on February 21.', 'Change card']);
  assert.strictEqual(SAY.cloudAsks(w.mine.view(true), now)[0].d, 'Everything in the cloud pauses on February 21. Change it on Studio.'); // (from another Mac)
  assert.deepStrictEqual(SAY.cloudUnpaid(v, now), { d: 'Refused on February 14', total: '$57.77' }); assert.deepStrictEqual(v.pay.past.map((x) => x.number), ['b1']); assert.strictEqual(v.pay.unpaid.number, 'b2');
  assert.strictEqual(w.mine.needs(), 1); await w.mine.act({ do: 'card' }); assert.deepStrictEqual(w.pages, ['https://pay/card']); assert.strictEqual(w.mine.view().waits, null); assert.ok(w.mine.waits);
  w.bill = BILL; await w.mine.look(); assert.strictEqual(w.mine.waits, null); assert.strictEqual(w.mine.needs(), 0);
  w.bill = { ...BILL, state: 'stopped', past }; await w.mine.look(); [a] = SAY.cloudAsks(w.mine.view(), now); assert.deepStrictEqual([a.t, a.d], ['Everything in the cloud is paused', 'Your card was refused on February 14.']);
  w.bill = { ...BILL, confirm: {} }; await w.mine.look(); [a] = SAY.cloudAsks(w.mine.view(), now); assert.strictEqual(a.label, 'Confirm'); assert.strictEqual(w.mine.needs(), 1);
  // Its half hour is over, also while nothing answers.
  await w.mine.act({ do: 'card' }); assert.ok(w.mine.waits); w.fault = new Refused('down', 'No answer.'); w.mine.waits.until = 0; await w.mine.look(); assert.strictEqual(w.mine.waits, null); w.fault = null;
  // Another account signs in while a page is on its way: it isn't opened, nor waited for.
  const x = made('meanwhile', { things: [thing('server', 'shop')] }); await x.look(); x.page = true;
  for (const a of [{ do: 'limit', to: $(200) }, { do: 'card' }]) { x.who = 'ann'; x.mine.changed(); const on = x.mine.act(a); x.who = 'ben'; x.mine.changed(); assert.ok(!(await on).opened); assert.deepStrictEqual([x.pages, x.mine.waits], [[], null]); }
  // An earlier bill is asked for once.
  await w.mine.act({ do: 'bill', number: 'b1' }); const m = w.asked.length, b = await w.mine.act({ do: 'bill', number: 'b1' }); assert.ok(w.asked.length === m && b.bill.number === 'b1');

  // The words by themselves.
  assert.deepStrictEqual(['150', '$1,500.50', '12.345', '', '-3', '1,50'].map(SAY.cloudTyped), [$(150), $(1500.5), NaN, NaN, NaN, NaN]);
  assert.strictEqual(SAY.cloudDay('2028-02-14', now), 'February 14, 2028'); assert.strictEqual(SAY.cloudMoney($(1234.5)), '$1,234.50');
  const bill = SAY.cloudBill({ charge_date: '2027-02-14', total_micros: $(30), tax_micros: $(1), lines: [{ type: 'move_up', name: 'shop', ref: 'id-shop', from_tier: 'Basic', tier: 'Plus', amount_micros: $(29), from: '2027-02-01', to: '2027-02-13' }] }, false, { 'id-shop': 'Shop' }, now);
  assert.deepStrictEqual(bill, { title: 'Bill of February 14', total: '$30', lines: [{ t: 'Shop', tier: 'Basic to Plus', amount: '$29' }, { t: 'Tax', tier: '', amount: '$1' }] });
  assert.strictEqual(SAY.cloudFor({ lines: [{ type: 'fee', name: 'Shop', from: '2027-01-20', to: '2027-02-13' }] }), 'Shop, until the next bill');
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0); // (its timers)
})().catch((e) => { fs.rmSync(dir, { recursive: true, force: true }); console.error(e); process.exit(1); });
