'use strict';
// A project online (docs/CLOUD-PROJECT.md): its commands, what of its folder goes, its secrets, and what its agent hears, with a
// Cloud played here that answers as its calls say. Nothing is asked of a service. scripts/trial-cloud-project.js runs it against the real one's trial.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const SEAL = require('../src/cloud-seal');
const MK = require('../src/made-keys');
const { Refused } = require('../src/account');
const { commands } = require('../src/cloud-cmd');
const { Events } = require('../src/cloud-events');
const { Online, vaultFor, guess } = require('../src/cloud-project');
const { makePage } = require('../src/cloud-project-page');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-project-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), copy = (x) => JSON.parse(JSON.stringify(x));
fs.mkdirSync(path.join(dir, 'data')); require('../src/maker-place').setUp(path.join(dir, 'data')); // (as Pylon does at its start)
const b64 = (v) => Buffer.from(v).toString('base64url'), sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
let n = 0;
const fresh = () => { const d = path.join(dir, String(++n)); fs.mkdirSync(d); return d; };
function folder(files) { const d = fresh(); for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), typeof t === 'string' ? t : JSON.stringify(t)); } return d; }
const names = (gz) => { const t = zlib.gunzipSync(gz), l = []; for (let i = 0; t[i]; ) { l.push(t.subarray(i, i + 100).toString().replace(/\0.*$/s, '')); i += 512 + Math.ceil(parseInt(t.subarray(i + 124, i + 135).toString(), 8) / 512) * 512; } return l.sort(); };

const LADDER = [{ tier: 'Free', month_micros: 0, includes: { visit: 1000, kept_gb: 1, programs: 0 } }, { tier: 'Basic', month_micros: 10e6, includes: { visit: 10000, kept_gb: 5, programs: 1 } }, { tier: 'Plus', month_micros: 29e6, includes: { visit: 100000, kept_gb: 20, programs: 3 } }];
const SHOP = { name: 'shop', parts: { site: { kind: 'website', folder: 'dist' }, api: { kind: 'program', folder: 'server', start: 'node main.js', answers: '/api', uses: ['data'] }, data: { kind: 'database', steps: 'db' } } };
const shop = (more = {}, recipe = SHOP) => folder({ 'cloud.json': recipe, 'dist/index.html': 'the shop', 'server/main.js': 'one', 'db/001.sql': 'create table a (b text);', ...more });

