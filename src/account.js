'use strict';
// The user's Pylon account: signing in to it, and the passes its services take (docs/ACCOUNT.md). Three services: Identity
// (who it is), Payment and Cloud. Their addresses are a setting; without Identity's nothing of this exists in Pylon, and without all three no cloud does (account-main.js).
// This Pylon has a key of its own, and each request is signed with it (DPoP, RFC 9449), so a pass or a renewal token that
// was copied opens nothing elsewhere. Key and renewal token are in one file, sealed as the vault is; passes are only in memory.
// No agent, page, log or report gets any of them, nor a code: what goes out is in state() and who().
// Signing in: on Identity's page in the user's own browser (begin), or an address and the code mailed to it (ask, code). That
// mail has a link too: its page brings a one-time word to Pylon (took), which stands in for the code.
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const KEEP = require('./keep');
const { HERE } = require('./where');

const CLIENT = 'pylon', SCOPE = 'openid email profile', BACK = '/signed-in', LINK = /^pylon:\/\/signed-in\/?(?:[?#]|$)/i;
const SELLS = { identity: 'Identity', payment: 'Payment', cloud: 'Cloud' }, SELLER = /^\/seller(?:\/[\w-]+)*(?:\?[\x21\x22\x24-\x5b\x5d-\x7e]*)?$/; // (no “..”, no “%2f”, no “#”)
const WAIT = 10 * 60000; // A browser page that's closed tells nobody: after this it's over by itself.
const FAULTS = {
  refused: 'Cancelled in the browser.',
  late: 'Nothing came back from the sign-in page. Try again.',
  browser: 'Your browser didn’t open. Try again.',
  offline: 'Pylon couldn’t reach its sign-in service. Check your internet connection and try again.',
  unsaved: `Pylon couldn’t save the sign-in on ${HERE}. Is its disk full?`,
  wrong: 'The sign-in service’s answer wasn’t right, so Pylon didn’t use it. Try again.',
  over: 'That took too long. Start again.',
  not_open: 'Pylon accounts aren’t open to everyone yet.',
  removed: 'This Pylon was removed from the account. Sign in to add it again.',
};
const b64 = (x) => Buffer.from(x).toString('base64url');
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sha = (x) => crypto.createHash('sha256').update(x).digest('base64url');
const rand = (n = 32) => crypto.randomBytes(n).toString('base64url');
const flat = (s, n) => (typeof s === 'string' ? s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, n) : '');

// An address of a service, as it's compared and signed: https, or this Mac itself. '' when it's neither.
function place(x) {
  try {
    const u = new URL(String(x || ''));
    if (u.username || u.password || u.search || u.hash || (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)))) return '';
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch (e) { return ''; }
}

// A service said no. word: its fixed word; say: its sentence, for the user; down: no answer, or later.
class Refused extends Error {
  constructor(word, say, more) { super(say || word); this.word = word; Object.assign(this, more); }
}

class Account {
  // o: { file, safe (seals: key-place.js), fetch, open(url): in the user's browser, name(): this Pylon's, where(): the setting
  //   { identity, payment, cloud }, tell(): it changed, log(how), icon(): Pylon's, as SVG, for the page they come back to }
  constructor(o) {
    this.o = o;
    this.now = null;          // the sign-in under way (view)
    this.fault = '';          // how the last one ended, if not well
    this.left = {};           // { word, address }: why it ended, and the address typed for it, for another try
    this.passes = new Map();  // service → { pass, until } or the promise of one
    this.nonces = new Map();  // service → the nonce it wants signed
    this.waiting = new Set(); // who waits for the sign-in's end
    this.just = {};           // { how, day }: the day they signed in here
    this.read();
  }

