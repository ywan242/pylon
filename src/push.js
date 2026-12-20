'use strict';
// Notifications on a phone (src/phone.js): straight from this Mac to the phone maker's push service, with
// nothing of Pylon's between. What one says is sealed for that phone alone (RFC 8291), and who sends it is
// shown by this Pylon's own key (VAPID, RFC 8292).
const crypto = require('crypto');

const b64u = (b) => Buffer.from(b).toString('base64url'), un = (s) => Buffer.from(String(s), 'base64url');
// The services a browser's subscription can point to. (An address somewhere else isn't asked.)
const SERVICES = /^([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

function newKeys() { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return { pub: b64u(e.getPublicKey()), priv: b64u(e.getPrivateKey()) }; }
// What a phone's browser gave, if it's one to be used: { endpoint, p256dh, auth } or null.
function cleanSub(s) {
  try {
    const u = new URL(String(s.endpoint));
    if (u.protocol !== 'https:' || u.port || u.username || !SERVICES.test(u.hostname) || un(s.p256dh).length !== 65 || un(s.auth).length !== 16) return null;
    return { endpoint: u.href, p256dh: String(s.p256dh), auth: String(s.auth) };
  } catch (e) { return null; }
}
// test: { salt, priv } of the standard's own example.
function sealFor(sub, text, test) {
  const me = crypto.createECDH('prime256v1'), theirs = un(sub.p256dh), salt = test ? un(test.salt) : crypto.randomBytes(16);
  if (test) me.setPrivateKey(un(test.priv)); else me.generateKeys();
  const mine = me.getPublicKey(), hk = (key, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', key, s, info, n));
  const ikm = hk(me.computeSecret(theirs), un(sub.auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hk(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hk(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, body]);
}
function signed(keys, endpoint) {
  const p = un(keys.pub), key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64u(p.subarray(1, 33)), y: b64u(p.subarray(33)), d: keys.priv } });
  const say = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://pylonapp.dev' }].map((x) => b64u(JSON.stringify(x))).join('.');
  return `vapid t=${say}.${b64u(crypto.sign('sha256', Buffer.from(say), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.pub}`;
}
// → 'ok', 'gone' (the phone doesn't take them any more), or why it didn't go.
async function push(keys, sub, data) {
  const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000), body: sealFor(sub, JSON.stringify(data)),
    headers: { authorization: signed(keys, sub.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' } });
  const said = await r.text().catch(() => '');
  return r.ok ? 'ok' : r.status === 404 || r.status === 410 ? 'gone' : `${r.status} ${said.slice(0, 200)}`;
}
module.exports = { newKeys, cleanSub, sealFor, signed, push };
