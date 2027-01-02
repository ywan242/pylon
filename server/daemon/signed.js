'use strict';
// Signed and sealed texts between this machine, Cloud and the user's Pylon (docs/SERVER-CLOUD.md): JWT with ES256, and JWE
// with ECDH-ES on P-256 and A256GCM, as Cloud's own daemon/signed.js and seal.js write them.
const C = require('crypto');

const b64 = (v) => Buffer.from(v).toString('base64url');
const un = (s) => Buffer.from(String(s), 'base64url');
const sha256 = (v) => C.createHash('sha256').update(v).digest('base64url');
const point = ({ kty, crv, x, y } = {}) => { if (kty !== 'EC' || crv !== 'P-256') throw new Error('not a P-256 key'); return { kty, crv, x, y }; };
const fingerprint = (k) => { const { crv, kty, x, y } = point(k); return sha256(JSON.stringify({ crv, kty, x, y })); };
const publicOf = (k) => C.createPublicKey({ key: point(k), format: 'jwk' });
const pair = () => C.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pem = (key) => key.export({ type: 'pkcs8', format: 'pem' });

function sign(content, key, header = {}) {
  const text = `${b64(JSON.stringify({ alg: 'ES256', ...header }))}.${b64(JSON.stringify(content))}`;
  return `${text}.${b64(C.sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }))}`;
}
// { header, content } when one of these keys signed it, else null.
function read(token, keys) {
  try {
    const [h, c, s, more] = token.split('.');
    if (!s || more !== undefined) return null;
    const header = JSON.parse(un(h)), content = JSON.parse(un(c));
    if (header.alg !== 'ES256') return null;
    for (const k of keys || []) if (C.verify('sha256', Buffer.from(`${h}.${c}`), { key: publicOf(k), dsaEncoding: 'ieee-p1363' }, un(s))) return { header, content };
  } catch (e) { /* not one of ours */ }
  return null;
}

// RFC 7518, 4.6: the key both sides work out from what they share.
function agreed(shared) {
  const long = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }, part = (b) => Buffer.concat([long(b.length), b]);
  return C.createHash('sha256').update(Buffer.concat([long(1), shared, part(Buffer.from('A256GCM')), long(0), long(0), long(256)])).digest();
}
// To a public key: only who has the private one can open it.
function seal(text, jwk) {
  const once = pair(), iv = C.randomBytes(12);
  const head = b64(JSON.stringify({ alg: 'ECDH-ES', kid: fingerprint(jwk), epk: point(once.publicKey.export({ format: 'jwk' })), enc: 'A256GCM' }));
  const c = C.createCipheriv('aes-256-gcm', agreed(C.diffieHellman({ privateKey: once.privateKey, publicKey: publicOf(jwk) })), iv).setAAD(Buffer.from(head));
  const body = Buffer.concat([c.update(text), c.final()]);
  return [head, '', b64(iv), b64(body), b64(c.getAuthTag())].join('.');
}
const headerOf = (sealed) => { try { return JSON.parse(un(String(sealed).split('.')[0])); } catch (e) { return null; } };
function open(sealed, key) {
  const [head, , iv, body, tag] = String(sealed).split('.'), header = JSON.parse(un(head));
  if (header.alg !== 'ECDH-ES' || header.enc !== 'A256GCM') throw new Error('sealed in another way');
  const d = C.createDecipheriv('aes-256-gcm', agreed(C.diffieHellman({ privateKey: C.createPrivateKey(key), publicKey: publicOf(header.epk) })), un(iv), { authTagLength: 16 });
  d.setAAD(Buffer.from(head)).setAuthTag(un(tag));
  return Buffer.concat([d.update(un(body)), d.final()]).toString();
}

module.exports = { sign, read, seal, open, headerOf, sha256, fingerprint, point, pair, pem };