// One account's projects at Cloud. fails: what the next version fails with; slow: it takes until go(); card: what the user says at a card.
function world({ card = 'done', task = 't1', tax = true, payer = true } = {}) {
  const w = { gone: [], calls: [], cards: [], news: [], events: [], ups: new Map(), x: null, n: 0, ids: 0, payer, fails: null, slow: false, card, down: false, bought: 0, proj: { id: 'p1', name: 'The Shop' } };
  const say = (what, more) => w.events.push({ n: ++w.n, what, id: w.x.id, name: w.x.name, ...more }), own = new Map(), no = (word, text = 'No.', needs) => { throw new Refused(word, text, needs && { needs }); };
  const machine = (id) => { if (!own.has(id)) own.set(id, { id: SEAL.pair(), seal: SEAL.pair() }); const k = own.get(id), head = b64(JSON.stringify({ alg: 'ES256', typ: 'pylon-seal+jwt' })), body = b64(JSON.stringify({ iss: id, seal: { kid: SEAL.thumb(k.seal.pub), ...k.seal.pub }, until: new Date(Date.now() + 1e7).toISOString() }));
    return { server: id, key: k.id.pub, seal: `${head}.${body}.${crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: crypto.createPrivateKey({ key: k.id.priv, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url')}` }; };
  w.opened = (sealed, id) => JSON.parse(SEAL.open(sealed, own.get(id).seal.priv));
  const programs = (parts) => Object.entries(parts).filter(([, p]) => p.kind === 'program').map(([k]) => k), rank = (t) => LADDER.findIndex((y) => y.tier === t);
  const filesOf = (c) => Object.fromEntries(Object.entries(c.files || {}).map(([k, f]) => [k, w.ups.get(f) || f]));
  function check(b) {
    const x = w.x && w.x.state !== 'copy' ? w.x : null, now = (x && x.now) || { parts: {}, files: {} }, wrong = Object.entries(b.parts).flatMap(([part, p]) => [...(p.start2 ? [{ part, say: '“start2” is no word here.' }] : []), ...(p.kind === 'program' && !p.start ? [{ part, say: 'A program needs “start”.' }] : [])]);
    const least = LADDER.find((t) => t.includes.programs >= programs(b.parts).length), tier = x && rank(x.tier) > rank(least.tier) ? x.tier : least.tier, month = LADDER[rank(tier)].month_micros;
    const gone = Object.keys(now.parts).filter((k) => !b.parts[k]), unsaid = gone.filter((k) => now.parts[k].kind === 'database' && !(b.drop || []).includes(k)), secrets = (b.secrets || []).filter((s) => !(x && x.set[s]));
    return { new: !x, rate: 'project-1', tier, month_micros: month, ...(x && { now: { tier: x.tier, month_micros: x.month_micros } }), ...(w.payer && (!x || tier !== x.tier) && { now_micros: Math.round(month * 1.08 / 2), tax_micros: tax ? 1 : 0, tax_known: tax, paid_until: '2027-02-14', later_micros: 0 }),
      parts: [...Object.entries(b.parts).map(([part, p]) => ({ part, kind: p.kind, does: !now.parts[part] ? 'new' : now.files[part] !== b.files[part] ? (p.kind === 'database' ? 'new_steps' : 'new_files') : JSON.stringify(now.parts[part]) === JSON.stringify(p) ? 'stays' : 'changes' })), ...gone.map((part) => ({ part, kind: now.parts[part].kind, does: 'goes' }))],
      upload: Object.keys(b.files).filter((k) => !Object.values(now.files).includes(b.files[k])), needs: { ...(!w.payer && { payer: 'https://pay.test' }), ...(secrets.length && { secrets }), ...(unsaid.length && { drop: unsaid }), ...(x && tier !== x.tier && { tier }) }, wrong };
  }
  // A version on its way: it waits for its secrets, then it's there, or it fails.
  w.go = () => {
    const x = w.x, v = x && x.going;
    if (!v) return;
    const lack = v.secrets.filter((s) => !x.set[s]);
    if (lack.length) { if (!v.said) { v.said = true; say('secrets_needed', { needs: Object.fromEntries(programs(v.parts).map((p) => [p, lack])), until: '2027-01-02T20:00:00Z' }); } return; }
    x.going = null;
    if (w.fails) {
      const f = { why: 'start_failed', part: 'api', say: 'It ended with 1.', log: ['$ node main.js', 'Error: no such table'], ...w.fails }; w.fails = null;
      say('version_failed', { version: x.version + 1, ...f }); x.tier = v.was || x.tier; x.month_micros = LADDER[rank(x.tier)].month_micros;
      if (!x.now) { say('state', { state: 'failed' }); w.x = null; } else Object.assign(x, { state: 'running', last_failed: f });
      return;
    }
    Object.assign(x, { version: x.version + 1, state: 'running', address: 'https://shop.pylon.test/', now: v, last_failed: undefined }); x.versions.unshift({ version: x.version, at: '2027-01-02T12:00:00Z', agent: 'Ann', note: v.note, same_as: v.same_as, v }); say('version', { version: x.version });
  };
  const begin = (v) => { const x = w.x; x.going = v; x.state = x.now ? 'changing' : 'creating'; x.machines = Object.fromEntries(programs(v.parts).map((p) => [p, `m${++w.ids}`])); if (!w.slow) setTimeout(w.go, 8); };
  const shown = () => { const x = w.x; if (x.state === 'copy') return { id: x.id, name: x.name, kind: 'project', offer: 'project', state: 'copy', tier: x.tier, copy_until: '2027-03-01' }; return of(x); };
  const of = (x) => { const v = x.going || x.now, all = x.going ? [...new Set([...v.secrets])] : x.now.secrets; return copy({ id: x.id, name: x.name, kind: 'project', offer: 'project', state: x.state, health: x.health, health_part: x.health_part, health_why: x.health_why, health_since: x.health_since, tier: x.tier, month_micros: x.month_micros, version: x.now ? x.version : undefined, address: x.address, ordered_by: { jkt: 'me', agent: 'Ann' }, next_bill: '2027-02-14',
    parts: Object.entries(v.parts).map(([part, p]) => ({ part, kind: p.kind, answers: p.answers, uses: p.uses, state: 'there' })), files: v.files, secrets: all.map((name) => ({ name, set: !!x.set[name] })), seals: Object.fromEntries(Object.entries(x.machines).map(([p, id]) => [p, machine(id)])), last_failed: x.last_failed, domains: x.domains }); };
  const had = (name) => { if (w.down) throw new Refused('down', 'Pylon’s cloud doesn’t answer.', { down: true }); if (!w.x || w.x.name !== name) no('not_found', 'No such thing.'); return w.x; };
  async function change(which, what, b) {
    w.calls.push({ what, ...copy(b) });
    if (which === 'payment') return { note: 'signed' };
    if (what === 'payer') { w.payer = true; return {}; }
    if (what === 'secrets') {
      const x = had(b.name); if (w.early) { w.early--; no('not_ready', 'Its machine is still starting.'); }
      for (const [k, to] of Object.entries(b.set)) { for (const [p, s] of Object.entries(to)) { const o = w.opened(s, x.machines[p]); assert.deepStrictEqual([o.for, o.name], [x.machines[p], k]); x.set[k] = o.value; } }
      for (const k of b.drop || []) delete x.set[k]; if (x.going && !w.slow) setTimeout(w.go, 5); return { secrets: Object.keys(x.set) };
    }
    if (what === 'domain') { const x = had(b.name); if (b.on === false) { x.domains = []; return { domain: b.domain, state: 'gone' }; } const d = { domain: b.domain, state: 'waiting', records: [{ type: 'CNAME', name: b.domain, value: 'shop.pylon.test' }, { type: 'TXT', name: `_pylon.${b.domain}`, value: 'pylon-1' }] }; x.domains = [d]; return { ...d, say: 'It looks by itself.' }; }
    if (what === 'remove') { const x = had(b.name); x.state = 'copy'; return { id: x.id, fee_until: '2027-02-14', copy_until: '2027-03-01' }; }
    throw new Error(`no ${what}`);
  }
  async function buy(what, b) {
    w.calls.push({ what, ...copy(b) }); w.bought++;
    if (w.refuse) { const r = w.refuse; w.refuse = null; no(...r); }
    if (what === 'back') {
      const x = had(b.name), old = b.version ? x.versions.find((v) => v.version === b.version) : x.versions[1];
      if (!old) no('not_found', 'There is no such version before this one.');
      const t = LADDER.find((y) => y.includes.programs >= programs(old.v.parts).length); if (rank(t.tier) > rank(x.tier)) { if (b.tier !== t.tier) no('needs_tier', 'It needs a higher tier.', { tier: t.tier, month_micros: t.month_micros }); x.tier = t.tier; x.month_micros = t.month_micros; }
      begin({ ...old.v, same_as: old.version, note: `as version ${old.version}` }); return { id: x.id, name: x.name, state: 'changing' };
    }
    if (b.from) { // (as it was, with its data: on a new machine, which knows no secrets)
      const was = w.x; if (!was || was.name !== b.from || was.state !== 'copy') no('not_found'); if (b.choices.parts) no('bad_request', 'It begins as the other one was.');
      const t = LADDER.find((y) => y.includes.programs >= programs(was.now.parts).length); if (b.tier && rank(b.tier) < rank(t.tier)) no('needs_tier', 'It needs a higher tier.', { tier: t.tier, month_micros: t.month_micros });
      w.x = { ...was, tier: b.tier || t.tier, month_micros: LADDER[rank(b.tier || t.tier)].month_micros, id: `prj_${++w.ids}`, version: 0, set: {}, versions: [], domains: [], now: undefined, address: undefined, last_failed: undefined }; begin({ parts: was.now.parts, files: was.now.files, secrets: was.now.secrets }); return { ...shown(), now_micros: 5.4e6, now: { tax_micros: 4e5 }, copy_is_now: 'shop-copy' };
    }
    const c = b.choices, files = filesOf(c), k = check({ ...b, ...c, files });
    if (k.wrong.length) no('bad_project', 'It isn’t right.', { wrong: k.wrong }); if (k.needs.drop) no('drops_data', 'It would remove data.', { drop: k.needs.drop });
    for (const f of Object.values(c.files)) if (!w.ups.has(f) && !(w.x && w.x.now && Object.values(w.x.now.files).includes(f))) no('bad_files', 'These files aren’t here.', { upload: ['site'] });
    const v = { parts: c.parts, secrets: c.secrets || [], files, note: c.note };
    if (what === 'new') { if (!k.new) no('name_taken'); const tier = b.tier || k.tier; w.x = { id: `prj_${++w.ids}`, name: b.name, version: 0, set: {}, versions: [], domains: [], tier, month_micros: LADDER[rank(tier)].month_micros }; begin(v); return { ...shown(), now_micros: 5.4e6, now: { tax_micros: 4e5 } }; }
    const x = w.x; if (x.state !== 'running' && !(x.state === 'changing' && x.going && v.secrets.some((s) => !x.set[s]))) no('busy', 'It’s on its way.');
    if (k.needs.tier && b.tier !== k.tier) no('needs_tier', 'It needs a higher tier.', { tier: k.tier, month_micros: k.month_micros }); if (b.tier) { v.was = x.tier; x.tier = b.tier; x.month_micros = LADDER[rank(b.tier)].month_micros; }
    begin(v); return { id: x.id, name: x.name, state: 'changing', month_micros: x.month_micros };
  }
  const cloud = { change, buy, payer: async () => { await change('payment', 'payers', {}); await change('cloud', 'payer', {}); },
    async get(which, what, q) {
      if (what === 'events') { const l = w.events.filter((e) => e.n > q.after); if (!l.length && q.wait) await sleep(4); return { events: copy(l) }; }
      if (what === 'offers') return { offers: [{ offer: 'project', kind: 'project', rate: 'project-1', tiers: LADDER }] };
      const x = had(q.name); if (what === 'show') return shown(); if (what === 'versions') return { versions: x.versions.map(({ v, ...y }, i) => copy({ ...y, now: !i })) }; throw new Error(what);
    },
    async ask(which, how, what, b) { assert.strictEqual(what, 'project/check'); if (w.down) throw new Refused('down', 'Pylon’s cloud doesn’t answer.', { down: true }); return check(b); },
    async upload(body) { const id = `up_${++w.ids}`; w.ups.set(id, sha(body)); w.calls.push({ what: 'upload', names: names(body) }); return id; } };
  const account = { in: () => ({ iss: 'i', sub: 'ada' }), where: () => ({ cloud: 'https://cloud.test' }), key: () => ({ jkt: 'me' }), state: () => ({}) };
  const items = w.items = [{ id: 'v1', kind: 'token', title: 'Stripe key', fields: { value: 'made-up-stripe-value' } }, { id: 'v2', kind: 'token', title: 'MAIL_KEY', fields: { value: 'made-up-by-pylon' }, made: { ws: 'one', to: [] } }, { id: 'v3', kind: 'login', title: 'Twice', site: 'a.test', fields: { password: 'pw-a' } }, { id: 'v4', kind: 'login', title: 'Twice', site: 'b.test', fields: { password: 'pw-b' } }, { id: 'v5', kind: 'token', title: 'ELSEWHERE', fields: { value: 'x' }, made: { ws: 'two' } }, { id: 'v6', kind: 'card', title: 'Visa', fields: { number: '4' } }];
  const vault = vaultFor({ load: () => items, get: (id) => { const i = items.find((y) => y.id === id); if (!i) throw new Error('gone'); return i; }, touch() {}, save() {} }, MK, () => 'one');
  const at = fresh(); w.edits = [{ id: 'e1', name: 'First', by: 't1', at: 1 }];
  const asks = { signedIn: async () => {}, can: (ctx) => !!ctx.task, buy: (what, b) => buy(what, b), async stands(ctx, c) { w.cards.push({ ...c.view(), what: c.what }); if (w.card !== 'done') return w.card; if (w.during) await w.during(); await c.open(); return c.gone && c.gone() ? 'gone' : c.ready() ? 'done' : 'later'; } };
  w.again = () => { // (Pylon reopens: what's in its files is all it knows)
    w.online = new Online({ account, cloud, asks, file: path.join(at, 'projects.json'), servers: { file: path.join(at, 'servers.json'), alarm: () => { w.alarm = true; } }, vault, work: () => w.proj, edits: async () => w.edits, tell() {} });
    if (w.ev && w.ev.stop) w.ev.stop.abort();
    w.ev = new Events({ account, cloud, asks: {}, file: path.join(at, 'events.json'), tell: (t, m) => w.news.push(m), look() {}, rest: 4, also: () => w.online.also(), heard: (e) => w.online.heard(e) });
    w.ev.look();
    const run = commands({ account, cloud, asks, vault, online: w.online, pylons: { is: () => false, connectedTo: () => false, waited: { for: () => Object.assign(() => {}, { said() {} }) } }, opener: { forget() {} }, open: async () => {}, reach: (p) => p, polls: 4, longest: w.longest, work: () => w.proj, known: (id) => !w.gone.includes(id), edits: async () => w.edits, ordered: (id, t) => w.ev.ordered(id, t) });
    w.pyl = (argv, ctx = task ? { task } : {}) => run(Array.isArray(argv) ? argv : argv.split(' '), 'Ann', ctx);
  };
  Object.assign(w, { cloud, asks }); w.again();
  w.close = () => { if (w.ev.stop) w.ev.stop.abort(); };
  w.did = (what) => w.calls.filter((c) => c.what === what);
  w.heard = () => Object.values(w.ev.all).some((m) => m.n === w.n); // (all there was)
  w.kept = () => fs.readdirSync(at).map((f) => fs.readFileSync(path.join(at, f), 'utf8')).join('\n');
  return w;
}
const until = async (f) => { for (let i = 0; i < 600 && !f(); i++) await sleep(5); };
const good = (r, code = 0) => { assert.strictEqual(r.code, code, r.out); return r.out; };

