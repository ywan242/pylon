// What src/link.js asks of Node, for a browser: so the phone has the very same connection as a Mac, not a
// second one written for it. The ciphers are noble's (audited, MIT); only what link.js uses is here.
import { Buffer } from 'buffer';
import { x25519 } from '@noble/curves/ed25519.js';
import { gcm } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { deflateSync, Inflate } from 'fflate';

const bytes = (x) => (typeof x === 'string' ? Buffer.from(x, 'utf8') : x instanceof ArrayBuffer ? new Uint8Array(x) : x);
const b64 = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const only = (name, want) => { if (name !== want) throw new Error(`Not here: ${name}`); };
const digest = (h) => ({ update(x) { h.update(bytes(x)); return this; }, digest(enc) { const b = Buffer.from(h.digest()); return enc ? b.toString(enc) : b; } });

const crypto = {
  randomBytes: (n) => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(n))),
  // Without the few values at the top that would make some answers likelier.
  randomInt(n) { const top = Math.floor(2 ** 32 / n) * n; for (;;) { const x = globalThis.crypto.getRandomValues(new Uint32Array(1))[0]; if (x < top) return x % n; } },
  createHash(name) { only(name, 'sha256'); return digest(sha256.create()); },
  createHmac(name, key) { only(name, 'sha256'); return digest(hmac.create(sha256, bytes(key))); },
  timingSafeEqual(a, b) { if (a.length !== b.length) throw new Error('Not as long'); let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; },
  hkdfSync(name, key, salt, info, n) { only(name, 'sha256'); return hkdf(sha256, bytes(key), bytes(salt), bytes(info), n); },
  generateKeyPairSync(kind) {
    only(kind, 'x25519');
    const priv = x25519.utils.randomSecretKey();
    return { publicKey: { export: () => ({ x: b64(x25519.getPublicKey(priv)) }) }, privateKey: priv };
  },
  createPublicKey: ({ key }) => { const p = un(key.x); if (p.length !== 32) throw new Error('Not a key'); return p; },
  diffieHellman: ({ privateKey, publicKey }) => Buffer.from(x25519.getSharedSecret(privateKey, publicKey)),
  createCipheriv(name, key, iv) {
    only(name, 'aes-256-gcm');
    let tag;
    return { update(d) { const b = gcm(key, iv).encrypt(bytes(d)); tag = b.subarray(b.length - 16); return Buffer.from(b.subarray(0, b.length - 16)); }, final: () => Buffer.alloc(0), getAuthTag: () => Buffer.from(tag) };
  },
  createDecipheriv(name, key, iv) {
    only(name, 'aes-256-gcm');
    let tag;
    return { setAuthTag(t) { tag = t; }, update: (d) => Buffer.from(gcm(key, iv).decrypt(Buffer.concat([d, tag]))), final: () => Buffer.alloc(0) };
  },
};
const zlib = {
  deflateRawSync: (b, o) => Buffer.from(deflateSync(b, o)),
  inflateRawSync(b, o) {
    const out = []; let n = 0;
    const x = new Inflate((d) => { n += d.length; if (o && n > o.maxOutputLength) throw new Error('Too much'); out.push(d); });
    x.push(b, true);
    return Buffer.concat(out);
  },
};
export { Buffer, crypto, zlib };
