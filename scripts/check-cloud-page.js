'use strict';
// The screens of a Pylon in the cloud without a window (npm run check): what the page says in each state, what the menu of devices
// has, and what goes on by itself after a press (src/cloud-page.js), with Cloud, the browser and the machine played here.
const assert = require('assert');
const { CloudPage, mayOpen } = require('../src/cloud-page');
const { makeAi } = require('../src/home-ai');
const { menuRows } = require('../src/devices-menu');
const { cpPage, cpWhen, cpGroups, cpOff } = require('../ui/pages/cloud-words');

const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (f, what) => { for (let i = 0; i < 400; i++) { if (f()) return; await rest(5); } throw new Error(`never: ${what}`); };
const SIZE = { processors: 2, memory_gb: 8, disk_gb: 80 };
const ROW = { id: 'r1', name: 'pylon-cloud', title: 'Pylon Cloud', state: 'running', step: '', tier: 'Small', month: 15e6, pausedFor: [], confirm: null, health: 'ok', why: '', help: '', includes: SIZE, backup: { last: '', failed: '' }, home: 'h1', needs: 0, paperAt: 0, keys: 1, said: null, fault: '', keptUntil: '', keepDays: 30, nextBill: '', feeUntil: '' };

// A Mac with one offer. order: what Cloud answers to each order; x.rows: what's at Cloud; x.ai: how the AIs there are.
function mac(order = []) {
  const x = { rows: [], ordered: [], did: [], opened: [], copied: [], asked: [], moved: [], moves: [], there: 0, projects: 0, back: [], gone: [], forgot: [], ws: [{ ws: 'w1', name: 'Mossbowl', ais: ['claude'], agents: ['A'], projects: [], stays: '' }], mine: ['claude', 'codex'], lost: false, card: false, in: { iss: 'i', sub: 'ada' }, ai: { claude: {}, codex: {} }, kept: {} };
  const pylons = {
    view: () => ({ down: '', at: 1, list: x.rows }), of: (id) => x.kept[id], save() {}, look() {},
    offers: async () => [{ offer: 'pylon', rate: 'r1', tiers: [{ tier: 'Small', month_micros: 15e6, includes: SIZE }] }],
    act: async (a) => { x.did.push(a); if (a.do !== 'order') return {}; x.ordered.push(a); const word = order.shift(); return word ? { fault: { word, say: word, needs: null } } : { id: 'r1' }; },
  };
  x.page = new CloudPage({ pylons, polls: 5, main: () => 'claude', mine: async () => x.mine, tell() {}, side() {}, open: async (u) => { x.opened.push(u); }, copy: (t) => x.copied.push(t),
    account: { in: () => x.in, key: () => ({ jkt: 'k' }), begin: async () => { x.opened.push('account'); }, cancel() {} },
    asks: { cardPage: async () => 'card', open: async (p) => { x.opened.push(p); }, setLimit: async () => ({ page: 'limit' }), allowed: async () => false, bills: async () => ({ card: x.card, state: 'fine' }) },
    ask: async (home, fn, a) => { x.asked.push(a); if (x.off) throw new Error('off'); return a.do === 'look' ? { takes: true, ais: x.ai } : a.do === 'page' ? x.link || {} : a.do === 'code' ? { took: x.took !== false } : {}; },
    move: (cmd, a) => {
      if (cmd === 'move-able') return x.ws;
      if (cmd === 'moves') return x.moves;
      if (cmd === 'move-there') return Promise.resolve(x.lost ? 0 : x.there); // (as it is: only a guess without an answer)
      if (cmd === 'move-left') return x.lost || x.off ? Promise.reject(new Error('Not ready yet.')) : Promise.resolve({ agents: x.there, projects: x.projects, back: x.back, lost: x.gone });
      if (cmd === 'move-forget') return x.forgot.push(a);
      x.moved.push(a); return null;
    } });
  x.end = () => { clearTimeout(x.page.timer); x.page.later = () => {}; };
  return x;
}
const press = (x) => x.page.act({ do: 'order', offer: 'pylon', tier: 'Small', move: ['w1'] });
const says = (v, id) => JSON.stringify(cpPage(v, id, { move: {}, tier: '', sure: '' }, Date.now()));
const V = (r, more) => ({ on: true, down: '', at: 1, main: 'claude', offers: [], movable: [], said: '', order: null, list: r ? [{ ...ROW, fee: '$15', ais: null, chosen: [], moves: [], there: 0, leaving: null, wrong: '', ...r }] : [], ...more });