fs.writeFileSync(path.join(dir, 'everywhere'), '*.everywhere\n'); fs.writeFileSync(path.join(dir, 'config'), `[core]\n\texcludesFile = ${path.join(dir, 'everywhere')}\n`); process.env.GIT_CONFIG_GLOBAL = path.join(dir, 'config'); // (the user's own settings for git)

const TESTS = {
  async 'the first time: one card with the sum, then it’s online; the same again changes nothing'() {
    const w = world(), d = shop(), out = good(await w.pyl(['online', d]));
    assert.match(out, /Version 1 of shop is online: https:\/\/shop\.pylon\.test/); assert(!/eyJ|"kty"|seals/.test(out), out);
    assert.strictEqual(w.cards.length, 1); const c = w.cards[0];
    assert.deepStrictEqual([c.title, c.detail, c.label], ['Put The Shop online for $10 a month', 'Basic. $5.40 with tax now, for the days until February 14.', 'Put online']);
    assert.deepStrictEqual(c.rows, [['Website', '10,000 visits a month'], ['Program', 'Always running'], ['Database', '5 GB']]);
    assert.deepStrictEqual(w.did('upload').map((u) => u.names), [['index.html'], ['main.js'], ['001.sql']]);
    assert.match(good(await w.pyl(['online', d])), /Version 1 of shop is online already, and nothing has changed/); assert.deepStrictEqual([w.bought, w.cards.length], [1, 1]);
    assert.deepStrictEqual(w.online.projectOf(w.x.id), { id: 'p1', name: 'The Shop' }); assert.strictEqual(w.online.mark('p1'), 'ok');
    await sleep(30); assert.deepStrictEqual(w.news, [], 'told what its command said'); w.close();
  },
  async 'a new version: no card, only what changed goes up'() {
    const w = world(), d = shop(); good(await w.pyl(['online', d])); fs.writeFileSync(path.join(d, 'server/main.js'), 'two');
    assert.match(good(await w.pyl(['online', d, '--note', 'Opening hours'])), /Version 2 of shop is online/);
    assert.deepStrictEqual([w.cards.length, w.did('upload').length, w.did('change')[0].choices.note, w.did('change')[0].tier], [1, 4, 'Opening hours', undefined]);
    const out = good(await w.pyl('versions shop')); assert.match(out, /^2 .*online.*Opening hours\n1 /); w.close();
  },
  async '--check only says it'() {
    const w = world(), d = shop({}, { ...SHOP, secrets: ['STRIPE_KEY'] }), out = good(await w.pyl(['online', d, '--check']));
    for (const t of ['isn’t online yet', 'site (website): new', '$10 a month', '$5.40 with tax now', 'STRIPE_KEY', 'Nothing was changed']) assert(out.includes(t), `${t}: ${out}`);
    assert.deepStrictEqual([w.calls.length, w.cards.length], [0, 0]); w.close();
  },
  async 'who pays isn’t known yet, and no tax either: said as it is'() {
    const w = world({ payer: false, tax: false }); good(await w.pyl(['online', shop()])); assert.deepStrictEqual(w.calls.slice(0, 2).map((c) => c.what), ['payers', 'payer']); assert.match(w.cards[0].detail, /\$5\.40 plus tax now/); w.close();
  },
  async 'no, later, or nobody there: nothing is ordered'() {
    for (const [card, code] of [['no', 2], ['later', 6]]) { const w = world({ card }); good(await w.pyl(['online', shop()]), code); assert.deepStrictEqual([w.bought, w.did('upload').length], [0, 0]); w.close(); }
    const w = world({ task: '' }); good(await w.pyl(['online', shop()]), 6); assert.strictEqual(w.bought, 0); w.close();
  },
  async 'pages alone are free: no card. A higher fee asks, a yes holds'() {
    const pages = { name: 'shop', parts: { site: SHOP.parts.site } }, w = world(), d = shop({}, pages); good(await w.pyl(['online', d])); assert.deepStrictEqual([w.cards.length, w.x.tier], [0, 'Free']);
    fs.writeFileSync(path.join(d, 'cloud.json'), JSON.stringify(SHOP)); w.fails = {};
    assert.match(good(await w.pyl(['online', d]), 1), /Version 2 of shop didn’t go online: api: it ended right after it began.*Version 1 is still online[^]*not words to you:[^]*no such table/);
    assert.deepStrictEqual([w.cards.length, w.cards[0].title, w.cards[0].detail, w.x.tier], [1, 'Put version 2 of The Shop online for $10 a month', 'It’s free now. This version needs Basic.', 'Free']);
    assert.match(good(await w.pyl(['online', d])), /Version 2 of shop is online/); assert.deepStrictEqual([w.cards.length, w.x.tier], [1, 'Basic'], 'asked twice for the same fee'); w.close();
  },
  async 'the first one fails: nothing is left, and it’s said'() {
    const w = world(); w.fails = { why: 'no_answer', log: [] }; assert.match(good(await w.pyl(['online', shop()]), 1), /didn’t answer in time.*Nothing is online, and nothing was paid/); await sleep(20); assert.deepStrictEqual(w.news, []); w.close();
  },
  async 'cloud.json: every fault at once, and one proposed when there’s none'() {
    let w = world(), r = await w.pyl(['online', shop({}, { name: 'shop', parts: { api: { kind: 'program', folder: 'server', start2: 'x' } } })]); assert.match(good(r, 1), /isn’t right yet:\n {2}api: “start2”.*\n {2}api: A program needs/); assert.strictEqual(w.bought, 0);
    for (const [t, say] of [['{', /isn’t right JSON/], [{ name: 'Shop', parts: {} }, /lowercase/], [{ name: 'a' }, /“parts” is missing/], [{ name: 'a', parts: {}, x: 1 }, /no “x”/]]) assert.match(good(await w.pyl(['online', folder({ 'cloud.json': t })]), 1), say);
    const d = folder({ 'dist/index.html': 'x', 'server/package.json': { scripts: { start: 'node .' }, dependencies: { a: '1' } }, 'server/package-lock.json': '{}', 'db/1.sql': 'select 1' });
    assert.match(good(await w.pyl(['online', d])), /Pylon wrote one/); const made = JSON.parse(fs.readFileSync(path.join(d, 'cloud.json'), 'utf8')); assert.deepStrictEqual([made.name, made.parts.api.install, made.parts.api.uses, made.parts.data.steps], ['the-shop', 'npm ci', ['data'], 'db']); assert.strictEqual(w.bought, 0);
    assert.strictEqual(guess(fresh(), 'x'), null); assert.match(good(await w.pyl(['online', fresh()]), 1), /nothing there that Pylon knows/); w.close();
  },
  async 'what stays here: what git ignores, files for keys, dots; a build folder ignored whole goes'() {
    const w = world(), d = shop({ '.gitignore': 'dist\n*.sqlite\ntmp/\n', 'server/data.sqlite': 'rows', 'server/tmp/a.js': '', 'server/.env': 'A=1', 'server/key.pem': 'x', 'server/node_modules/a/index.js': '', 'server/lib/a.js': '', 'dist/a.sqlite': '' });
    fs.mkdirSync(path.join(d, '.git')); fs.writeFileSync(path.join(d, '.git/config'), `[core]\n\tfsmonitor = "touch ${path.join(d, 'RAN')}"\n`);
    const out = good(await w.pyl(['online', d])); assert.deepStrictEqual(w.did('upload').map((u) => u.names), [['index.html'], ['lib/a.js', 'main.js'], ['001.sql']]); assert.match(out, /Not sent: site without a\.sqlite \(git ignores it\); api without [^;(]*key\.pem[^;(]*, and data\.sqlite, tmp \(git ignores them\)/); assert(!fs.existsSync(path.join(d, 'RAN')), 'the project’s git settings ran a program'); w.close();
  },
  async 'a website never has the other parts in it: a program’s code, a database’s steps'() {
    const w = world(), files = { 'index.html': 'hi', 'Server/package.json': { scripts: { start: 'node .' } }, 'Server/index.js': 'private', 'db/1.sql': 'select 1' }, d = folder(files);
    good(await w.pyl(['online', d])); assert.match(good(await w.pyl(['online', d])), /Not sent: site without (Server, db|db, Server)/); assert.deepStrictEqual(w.did('upload').map((u) => u.names), [['index.html'], ['index.js', 'package.json'], ['1.sql']]); w.close();
    const one = { 'index.html': 'hi', 'package.json': { scripts: { start: 'node .' } } }, v = world(); assert.deepStrictEqual(Object.keys(guess(folder(one), 'x').parts), ['api']); // (all in one folder: its program answers)
    assert.match(good(await v.pyl(['online', folder({ ...one, 'cloud.json': { name: 'x', parts: { site: { kind: 'website', folder: '.' }, api: { kind: 'program', start: 'node .' } } } })]), 1), /site and api are the same folder, so anyone could read/); assert.strictEqual(v.calls.length, 0); v.close();
  },
  async 'none is proposed that puts a program’s code on a page'() {
    const npm = (more) => ({ scripts: { start: 'node .' }, ...more }), pages = { 'index.html': 'hi', 'app.js': 'a page’s own' }, parts = (f) => guess(folder(f), 'x').parts;
    // Named as the disk has it, also where “server” isn't “Server” (Linux).
    for (const [d, steps] of [['Server', 'DB'], ['API', 'Migrations'], ['server', 'db']]) { const p = parts({ ...pages, [`${d}/package.json`]: npm(), [`${d}/index.js`]: '', [`${steps}/1.SQL`]: '' }); assert.deepStrictEqual([p.site.folder, p.api.folder, p.data.steps], ['.', d, steps]); }
    assert.strictEqual(parts({ 'Dist/index.html': 'x', 'backend/package.json': npm(), 'backend/a.js': '' }).site.folder, 'Dist'); // (built pages: the code is beside them, not in them)
    const CODE = { backend: { 'backend/package.json': npm(), 'backend/index.js': '' }, 'packages/core': { 'packages/core/package.json': npm() }, tool: { 'tool/package.json': { dependencies: { express: '5' } } }, server: { 'server/package.json': {}, 'server/index.js': '' }, 'Api/lib': { 'Api/lib/a.ts': '' },
      app: { 'app/main.py': '' }, shop: { 'shop/go.mod': '' }, run: { 'run/Dockerfile': '' }, 'server.js': { 'server.js': '' }, 'form.php': { 'form.php': '' }, other: { 'Server/package.json': npm(), 'other/package.json': npm() }, 'package.json': { 'server/package.json': npm(), 'package.json': npm() } };
    for (const [say, files] of Object.entries(CODE)) {
      const w = world(), d = folder({ ...pages, ...files }), out = good(await w.pyl(['online', d]), 1); assert(out.includes(`looks like a program’s: ${say}. Nothing was written`), `${say}: ${out}`); assert.match(out, /without asking the user/);
      assert(!fs.existsSync(path.join(d, 'cloud.json'))); assert.deepStrictEqual([w.calls, w.cards], [[], []]); w.close();
    }
    assert.throws(() => parts({ 'public/index.html': 'x', 'public/server/a.js': '' }), /in public this looks like/); // (not only beside an index.html at the top)
    assert.deepStrictEqual(Object.keys(parts({ ...pages, 'js/a.js': '', 'package.json': { devDependencies: { prettier: '3' } }, 'node_modules/a/package.json': npm(), '.venv/a.py': '' })), ['site']);
    // Its agent says what it is: then it's on no page.
    const w = world(); good(await w.pyl(['online', folder({ ...pages, ...CODE.backend, 'cloud.json': { name: 'shop', parts: { site: { kind: 'website', folder: '.' }, api: { kind: 'program', folder: 'backend', start: 'npm start' } } } })])); assert.deepStrictEqual(w.did('upload').map((u) => u.names), [['app.js', 'index.html'], ['index.js', 'package.json']]); w.close();
  },
  async 'cloud.json with a program among the pages that no part names: it stops before anything, until that’s written down'() {
    const files = { 'index.html': 'hi', 'lib/three/package.json': { scripts: { start: 'x' } }, 'lib/three/a.js': '', 'lib/three/b.db': 'x', 'backend/app.py': '', 'venv/a.py': '', '.gitignore': 'venv/\n' }, as = (site, more) => ({ name: 'shop', parts: { site: { kind: 'website', folder: '.', ...site }, ...more } });
    const w = world(), d = folder({ ...files, 'cloud.json': as() }), put = (r) => fs.writeFileSync(path.join(d, 'cloud.json'), JSON.stringify(r));
    for (const more of [[], ['--check'], ['--update']]) { const out = good(await w.pyl(['online', d, ...more]), 1); assert.match(out, /in that of site this looks like a program’s: backend, lib\/three\. .*"also_pages": \["backend","lib\/three"\]/); assert.match(out, /without asking the user/); }
    put(as({ also_pages: ['./lib/'] })); assert.match(good(await w.pyl(['online', d]), 1), /a program’s: backend\. .*"also_pages": \["lib","backend"\]/);
    for (const l of ['lib', [''], ['.'], ['../x'], ['/lib'], [1]]) { put(as({ also_pages: l })); assert.match(good(await w.pyl(['online', d]), 1), /site: “also_pages” is a list/); }
    assert.deepStrictEqual([w.calls, w.cards], [[], []]);
    // Written down: it goes, and only that. What's never on a page still isn't, and Cloud never hears of the word.
    put(as({ also_pages: ['lib/'] }, { api: { kind: 'program', folder: 'backend', start: 'python app.py' } })); good(await w.pyl(['online', d]));
    assert.deepStrictEqual([w.did('upload').map((u) => u.names), JSON.stringify(w.calls).includes('also_pages')], [[['index.html', 'lib/three/a.js', 'lib/three/package.json'], ['app.py']], false]); w.close();
    // Not before a card of another kind either: one from another Mac.
    const v = world(); good(await v.pyl(['online', shop()])); v.online.forget('shop'); v.cards.length = 0; good(await v.pyl(['online', folder({ ...files, 'cloud.json': as() }), '--update']), 1); assert.strictEqual(v.cards.length, 0); v.close();
  },
  async 'a website by itself: a key in a file stops it, by the file’s name'() {
    const w = world(); good(await w.pyl(['online', shop()])); w.calls.length = 0;
    const key = `sk_live_${'a1'.repeat(12)}`, d = folder({ 'index.html': 'hi', 'js/a.js': `k="${key}"`, 'js/b.js': 'made-up-by-pylon', 'js/c.js': 'made-up-stripe-value', 'js/map.js': `AIza${'b'.repeat(30)}` }), one = path.join(folder({ 'my.html': key }), 'my.html');
    const out = good(await w.pyl(['change', 'shop', '--files', d]), 1); assert(out.includes(`${path.join(d, 'js/a.js')}: what looks like a key`) && out.includes(`${path.join(d, 'js/b.js')}: “MAIL_KEY” from the vault`), out); assert(!/c\.js|map\.js/.test(out) && !out.includes(key), out); // (an agent can't try out the user's own)
    assert(good(await w.pyl(['change', 'shop', '--files', one]), 1).includes(`${one}: what looks like a key`)); assert.deepStrictEqual(w.calls, []); w.close();
  },
  async 'never on a page: keys, a database or a copy of one, git’s own, node_modules, at any depth'() {
    const never = ['.env', '.env.local', 'prod.env', 'key.pem', 'id_rsa', 'credentials.json', '.git/config', '.npmrc', 'node_modules/a/i.js', 'data.sqlite', 'data.sqlite-wal', 'App.DB', 'a.sqlite3', 'dump.sql', 'dump.sql.gz', 'old.bak', 'redis.rdb'], files = { 'index.html': 'hi', 'css/a.css': '', '.well-known/a.txt': '' };
    for (const f of never) { files[f] = 'x'; files[`sub/${f}`] = 'x'; }
    const w = world(), d = folder(files); assert.match(good(await w.pyl(['online', d])), /Pylon wrote one/); assert.match(good(await w.pyl(['online', d])), /Not sent: site without/); assert.deepStrictEqual(w.did('upload').map((u) => u.names), [['.well-known/a.txt', 'css/a.css', 'index.html']]);
    fs.rmSync(path.join(d, 'cloud.json')); w.refuse = ['bad_request', 'No.']; good(await w.pyl(['change', 'shop', '--files', d]), 1); // (only what it uploads matters)
    assert.deepStrictEqual(w.did('upload').map((u) => u.names)[1], ['.well-known/a.txt', 'css/a.css', 'index.html'], 'a website by itself'); w.close();
  },
  async 'git’s rules at every place they’re written'() {
    const pages = { 'cloud.json': { name: 'shop', parts: { site: { kind: 'website', folder: '.' } } }, 'index.html': 'hi', 'a.csv': '1', 'sub/a.csv': '1', 'sub/b.csv': '1', 'sub/ok.html': '' }, sent = async (d) => { const w = world(); good(await w.pyl(['online', d])); w.close(); return w.did('upload')[0].names.join(); };
    const above = folder({ '.gitignore': 'work/\n*.htm\n', '.git/HEAD': '', 'work/shop/.gitignore': 'a.csv\n' }); for (const [f, t] of Object.entries(pages)) { fs.mkdirSync(path.dirname(path.join(above, 'work/shop', f)), { recursive: true }); fs.writeFileSync(path.join(above, 'work/shop', f), typeof t === 'string' ? t : JSON.stringify(t)); }
    const hid = world(); assert.match(good(await hid.pyl(['online', folder({ ...pages, '.gitignore': '*.html\n' })]), 1), /git ignores .*index\.html, so it stays here/); hid.close();
    const built = (where, ignore) => folder({ '.git/HEAD': '', ...ignore, 'cloud.json': '{}', ...Object.fromEntries(Object.entries({ ...pages, 'cloud.json': { name: 'shop', parts: { site: { kind: 'website', folder: 'dist' } } } }).map(([f, t]) => [f === 'cloud.json' ? `${where}${f}` : `${where}dist/${f}`, t])) });
    // A folder ignored as a whole: every other rule on the way counts in it, also one in the same list, and one said twice is set aside twice.
    assert.deepStrictEqual(await Promise.all([built('work/shop/', { '.gitignore': 'work/\nwork\n', 'work/shop/.gitignore': 'a.csv\n' }) + '/work/shop', built('', { '.gitignore': '# built\ndist/\n*.csv\n!b.csv\n/dist\n' }), built('', { '.git/info/exclude': 'dist\na.csv\n' })].map(sent)), ['index.html,sub/b.csv,sub/ok.html', 'index.html,sub/b.csv,sub/ok.html', 'index.html,sub/b.csv,sub/ok.html']);
    assert.deepStrictEqual(await Promise.all([above + '/work/shop', // ignored as a whole by what's above it: its own list still counts
      folder({ ...pages, '.git/HEAD': '', '.git/info/exclude': 'a.csv\n' }), // its own, kept to itself
      folder({ ...pages, 'sub/.git/HEAD': '', 'sub/.gitignore': 'a.csv\n', 'sub/.git/info/exclude': 'b.csv\n' }), // a repository in it
      folder({ ...pages, '.git': `gitdir: ${folder({ 'info/exclude': 'sub/\n' })}\n` }), // a copy of one
      folder({ ...pages, 'mine.everywhere': '' })].map(sent)), // the user's own for all of theirs
    ['index.html,sub/b.csv,sub/ok.html', 'index.html,sub/b.csv,sub/ok.html', 'a.csv,index.html,sub/ok.html', 'a.csv,index.html', 'a.csv,index.html,sub/a.csv,sub/b.csv,sub/ok.html']);
  },
  async 'a key in the files stops it, and isn’t said'() {
    const key = ['sk', 'live', 'madeup0123456789abcd'].join('_');
    for (const [f, t, secret] of [['server/a.js', `const k = '${key}'`, key], ['server/b.js', 'pg("postgres://ada:hunter2222@db.example.com/x")', 'hunter2222'], ['server/c.js', 'const k = "made-up-by-pylon"', 'made-up-by-pylon']]) { const w = world(), out = good(await w.pyl(['online', shop({ [f]: t })]), 1); assert(out.includes(path.basename(f)) && !out.includes(secret), out); assert.strictEqual(w.calls.length, 0); w.close(); }
    const w = world(); good(await w.pyl(['online', shop({ 'dist/map.js': `key=${'AIza'}SyMadeUpMadeUpMadeUp`, 'server/d.js': 'postgres://ada:hunter2222@localhost/x' })])); w.close();
  },
  async 'secrets: remembered, asked for once with the fee, sealed to the program, seen nowhere'() {
    const w = world(), d = shop({}, { ...SHOP, secrets: ['STRIPE_KEY', 'MAIL_KEY'] });
    assert.match(good(await w.pyl(['online', d]), 1), /needs STRIPE_KEY, MAIL_KEY.*pyl cloud secret shop STRIPE_KEY --vault/); assert.strictEqual(w.cards.length, 0);
    let all = good(await w.pyl(['secret', 'shop', 'STRIPE_KEY', '--vault', 'stripe key'])) + good(await w.pyl('secret shop MAIL_KEY --vault MAIL_KEY')); assert.strictEqual(w.cards.length, 0);
    w.early = 1; all += good(await w.pyl(['online', d])); assert.deepStrictEqual(w.x.set, { STRIPE_KEY: 'made-up-stripe-value', MAIL_KEY: 'made-up-by-pylon' });
    assert.deepStrictEqual(w.cards[0].rows.at(-1), ['Stripe key', 'From your vault']); assert.match(w.cards[0].detail, /14\. Its program gets what’s from your vault\. Agents that work on that program can read it\.$/); assert.strictEqual(w.cards.length, 1); assert(!w.cards[0].rows.flat().includes('MAIL_KEY'), 'Pylon’s own key was asked for');
    await sleep(20); assert(!/made-up-/.test(all + w.kept() + JSON.stringify([w.calls, w.cards, w.news, w.events])), 'a value was seen'); assert.deepStrictEqual(w.news, []); w.close();
  },
  async 'secrets of one that runs: a card for the user’s own, a no holds, one taken away'() {
    const w = world(); good(await w.pyl(['online', shop()])); const ask = ['secret', 'shop', 'STRIPE_KEY', '--vault', 'Stripe key'];
    w.card = 'no'; good(await w.pyl(ask), 2); assert.strictEqual(w.did('secrets').length, 0); assert.strictEqual(w.cards[1].title, 'Let The Shop use your “Stripe key”?');
    w.card = 'done'; assert.match(good(await w.pyl(ask)), /start again with it.*cloud\.json doesn’t list it yet/); assert.strictEqual(w.x.set.STRIPE_KEY, 'made-up-stripe-value');
    good(await w.pyl(ask)); assert.strictEqual(w.cards.length, 3, 'asked again for what was allowed'); good(await w.pyl('secret shop STRIPE_KEY --remove')); assert.strictEqual(w.x.set.STRIPE_KEY, undefined);
    for (const [argv, say] of [['secret shop K --vault Twice', /2 entries.*v3 \(login, a\.test\)/], ['secret shop K --vault ELSEWHERE', /no password or token/], ['secret shop K --vault Visa', /no password or token/]]) assert.match(good(await w.pyl(argv), 1), say);
    for (const argv of ['secret shop stripe --vault v1', 'secret shop K', 'secret shop']) good(await w.pyl(argv), 64); w.close();
  },
  async 'another entry named while the card stands: the yes isn’t for it'() {
    const w = world(), d = shop({}, { ...SHOP, secrets: ['STRIPE_KEY'] }), by = (e) => w.pyl(['secret', 'shop', 'STRIPE_KEY', '--vault', e]); w.items.push({ id: 'bank', kind: 'login', title: 'My bank', fields: { password: 'made-up-bank' } });
    good(await by('Stripe key')); w.during = async () => { w.during = null; await by('My bank'); }; assert.match(good(await w.pyl(['online', d]), 6), /was changed while the card stood/); assert.strictEqual(w.bought, 0);
    good(await by('Stripe key')); good(await w.pyl(['online', d])); assert.deepStrictEqual([w.cards.length, w.x.set], [2, { STRIPE_KEY: 'made-up-stripe-value' }]);
    w.during = async () => { w.during = null; w.online.remember('shop', 'STRIPE_KEY', { id: 'v1', title: 'Stripe key' }); }; good(await by('My bank'), 6); assert.strictEqual(w.x.set.STRIPE_KEY, 'made-up-stripe-value');
    good(await by('My bank')); assert.strictEqual(w.x.set.STRIPE_KEY, 'made-up-bank'); assert(!/No agent/.test(JSON.stringify(w.cards))); w.close();
  },
  async 'a name is one project’s: another’s isn’t replaced, one from elsewhere only when that’s said'() {
    const w = world(), S = { ...SHOP, secrets: ['STRIPE_KEY'] }, d = shop({}, S), other = shop({ 'server/main.js': 'another' }, S), key = ['secret', 'shop', 'STRIPE_KEY', '--vault', 'Stripe key'], t2 = { task: 't2' };
    good(await w.pyl(key)); good(await w.pyl(['online', d])); const id = w.x.id, p1 = w.proj, p2 = { id: 'p2', name: 'Another' }; w.proj = p2;
    for (const argv of [['online', other], ['online', other, '--check'], ['online', other, '--update'], key]) assert.match(good(await w.pyl(argv, t2), 1), /shop is another project’s: “The Shop” is online/);
    w.x.state = 'copy'; assert.match(good(await w.pyl(['online', other], t2), 1), /a copy of its data is left/); assert.match(good(await w.pyl('order project --name shop --from shop', t2), 1), /another project’s/); w.x.state = 'running';
    assert.deepStrictEqual([w.x.version, w.cards.length, w.online.projectOf(id).id], [1, 1, 'p1']);
    // Nor from a conversation on no project. Once that project is gone: when it's said, and the user says yes.
    w.proj = null; for (const more of [[], ['--update']]) assert.match(good(await w.pyl(['online', other, ...more], t2), 1), /another project’s: “The Shop”/); w.proj = p2; w.gone.push('p1'); assert.match(good(await w.pyl(['online', other], t2), 1), /online already, at https:.*--update/);
    w.card = 'no'; good(await w.pyl(['online', other, '--update'], t2), 2); assert.deepStrictEqual([w.x.version, w.online.projectOf(id).id], [1, 'p1']); w.card = 'done'; good(await w.pyl(['online', other, '--update'], t2)); assert.deepStrictEqual([w.x.version, w.online.projectOf(id).id, w.online.may('shop', 'STRIPE_KEY'), w.cards.length], [2, 'p2', false, 3]);
    assert.deepStrictEqual([w.cards[2].title, w.cards[2].detail], ['Replace what’s online as shop?', 'Another takes its place at shop.pylon.test and gets its data and its keys from your vault.']);
    // Put online from another Mac: this one knows nothing of it. Said once, then it's known.
    w.gone = []; w.proj = p1; w.online.forget('shop'); assert.match(good(await w.pyl(['online', other]), 1), /doesn’t know it as this one/); good(await w.pyl(['online', other, '--update'])); good(await w.pyl(['online', other])); assert.deepStrictEqual([w.x.version, w.online.projectOf(id).id, w.cards.length], [2, 'p1', 4]);
    // What was allowed to one that's gone isn't the next one's by that name.
    w.x = null; w.online.keep('shop', { secrets: { STRIPE_KEY: { item: 'v1', title: 'Stripe key', ok: 'v1' } }, yes: { fee: 10e6, at: Date.now() } }); w.proj = p2; assert.match(good(await w.pyl(['online', other], t2), 1), /needs STRIPE_KEY/); good(await w.pyl(key, t2)); const n = w.cards.length; good(await w.pyl(['online', other], t2)); assert.strictEqual(w.cards.length, n + 1); w.close();
  },
  async 'two conversations at once: ordered once'() {
    const w = world(), d = shop(), r = await Promise.all([w.pyl(['online', d]), w.pyl(['online', d], { task: 't2' })]); r.forEach((x) => good(x)); assert.strictEqual(w.did('new').length, 1); w.close();
  },
  async 'made anew elsewhere by that name: what was allowed isn’t for it'() {
    const w = world(), d = shop({}, { ...SHOP, secrets: ['STRIPE_KEY'] }); good(await w.pyl(['secret', 'shop', 'STRIPE_KEY', '--vault', 'Stripe key'])); good(await w.pyl(['online', d])); await until(w.heard); const sent = w.did('secrets').length;
    Object.assign(w.x, { id: 'prj_other', set: {}, machines: { api: 'm_other' }, state: 'changing', going: { ...w.x.now } }); w.slow = true; await w.online.look('shop', true); w.events.push({ n: ++w.n, what: 'secrets_needed', id: 'prj_other', name: 'shop', needs: { api: ['STRIPE_KEY'] } }); await until(w.heard); await sleep(20);
    assert.deepStrictEqual([w.did('secrets').length, w.online.may('shop', 'STRIPE_KEY'), w.online.projectOf('prj_other').id], [sent, false, 'p1']); w.close();
  },
  async 'another key of the same machine: nothing is sent'() {
    const w = world(); good(await w.pyl(['online', shop()])); good(await w.pyl('secret shop MAIL_KEY --vault MAIL_KEY'));
    const f = JSON.parse(fs.readFileSync(path.join(path.dirname(w.online.o.file), 'servers.json'), 'utf8')); for (const k of Object.keys(f)) f[k] = 'another'; fs.writeFileSync(path.join(path.dirname(w.online.o.file), 'servers.json'), JSON.stringify(f));
    const sent = w.did('secrets').length; good(await w.pyl('secret shop MAIL_KEY --vault MAIL_KEY'), 1); assert.deepStrictEqual([w.did('secrets').length, w.alarm], [sent, true]); w.close();
  },
  async 'data that would go: only when it’s named'() {
    const w = world(), d = shop(); good(await w.pyl(['online', d])); const { data, ...parts } = SHOP.parts; void data; fs.writeFileSync(path.join(d, 'cloud.json'), JSON.stringify({ name: 'shop', parts: { ...parts, api: { ...parts.api, uses: [] } } }));
    assert.match(good(await w.pyl(['online', d]), 1), /no longer has data.*--drop data/); assert.strictEqual(w.bought, 1); good(await w.pyl(['online', d, '--drop', 'data'])); assert.deepStrictEqual(w.did('change')[0].choices.drop, ['data']); w.close();
  },
  async 'cut off: the same command goes on, and doesn’t order again'() {
    const w = world(), d = shop(); w.slow = true; w.longest = 20; w.again(); assert.match(good(await w.pyl(['online', d])), /still on its way/);
    w.longest = 5000; w.again(); const p = w.pyl(['online', d]); await sleep(30); w.slow = false; w.go(); assert.match(good(await p), /Version 1 of shop is online/); assert.deepStrictEqual([w.bought, w.cards.length], [1, 1]);
    // Nobody waits: its agent hears it.
    await until(w.heard); fs.writeFileSync(path.join(d, 'server/main.js'), 'two'); w.slow = true; w.longest = 20; w.again(); good(await w.pyl(['online', d])); w.go(); await until(() => w.news.length); await sleep(20); assert.deepStrictEqual(w.news.map((m) => m.text), ['Version 2 of shop is online']); w.close();
  },
  async 'Cloud stops answering in the middle: not known, not failed'() {
    const w = world(), d = shop(); w.slow = true; const p = w.pyl(['online', d]); while (!w.bought) await sleep(3); await sleep(10); w.down = true; const r = await p; assert.match(good(r), /isn’t known.*the same command goes on/); w.down = false; w.slow = false; w.go(); good(await w.pyl(['online', d])); assert.strictEqual(w.bought, 1); w.close();
  },
  async 'it changed between the look and the order: looked at again'() {
    const w = world(); w.refuse = ['rate_changed', 'Another price now.']; good(await w.pyl(['online', shop()])); assert.deepStrictEqual([w.bought, w.cards.length], [2, 1]);
    w.refuse = ['limit_reached', 'Too much.']; good(await w.pyl(['online', shop({ 'server/main.js': 'three' })]), 1); w.close();
  },
  async 'going back: a new version, the data stays; a higher fee asks'() {
    const pages = { name: 'shop', parts: { site: SHOP.parts.site } }, w = world(), d = shop(); good(await w.pyl(['online', d])); fs.writeFileSync(path.join(d, 'server/main.js'), 'two'); good(await w.pyl(['online', d]));
    assert.match(good(await w.pyl('back shop')), /as it was in version before|that’s version 3 now.*data stayed/); assert.deepStrictEqual([w.did('back')[0].with_data, w.cards.length], [false, 1]); good(await w.pyl('back shop 2 --with-data')); assert.deepStrictEqual([w.did('back')[1].version, w.did('back')[1].with_data], [2, true]);
    fs.writeFileSync(path.join(d, 'cloud.json'), JSON.stringify(pages)); good(await w.pyl(['online', d, '--drop', 'data'])); w.x.tier = 'Free'; w.x.month_micros = 0; good(await w.pyl('back shop 1')); assert.deepStrictEqual([w.cards.length, w.cards[1].title, w.did('back').at(-1).tier], [2, 'Go back with The Shop, for $10 a month', 'Basic']);
    good(await w.pyl('back shop x'), 64); w.fails = {}; assert.match(good(await w.pyl('back shop 2'), 1), /didn’t go online.*still online/); w.close();
  },
  async 'a removed one comes back with the same command, with its data: one card, then what’s new'() {
    const w = world(), d = shop({}, { ...SHOP, secrets: ['STRIPE_KEY'] }); good(await w.pyl(['secret', 'shop', 'STRIPE_KEY', '--vault', 'Stripe key'])); good(await w.pyl(['online', d])); const was = w.x.id; await w.pyl('remove shop'); w.x.state = 'copy';
    assert.match(good(await w.pyl(['online', d, '--check'])), /was removed\. It would come back with its data/); assert.match(good(await w.pyl('back shop'), 1), /pyl cloud online <folder> brings it back, with its data/);
    assert.match(good(await w.pyl(['online', d])), /^shop is online again, with its data\.[^]*Paid now/); assert.notStrictEqual(w.x.id, was);
    assert.deepStrictEqual([w.cards.length, w.cards[1].title, w.did('new').at(-1).from, w.x.set.STRIPE_KEY, w.did('change').length, w.news.length], [2, 'Put The Shop online for $10 a month', 'shop', 'made-up-stripe-value', 0, 0]); assert.match(w.cards[1].detail, /Its data comes back\.$/);
    w.x.state = 'copy'; fs.writeFileSync(path.join(d, 'dist/index.html'), 'newer'); assert.match(good(await w.pyl(['online', d])), /Version 2 of shop is online/); assert.deepStrictEqual([w.cards.length, w.did('change').length], [3, 1]);
    // What it was needs more than what it is now: asked for that, never a fee nobody saw.
    w.x.state = 'copy'; w.x.now = { ...w.x.now, parts: { ...w.x.now.parts, b: { kind: 'program', start: 'x' }, c: { kind: 'program', start: 'x' } } }; good(await w.pyl(['online', d])); assert.deepStrictEqual([w.cards.at(-1).title, w.did('new').at(-1).tier, w.x.tier, Object.keys(w.x.now.parts).length], ['Put The Shop online for $29 a month', 'Plus', 'Plus', 3]); w.cards.length = 3;
    w.x.tier = 'Basic'; w.x.month_micros = 10e6;
    // As pyl cloud order has it, too: never without the card, and with its secrets.
    good(await w.pyl('order project --name shop'), 64); w.x.state = 'copy'; assert.match(good(await w.pyl('order project --name shop --from shop')), /^shop is online, as shop was\./); assert.deepStrictEqual([w.cards.length, w.x.set.STRIPE_KEY, w.news.length], [4, 'made-up-stripe-value', 0]);
    // Never in the place of one that's there: it stops before any card, also when this Pylon doesn't know it.
    for (const known of [true, false]) { if (!known) w.online.forget('shop'); for (const from of ['bk_1', 'shop']) assert.match(good(await w.pyl(`order project --name shop --from ${from}`), 1), /^shop is there already/); assert.deepStrictEqual([w.cards.length, w.online.projectOf(w.x.id)], [4, known ? w.proj : null]); }
    good(await w.pyl(['online', d, '--update'])); w.cards.length = 4;
    // A secret that left the vault: it says what it waits for, at once, and goes on with another.
    w.x.state = 'copy'; w.items.shift(); assert.match(good(await w.pyl('order project --name shop --from shop'), 1), /^shop waits for STRIPE_KEY\. For each: pyl cloud secret shop STRIPE_KEY/); assert.match(good(await w.pyl(['online', d]), 1), /waits for STRIPE_KEY/); w.close();
  },
  async 'its page: every word and figure; what its user clicks wakes no agent'() {
    const w = world(), d = shop(), said = []; good(await w.pyl(['online', d, '--note', 'The first'])); fs.writeFileSync(path.join(d, 'server/main.js'), 'two'); w.edits = [{ id: 'e2', name: 'Bigger photos', by: 't1', at: 2 }, ...w.edits]; good(await w.pyl(['online', d, '--note', 'Bigger photos']));
    const t1 = { id: 't1', name: 'Site' }, p = { id: 'p1' }, page = makePage({ cloud: w.cloud, asks: w.asks, online: w.online, projects: { projects: () => new Map([['p1', p]]), projectOf: () => p, projectLead: () => t1 }, conns: { task: (id) => (id === 't1' ? t1 : null) }, busy: () => false, ofPylon: () => false, newAgent: () => said.push('new'), reply: (t, s) => said.push(`${t.name}: ${s}`), open: () => {} });
    const see = async () => { await w.online.look('shop', true); return (await page.view('p1')).list[0]; };
    let x = await see(); assert.deepStrictEqual([x.address, x.state, x.tier, x.changes, x.note, x.parts.map((y) => y.name), x.versions.map((v) => [v.version, v.note, v.now])], ['shop.pylon.test', { look: 'ok', word: 'Running well' }, 'Basic, $10 a month', null, null, ['Website', 'Program', 'Database'], [[2, 'Bigger photos', true], [1, 'The first', false]]]);
    w.edits = [{ id: 'e4', name: 'Prices', by: 't1', at: 4 }, { id: 'e3', name: 'Saved after it', by: 't1', at: 3 }, ...w.edits]; x = await see(); assert(x.changes.names.includes('Prices'));
    assert.deepStrictEqual(await page.act({ id: 'p1', do: 'put', name: 'shop' }), { asked: 'Site' }); assert.deepStrictEqual(said, ['Site: Put this online.']);
    const n = w.news.length; assert(!(await page.act({ id: 'p1', do: 'back', name: 'shop', version: 1 })).fault); await until(() => w.x.version === 3 && w.heard()); await sleep(30); x = await see(); assert.match(x.note.say, /^Version 3, the same as version 1\. Its data stayed\./); assert.strictEqual(w.news.length, n, 'going back on the page woke its agent');
    // One that fails is its agent's to look at.
    w.fails = {}; await page.act({ id: 'p1', do: 'back', name: 'shop', version: 2 }); await until(() => w.news.length > n); assert.match(w.news.at(-1).text, /didn’t go online/); x = await see(); assert.deepStrictEqual(x.note, { bad: 'Version 4 didn’t start.', say: 'Version 3 is still online.' });
    w.x.health = 'down'; w.x.health_part = 'api'; w.x.health_why = 'api doesn’t answer'; w.x.health_since = new Date().toISOString(); x = await see(); assert.deepStrictEqual([x.state.look, x.trouble.agent.name], ['bad', 'Site']); assert.match(x.state.word, /^Down since /); w.x.health = 'ok';
    await page.act({ id: 'p1', do: 'remove', name: 'shop' }); x = await see(); assert.deepStrictEqual([x.state.word, x.can.put, x.can.remove, x.parts.length], ['Removed', true, false, 0]);
    assert.strictEqual((await page.act({ id: 'p1', do: 'pause', name: 'other' })).fault.word, 'not_found'); assert.strictEqual(await page.view('p2'), null); w.close();
  },
  async 'going back on its page, refused: its agent still hears of what it has on the way'() {
    const w = world(), d = shop(), p = { id: 'p1' }, page = makePage({ cloud: w.cloud, asks: w.asks, online: w.online, projects: { projects: () => new Map([['p1', p]]) }, conns: { task: () => null }, busy: () => false, ofPylon: () => false }); good(await w.pyl(['online', d])); await until(w.heard);
    w.online.keep('shop', { sent: { print: 'x', before: 1, at: '', by: 'Ann' } }); w.refuse = ['busy', 'It’s on its way.']; assert.strictEqual((await page.act({ id: 'p1', do: 'back', name: 'shop', version: 1 })).fault.word, 'busy'); assert.strictEqual(w.online.of('shop').sent.print, 'x'); w.close();
  },
  async 'its own domain: the lines, no waiting; its agent hears the rest'() {
    const w = world(); good(await w.pyl(['online', shop()])); assert.match(good(await w.pyl('domain shop moss.test')), /CNAME {2}moss\.test {2}→ {2}shop\.pylon\.test\n.*TXT/); assert.match(good(await w.pyl('show shop')), /moss\.test waits/);
    for (const state of ['online', 'leads_elsewhere', 'lost', 'given_up', 'waiting']) w.events.push({ n: ++w.n, what: 'domain', id: w.x.id, name: 'shop', domain: 'moss.test', state });
    await until(() => w.news.length > 3); await sleep(20); assert.deepStrictEqual(w.news.map((m) => m.text), ['moss.test leads to shop', 'moss.test no longer leads to shop', 'moss.test went to another account', 'moss.test was given up']); assert(w.news.every((m) => m.full.startsWith('[From Pylon, not the user]'))); good(await w.pyl('domain shop moss.test --remove')); w.close();
  },
  async 'down, and well again: said once; a removed one leaves the panel'() {
    const w = world(); good(await w.pyl(['online', shop()])); const ev = (what, more) => w.events.push({ n: ++w.n, what, id: w.x.id, name: 'shop', ...more });
    w.x.health = 'down'; ev('health', { health: 'down', why: 'api doesn’t answer' }); await until(() => w.news.length); assert.deepStrictEqual([w.news.map((m) => m.text), w.online.mark('p1')], [['shop is down'], 'bad']);
    w.x.health = 'well'; ev('health', { health: 'well' }); await until(() => w.online.mark('p1') === 'ok'); assert.deepStrictEqual([w.news.length, w.online.mark('p1')], [1, 'ok']);
    ev('state', { state: 'gone' }); w.x = null; await until(() => !w.online.names('p1').length); assert.deepStrictEqual([w.online.names('p1'), w.online.mark('p1')], [[], '']); w.close();
  },
};

(async () => {
  let bad = 0;
  await Promise.all(Object.entries(TESTS).map(async ([name, f]) => { let t; try { await Promise.race([f(), new Promise((_, no) => { t = setTimeout(() => no(new Error('hangs')), 20000); })]); } catch (e) { bad++; console.error(`${name}: ${e.stack.slice(0, 1800)}`); } clearTimeout(t); }));
  fs.rmSync(dir, { recursive: true, force: true });
  if (!bad) console.log(`A project online: ${Object.keys(TESTS).length} ways, all right.`);
  process.exit(bad ? 1 : 0);
})();