  /* ---------- What's kept ---------- */
  read() {
    this.kept = {}; this.shut = false;
    let text;
    try { text = fs.readFileSync(this.o.file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') this.shut = true; return; }
    try { this.kept = JSON.parse(this.o.safe.decryptString(Buffer.from(text, 'base64'))); } catch (e) { this.shut = true; } // (never written over: it may open again with the Keychain)
  }
  // Before a sign-in: a file that can't be opened would keep them out for good. Tried once more, then put aside (never deleted), and a new one begins.
  reopen() {
    if (this.shut) this.read();
    if (!this.shut || !this.o.safe.isEncryptionAvailable()) return;
    try { fs.renameSync(this.o.file, `${this.o.file}.shut-${Date.now()}`); this.read(); this.o.log('a file that couldn’t be opened was put aside'); } catch (e) { /* begin and ask say it */ }
  }
  save(kept) {
    if (this.shut || !this.o.safe.isEncryptionAvailable()) throw new Error('Pylon can’t open its Keychain, where its account’s key is kept.');
    KEEP.write(this.o.file, this.o.safe.encryptString(JSON.stringify(kept)).toString('base64'), { mode: 0o600 });
    this.kept = kept;
  }
  // This Pylon's own key: made when it's first needed, and kept over signing out, so signing in again adds no second Pylon.
  key() {
    if (!this.kept.key) this.save(Object.assign({}, this.kept, { key: crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }) }));
    const { kty, crv, x, y } = this.kept.key;
    return { secret: crypto.createPrivateKey({ key: this.kept.key, format: 'jwk' }), open: { kty, crv, x, y }, jkt: sha(JSON.stringify({ crv, kty, x, y })) }; // (RFC 7638: in this order)
  }

  /* ---------- What others may know ---------- */
  // Its services by address, or null. One that isn't set is '': nothing is asked of it, no pass either.
  where() {
    const w = this.o.where() || {}, r = { identity: place(w.identity), payment: place(w.payment), cloud: place(w.cloud) };
    return r.identity ? r : null;
  }
  // (Its renewal token goes only to the service that gave it: with another address in the setting, they're signed out there.)
  in() { const w = this.where(), i = this.kept.in; return w && i && i.iss === w.identity ? i : null; }
  // way: how they signed in, 'google' or 'email'; '' until known (more() learns it after a sign-in on Identity's own page).
  who() { const i = this.in(); return i ? { name: i.name, address: i.address, way: i.way || '' } : null; }
  // word: the fixed word of the last refusal (Identity's, or of FAULTS), for a page with words of its own; say and fault are sentences.
  // step: '', 'browser' (waiting for them there), 'code' (to type), 'new' (the address is theirs, and makeNew goes on: knownBy says why it asks first, else no answer came), 'checking'.
  state() {
    const x = this.now;
    return { on: !!this.where(), signedIn: !!this.in(), who: this.who(), step: x ? x.step : '', google: !!x && x.way === 'google', fault: this.fault && (FAULTS[this.fault] || this.fault),
      address: (x ? x.address : this.left.address) || '', word: (x ? x.word : this.left.word) || '', say: (x && x.say) || '', triesLeft: x ? x.tries : undefined, resendAt: x ? x.resendAt : undefined, knownBy: (x && x.knownBy) || [], link: !!(x && x.link),
      just: this.just.day === new Date().toDateString() ? this.just.how : '' };
  }