const TESTS = {
  async 'an order waits for the card, then goes on by itself at the same price'() {
    const x = mac(['no_card']); await x.page.offered();
    await press(x);
    assert.equal(x.page.view().order.waits, 'card'); assert.deepEqual(x.opened, ['card']);
    assert.deepEqual(x.page.side().list.map((r) => [r.state, r.needs]), [['setup', true]]);
    x.card = true; await wait(() => x.ordered.length === 2 && !x.page.want, 'the second order'); x.end();
    assert.equal(x.ordered[1].rate, x.ordered[0].rate); assert.deepEqual(x.ordered[1].move, ['w1']); assert.equal(x.page.view().last, 'r1');
  },
  async 'an order whose answer was lost is opened once it’s there, never ordered twice'() {
    const x = mac(['down']); await x.page.offered(); await press(x); assert.equal(x.page.view().said, 'down');
    x.rows = [{ ...ROW, state: 'setting_up' }]; x.kept.r1 = { lost: true, move: ['w1'] }; // (cloud-pylon.js found it in the list)
    assert.deepEqual(await press(x), { id: 'r1' }); assert.equal(x.ordered.length, 1); assert.equal(x.page.view().last, 'r1'); assert.equal(x.page.view().said, '');
    await press(x); assert.equal(x.ordered[1].name, 'pylon-cloud-2'); // (now it's another one, and meant)
    const y = mac(); y.rows = x.rows; y.kept.r1 = { lost: true }; y.page.changed(); await rest(10); x.end(); y.end(); assert.equal(y.page.view().last, 'r1'); // (also without a press)
  },
  async 'another price is never taken without a press'() {
    const x = mac(['rate_changed']); await x.page.offered();
    const r = await press(x); await rest(30); x.end();
    assert.ok(r.fault || x.page.view().said); assert.equal(x.ordered.length, 1); assert.equal(x.page.want, null);
  },
  async 'cancelled: nothing is ordered after it'() {
    const x = mac(['no_card']); await x.page.offered(); await press(x); await x.page.act({ do: 'cancel' });
    x.card = true; await rest(40); x.end(); assert.equal(x.ordered.length, 1);
  },
  async 'another account signed in meanwhile: the first one’s order ends, and none of its pages opens'() {
    const x = mac(['no_card']); await x.page.offered(); await press(x);
    x.in = { iss: 'i', sub: 'bob' }; x.card = true; await wait(() => !x.page.want, 'the end'); x.end(); assert.equal(x.ordered.length, 1);
    const y = mac(['no_card']); await y.page.offered(); y.page.o.asks.cardPage = async () => { y.in = { iss: 'i', sub: 'bob' }; return 'card'; };
    await press(y); y.end(); assert.deepEqual(y.opened, []); assert.equal(y.page.want, null);
  },
  async 'signed out: it waits for the sign-in, whoever’s it is'() {
    const x = mac(['signed_out']); x.in = null; await x.page.offered(); await press(x); assert.deepEqual(x.opened, ['account']);
    x.in = { iss: 'i', sub: 'bob' }; await wait(() => x.ordered.length === 2, 'the order'); x.end();
  },
  async 'the chosen workspaces move once the AI there is signed in, and only once'() {
    const x = mac(); x.rows = [{ ...ROW }]; x.kept.r1 = { move: ['w1'] };
    x.page.changed(); await wait(() => x.asked.length > 1, 'looking'); assert.equal(x.moved.length, 0); assert.equal(x.page.side().list[0].needs, true);
    x.ai.claude = { signedIn: true }; await wait(() => x.moved.length, 'the move'); x.page.changed(); await rest(30); x.end();
    assert.equal(x.moved.length, 1); assert.equal(x.moved[0].dir, 'to'); assert.equal(x.kept.r1.move, undefined);
  },
  async 'a sign-in there: only the AI’s own page opens, and no code or address is in view()'() {
    for (const u of ['http://claude.ai/x', 'https://claude.ai.evil.com/', 'https://evil.com/claude.ai', 'https://a@claude.ai/', 'https://claude.ai:444/', 'file:///x', 'javascript:1', 'https://notclaude.ai/', '']) assert.equal(mayOpen(u), false, u);
    for (const u of ['https://claude.ai/oauth', 'https://platform.claude.com/x', 'https://auth.openai.com/codex/device']) assert.equal(mayOpen(u), true, u);
    const x = mac(); x.rows = [{ ...ROW }]; x.ai.codex = { going: true, page: true, way: 'type' }; x.link = { url: 'https://auth.openai.com/codex/device?u=SECRETU', type: 'ABCD-EFGH' };
    await x.page.act({ do: 'ai', id: 'r1', ai: 'codex', what: 'start' }); assert.equal(x.opened.length, 1); assert.deepEqual(x.copied, ['ABCD-EFGH']);
    await x.page.act({ do: 'ai', id: 'r1', ai: 'claude', what: 'code', code: 'SECRETC' });
    assert.ok(!/SECRET|ABCD-EFGH/.test(JSON.stringify(x.page.view())));
    x.link = { url: 'https://evil.com/' }; await x.page.act({ do: 'ai', id: 'r1', ai: 'claude', what: 'start' }); x.end();
    assert.equal(x.opened.length, 1);
  },
  async 'a sign-in there: one page for a press and the timer, and a code that came too late is said'() {
    const x = mac(); x.rows = [{ ...ROW }]; x.ai.claude = { going: true, page: true }; x.link = { url: 'https://claude.ai/x' };
    x.page.o.open = async (u) => { await rest(40); x.opened.push(u); };
    const g = x.page.act({ do: 'ai', id: 'r1', ai: 'claude', what: 'start' }); await rest(10); await x.page.follow('h1 claude'); await g; await rest(60); assert.equal(x.opened.length, 1);
    await x.page.act({ do: 'ai', id: 'r1', ai: 'claude', what: 'again' }); assert.equal(x.opened.length, 2);
    assert.deepEqual(await x.page.act({ do: 'ai', id: 'r1', ai: 'claude', what: 'code', code: 'SECRETC' }), {});
    x.took = false; const r = await x.page.act({ do: 'ai', id: 'r1', ai: 'claude', what: 'code', code: 'SECRETC' }); x.end(); assert.match(r.fault.say, /had ended/); assert.ok(!/SECRET/.test(JSON.stringify(r)));
  },
  async 'on the machine: cancelled while it’s installed it doesn’t begin, and a phone’s own card isn’t the Mac’s'() {
    let done, began = 0, ended = 0; const s = { busy: false, quiet: false, way: 'paste', url: '', start: async () => { began++; return { ok: true }; }, cancel: () => { ended++; }, code: () => true };
    const ask = makeAi({ on: true, signIns: { claude: s, codex: { ...s } }, status: async () => ({}), installed: () => new Promise((ok) => { done = ok; }), outside: (fn) => fn() }), look = async () => (await ask({ do: 'look' })).ais.claude;
    await ask({ do: 'start', id: 'claude' }); assert.equal((await look()).going, true);
    await ask({ do: 'cancel', id: 'claude' }); assert.equal((await look()).going, false); done({ ok: true }); await rest(5); assert.equal(began, 0);
    await ask({ do: 'start', id: 'claude' }); done({ ok: true }); await rest(5); assert.equal(began, 1);
    Object.assign(s, { busy: true, quiet: true, url: 'https://claude.ai/q', end: 'wrong' }); const v = await look(); assert.equal(v.going, false); assert.equal(v.page, false); assert.ok(v.said);
    const was = ended; await ask({ do: 'cancel', id: 'claude' }); assert.equal(ended, was); s.quiet = false; await ask({ do: 'cancel', id: 'claude' }); assert.equal(ended, was + 1);
  },
  async 'removing: its agents come back first, and what can’t is asked about'() {
    const x = mac(), gone = () => x.did.filter((a) => a.do === 'remove').length; x.rows = [{ ...ROW }]; x.kept.r1 = {}; x.back = ['Mossbowl', 'Made there'];
    // (Done before this: what was made there since comes all the same. Also a workspace that's only there.)
    x.moves = [{ ws: 'w1', name: 'Mossbowl', dir: 'back', state: 'done', began: 5 }];
    await x.page.act({ do: 'remove', id: 'r1', keep: true }); await wait(() => x.moved.length, 'the way back'); assert.deepEqual(x.moved[0], { home: 'h1', ws: [], dir: 'back', keysSeen: false, names: ['Mossbowl', 'Made there'] });
    const at = Date.now() + 1, ways = (state, more) => ['Mossbowl', 'Made there'].map((name) => ({ ws: '', name, dir: 'back', state, began: at, now: [], ...more }));
    x.moves = ways('on', { now: ['A'] }); await rest(30); assert.equal(gone(), 0); x.moved.length = 0;
    x.moves = ways('done'); x.there = 2; await wait(() => x.kept.r1.left === 2, 'the question'); assert.equal(gone(), 0); assert.equal(x.moved.length, 0);
    x.there = 0; x.moves = ways('done', { left: ['Shop/.env'] }); await wait(() => (x.kept.r1.leftFiles || []).length, 'the files'); assert.equal(gone(), 0);
    assert.match(says(V(x.page.view().list[0]), 'r1'), /Left there, may hold keys: Shop\/\.env\\nIts last backup keeps it for 30 days\./);
    x.moves = ways('done'); await wait(() => x.moved.length, 'fetched once more'); assert.equal(gone(), 0); x.moves = ways('done', { began: Date.now() + 1 }); await wait(() => gone() === 1, 'removed'); x.end();
  },
  async 'removing: what’s still on its way there is stopped first, and waited for'() {
    const x = mac(), to = { ws: 'w1', name: 'Mossbowl', dir: 'to', state: 'on', began: 5, now: ['A'], step: 'sending' }; x.rows = [{ ...ROW }]; x.kept.r1 = {}; x.moves = [to]; x.back = ['Mossbowl'];
    await x.page.act({ do: 'remove', id: 'r1', keep: true }); await wait(() => x.moved.length, 'the stop'); assert.deepEqual(x.moved[0], { home: 'h1', names: ['Mossbowl'] });
    x.moves = [{ ...to, state: 'off', err: 'Stopped.' }]; x.moved.length = 0; await rest(30); assert.equal(x.moved.length, 0); assert.equal(x.did.length, 0);
    x.moves = [{ ...to, state: 'off', err: 'Stopped.', step: '' }]; await wait(() => x.moved.length, 'the way back'); x.end(); assert.equal(x.moved[0].dir, 'back'); assert.equal(x.did.length, 0);
  },
  async 'removing: silent while something is on its way there, it’s asked about, and then nothing waits for it'() {
    const x = mac(), to = { ws: 'w1', name: 'Mossbowl', dir: 'to', state: 'on', began: 5, now: ['A'], step: 'sending' }; x.rows = [{ ...ROW }]; x.kept.r1 = {}; x.moves = [to]; x.lost = true;
    await x.page.act({ do: 'remove', id: 'r1', keep: true }); await wait(() => x.kept.r1.off, 'the question'); assert.equal(x.did.length, 0); assert.match(says(V(x.page.view().list[0]), 'r1'), /Remove anyway/);
    x.lost = false; await wait(() => !x.kept.r1.off, 'it answers again'); x.lost = true; await wait(() => x.kept.r1.off, 'silent again'); assert.deepEqual(x.forgot, []);
    await x.page.act({ do: 'remove', id: 'r1', keep: true, now: true }); x.end(); assert.equal(x.did.length, 1); assert.deepEqual(x.forgot, ['h1']);
  },
  async 'archived ones: named before they go, not counted on the way, and said after'() {
    const w = { ws: 'w1', name: 'Mossbowl', ais: ['claude'], agents: ['A'], projects: [], archived: 2, stays: '' }, offers = [{ offer: 'pylon', rate: 'r1', tiers: [{ tier: 'Small', fee: '$15', includes: SIZE }] }];
    const at = (movable) => says(V(null, { offers, movable }), ''), m = (more) => says(V({ moves: [{ ws: 'w1', name: 'Mossbowl', dir: 'to', state: 'on', done: 1, total: 1, archived: 0, now: [], waits: [], missing: [], left: [], stays: [], err: '', ...more }] }), 'r1');
    assert.match(at([w]), /"A and 2 archived agents"/); assert.match(at([{ ...w, agents: [], archived: 1 }]), /"1 archived agent"/); assert.doesNotMatch(at([{ ...w, agents: [], archived: 0 }]), /Mossbowl/);
    assert.match(m({ now: ['2 archived agents'] }), /What’s archived/); assert.match(m({ now: ['2 archived agents'], done: 0, total: 0 }), /What’s archived/); assert.match(m({ now: ['A'], done: 0 }), /0 of 1/);
    const done = m({ state: 'done', archived: 2, left: 'abcdefg'.split('').map((n) => `${n}/.env`), stays: ['Downloads'] });
    assert.match(done, /With 2 archived agents\\nLeft here, may hold keys: a\/.env, b\/.env, c\/.env, d\/.env, e\/.env and 2 more\\nStays here: Downloads/);
  },
  async 'removing: what no move takes along is asked about, also when there’s nothing else'() {
    const x = mac(); x.rows = [{ ...ROW }]; x.kept.r1 = {}; x.gone = [{ ws: 'Shop', what: ['Contracts', 'comments'] }];
    await x.page.act({ do: 'remove', id: 'r1', keep: true }); await wait(() => x.kept.r1.leftLost, 'the question'); await rest(30); assert.equal(x.did.length, 0);
    assert.match(says(V(x.page.view().list[0]), 'r1'), /Left there from Shop: Contracts, comments\\nIts last backup keeps them for 30 days\./);
    const at = x.page.view().list[0]; assert.doesNotMatch(says(V({ ...at, keepDays: 0 }), 'r1'), /last backup/); assert.match(says(V({ ...at, leaving: { off: true }, keepDays: 1 }), 'r1'), /keeps what’s there for 1 day\./); assert.match(says(V({ ...at, leaving: null, state: 'paused', keepDays: 7 }), 'r1'), /keeps what’s there for 7 days\./); // (Cloud's number, and no promise without it)
    await x.page.act({ do: 'stay', id: 'r1' }); assert.equal(x.kept.r1.leftLost, undefined); x.end();
  },
  async 'removing: what’s made there while it’s asked about, or silent, comes too before it goes'() {
    const start = async (o) => { const x = mac(); x.rows = [{ ...ROW }]; x.kept.r1 = {}; x.back = ['Shop']; x.fetches = 0; Object.assign(x, o); x.page.carry = (h, ids, dir, k, names) => { x.fetches++; if (x.more && x.fetches === 2) x.gone = x.more; x.moves = names.map((name) => ({ ws: '', name, dir, state: 'done', began: Date.now(), now: [] })); }; await x.page.act({ do: 'remove', id: 'r1', keep: true }); return x; };
    const folder = [{ ws: 'Shop', what: ['Contracts'] }], gone = (x) => x.did.length === 1, yes = (x) => x.page.act({ do: 'remove', id: 'r1', keep: true, now: true });
    // The reason for the question goes there.
    let x = await start({ gone: folder }); await wait(() => x.kept.r1.leftLost, 'the question'); await rest(30); assert.deepEqual([x.fetches, x.did.length], [1, 0]); x.gone = []; await wait(() => gone(x), 'removed'); x.end(); assert.equal(x.fetches, 2);
    // Yes to it: fetched once more, and the same isn't asked again.
    x = await start({ gone: folder }); await wait(() => x.kept.r1.leftLost, 'the question'); await rest(5); await yes(x); assert.equal(x.did.length, 0); await wait(() => gone(x), 'removed after the yes'); x.end(); assert.equal(x.fetches, 2); assert.equal(x.kept.r1.agreed, undefined);
    // There's more by then than they said yes to.
    x = await start({ gone: folder, more: [{ ws: 'Shop', what: ['Contracts', 'comments'] }] }); await wait(() => x.kept.r1.leftLost, 'the question'); await yes(x); await wait(() => x.kept.r1.leftLost, 'asked about the rest'); assert.equal(x.kept.r1.leftLost[0].what.length, 2); await rest(30); assert.equal(x.did.length, 0); x.end();
    // Yes to it while it's silent: not at once. Then it says so, and "Remove anyway" goes at once.
    x = await start({ gone: folder }); await wait(() => x.kept.r1.leftLost, 'the question'); x.lost = true; await wait(() => x.kept.r1.off, 'silent'); await yes(x); await wait(() => x.kept.r1.off && !x.kept.r1.leftLost, 'it says so'); assert.equal(x.did.length, 0); await yes(x); x.end(); assert.equal(x.did.length, 1);
    // Silent for a while after it was fetched.
    x = await start({ there: 1 }); await wait(() => x.kept.r1.left, 'the question'); x.lost = true; await wait(() => x.kept.r1.off, 'silent'); x.there = 0; x.lost = false; await wait(() => gone(x), 'removed once it answers'); x.end(); assert.equal(x.fetches, 2);
  },
  async 'removing: not while something didn’t come back, nor while it doesn’t answer'() {
    const x = mac(); x.rows = [{ ...ROW }]; x.kept.r1 = {}; x.moves = [{ ws: 'w1', dir: 'back', state: 'off', err: 'No room.', began: Infinity }];
    await x.page.act({ do: 'remove', id: 'r1', keep: true }); await wait(() => x.page.view().list[0].wrong, 'why not');
    x.moves = []; x.off = true; await x.page.act({ do: 'remove', id: 'r1', keep: true }); await wait(() => x.kept.r1.off, 'no answer'); x.end();
    assert.equal(x.did.length, 0);
  },
  async 'removing: never by a guess, nor with a project that is only there'() {
    const x = mac(); x.rows = [{ ...ROW }]; x.kept.r1 = {}; x.ai.claude = { signedIn: true }; x.lost = true; // (the AI answers, the count doesn't)
    await x.page.act({ do: 'remove', id: 'r1', keep: true }); await wait(() => x.kept.r1.off, 'no answer'); await rest(30); assert.equal(x.did.length, 0);
    x.lost = false; x.projects = 1; await wait(() => x.kept.r1.leftProjects === 1, 'the question'); await rest(30); assert.equal(x.did.length, 0);
    assert.match(says(x.page.view().list[0] && V(x.page.view().list[0]), 'r1'), /1 project is only there and can’t move/);
    await x.page.act({ do: 'stay', id: 'r1' }); assert.equal(x.kept.r1.leftProjects, undefined); x.end();
  },
  async 'a sign-in that ended there without a word isn’t followed, and a wrong page is said'() {
    const x = mac(); x.rows = [{ ...ROW }]; x.ai.claude = { going: true };
    await x.page.act({ do: 'ai', id: 'r1', ai: 'claude', what: 'start' }); assert.equal(x.page.going.size, 1);
    x.ai.claude = {}; await wait(() => !x.page.going.size, 'the end'); x.ai.claude = { going: true, page: true }; x.link = { url: 'https://claude.ai/x' }; await rest(30); assert.deepEqual(x.opened, []);
    x.ai.claude = {}; x.link = { url: 'https://evil.com/SECRETU' }; await x.page.act({ do: 'ai', id: 'r1', ai: 'claude', what: 'start' }); x.end();
    assert.deepEqual(x.opened, []); const all = says(V(x.page.view().list[0]), 'r1'); assert.match(all, /isn’t the AI’s own page.*Try again/); assert.ok(!/SECRETU/.test(all)); assert.ok(x.asked.some((a) => a.do === 'cancel'));
  },
  async 'files that may hold keys: only the user says, either way, and the panel tells them'() {
    const err = 'There may be keys or passwords in files that were saved earlier: .env and a.pem (in Shop); .env (in Site). Look at them first. If they may go, move again with --keys-seen.';
    const x = mac(), w = { ws: 'w1', name: 'Mossbowl', dir: 'to', state: 'off', err, done: 0, total: 2, now: [], waits: [], missing: [], left: [], hooks: [] }; x.rows = [{ ...ROW }]; x.moves = [w];
    assert.equal(x.page.side().list[0].needs, true);
    const all = says(V({ moves: [w] }), 'r1');
    assert.match(all, /Waits\. Earlier versions of Shop may hold keys: \.env and a\.pem\\nEarlier versions of Site may hold keys: \.env"/); assert.match(all, /Keep it on this Mac.*Move it all/);
    await x.page.act({ do: 'keep-here', id: 'r1', ws: 'w1' }); assert.deepEqual(x.moved, [{ home: 'h1', names: ['Mossbowl'] }]);
    await x.page.act({ do: 'keep-here', id: 'r1', ws: 'w9' }); x.end(); assert.equal(x.moved.length, 1);
    x.moves = [{ ...w, err: 'Stopped.' }]; assert.equal(x.page.side().list[0].needs, false); assert.match(says(V({ moves: x.moves }), 'r1'), /It stays on this Mac/);
    const back = says(V({ wrong: 'Not everything came back.', moves: [{ ...w, dir: 'back' }] }), 'r1'); assert.match(back, /Move it all/); assert.ok(!/Keep it on this Mac/.test(back));
    assert.match(says(V({ moves: [{ ...w, state: 'done', err: '', missing: [{ name: 'Stripe' }, { name: 'GitHub' }], left: ['Shop/.env'], hooks: ['Newsletter: every Monday'] }] }), 'r1'), /Not connected there: Stripe, GitHub\\nLeft here, may hold keys: Shop\/\.env\\nPaused there: Newsletter, every Monday"/);
  },
  'down, and removed without a new backup'() {
    const now = new Date(2027, 0, 2, 15).getTime(), at = new Date(2027, 0, 2, 14, 14).toISOString(), p = (r, ui) => JSON.stringify(cpPage(V(r), 'r1', { move: {}, tier: '', sure: '', ...ui }, now));
    assert.match(p({ health: 'down', why: 'x', help: 'Cloud restarts it by itself.', healthSince: at }), /Down since 2:14\sPM\. It’s being restarted\./);
    const last = p({ backup: { last: new Date(2027, 0, 2, 4).toISOString(), failed: '' } }, { sure: 'nokey' }), none = p({}, { sure: 'nokey' });
    assert.match(last, /No new backup can be made\. The last one is from today, 4:00\sAM\./); assert.match(last, /"Cancel".*"Remove, keep that one","cls":"".*"Remove without a backup","cls":"danger"/);
    assert.match(none, /There is no backup of it\./); assert.ok(!/keep that one/.test(none)); assert.match(none, /"Remove without a backup"/);
  },
  async 'it stops answering while its agents come back: asked about, until it answers'() {
    const x = mac(), on = { ws: 'w1', name: 'Mossbowl', dir: 'back', state: 'on', err: 'Pylon Cloud doesn’t answer.', now: [] }; x.rows = [{ ...ROW }]; x.kept.r1 = { went: ['w1'] }; x.moves = [on]; x.lost = true;
    await x.page.act({ do: 'remove', id: 'r1', keep: true }); await wait(() => x.kept.r1.off, 'the question'); assert.equal(x.did.length, 0);
    x.lost = false; await wait(() => !x.kept.r1.off, 'its answer'); assert.ok(x.kept.r1.leaving);
    x.moves = [{ ...on, now: ['A'] }]; x.lost = true; await rest(40); assert.ok(!x.kept.r1.off); // (one on its way isn't given up at once)
    await x.page.act({ do: 'remove', id: 'r1', keep: true, now: true }); x.end();
    assert.equal(x.did.length, 1); assert.deepEqual(x.moved.pop(), { home: 'h1', names: ['Mossbowl'] });
    x.kept.r1.leaving = 1; x.rows = []; assert.deepEqual(await x.page.act({ do: 'stay', id: 'r1' }), {});
  },
  async 'set up without an AI there: it can be left, and another AI than these two waits for either'() {
    const x = mac(); x.rows = [{ ...ROW }]; x.kept.r1 = { move: ['w1'] }; x.page.changed(); await wait(() => x.page.view().list[0].ais, 'looking');
    const all = says(x.page.view(), 'r1'); assert.match(all, /being set up.*Moves once Claude is connected.*Keep it on this Mac.*Paper key.*Pause.*Remove…/);
    assert.match(JSON.stringify(cpPage(x.page.view(), 'r1', { move: {}, tier: '', sure: 'yes' }, Date.now())), /Remove Pylon Cloud\?/);
    await x.page.act({ do: 'keep-here', id: 'r1', ws: 'w1' }); assert.deepEqual(x.kept.r1.move || [], []); assert.ok(!/being set up/.test(says(x.page.view(), 'r1'))); x.end(); assert.equal(x.moved.length, 0);
    const y = mac(); y.page.o.main = () => 'antigravity'; y.ws[0].ais = ['antigravity']; y.rows = [{ ...ROW }]; y.kept.r1 = { move: ['w1'] }; y.page.changed(); await wait(() => y.page.view().list[0].ais, 'looking');
    assert.match(says(y.page.view(), 'r1'), /Moves once Claude or ChatGPT is connected/); y.ai.codex = { signedIn: true }; await wait(() => y.moved.length === 1, 'the move'); y.end();
  },
  async 'each workspace waits for the AI its agents run on, and not for one that isn’t signed in here either'() {
    const W = (ws, ...ais) => ({ ws, name: ws, ais, agents: ['A'], projects: [], stays: '' }), x = mac(); x.ws = [W('w1', 'claude'), W('w2', 'codex'), W('w3', 'claude', 'codex'), W('w4')];
    x.rows = [{ ...ROW }]; x.kept.r1 = { move: ['w1', 'w2', 'w3', 'w4'] }; x.ai.codex = { signedIn: true }; x.page.changed(); await wait(() => x.moved.length, 'the first ones');
    assert.deepEqual(x.moved[0].ws, ['w2', 'w4']); assert.deepEqual(x.kept.r1.move, ['w1', 'w3']); assert.equal(x.page.side().list[0].needs, true);
    assert.match(says(x.page.view(), 'r1'), /Moves once Claude is connected.*Moves once Claude and ChatGPT are connected/);
    x.ai.claude = { signedIn: true }; await wait(() => x.moved.length === 2, 'the rest'); x.end(); assert.deepEqual(x.moved[1].ws, ['w1', 'w3']); assert.equal(x.kept.r1.move, undefined);
    const y = mac(); y.mine = ['codex']; y.rows = [{ ...ROW }]; y.kept.r1 = { move: ['w1'] }; y.ai.codex = { signedIn: true }; y.page.changed(); await wait(() => y.moved.length === 1, 'without Claude'); y.end();
  },
  'the menu of devices'() {
    const m = (o) => menuRows({ shown: '', homes: [], cloud: { offer: true, list: [] }, up: () => true, needs: () => 0, ...o }).map((r) => (r.line ? '-' : `${r.on ? '*' : ''}${r.label}${r.page !== undefined ? ' >' : ''}`));
    const c = (state, needs) => ({ cloud: { offer: true, list: [{ id: 'r1', name: 'Pylon Cloud', home: 'h1', state, needs }] }, homes: [{ id: 'h1', name: 'x', cloud: 'r1' }] });
    assert.deepEqual(m(), ['*This Mac', '-', 'Run Pylon in the cloud… >']);
    assert.deepEqual(m({ cloud: { offer: false, list: [] } }), ['*This Mac', '-']);
    assert.deepEqual(m(c('', true)), ['*This Mac', 'Pylon Cloud, needs you', '-']);
    assert.deepEqual(m({ ...c(''), shown: 'h1' }), ['This Mac', '*Pylon Cloud', '-']);
    assert.deepEqual(m({ ...c('paused'), shown: 'h1' }), ['This Mac', '*Pylon Cloud, paused >', '-']);
    assert.deepEqual(m({ ...c(''), shown: 'h1', up: () => false }), ['This Mac', '*Pylon Cloud, down', '-']);
    assert.deepEqual(m({ ...c(''), shown: 'h1', up: () => false, online: false }), ['This Mac', '*Pylon Cloud, offline', '-']);
    assert.deepEqual(m({ homes: [{ id: 'h2', name: 'Studio Mac' }], shown: 'h2', up: () => false }).slice(0, 2), ['This Mac', '*Studio Mac, offline']);
    assert.deepEqual(m(c('down')), ['*This Mac', 'Pylon Cloud, down', '-']);
    assert.deepEqual(m(c('back', true)), ['*This Mac', 'Pylon Cloud, can come back >', '-']);
    assert.deepEqual(m({ ...c('setup'), homes: [{ id: 'h2', name: 'Studio Mac' }], needs: () => 1 }), ['*This Mac', 'Studio Mac, needs you', 'Pylon Cloud, being set up >', '-']);
  },
  'one that failed or was removed leaves the menu'() {
    const x = mac();
    for (const state of ['failed', 'gone', 'copy', 'removing']) { x.rows = [{ ...ROW, state }]; assert.equal(x.page.side().list.length, 0, state); }
  },
  'what the page says'() {
    const offers = [{ offer: 'pylon', rate: 'r', tiers: [{ tier: 'S', fee: '$15', includes: SIZE }] }], begin = says(V(null, { offers }), '');
    assert.match(begin, /\$15 a month/); assert.match(begin, /we could look inside it/); assert.ok(!/"Size"/.test(begin));
    assert.match(says(V({ health: 'down', why: 'x' }), 'r1'), /"Restart"/); assert.ok(!/"Restart"/.test(says(V({ health: 'care', why: 'x' }), 'r1')));
    assert.ok(!/Processor/.test(says(V({}), 'r1'))); assert.match(says(V({ processor: 0.1 }), 'r1'), /Processor/); // (only once it's reported)
    assert.match(says(V({ state: 'paused', pausedFor: ['card'] }), 'r1'), /bill isn’t paid.*Change card/);
    assert.match(says(V({ state: 'needs_key' }), 'r1'), /This Mac has the key to it/); assert.match(says(V({ state: 'needs_key', keys: 0 }), 'r1'), /28 letters/);
    assert.match(says(V(null), 'r9'), /isn’t there any more/);
    for (const state of ['setting_up', 'starting', 'running', 'backing_up', 'changing', 'pausing', 'paused', 'removing', 'restoring', 'needs_key', 'copy', 'failed', 'gone']) {
      const all = says(V({ state }), 'r1'); assert.ok(!/undefined|NaN|Invalid/.test(all), `${state}: ${all}`); assert.ok(!/only you can open/i.test(all));
    }
  },
  'days, and the letters of the paper key'() {
    const now = new Date(2027, 0, 2, 12).getTime();
    assert.match(cpWhen(new Date(2027, 0, 2, 4), now), /^today, 4:00\sAM$/); assert.match(cpWhen(new Date(2027, 0, 1, 4), now), /^yesterday/); assert.equal(cpWhen('', now), '');
    assert.deepEqual(cpGroups('ABCD-EFGH-JK'), ['ABCD', 'EFGH', 'JK']);
    assert.equal(cpOff({ down: '', list: [] }), ''); assert.match(cpOff({ down: 'x', at: now, list: [1] }), /This is from/);
  },
};
(async () => {
  let bad = 0;
  for (const [name, f] of Object.entries(TESTS)) { try { await f(); } catch (e) { bad++; console.error(`${name}: ${e.stack}`); } }
  console.log(bad ? `${bad} failed.` : `${Object.keys(TESTS).length} checks, all right.`);
  process.exit(bad ? 1 : 0);
})();
