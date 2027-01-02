'use strict';
// Signing in to the Pylon account with an address (src/account.js, docs/ACCOUNT.md), with an Identity played here: the right code or
// link always signs them in, an address without an account gets one in the same go, and after a moment offline it goes on with no new mail.
// And what the page in the browser says after Google's sign-in, and signing out.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Account } = require('../src/account');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-')), AT = 'https://id.example', RIGHT = '246810', WORD = 'right-word';
let n = 0;
// has: the address has an account; known: what else it's known by; w.off: the next calls that don't get there, w.lost: whose answer doesn't come back (by what they ask).
function world({ has = false, known = [] } = {}) {
  const w = { has, known, mails: 0, made: 0, off: [], lost: [], asked: [], steps: [], more: {}, hang: false, opened: [], proven: false, code: '' };
  const kind = (f) => (f.grant_type ? 'pass' : f.new_account ? 'new' : f.otp ? 'code' : f.link_word ? 'link' : f.resend ? 'again' : 'ask');
  const took = (l, k) => { const i = l.indexOf(k); if (i >= 0) l.splice(i, 1); return i >= 0; };
  const say = (status, data) => ({ status, ok: status < 300, headers: new Headers(), text: async () => JSON.stringify(data) });
  const answer = (k, f) => {
    if (k === 'pass') {
      if (!w.code || f.code !== w.code) return say(400, { error: 'invalid_grant' });
      w.code = '';
      return say(200, { access_token: 'a', refresh_token: 'r', id_token: `h.${Buffer.from(JSON.stringify({ iss: AT, aud: 'pylon', nonce: w.nonce, sub: 'u1', email: w.to || 'a<b>@example.com' })).toString('base64url')}.s`, ...w.more });
    }
    if (k === 'ask') { w.nonce = f.nonce; w.to = f.login_hint; }
    if (k === 'ask' || k === 'again') { w.mails++; return say(400, { error: 'code_required', auth_session: 's1', expires_in: 600 }); }
    if (!w.proven && !(f.otp === RIGHT || f.link_word === WORD)) return say(400, { error: k === 'link' ? 'wrong_link' : 'wrong_code', say: 'Wrong.', auth_session: 's1', tries_left: 4 });
    w.proven = true;
    if (!w.has && k === 'new') { w.has = true; w.made++; }
    if (!w.has) return say(400, { error: 'account_unknown', say: 'No account.', auth_session: 's1', known_by: w.known });
    w.code = `c${++n}`;
    return say(200, { authorization_code: w.code });
  };
  w.a = new Account({ file: path.join(dir, `${++n}.sealed`), safe: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() }, name: () => 'Mac', log: () => {}, open: async (u) => { w.opened.push(u); },
    where: () => ({ identity: AT }), patience: 50, icon: () => '<svg></svg>', tell: () => { w.steps.push(w.a.state().step); },
    fetch: async (url, o) => {
      if (w.hang) { w.held = o.signal; return new Promise(() => {}); }
      if (!o.body || url.endsWith('/remove')) return say(200, { ways: [], pylons: [] });
      const f = Object.fromEntries(new URLSearchParams(o.body)), k = kind(f);
      w.asked.push(k); assert.ok(!('add' in f), 'an address is added by another one typed');
      if (took(w.off, k)) throw new Error('offline');
      const r = answer(k, f);
      if (took(w.lost, k)) throw new Error('offline');
      return r;
    } });
  return w;
}
const at = (w) => { const s = w.a.state(); return [s.step, s.word, s.signedIn]; }, IN = ['', '', true];
const began = async (o) => { const w = world(o); await w.a.ask('mira@example.com'); assert.deepStrictEqual(at(w), ['code', '', false]); w.asked = []; w.steps = []; return w; };
const until = async (w, f) => { for (let i = 0; i < 200 && !f(w.a.state()); i++) await new Promise((r) => setTimeout(r, 5)); };
const link = async (w, word = WORD) => { assert.strictEqual(w.a.took(`pylon://signed-in?word=${word}`), 'took'); await until(w, (s) => s.step !== 'checking'); };

