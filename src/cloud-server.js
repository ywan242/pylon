'use strict';
// A command on a server the account rents (docs/ACCOUNT.md; cloud-open.js gets the ticket). Cloud only passes it on: what's asked
// is sealed to the server's own key, and the answer to a secret that went with it, so nobody on the way can read or change either.
const crypto = require('crypto');
const fs = require('fs');
const KEEP = require('./keep');
const SEAL = require('./cloud-seal');
const { Refused } = require('./account');

const LONGEST = 10 * 60000, MOST = 200000;
const clip = (s) => (s.length > MOST ? `(The first ${s.length - MOST} characters are left out.)\n${s.slice(-MOST)}` : s);
const hash = (x) => crypto.createHash('sha256').update(x).digest('base64url');

// A server makes its key once and never changes it. So another one for the same server means that somebody stands in between,
// Cloud itself perhaps: nothing is sent, and the user hears it. The first one seen counts.
function known(o, t) {
  const a = t.access, k = `${o.account.where().cloud} ${a.server}`;
  let now; try { now = SEAL.thumb(typeof a.key === 'string' ? JSON.parse(a.key) : a.key); } catch (e) { throw new Refused('wrong_answer', 'The cloud’s answer held no key of that server, so Pylon didn’t use it.'); }
  const was = fs.existsSync(o.file), read = KEEP.readJson(o.file, null, KEEP.isMap), all = read || {};
  if (was && !read && o.alarm) o.alarm(t.name, 'damaged'); // (the keys seen before are lost: this one counts as the first, which the user hears)
  if (!Object.hasOwn(all, k)) { all[k] = now; KEEP.writeJson(o.file, all, { mode: 0o600 }); }
  if (all[k] === now) return;
  if (o.alarm) o.alarm(t.name);
  throw new Refused('other_key', `${t.name} has another key than before, and a server never changes its own: somebody may stand between it and Pylon. Nothing was sent. Tell the user now. Pylon won’t work on ${t.name} again: what was in it can go on in a new server (pyl cloud order … --from <its backup>), if they want that.`);
}

// this: the Opener. Its daemon signs each answer: what isn't signed with the key Cloud named, or isn't for this question, doesn't count.
async function server(t, words, { signal, seconds }) {
  const a = t.access, late = AbortSignal.timeout(seconds ? seconds * 1000 : LONGEST), both = signal ? AbortSignal.any([signal, late]) : late;
  const not = () => new Refused('wrong_answer', 'The answer didn’t come from that server, so Pylon didn’t use it.'), me = this.o.account.key().jkt;
  known(this.o, t);
  const reply = crypto.randomBytes(32).toString('base64url');
  const inside = (sealed) => { try { return JSON.parse(SEAL.openWith(sealed, reply)) || {}; } catch (e) { throw not(); } };
  // An answer in one piece, after its signature → what's in it. Only a refusal may come in the open.
  const whole = async ({ r, jti }) => {
    const text = await r.text(), p = SEAL.signed(r.headers.get('daemon-proof'), a.key);
    if (!p || p.jti !== jti || p.iss !== a.server || (p.aud && p.aud !== me) || p.content_sha256 !== hash(text)) throw not();
    let d; try { d = JSON.parse(text) || {}; } catch (e) { throw not(); }
    if (d.sealed === undefined && r.status === 200) throw not();
    return d.sealed === undefined ? d : inside(d.sealed);
  };
  const ask = (to) => {
    const jwk = SEAL.sealOf({ server: a.server, key: a.key, seal: to }, { late: true });
    if (!jwk) throw new Refused('wrong_answer', 'The key to seal to isn’t that server’s, so Pylon sent it nothing.');
    return this.asked(t, `${String(a.address).replace(/\/+$/, '')}/run`, { sealed: SEAL.seal(JSON.stringify({ command: words.join(' '), stream: true, jkt: me, reply }), jwk) }, both);
  };
  let got = await ask(a.seal), d = null;
  const lines = () => /* each a signed piece */ got.r.status === 200 && !got.r.headers.get('daemon-proof');
  if (!lines()) {
    d = await whole(got);
    if (d.error === 'seal_changed' && got.r.status === 409) { // (a new one each day. Nothing was done: once more, to that)
      a.seal = d.seal; got = await ask(d.seal); d = lines() ? null : await whole(got);
    }
  }
  let out = '', exit = null, no = null;
  if (d) {
    if (got.r.status !== 200) throw new Refused(d.error || 'refused', d.say || `The server refused (${got.r.status}).`);
    out = (d.out || '') + (d.err || ''); exit = d.exit;
  } else {
    let n = 0, rest = '';
    const take = (line) => {
      if (!line.trim()) return;
      const p = exit === null && SEAL.signed(line.trim(), a.key);
      if (!p || p.jti !== got.jti || p.n !== n++) throw not();
      const x = inside(p.sealed);
      out = clip(out + (x.out || '') + (x.err || ''));
      if (x.exit !== undefined) exit = x.exit;
      if (x.error) no = new Refused(x.error, x.say); // (refused, and nothing done)
    };
    const reader = got.r.body.getReader(), words_ = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        rest += done ? words_.decode() : words_.decode(value, { stream: true });
        const l = rest.split('\n'); rest = done ? '' : l.pop();
        l.forEach(take);
        if (done) break;
      }
    } catch (e) {
      if (e.word) { reader.cancel().catch(() => {}); throw e; }
      if (signal && signal.aborted) throw new Refused('stopped', 'Stopped.');
      if (!late.aborted) { /* it broke off: said below */ }
    }
  }
  if (no) throw no;
  const said = clip(out).replace(/\n$/, '');
  if (exit === 0) return { out: said || '(It said nothing.)', code: 0 };
  if (exit !== null) return { out: `${said}${said ? '\n' : ''}(It ended with ${exit}.)`, code: 1 };
  if (late.aborted) return { out: `${said}${said ? '\n' : ''}(Cut off after ${seconds || LONGEST / 1000} seconds: it was still going.)`, code: seconds ? 0 : 6 };
  return { out: `${said}${said ? '\n' : ''}(The connection broke off before it ended, so it isn't known whether it was done.)`, code: 1 };
}

module.exports = { server, known, clip, LONGEST };
