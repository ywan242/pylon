'use strict';
// npm run check: a command on a rented server (src/cloud-server.js), against a server played here. What passes it on reads
// nothing of it, another key than before gets nothing, and an answer that isn't the server's own isn't used.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const SEAL = require('../src/cloud-seal');
const { Refused } = require('../src/account');
const { Opener } = require('../src/cloud-open');

const b64 = (v) => Buffer.from(v).toString('base64url'), hash = (x) => crypto.createHash('sha256').update(x).digest('base64url');
const sign = (key, content, typ) => { const t = `${b64(JSON.stringify({ alg: 'ES256', ...(typ && { typ }) }))}.${b64(JSON.stringify(content))}`; return `${t}.${crypto.sign('sha256', Buffer.from(t), { key: crypto.createPrivateKey({ key, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`; };
const sealWith = (text, secret) => { const head = b64(JSON.stringify({ alg: 'dir', enc: 'A256GCM' })), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', Buffer.from(secret, 'base64url'), iv).setAAD(Buffer.from(head)), b = Buffer.concat([c.update(text), c.final()]); return [head, '', b64(iv), b64(b), b64(c.getAuthTag())].join('.'); };
const bad = [], ok = (what, x, why) => { if (!x) bad.push(`${what}: ${JSON.stringify(why)}`); };

(async () => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'check-server-')), me = SEAL.pair(), mine = SEAL.thumb(me.pub);
  const own = SEAL.pair(); let seals = [SEAL.pair()], play = '', sent = [], alarms = 0, name = 'res_1';
  const statement = (k = seals.at(-1), by = own.priv, more = {}) => sign(by, { iss: 'res_1', seal: { kid: SEAL.thumb(k.pub), ...k.pub }, until: new Date(Date.now() + 1e7).toISOString(), ...more }, 'pylon-seal+jwt');
  let given = statement(), key = own.pub, at = 'https://server.test/', off = '', refuses = '';
  const account = { where: () => ({ cloud: 'https://cloud.test' }), key: () => ({ jkt: mine }), in: () => ({ iss: 'i', sub: 's' }), proof: (m, u, t, n, more) => `h.${b64(JSON.stringify({ jti: crypto.randomUUID(), ...more }))}.s` };
  // The server: as Cloud's calls.md (part 3) says it.
  const fetch = async (url, { body, headers }) => {
    sent.push(body);
    if (off && url.startsWith(off)) throw new TypeError('fetch failed');
    const { jti } = JSON.parse(Buffer.from(headers.DPoP.split('.')[1], 'base64url')); let secret = '';
    const answer = (status, content, by = own.priv, from = 'res_1') => { const t = JSON.stringify(secret ? { sealed: sealWith(JSON.stringify(content), secret) } : content); return new Response(t, { status, headers: { 'daemon-proof': sign(by, { iss: from, aud: mine, jti, content_sha256: hash(t) }) } }); };
    const { sealed } = JSON.parse(body), k = seals.find((x) => SEAL.thumb(x.pub) === SEAL.sealedTo(sealed));
    if (!k || play === 'always new') return answer(409, { error: 'seal_changed', seal: play === 'foreign seal' ? statement(SEAL.pair(), SEAL.pair().priv) : statement() });
    const q = JSON.parse(SEAL.open(sealed, k.priv)); secret = q.reply;
    if (q.jkt !== mine || !q.stream) return answer(400, { error: 'bad_seal' });
    if (play === 'open answer') { secret = ''; return answer(200, { out: 'in the open', exit: 0 }); }
    if (play === 'other proof') return answer(200, { out: 'x', exit: 0 }, SEAL.pair().priv);
    if (play === 'other server') return answer(200, { out: 'x', exit: 0 }, own.priv, 'res_2');
    if (play === 'whole') return answer(200, { out: 'whole', err: '', exit: 0 });
    if (play === 'read only') { play = ''; return answer(403, { error: 'read_only', say: 'Only reading.' }); }
    const line = (n, c, s = secret) => `${sign(own.priv, { jti, n, sealed: sealWith(JSON.stringify(c), s) })}\n`;
    const l = { '': [line(0, { out: `did ${q.command}` }), line(1, { exit: 0 })], gap: [line(0, { out: 'a' }), line(2, { exit: 0 })], 'other secret': [line(0, { out: 'a' }, b64(crypto.randomBytes(32)))], broken: [line(0, { out: 'half' })], failed: [line(0, { err: 'no such' }), line(1, { exit: 127 })] }[play];
    return new Response(l.join(''), { status: 200 });
  };
  let may = [];
  const cloud = { ask: async (a, b, c, q) => { may.push(q.may); if (refuses) throw new Refused(refuses, 'It’s paused.'); return { open_with: 'server', until: new Date(Date.now() + 36e5).toISOString(), access: { address: at, server: name, key, seal: given, ticket: 'tik' } }; } };
  const opener = () => new Opener({ cloud, account, fetch, file: path.join(dir, 'servers.json'), alarm: () => alarms++ });
  const run = async (how = '', o = opener()) => { play = how; sent = []; may = []; try { return await o.run('worker', ['say', 'made-up-secret'], { agent: 'A' }); } catch (e) { if (!e.word) throw e; return { word: e.word, say: e.message }; } };
  let r = await run(); ok('a command', r.code === 0 && r.out === 'did say made-up-secret', r); ok('sealed on its way', sent.length === 1 && !/made-up|command/.test(sent[0]), sent);
  r = await run('whole'); ok('an answer in one piece', r.out === 'whole', r);
  r = await run('failed'); ok('its own exit', r.code === 1 && /no such\n\(It ended with 127/.test(r.out), r);
  r = await run('broken'); ok('broken off', r.code === 1 && /isn't known/.test(r.out), r);
  r = await run('read only'); ok('one to write when it’s needed', r.code === 0 && may.join() === 'read,write', { r, may });
  for (const how of ['open answer', 'other proof', 'other server', 'gap', 'other secret']) { r = await run(how); ok(`not used: ${how}`, r.word === 'wrong_answer', r); }
  // A new key to seal to, in the middle
  const o = opener(); await run('', o); seals = [SEAL.pair()]; r = await run('', o); ok('a new seal: once more', r.code === 0 && sent.length === 2, { r, n: sent.length }); r = await run('', o); ok('and kept', r.code === 0 && sent.length === 1, { r, n: sent.length });
  r = await run('always new'); ok('not for ever', r.word === 'seal_changed' && sent.length === 2, { r, n: sent.length });
  seals = [SEAL.pair()]; r = await run('foreign seal'); ok('a foreign new seal gets nothing', r.word === 'wrong_answer' && sent.length === 1, { r, n: sent.length });
  for (const [what, s] of [['signed by another', statement(SEAL.pair(), SEAL.pair().priv)], ['another server’s', statement(undefined, undefined, { iss: 'res_2' })], ['none', undefined], ['no seal', 'a.b.c']]) { given = s; r = await run(); ok(`a seal ${what}: nothing is sent`, r.word === 'wrong_answer' && !sent.length, { r, n: sent.length }); }
  // No answer, with a ticket from before
  const late = opener(); given = statement(); await run('', late); off = 'https://server.test/'; refuses = 'paused'; r = await run('', late); ok('paused since: that’s said', r.word === 'paused' && sent.length === 1, { r, n: sent.length });
  refuses = ''; r = await run('', late); ok('silent: sent once, not again', r.word === 'down' && sent.length === 1, { r, n: sent.length }); at = 'https://server.test:81/'; r = await run('', late); ok('somewhere else since: there', r.code === 0 && sent.length === 2, { r, n: sent.length }); off = ''; at = 'https://server.test/';
  // Another key for the same server
  const two = SEAL.pair(); key = two.pub; given = statement(undefined, two.priv); r = await run(); ok('another key: nothing sent, the user hears it', r.word === 'other_key' && !sent.length && alarms === 1 && /Tell the user/.test(r.say), { r, alarms });
  key = own.pub; given = statement(); r = await run(); ok('the right one again', r.code === 0, r);
  key = { kty: 'EC' }; r = await run(); ok('no key at all', r.word === 'wrong_answer' && !sent.length, r);
  name = 'res_9'; key = two.pub; given = statement(undefined, two.priv, { iss: 'res_9' }); play = ''; r = await run('other server'); ok('a new server has its own', r.word === 'wrong_answer' && alarms === 1 && Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'servers.json')))).length === 2, r);
  fs.rmSync(dir, { recursive: true, force: true });
  if (bad.length) { console.error(`A rented server:\n  ${bad.join('\n  ')}`); process.exit(1); }
  console.log('A rented server: all right.');
})().catch((e) => { console.error(e); process.exit(1); });
