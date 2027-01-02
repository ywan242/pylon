'use strict';
// A project online, against the three services as they are, with pretend money (docs/CLOUD-PROJECT.md): what scripts/check-cloud-project.js
// does with a Cloud played there. By hand, not in npm run check: node scripts/trial-cloud-project.js <the folder of Cloud's code>
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { Account } = require('../src/account');
const { Cloud } = require('../src/cloud');
const { Opener } = require('../src/cloud-open');
const { commands } = require('../src/cloud-cmd');
const { Events } = require('../src/cloud-events');
const { makeAsks } = require('../src/cloud-asks');
const { Online, vaultFor } = require('../src/cloud-project');
const MK = require('../src/made-keys');

const code = process.argv[2], FIRST = Number(process.env.TRIAL_PORT) || 4781, PORTS = { identity: FIRST, payment: FIRST + 1, cloud: FIRST + 2 }, at = (k) => `http://127.0.0.1:${PORTS[k]}`;
if (!code || !fs.existsSync(path.join(code, 'trial/start.js'))) { console.error('node scripts/trial-cloud-project.js <the folder of Cloud’s code>'); process.exit(64); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trial-project-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), file = (n) => path.join(dir, n);
const until = async (f, what, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const r = await f(); if (r) return r; } throw new Error(`waited for ${what}`); };
const write = (d, files) => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), typeof t === 'string' ? t : JSON.stringify(t)); } };

// As a made-up person in a browser: it follows the sign-in's page back to Pylon.
async function browser(url) {
  const jar = new Map(); url = `${url}${url.includes('login_hint') ? '' : '&login_hint=ada'}`;
  for (let i = 0; i < 12; i++) {
    const r = await fetch(url, { redirect: 'manual', headers: jar.size ? { cookie: [...jar].map((c) => c.join('=')).join('; ') } : {} });
    for (const c of r.headers.getSetCookie()) { const [k, ...v] = c.split(';')[0].split('='); jar.set(k, v.join('=')); }
    if (!r.headers.get('location')) return;
    url = new URL(r.headers.get('location'), url).href;
  }
}

