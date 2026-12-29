'use strict';
// Where the key is that the vault, and the keys of connected devices and guests, are sealed with. The one place that
// knows: keeping it elsewhere is a change to this file.
//   A Mac: the Keychain, by Electron's safeStorage.
//   A copy with a data folder of its own (PYLON_DATA_DIR: a test, a second profile): a file in it (0600), so it never
//     asks for the Keychain's password, and can't open the real vault.
//   A server: systemd keeps it where only the system reads it, and hands it to Pylon at each start, as a file for this
//     service alone (docs/SERVER-KEY.md). So Pylon starts by itself. Without it Pylon doesn't start: it could keep no
//     sign-in, and no device could connect.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NAME = 'vault-key', BYTES = 32;

function cipher(key) {
  return {
    seal(text) {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]);
    },
    open(buf) {
      const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12), { authTagLength: 16 });
      d.setAuthTag(buf.subarray(12, 28));
      return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
    },
  };
}

function inFolder(dir) {
  const f = path.join(dir, 'vault.key');
  let key;
  try { key = fs.readFileSync(f); } catch (e) {
    if (e.code !== 'ENOENT') throw e; // (there, and not readable now: a new one would shut out what the old one sealed)
    key = crypto.randomBytes(BYTES); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, key, { mode: 0o600 });
  }
  const c = cipher(key);
  return { isEncryptionAvailable: () => true, encryptString: c.seal, decryptString: c.open };
}

// What it seals begins with which key it was: so another key (a backup put back on a new server without its own) is
// told from a broken file, and a later one can take over from this one.
const MARK = Buffer.from('PYK1');
function handed(env) {
  const at = env.CREDENTIALS_DIRECTORY ? path.join(env.CREDENTIALS_DIRECTORY, NAME) : '';
  let key = null;
  try { key = at && fs.readFileSync(at); } catch (e) { /* said below */ }
  if (!key) throw new Error('Pylon can’t start: this server didn’t hand it the key to its vault. Its service needs the credential “vault-key” (docs/SERVER-KEY.md).');
  if (key.length !== BYTES) throw new Error(`Pylon can’t start: the key to its vault isn’t whole (${key.length} bytes, not ${BYTES}).`);
  const c = cipher(key), head = Buffer.concat([MARK, crypto.createHash('sha256').update('pylon key ').update(key).digest().subarray(0, 8)]);
  return {
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.concat([head, c.seal(text)]),
    decryptString(buf) {
      if (!buf.subarray(0, MARK.length).equals(MARK)) throw new Error('It wasn’t sealed on a server.');
      if (!buf.subarray(0, head.length).equals(head)) throw new Error('It was sealed with another key than this server’s.');
      return c.open(buf.subarray(head.length));
    },
  };
}

// → what seals and opens: isEncryptionAvailable(), encryptString(text) → Buffer, decryptString(Buffer) → text
let server = null; // (read once: it's asked for by each that keeps something)
function place({ dir, own, safeStorage, platform = process.platform, env = process.env }) {
  // (A server whose data was moved elsewhere has PYLON_DATA_DIR too: handed a key, it uses that.)
  if (own && !(platform === 'linux' && env.CREDENTIALS_DIRECTORY)) return inFolder(dir);
  if (platform !== 'linux') return safeStorage;
  return server || (server = handed(env));
}

module.exports = { place };