(async () => {
  // No account yet: made in the same go, and the page is at 'checking' all the while. By the link too. One that's there: signed in.
  for (const by of [(w) => w.a.code(RIGHT), (w) => link(w)]) {
    const w = await began(); await by(w);
    assert.deepStrictEqual([at(w), w.made, w.mails, w.asked.slice(1), w.a.state().just], [IN, 1, 1, ['new', 'pass'], 'new']);
    assert.ok(w.steps.slice(0, -1).every((s) => s === 'checking'), `it showed ${w.steps}`);
  }
  let w = await began({ has: true }); await w.a.code(RIGHT); assert.deepStrictEqual([at(w), w.made, w.asked, w.a.state().just], [IN, 0, ['code', 'pass'], 'again']);
  w = await began(); await w.a.code('111111'); assert.deepStrictEqual([at(w), w.made], [['code', 'wrong_code', false], 0]); await w.a.code(RIGHT); assert.deepStrictEqual(at(w), IN);

  // An account has the address from Google: nothing is made until they say so. Google's: the address goes with it, and is added there.
  w = await began({ known: ['google'] }); await w.a.code(RIGHT);
  assert.deepStrictEqual([at(w), w.made, w.a.state().knownBy], [['new', '', false], 0, ['google']]);
  assert.strictEqual(w.a.took(`pylon://signed-in?word=${WORD}`), 'other'); assert.strictEqual(w.made, 0); // (the link makes none either)
  await w.a.makeNew(); assert.deepStrictEqual([at(w), w.made], [IN, 1]);
  w = await began({ known: ['google'] }); await w.a.code(RIGHT); await w.a.begin({ way: 'google' });
  let back = new URL(w.opened[0]).searchParams; assert.deepStrictEqual([back.get('way'), back.get('add')], ['google', 's1']);
  // Back from the browser: the page there says they're signed in only once they are, with the address as plain text; else why not.
  const come = async (x, more) => { const q = new URL(x.opened.at(-1)).searchParams; x.nonce = q.get('nonce'); return (await fetch(`${q.get('redirect_uri')}?${new URLSearchParams({ state: q.get('state'), ...more })}`)).text(); };
  w.to = ''; w.code = 'g1'; let html = await come(w, { code: 'g1' });
  assert.ok(html.includes('You’re signed in') && html.includes('a&lt;b&gt;@example.com') && !html.includes('a<b>')); assert.deepStrictEqual([at(w), w.a.state().just], [IN, 'added']);
  for (const [more, just] of [[{ account_made: true }, 'new'], [{}, 'again']]) {
    w = world(); w.more = more; await w.a.begin({ way: 'google' }); assert.ok(!w.opened[0].includes('add=')); w.code = 'g2'; await come(w, { code: 'g2' }); assert.strictEqual(w.a.state().just, just);
  }
  for (const [f, q, why] of [[(x) => x.off.push('pass'), { code: 'g' }, 'couldn’t reach'], [() => {}, { code: 'g' }, 'too long'], [(x) => { x.code = 'g'; x.more = { id_token: 'no' }; }, { code: 'g' }, 'wasn’t right'], [() => {}, { error: 'access_denied' }, 'Cancelled'], [() => {}, { error: 'not_open' }, 'aren’t open']]) {
    w = world(); f(w); await w.a.begin({ way: 'google' }); html = await come(w, q); assert.ok(html.includes('Not signed in') && html.includes(why) && !html.includes('You’re'), why); assert.ok(!w.a.state().signedIn);
  }
  // Signing out: at once; with no answer from Identity too, and it's said that the account still lists this Mac.
  w = await began(); await w.a.code(RIGHT); let gone = await w.a.out(); assert.deepStrictEqual([gone.signedIn, gone.listed, gone.just], [false, false, '']);
  // The pass was given, but its answer got lost: that code is used up, so it says to start again.
  w = await began(); w.lost = ['pass']; await w.a.code(RIGHT); assert.deepStrictEqual(at(w), ['new', 'offline', false]); await w.a.makeNew(); assert.deepStrictEqual([w.a.state().signedIn, w.a.state().word], [false, 'over']);
  w = await began(); await w.a.code(RIGHT); w.hang = true; gone = await w.a.out(); assert.deepStrictEqual([gone.signedIn, gone.listed, w.held.aborted], [false, true, true]); // (a late removal would take off the next sign-in)

  // Offline for a moment, at each step from the code on: the same again goes on, and no second mail is sent.
  for (const [how, k] of [['off', 'code'], ['lost', 'code'], ['off', 'new'], ['off', 'pass']]) {
    w = await began(); w[how].push(k); await w.a.code(RIGHT);
    const s = w.a.state(); assert.deepStrictEqual([s.step, s.word, s.knownBy], [k === 'code' ? 'code' : 'new', 'offline', []], `${how} ${k}`);
    await (s.step === 'code' ? w.a.code(RIGHT) : w.a.makeNew());
    assert.deepStrictEqual([at(w), w.made, w.mails], [IN, 1, 1], `${how} ${k}`);
  }
  // By the link, where no code was typed; and the link opened a second time.
  w = await began(); w.off.push('link'); await link(w); assert.ok(w.a.state().link); await w.a.code(''); assert.deepStrictEqual([at(w), w.mails, w.a.state().link], [IN, 1, false]);
  w = await began(); w.off.push('new'); await link(w); assert.strictEqual(w.a.state().step, 'new'); await link(w); assert.deepStrictEqual([at(w), w.made, w.mails], [IN, 1, 1]);
  // Offline twice; and cancelled meanwhile: it's over.
  w = await began(); w.off.push('new', 'new'); await w.a.code(RIGHT); await w.a.makeNew(); assert.deepStrictEqual(at(w), ['new', 'offline', false]); await w.a.makeNew(); assert.deepStrictEqual(at(w), IN);
  w = await began(); w.off.push('new'); await w.a.code(RIGHT); w.a.cancel(); await w.a.makeNew(); assert.deepStrictEqual([at(w), w.made], [['', '', false], 0]);
  fs.rmSync(dir, { recursive: true });
  console.log('The account: the right code or link always signs them in.');
})().catch((e) => { console.error(e); process.exit(1); });