(async () => {
  const trial = spawn(process.execPath, ['trial/start.js'], { cwd: code, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, IDENTITY_PORT: PORTS.identity, PAYMENT_PORT: PORTS.payment, CLOUD_PORT: PORTS.cloud } });
  let said = '', ev = null, bad = 0; for (const s of [trial.stdout, trial.stderr]) s.on('data', (d) => { said += d; });
  const ended = new Promise((r) => trial.once('exit', r));
  try {
    await until(() => { if (trial.exitCode !== null) throw new Error(`The trial ended:\n${said.slice(-1500)}`); return /All three run/.test(said); }, `the trial:\n${said.slice(-800)}`, 40000);
    const where = { identity: at('identity'), payment: at('payment'), cloud: at('cloud') }, cards = [], news = []; let answer = 'done', proj = { id: 'p1', name: 'Shop' };
    const account = new Account({ file: file('account'), safe: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() }, fetch, open: browser, name: () => 'Trial Mac', where: () => where, tell() {}, log() {} });
    const cloud = new Cloud({ account, file: file('orders'), fetch });
    await account.begin({ way: 'google' }); await until(() => account.in(), 'signing in');
    await cloud.change('payment', 'test/play', { play: 'card' });
    // (The user at a card: what this trial says, at once.)
    const asks = makeAsks({ account, cloud, open: browser, polls: 100, cards: { where: () => '', wait: async (x) => { cards.push(x.view()); if (answer !== 'done') return answer; await x.open(); return until(async () => await x.ready() && 'done', `the card ${x.what}`); } } });
    const items = [{ id: 'v1', kind: 'token', title: 'Stripe key', fields: { value: 'made-up-stripe-value' } }], vault = vaultFor({ load: () => items, get: (id) => items.find((i) => i.id === id), touch() {}, save() {} }, MK, () => 'one');
    const servers = { file: file('servers'), alarm: (n) => { throw new Error(`alarm ${n}`); } }, work = () => proj, edits = async () => [];
    const online = new Online({ account, cloud, asks, file: file('projects'), servers, vault, work, edits, tell() {} });
    ev = new Events({ account, cloud, asks, file: file('events'), tell: (t, m) => news.push(m.text), look() {}, rest: 300, also: () => online.also(), heard: (e) => online.heard(e) });
    const run = commands({ account, cloud, asks, online, vault, work, edits, pylons: { is: () => false }, opener: new Opener({ account, cloud, fetch, reach: (p) => p, ...servers }), open: browser, reach: (p) => p, polls: 200, ordered: (id, t) => ev.ordered(id, t) });
    const d = path.join(dir, 'shop'), pyl = async (...argv) => { const r = await run(argv, 'Ann', { task: 't1' }); console.log(`\n$ pyl cloud ${argv.join(' ').replace(d, 'shop')}\n${r.out}\n(${r.code})`); return r; }, get = async (u) => (await fetch(u)).text();
    const ok = (r, say, c = 0) => { assert.strictEqual(r.code, c, r.out); if (say) assert.match(r.out, say); return r.out; }, show = () => cloud.get('cloud', 'show', { name: 'shop' });
    const RECIPE = { name: 'shop', parts: { site: { kind: 'website', folder: 'dist' }, api: { kind: 'program', folder: 'server', start: 'node main.js', answers: '/api', uses: ['data'] }, data: { kind: 'database', steps: 'db' } }, secrets: ['STRIPE_KEY'] }, main = '// pretend: query select what from orders order by id\n';
    write(d, { 'cloud.json': RECIPE, 'dist/index.html': 'the shop', 'server/main.js': main, 'db/001-first.sql': "create table orders (id integer primary key, what text); insert into orders values (1, 'tea');" });

    ok(await pyl('guide', 'project'), /With pyl[^]*Database steps/);
    ok(await pyl('online', d, '--check'), /STRIPE_KEY/); assert.strictEqual(cards.length, 0);
    ok(await pyl('online', d), /--vault/, 1);
    ok(await pyl('secret', 'shop', 'STRIPE_KEY', '--vault', 'Stripe key'));
    answer = 'no'; ok(await pyl('online', d), /doesn’t want/, 2); answer = 'done';
    ok(await pyl('online', d, '--note', 'The first'), /Version 1 of shop is online/);
    console.log('card:', JSON.stringify(cards.at(-1))); assert.match(cards.at(-1).detail, /\$[\d.]+ with tax now|\$[\d.]+ now/);
    let x = await show(); assert.strictEqual(await get(x.address), 'the shop'); assert.match(await get(`${x.address}api`), /tea/);
    ok(await pyl('online', d), /nothing has changed/);
    write(d, { 'dist/index.html': 'the shop, two', 'db/002-more.sql': "insert into orders values (2, 'cake');" }); ok(await pyl('online', d, '--note', 'Cake'), /Version 2/); assert.match(await get(`${x.address}api`), /cake/); assert.strictEqual(await get(x.address), 'the shop, two');
    write(d, { 'server/main.js': '// pretend: crash' }); ok(await pyl('online', d), /Version 3 of shop didn’t go online[^]*Version 2 is still online[^]*made to crash/, 1);
    write(d, { 'server/main.js': main, 'db/001-first.sql': 'select 1;' }); ok(await pyl('online', d), /was changed/, 1);
    ok(await pyl('versions', 'shop'), /^2 .*online.*Cake/); ok(await pyl('back', 'shop'), /that’s version 3 now/); assert.strictEqual(await get(x.address), 'the shop'); assert.match(await get(`${x.address}api`), /cake/, 'going back took data away');
    ok(await pyl('back', 'shop', '1', '--with-data')); assert(!/cake/.test(await get(`${x.address}api`)));
    ok(await pyl('open', 'shop/data', '--', 'select what from orders'), /tea/); ok(await pyl('logs', 'shop/api')); ok(await pyl('open', 'shop', '--', 'select 1'), null, 1);
    ok(await pyl('domain', 'shop', 'moss.example.com'), /CNAME/); ok(await pyl('show', 'shop'), /moss\.example\.com waits/); ok(await pyl('domain', 'shop', 'moss.example.com', '--remove'));
    ok(await pyl('secret', 'shop', 'STRIPE_KEY', '--vault', 'Stripe key')); await until(async () => (await show()).state === 'running', 'it runs again');
    // By its name from another project, and from a Pylon that doesn't know it.
    proj = { id: 'p2', name: 'Another' }; ok(await pyl('online', d), /another project’s: “Shop”/, 1); proj = { id: 'p1', name: 'Shop' };
    { const was = { ...online.of('shop') }; online.forget('shop'); ok(await pyl('online', d), /online already, at http[^]*--update/, 1); online.keep('shop', was); }
    ok(await pyl('pause', 'shop')); ok(await pyl('go-on', 'shop'));
    ok(await pyl('remove', 'shop')); await until(() => !online.names('p1').length || online.mark('p1') === '', 'it left the panel');
    write(d, { 'db/001-first.sql': "create table orders (id integer primary key, what text); insert into orders values (1, 'tea');" });
    const n = cards.length; ok(await pyl('online', d, '--check'), /was removed/); ok(await pyl('online', d, '--note', 'Back'), /shop is online again, with its data|Version 2 of shop is online/); assert.strictEqual(cards.length, n + 1);
    x = await show(); assert.match(await get(`${x.address}api`), /tea/, 'its data didn’t come back'); ok(await pyl('remove', 'shop')); await until(async () => (await show()).state === 'copy', 'it’s a copy'); ok(await pyl('order', 'project', '--name', 'shop', '--from', 'shop'), /is online, as shop was/);
    assert(!fs.readdirSync(dir).some((f) => fs.statSync(file(f)).isFile() && fs.readFileSync(file(f), 'utf8').includes('made-up-stripe')), 'the secret is in a file'); assert(!said.includes('made-up-stripe'), 'the secret is in Cloud’s log');
    console.log('\ncards:', cards.map((c) => c.title).join(' | '), '\nnews:', news.join(' | ') || 'none', '\n\nAgainst the trial: all right.');
  } catch (e) { bad = 1; console.error(`\n${e.stack}\n\nThe services said last:\n${said.slice(-1500)}`); }
  if (ev && ev.stop) ev.stop.abort();
  trial.kill('SIGTERM'); await Promise.race([ended, sleep(12000)]); fs.rmSync(dir, { recursive: true, force: true }); process.exit(bad);
})();