  /* ---------- Asking a service ---------- */
  // more: what else is signed (a server wants the content's hash, src/cloud-open.js).
  proof(method, url, pass, nonce, more) {
    const k = this.key(), body = { htm: method, htu: url.split(/[?#]/)[0], iat: Math.floor(Date.now() / 1000), jti: rand(16), ...more };
    if (pass) body.ath = sha(pass);
    if (nonce) body.nonce = nonce;
    const t = `${b64(JSON.stringify({ typ: 'dpop+jwt', alg: 'ES256', jwk: k.open }))}.${b64(JSON.stringify(body))}`;
    return `${t}.${crypto.sign('sha256', Buffer.from(t), { key: k.secret, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  }
  // → { status, data }. Throws Refused 'down' when there's no answer. base: which service's. open: a call that needs no account.
  async send(base, method, path, { form, json, pass, signal, open, headers: more } = {}) {
    for (let again = false; ; again = true) {
      const nonce = this.nonces.get(base), url = base + path, headers = { accept: 'application/json', ...more, ...(!open && { DPoP: this.proof(method, url, pass, nonce) }) };
      if (pass) headers.Authorization = `DPoP ${pass}`;
      if (form) headers['content-type'] = 'application/x-www-form-urlencoded'; else if (json) headers['content-type'] = 'application/json';
      let r, text;
      try {
        const t = AbortSignal.timeout(30000);
        r = await this.o.fetch(url, { method, headers, body: form ? new URLSearchParams(form).toString() : json ? JSON.stringify(json) : undefined, credentials: 'omit', cache: 'no-store', redirect: 'error', signal: signal ? AbortSignal.any([signal, t]) : t });
        text = await r.text();
      } catch (e) {
        if (signal && signal.aborted) throw new Refused('stopped', 'Stopped.');
        throw new Refused('down', 'It doesn’t answer now.', { down: true }); // (not the error's own words: they can hold what was sent)
      }
      let data = null;
      try { data = JSON.parse(text); } catch (e) { /* said below */ }
      if (!data || typeof data !== 'object') { if (r.status < 500 && !r.ok) data = { error: 'wrong_answer' }; else if (r.ok) throw new Refused('wrong_answer', 'Its answer couldn’t be read.', { down: true }); else data = {}; }
      const want = r.headers.get('dpop-nonce');
      if (want) this.nonces.set(base, want); // (this Mac's clock is off)
      if (want && data.error === 'use_dpop_nonce' && !again) continue;
      if (r.status >= 500) throw new Refused('down', data.say || 'It doesn’t answer now.', { down: true });
      return { status: r.status, data };
    }
  }

  /* ---------- Passes ---------- */
  // One for that service, got anew a little before it ends. fresh: the one before was refused. scope: 'seller', a pass of its own kind, kept apart.
  async pass(service, fresh, scope) {
    if (!service) throw new Refused('off', 'That service isn’t set up here.');
    const kept = scope ? `${service} ${scope}` : service, had = this.passes.get(kept);
    if (had && had.then) return had;
    if (had && !fresh && had.until > Date.now()) return had.pass;
    const i = this.in(), w = this.where();
    if (!i) throw new Refused('signed_out', 'Not signed in to a Pylon account.');
    const p = this.send(w.identity, 'POST', '/token', { form: { grant_type: 'refresh_token', refresh_token: i.renew, client_id: CLIENT, resource: service, ...(scope && { scope }) } }).then(({ status, data }) => {
      if ((this.in() || {}).renew !== i.renew) throw new Refused('signed_out', 'Signed out.'); // (the same sign-in: more() may have noted its way meanwhile)
      if (data.error === 'invalid_grant') { this.forget('removed'); throw new Refused('signed_out', FAULTS.removed); }
      if (status !== 200 || typeof data.access_token !== 'string') throw new Refused(data.error || 'wrong_answer', data.say || `Identity gave no pass for ${service}.`);
      this.keepPass(kept, data);
      return data.access_token;
    });
    this.passes.set(kept, p);
    p.catch(() => { if (this.passes.get(kept) === p) this.passes.delete(kept); });
    return p;
  }
  keepPass(service, data) { this.passes.set(service, { pass: data.access_token, until: Date.now() + Math.max(5, (Number(data.expires_in) || 300) - 30) * 1000 }); }
  // A call to a service as this account; open: without one. → its answer, or throws Refused with its words.
  async call(service, method, path, json, signal, open) {
    for (let again = false; ; again = true) {
      const { status, data } = await this.send(service, method, path, { json, signal, open, pass: open ? '' : await this.pass(service, again) });
      if (status === 401 && !again && !open) continue;
      if (status >= 400) throw new Refused(data.error || 'wrong_answer', data.say || `It refused (${status}).`, { again: !!data.again, needs: data.needs, data });
      return data;
    }
  }
  // What only the seller of the services may look at, for an app of theirs (docs/APPS.md, needs: ["seller"]). service: 'identity', 'payment' or 'cloud';
  // path: /seller…, and nothing else, however it's written; agent: who looks, which the service notes. Only looking: GET. → its answer.
  // (A refusal is told by its word alone: what an app throws is kept in its log, and nothing of an answer may be.)
  async seller(service, path, agent) {
    const base = (Object.hasOwn(SELLS, service) && (this.where() || {})[service]) || '', p = String(path);
    if (!Object.hasOwn(SELLS, service)) throw new Refused('misuse', `Ask one of ${Object.keys(SELLS).join(', ')}.`);
    if (!base) throw new Refused('off', `${SELLS[service]} isn’t set up here.`);
    const u = SELLER.test(p) ? new URL(base + p) : null;
    if (!u || u.href.split('?')[0] !== base + p.split('?')[0]) throw new Refused('misuse', 'The path is /seller, /seller/… or /seller?…, in plain letters; values go after the “?”, through encodeURIComponent.');
    const headers = { 'pylon-agent': flat(agent, 60).replace(/[^\x20-\x7e\xa0-\xff]/g, '?') || 'An app' };
    for (let again = false; ; again = true) {
      let pass; try { pass = await this.pass(base, again, 'seller'); } catch (e) { if (e.word === 'invalid_scope') throw new Refused('invalid_scope', 'This account isn’t a seller.'); throw e; }
      const { status, data } = await this.send(base, 'GET', u.href.slice(base.length), { pass, headers });
      if (status === 401 && !again) continue;
      const word = /^[a-z_]{1,40}$/.test(data.error || '') ? data.error : 'refused';
      if (status !== 200) throw new Refused(word, `${SELLS[service]} refused: ${word} (${status}).`, { status });
      return data;
    }
  }

  /* ---------- Signing in ---------- */
  start(x) {
    const now = this.now = Object.assign({ verifier: rand(), nonce: rand(), state: rand(), at: this.where().identity }, x);
    now.timer = setTimeout(() => { if (this.now === now) this.end('late'); }, WAIT * (x.step === 'browser' ? 1 : 3)); // (Identity keeps one by mail for 30 minutes)
    now.timer.unref();
    this.fault = ''; this.left = {};
    return now;
  }
  drop(x) { if (x) { clearTimeout(x.timer); if (x.server) { x.server.close(); x.server.closeIdleConnections(); } } }
  // how: a key of FAULTS, 'signed in', 'cancelled', or the service's sentence; word: that one's fixed word.
  end(how, word) {
    const x = this.now, well = how === 'signed in' || how === 'cancelled';
    this.drop(x);
    this.now = null;
    this.fault = well ? '' : how;
    this.left = well ? {} : { word: word || (FAULTS[how] ? how : 'wrong'), address: x && x.address };
    this.o.log(FAULTS[how] || well ? how : 'refused by the service');
    this.o.tell();
    for (const f of [...this.waiting]) f();
  }
  // It's over, one way or the other → are they in?
  over(signal) {
    return new Promise((done) => {
      const f = () => { this.waiting.delete(f); if (signal) signal.removeEventListener('abort', f); done(!!this.in()); };
      if (!this.now || (signal && signal.aborted)) { done(!!this.in()); return; }
      this.waiting.add(f);
      if (signal) signal.addEventListener('abort', f);
    });
  }
  // agent: only one that an agent's card began: what the user began themselves goes on.
  cancel({ agent } = {}) { if (agent && !(this.now && this.now.agent)) return this.state(); if (this.now) this.end('cancelled'); this.fault = ''; this.left = {}; return this.state(); }
  // The setting changed: a sign-in begun at another address ends, so nothing of it (a code, its session) goes to the new one.
  moved() { const w = this.where(); if (this.now && this.now.at !== (w && w.identity)) this.end('cancelled'); }
  ask_(x, more) { return { client_id: CLIENT, response_type: 'code', scope: SCOPE, nonce: x.nonce, code_challenge: sha(x.verifier), code_challenge_method: 'S256', ...more }; }

  // On Identity's page. way: 'google' goes straight on there. From step 'new' with an account known from Google: the address proven just before is added to the one they open.
  // Begun while one waits there: the same one, its page opened again. While one is being finished ('checking') it's left to finish.
  // agent: an agent's card asks for it (cancel).
  async begin({ way = '', agent = false } = {}) {
    const w = this.where();
    if (w && !this.now) this.reopen();
    if (!w || this.in()) return this.state();
    let x = this.now;
    if (x && !agent) x.agent = false; // (the user wants it too)
    if (x && x.step === 'checking') return this.state();
    if (!x || x.step !== 'browser') {
      const add = x && x.step === 'new' && x.knownBy.length ? x.session : '';
      this.drop(x);
      x = this.start({ step: 'browser', way, agent, add });
      try {
        const jkt = this.key().jkt;
        x.server = await this.listen(x);
        if (this.now !== x) { x.server.close(); return this.state(); }
        x.back = `http://127.0.0.1:${x.server.address().port}${BACK}`;
        x.url = `${w.identity}/authorize?${new URLSearchParams(this.ask_(x, { redirect_uri: x.back, state: x.state, dpop_jkt: jkt, ...(way && { way }), ...(add && { add }) }))}`;
      } catch (e) { if (this.now === x) this.end(this.shut ? e.message : 'unsaved', 'unsaved'); return this.state(); }
      this.o.tell();
    }
    try { await this.o.open(x.url); } catch (e) { if (this.now === x && x.step === 'browser') this.end('browser'); }
    return this.state();
  }
  // The browser comes back to this Mac itself, at a port that's open only meanwhile (RFC 8252).
  listen(x) {
    const page = (res, code, title, ...lines) => res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", connection: 'close' })
      .end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>body{font:14px/1.5 system-ui;margin:0;padding:0 24px;box-sizing:border-box;display:grid;place-content:center;justify-items:center;min-height:90vh;text-align:center;color-scheme:light dark;background:light-dark(#fff,#0b0b0c);color:light-dark(#141517,#ededef)}svg{width:44px;height:44px;margin-bottom:16px}h1{margin:0;font-size:20px;font-weight:600}p{margin:6px 0 22px;color:light-dark(#62646b,#9c9ea6);overflow-wrap:anywhere}</style>${this.o.icon ? this.o.icon() : ''}<h1>${title}</h1>${lines.filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join('')}`);
    const not = (res, how) => page(res, 200, 'Not signed in', FAULTS[how], 'You can close this page and go back to Pylon.');
    const s = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1'), q = u.searchParams;
      // Any page can open this address. One without this sign-in's state changes nothing: the real answer may still come.
      if (req.method !== 'GET' || u.pathname !== BACK || this.now !== x || x.step !== 'browser' || q.get('state') !== x.state || (q.get('iss') && place(q.get('iss')) !== this.where()?.identity)) { page(res, 404, 'Nothing here', 'Go back to Pylon.'); return; }
      if (q.get('error') || !q.get('code')) { const how = { access_denied: 'refused', not_open: 'not_open' }[q.get('error')] || 'wrong'; this.end(how); not(res, how); return; }
      // (It says so once they really are, or why not.)
      const how = await this.trade(x, q.get('code'));
      if (how === 'signed in') page(res, 200, 'You’re signed in', (this.who() || {}).address, 'Nothing more to do here. You can close this page.'); else not(res, how);
    });
    return new Promise((done, bad) => { s.once('error', bad); s.listen(0, '127.0.0.1', () => done(s)); });
  }

  // With an address typed in Pylon: a code goes there.
  async ask(address) {
    const w = this.where(), a = flat(address, 254);
    if (w && !this.now) this.reopen();
    if (!w || this.in()) return this.state();
    this.drop(this.now);
    const x = this.start({ step: 'checking', address: a, way: 'email' });
    return this.challenge(x, this.ask_(x, { login_hint: a }));
  }
  again() { const x = this.now; return x && x.step === 'code' ? this.challenge(x, { resend: 'true' }) : this.state(); }
  // Without digits: the link's word again, which got no answer (state().link).
  code(digits) { const x = this.now; return !x || x.step !== 'code' ? this.state() : !digits && x.link ? this.challenge(x, { link_word: x.link }) : this.challenge(x, { otp: String(digits).replace(/[\s-]/g, '').slice(0, 20) }); }
  // A link macOS brought to Pylon. → '': not one of these; 'took'; 'in': signed in already; 'other': another Pylon asked for it.
  took(url) {
    if (!LINK.test(String(url)) || !this.where()) return '';
    let word = ''; try { word = new URL(url).searchParams.get('word') || ''; } catch (e) { /* not one */ }
    const x = this.now;
    if (x && x.step === 'new' && !x.knownBy.length) { this.makeNew(); return 'took'; } // (opened again after no answer came: the address is theirs already)
    if (!x || x.step !== 'code' || !/^[\w-]{1,200}$/.test(word)) return this.in() && !x ? 'in' : 'other';
    this.challenge(x, { link_word: word }); // (one of another sign-in: Identity refuses it, and the code can still be typed)
    return 'took';
  }
  // From step 'new' on, with no new code: the account is made, or, when only the last answer didn't come (got), they're signed in to it.
  async makeNew() {
    const x = this.now;
    if (!x || x.step !== 'new') return this.state();
    if (!x.got) return this.challenge(x, { new_account: 'true' });
    await this.trade(x, x.got);
    return this.state();
  }
  async challenge(x, form) {
    const w = this.where(), from = x.step;
    x.step = 'checking'; x.say = x.word = x.link = ''; this.o.tell();
    let data;
    try {
      ({ data } = await this.send(w.identity, 'POST', '/authorize-challenge', { form: { client_id: CLIENT, response_type: 'code', ...(x.session && { auth_session: x.session }), ...form } }));
    } catch (e) {
      if (this.now !== x) return this.state();
      if (!x.session || !e.down) { this.end(this.shut ? e.message : 'offline', this.shut ? 'unsaved' : ''); return this.state(); }
      x.step = from; x.say = FAULTS.offline; x.word = 'offline'; x.link = form.link_word || ''; this.o.tell(); // (the same step again)
      return this.state();
    }
    if (this.now !== x) return this.state();
    if (typeof data.auth_session === 'string') x.session = data.auth_session;
    if (Number(data.resend_in)) x.resendAt = Date.now() + data.resend_in * 1000;
    x.say = flat(data.say, 300);
    if (form.new_account) x.made = true;
    if (typeof data.authorization_code === 'string') await this.trade(x, data.authorization_code);
    else if (data.error === 'code_required' && x.session) { x.step = 'code'; x.tries = undefined; x.good = Date.now() + (Number(data.expires_in) || 600) * 1000; this.o.tell(); }
    // An address without an account gets one at once. Only when an account has it from Google they're asked, so nobody gets a second by mistake.
    else if (data.error === 'account_unknown' && x.session && !form.new_account) {
      x.step = 'new'; x.say = ''; x.knownBy = (Array.isArray(data.known_by) ? data.known_by : []).filter((k) => typeof k === 'string');
      if (!x.knownBy.length) return this.makeNew();
      this.o.tell();
    }
    // Too old, or wrong too often: another one is sent by itself. Over with tries left and time to go means something else: after ten
    // wrong codes in a day only the email's link works, which a new code doesn't change, and `say` tells them.
    else if (data.error === 'code_over' && x.session && !form.resend && (x.tries === 1 || Date.now() > x.good - 5000)) {
      x.step = 'code';
      await this.challenge(x, { resend: 'true' });
      if (this.now === x && x.step === 'code' && !x.word) { x.word = 'code_over'; x.say = 'That code no longer worked. We sent a new one.'; this.o.tell(); }
    } else if (['wrong_code', 'wrong_link', 'code_over', 'too_soon', 'too_many'].includes(data.error) && x.session) { x.step = from; x.word = data.error === 'code_over' ? 'link_only' : data.error; if (data.error === 'wrong_code') x.tries = data.tries_left; this.o.tell(); }
    else if (data.error === 'redirect_to_web') { this.end('cancelled'); return this.begin(); }
    else this.end({ invalid_session: 'over', not_open: 'not_open' }[data.error] || x.say || 'wrong', data.error === 'invalid_session' ? '' : data.error);
    return this.state();
  }
  // → how it ended. The code for a first pass and the renewal token, both for this key alone. The pass is Identity's own: it's the service that's sure to be there.
  async trade(x, code) {
    const w = this.where();
    x.step = 'checking'; x.say = x.word = ''; this.o.tell();
    let how = 'offline';
    try {
      const { data } = await this.send(w.identity, 'POST', '/token', { form: { grant_type: 'authorization_code', code, code_verifier: x.verifier, client_id: CLIENT, pylon_name: flat(this.o.name(), 60), resource: w.identity, ...(x.back && { redirect_uri: x.back }) } });
      if (this.now !== x) return 'cancelled';
      const it = this.says(data.id_token, x, w.identity);
      how = data.error === 'invalid_grant' ? 'over' : 'wrong'; // (used already, its answer lost on the way; or too old)
      if (it && typeof data.refresh_token === 'string' && typeof data.access_token === 'string') {
        how = 'unsaved';
        this.save(Object.assign({}, this.kept, { in: Object.assign(it, { renew: data.refresh_token, way: x.way || '' }) }));
        this.passes.clear(); this.keepPass(w.identity, data);
        how = 'signed in';
        this.just = { how: x.made || data.account_made === true ? 'new' : x.add && x.way === 'google' ? 'added' : 'again', day: new Date().toDateString() };
      }
    } catch (e) { // (how says it: the error's own words could hold what was sent)
      // By mail: that code for a pass is good for a moment yet, so the same again needs no new mail.
      if (e.down && x.session && this.now === x) { Object.assign(x, { got: code, step: 'new', knownBy: x.knownBy || [], say: FAULTS.offline, word: 'offline' }); this.o.tell(); return 'offline'; }
    }
    if (this.now === x) this.end(how); else if (how !== 'signed in') how = 'cancelled';
    if (how === 'signed in' && !x.way) this.more(); // (how they signed in on Identity's page)
    return how;
  }
  // Who it is, or null. Straight from Identity at the address in the setting, so its signature needn't be checked (OpenID Connect, 3.1.3.7); what it says does.
  says(token, x, iss) {
    let c; try { c = JSON.parse(Buffer.from(String(token).split('.')[1] || '', 'base64url').toString('utf8')); } catch (e) { return null; }
    if (place(c.iss) !== iss || ![].concat(c.aud).includes(CLIENT) || c.nonce !== x.nonce || typeof c.sub !== 'string' || !c.sub) return null;
    return { iss, sub: c.sub, name: flat(c.name, 100), address: flat(c.email, 254) };
  }

  /* ---------- Its ways in, and its Macs ---------- */
  // → { ways: [{ kind: 'google' | 'email', address }], macs: [{ id, name, last (ms, or ''), this }] }, or { fault }.
  async more() {
    const i = this.in();
    if (!i) return { fault: FAULTS[this.fault] || 'Not signed in to a Pylon account.' };
    try {
      const d = await this.call(i.iss, 'GET', '/account'), list = (x) => (Array.isArray(x) ? x : []);
      const ways = list(d.ways).map((w) => ({ kind: w.kind === 'google' ? 'google' : 'email', address: flat(w.address, 254) }));
      const mine = ways.find((w) => w.address === i.address);
      if (!i.way && mine && this.in() === i) { this.save({ ...this.kept, in: { ...i, way: mine.kind } }); this.o.tell(); }
      return { ways, macs: list(d.pylons).filter((p) => !p.removed).map((p) => ({ id: String(p.jkt), name: flat(p.name, 60), last: Date.parse(p.last_pass || p.added) || '', this: !!p.this })) };
    } catch (e) { return { fault: e.down ? FAULTS.offline : e.message }; }
  }
  // Takes a Mac off the account → more() after it. This one: signed out.
  async remove(id) {
    const i = this.in();
    if (i && id === this.key().jkt) { await this.out(); return this.more(); }
    if (i) try { await this.call(i.iss, 'POST', '/pylons/remove', { order: rand(12), jkt: String(id) }); } catch (e) { if (e.word !== 'not_found') return { fault: e.down ? FAULTS.offline : e.message }; } // (gone already: the list shows it)
    return this.more();
  }

  /* ---------- Signing out ---------- */
  forget(how) {
    const { in: was, ...rest } = this.kept;
    this.passes.clear(); this.just = {};
    if (was) try { this.save(rest); } catch (e) { this.kept = rest; throw e; }
    this.fault = how === 'removed' ? how : ''; this.left = this.fault ? { word: how } : {};
    this.o.log(how); this.o.tell();
  }
  // This Pylon goes off the account's list. Identity doesn't answer (soon): signed out here all the same → { listed: true }: it's on the list still.
  // (The call is stopped then: got there late, it would take off who signed in again meanwhile, as the key is the same.)
  async out() {
    if (this.now) this.end('cancelled');
    const w = this.where(), i = this.in();
    let listed = false;
    if (i) {
      let t; const stop = new AbortController(), late = new Promise((no, bad) => { t = setTimeout(() => { stop.abort(); bad(new Refused('down', 'It doesn’t answer now.', { down: true })); }, this.o.patience || 6000); });
      try { await Promise.race([this.call(w.identity, 'POST', '/pylons/remove', { order: rand(12), jkt: this.key().jkt }, stop.signal), late]); } catch (e) { listed = e.word !== 'signed_out'; } finally { clearTimeout(t); }
    }
    if (this.kept.in) this.forget('signed out');
    return Object.assign(this.state(), { listed });
  }
}

module.exports = { Account, Refused, place };
