'use strict';
// Codex's own account, asked of its app-server: which ChatGPT plan it's signed in with, and signing in with a code.
// With a code nothing has to come back to this Mac: ChatGPT's page opens wherever the user is (another Mac),
// they type the code there, and Codex, here, hears of it. The code goes to the screen that asked, never into a log.
const { spawn } = require('child_process');
const EventEmitter = require('events');
const OWN = require('./own-start');

// Ends program p; one that doesn't listen is ended for it a little later.
function quit(p) {
  if (p.exitCode !== null || p.signalCode !== null) return;
  const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) { /* gone */ } }, 3000);
  p.once('exit', () => clearTimeout(timer));
  try { p.kill(); } catch (e) { /* gone */ }
}

// One app-server, for a question or two. on: what it says by itself; gone: it ended.
function server(c, { on, gone }) {
  const p = spawn(c.path, ['app-server'], { env: c.env || process.env, cwd: OWN.where(), stdio: ['pipe', 'pipe', 'ignore'] }), waits = new Map();
  let buf = '', n = 0, over = false;
  const end = () => { if (over) return; over = true; for (const w of waits.values()) w.rej(new Error('Codex stopped.')); waits.clear(); if (gone) gone(); };
  p.on('error', end); p.on('close', end); p.stdin.on('error', () => { /* closed: 'close' says so */ });
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0;) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(line); } catch (e) { continue; }
      if (!m) continue;
      const w = !m.method && waits.get(m.id);
      if (w) { waits.delete(m.id); if (m.error) w.rej(new Error(m.error.message || 'Codex said no.')); else w.res(m.result || {}); } else if (m.method && on) on(m.method, m.params || {});
    }
  });
  const put = (m) => { if (!over) p.stdin.write(JSON.stringify(Object.assign({ jsonrpc: '2.0' }, m)) + '\n'); };
  const ask = (method, params, ms) => new Promise((res, rej) => {
    if (over) { rej(new Error('Codex stopped.')); return; }
    const id = ++n, timer = setTimeout(() => { waits.delete(id); rej(new Error('Codex didn’t answer.')); }, ms || 20000), done = (fn) => (v) => { clearTimeout(timer); fn(v); };
    waits.set(id, { res: done(res), rej: done(rej) });
    put({ id, method, params });
  });
  const ready = ask('initialize', { clientInfo: { name: 'pylon', title: 'Pylon', version: '1' }, capabilities: { experimentalApi: true } }).then(() => put({ method: 'initialized' }));
  ready.catch(() => {});
  return { ask: async (...a) => { await ready; return ask(...a); }, end: () => quit(p) };
}

// → { type: 'chatgpt' | 'apiKey' | …, '' for none, plan, who }. fresh: asked of ChatGPT again, not as it was at the sign-in.
// Then Codex renews its sign-in, so it's given time: ended halfway, the new one might not be kept.
// (who: only to tell one account from another while Pylon runs; it's shown and written nowhere.)
async function account(c, fresh) {
  const s = server(c, {});
  try {
    const a = (await s.ask('account/read', { refreshToken: !!fresh }, fresh ? 60000 : 0)).account || {};
    return { type: a.type || '', plan: a.planType || '', who: a.email || '' };
  } finally { s.end(); }
}

// How much of the plan is used, as its /status shows it (ai-usage.js reads it) → its account/rateLimits/read, or { why }.
async function limits(c) {
  const s = server(c, {});
  try {
    const a = (await s.ask('account/read', { refreshToken: false })).account;
    if (!a) return { why: 'signedout' };
    if (a.type !== 'chatgpt') return { why: 'key' };
    return await s.ask('account/rateLimits/read');
  } catch (e) {
    if (/unknown variant|method not found/i.test(e.message)) return { why: 'old' };
    throw e;
  } finally { s.end(); }
}

// As SignIn (signin.js), with a code: start() → { ok, url, code } or { ok: false, message }; 'done' when it's over.
class CodeSignIn extends EventEmitter {
  constructor({ find }) { super(); this.find = find; this.on_ = null; }
  get busy() { return !!this.on_; }
  // Asked twice, it's the same code.
  start() {
    if (!this.on_) { const me = this.on_ = {}; me.got = this.begin(me); }
    return this.on_.got;
  }
  async begin(me) {
    const end = (r) => { if (this.on_ !== me) return; this.on_ = null; if (me.s) me.s.end(); if (me.url) this.emit('done', r); };
    const no = (message) => { end({ ok: false, message }); return { ok: false, message }; };
    me.end = end;
    try {
      const c = await this.find();
      if (!c || !c.ok) return no('Codex isn’t installed.');
      if (this.on_ !== me) return { ok: false, cancelled: true };
      const t0 = Date.now();
      let id = '', early = null;
      const over = (p) => end(p.success ? { ok: true } : { ok: false, message: Date.now() - t0 > 14 * 60000 ? 'The code ran out.' : p.error || 'Sign-in didn’t finish.' });
      me.s = server(c, { gone: () => end({ ok: false, message: 'Codex stopped.' }), on: (method, p) => { if (method !== 'account/login/completed') return; if (!id) early = p; else if (!p.loginId || p.loginId === id) over(p); } });
      const r = await me.s.ask('account/login/start', { type: 'chatgptDeviceCode' });
      if (this.on_ !== me) return { ok: false, cancelled: true };
      if (!/^https:\/\//.test(r.verificationUrl || '') || !r.userCode) return no('Codex gave no code.');
      Object.assign(me, { url: r.verificationUrl }); id = r.loginId || 'it';
      if (early) setImmediate(over, early);
      return { ok: true, url: r.verificationUrl, code: String(r.userCode) };
    } catch (e) { return this.on_ === me ? no(e.message) : { ok: false, cancelled: true }; }
  }
  cancel() { if (this.on_) this.on_.end({ ok: false, cancelled: true }); }
}

module.exports = { account, limits, CodeSignIn, quit };
