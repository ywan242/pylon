'use strict';
// What a rented machine and the Pylon that ordered it seal to each other, past Cloud (docs/CLOUD-PYLON.md): JWE with ECDH-ES on
// P-256 and A256GCM, as the machine's own half writes it (server/daemon/signed.js). Only who has the private half opens one.
const crypto = require('crypto');

const b64 = (v) => Buffer.from(v).toString('base64url');
const un = (s) => Buffer.from(String(s || ''), 'base64url');
const json = (s) => { try { return JSON.parse(un(s)) || {}; } catch (e) { return {}; } };
function point(k) {
  const { kty, crv, x, y } = k || {};
  if (kty !== 'EC' || crv !== 'P-256' || ![x, y].every((v) => /^[\w-]{43}$/.test(v || ''))) throw new Error('Not a P-256 key.');
  return { kty, crv, x, y };
}
// What's signed in a JWT, if that key signed it; else null.
function signed(token, jwk) {
  try {
    const [h, b, s] = String(token).split('.');
    if (json(h).alg !== 'ES256') return null;
    const key = crypto.createPublicKey({ key: typeof jwk === 'string' ? JSON.parse(jwk) : jwk, format: 'jwk' });
    return crypto.verify('sha256', Buffer.from(`${h}.${b}`), { key, dsaEncoding: 'ieee-p1363' }, un(s)) ? JSON.parse(un(b)) : null;
  } catch (e) { return null; }
}
// A key's own number (RFC 7638): the same everywhere.
const thumb = (k) => { const { crv, kty, x, y } = point(k); return crypto.createHash('sha256').update(JSON.stringify({ crv, kty, x, y })).digest('base64url'); };
const publicOf = (k) => crypto.createPublicKey({ key: point(k), format: 'jwk' });
// → { pub, priv }, both as they're written down (JWK)
function pair() {
  const p = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { pub: point(p.publicKey.export({ format: 'jwk' })), priv: p.privateKey.export({ format: 'jwk' }) };
}
// RFC 7518, 4.6: the key both work out from what they share.
function agreed(privateKey, publicKey) {
  const long = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }, alg = Buffer.from('A256GCM');
  return crypto.createHash('sha256').update(Buffer.concat([long(1), crypto.diffieHellman({ privateKey, publicKey }), long(alg.length), alg, long(0), long(0), long(256)])).digest();
}
function seal(text, jwk) {
  const once = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), iv = crypto.randomBytes(12);
  const head = b64(JSON.stringify({ alg: 'ECDH-ES', kid: thumb(jwk), epk: point(once.publicKey.export({ format: 'jwk' })), enc: 'A256GCM' }));
  const c = crypto.createCipheriv('aes-256-gcm', agreed(once.privateKey, publicOf(jwk)), iv).setAAD(Buffer.from(head));
  const body = Buffer.concat([c.update(text), c.final()]);
  return [head, '', b64(iv), b64(body), b64(c.getAuthTag())].join('.');
}
// For whom it's sealed: that key's thumb.
const sealedTo = (sealed) => String(json(String(sealed).split('.')[0]).kid || '');
// → the text. Throws when it isn't for this key, or was changed on its way.
function open(sealed, priv) {
  const [head, , iv, body, tag] = String(sealed).split('.'), h = json(head);
  if (h.alg !== 'ECDH-ES' || h.enc !== 'A256GCM') throw new Error('Sealed in another way.');
  const d = crypto.createDecipheriv('aes-256-gcm', agreed(crypto.createPrivateKey({ key: priv, format: 'jwk' }), publicOf(h.epk)), un(iv), { authTagLength: 16 });
  d.setAAD(Buffer.from(head)).setAuthTag(un(tag));
  return Buffer.concat([d.update(un(body)), d.final()]).toString();
}

// An answer, closed with the secret that went with the question (`dir`) → the text. Throws like open.
function openWith(sealed, secret) {
  const [head, , iv, body, tag] = String(sealed).split('.'), h = json(head);
  if (h.alg !== 'dir' || h.enc !== 'A256GCM') throw new Error('Sealed in another way.');
  const d = crypto.createDecipheriv('aes-256-gcm', un(secret), un(iv), { authTagLength: 16 });
  d.setAAD(Buffer.from(head)).setAuthTag(un(tag));
  return Buffer.concat([d.update(un(body)), d.final()]).toString();
}

// What a machine says others seal to (show's key_for: { server, key, seal }) → that public key, or null: not signed by this
// machine's own key, another machine's, or over. late: over is fine, as the machine says so itself and sends its new one.
function sealOf(k, { late } = {}) {
  try {
    const jwk = point(k.key), s = signed(k.seal, jwk);
    if (!s || json(String(k.seal).split('.')[0]).typ !== 'pylon-seal+jwt' || !k.server || s.iss !== k.server || (!late && !(Date.parse(s.until) > Date.now()))) return null;
    return s.seal.kid === thumb(s.seal) ? point(s.seal) : null;
  } catch (e) { return null; }
}

// A key to the backups, as server/backup-lib.sh makes them: 28 letters, a dash after each four. Without I, O, 0 and 1: one of them is typed from paper.
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const fours = (s) => s.match(/.{4}/g).join('-');
const newKey = () => fours(Array.from({ length: 28 }, () => ABC[crypto.randomInt(ABC.length)]).join(''));
// However it was typed → as it was made, or '': no such key.
function typed(s) {
  const t = String(s || '').replace(/[\s\-–—]/g, '').toUpperCase();
  return t.length === 28 && [...t].every((c) => ABC.includes(c)) ? fours(t) : '';
}

module.exports = { signed, pair, thumb, seal, sealedTo, open, openWith, sealOf, newKey, typed };
