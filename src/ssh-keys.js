'use strict';
// SSH keys Pylon keeps: imported once into the vault (encrypted with the Keychain), tied to
// connections by the vault item's id, so no two can clash by file name and agents never see one.
// For a sign-in or a check, the key is written to a private file in Pylon's own folder
// (0700, the file 0600), one for each use, and removed once ssh has used it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, execFile } = require('child_process');

const looksLikeKey = (s) => /-----BEGIN ([A-Z0-9 ]+ )?PRIVATE KEY-----/.test(s);
// A key with a passphrase: ssh asks for it when signing in (the user types it in the terminal).
const encrypted = (s) => /Proc-Type: 4,ENCRYPTED|BEGIN ENCRYPTED PRIVATE KEY/.test(s) || (/BEGIN OPENSSH PRIVATE KEY/.test(s) && !opensshUnencrypted(s));
function opensshUnencrypted(s) {
  try {
    const b = Buffer.from(s.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64');
    const magic = 'openssh-key-v1\0';
    if (b.toString('latin1', 0, magic.length) !== magic) return true;
    const len = b.readUInt32BE(magic.length);
    return b.toString('latin1', magic.length + 4, magic.length + 4 + len) === 'none';
  } catch (e) { return true; }
}

// The key's public fingerprint (what `ssh-keygen -l` shows), from a temporary copy; for a key with
// a passphrase, which can't be read without it, a hash of the file instead.
function fingerprint(text, dir) {
  if (!encrypted(text)) {
    const tmp = path.join(dir, 'fp-' + crypto.randomBytes(6).toString('hex'));
    try {
      fs.writeFileSync(tmp, text.endsWith('\n') ? text : text + '\n', { mode: 0o600 });
      const pub = execFileSync('/usr/bin/ssh-keygen', ['-y', '-P', '', '-f', tmp], { timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      fs.writeFileSync(tmp, pub + '\n', { mode: 0o600 });
      const line = execFileSync('/usr/bin/ssh-keygen', ['-l', '-f', tmp], { timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      return (line.split(/\s+/)[1] || '').trim();
    } catch (e) { /* not one ssh-keygen reads */ } finally { try { fs.unlinkSync(tmp); } catch (e) { /* gone */ } }
  }
  return 'file:' + crypto.createHash('sha256').update(text).digest('base64').replace(/=+$/, '').slice(0, 20);
}

// Keeps a key file in the vault, or finds it there already (the same key for several hosts is
// kept once). Returns the vault item.
function importKey(vault, file, dir, label, fromName) {
  const p = String(file || '').replace(/^~(?=$|\/)/, require('os').homedir());
  let text;
  try { text = fs.readFileSync(p, 'utf8'); } catch (e) { throw new Error(`Can't read ${file}: ${e.code === 'ENOENT' ? 'there is no file there' : e.message}.`); }
  if (!looksLikeKey(text)) throw new Error(`${file} isn't a private key (it should start with “-----BEGIN … PRIVATE KEY-----”).`);
  if (!vault.available()) throw new Error('Keeping a key needs the macOS Keychain, which isn’t available.');
  const fp = fingerprint(text, dir);
  const same = vault.load().find((i) => i.kind === 'sshkey' && i.fields.fingerprint === fp);
  if (same) return same;
  return vault.add('sshkey', { key: text.endsWith('\n') ? text : text + '\n', fingerprint: fp, from: fromName || path.basename(p), passphrase: encrypted(text) ? 'yes' : '' }, { title: label || path.basename(p).replace(/\.(pem|key)$/i, '') });
}

// A private copy of a connection's key for ssh to read, and its removal.
function keyFile(vault, keyId, dir, connId) {
  let item;
  try { item = vault.get(keyId); } catch (e) { return ''; }
  // (its own each time: two at once would take each other's away)
  const f = path.join(dir, crypto.createHash('sha256').update(String(connId)).digest('hex').slice(0, 12) + '-' + crypto.randomBytes(4).toString('hex') + '.key');
  fs.writeFileSync(f, item.fields.key, { mode: 0o600 });
  fs.chmodSync(f, 0o600);
  return f;
}
function dropKeyFile(f) { if (f) try { fs.unlinkSync(f); } catch (e) { /* gone */ } }
function dropAll(dir) { try { for (const f of fs.readdirSync(dir)) if (f.endsWith('.key') || /^(fp|pw|dl|in)-/.test(f)) dropKeyFile(path.join(dir, f)); } catch (e) { /* none */ } }

// Why ssh gave up, from what it printed: { result, note, say: the line itself }, or null when it doesn't say.
// Nothing the user could type would help: it isn't there, it wants another key, or it isn't the same machine.
const ANSI = /\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g;
function whyNot(text, host, hasKey) {
  const lines = String(text || '').replace(ANSI, '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
  const e = lines.join('\n'), hit = (re) => lines.filter((l) => re.test(l)).pop() || '';
  const say = (l) => l.replace(/^ssh: /, '').slice(0, 200);
  if (/Host key verification failed|HOST IDENTIFICATION HAS CHANGED/i.test(e)) return { result: 'changed', note: 'Not the same server as before', say: `Its host key isn’t the one ${require('./where').HERE} knows for that address.` };
  const net = hit(/timed out|No route|Could not resolve|Connection refused|Network is unreachable|Host is down/i);
  if (net) return { result: 'unreachable', note: `Can’t reach ${host}${/timed out/i.test(net) ? ' (timed out)' : /refused/i.test(net) ? ' (connection refused)' : /resolve/i.test(net) ? ' (unknown host)' : ''}`, say: say(net) };
  const denied = hit(/Permission denied \(|Too many authentication failures/);
  if (denied) return { result: 'refused', note: /(password|passphrase|code)[^\n]*:/i.test(e) ? 'Sign-in refused' : hasKey ? 'Key refused' : 'Needs a key', say: say(denied) };
  return null;
}

// Can Pylon sign in with this key? ssh without asking anything (no password, no host-key
// question: the host key isn't saved by a check), running `true`, which does nothing.
// { result: 'ok' | 'refused' | 'interactive' | 'passphrase' | 'unreachable' | 'error', note }
function check({ host, user, port, keyPath, passphrase, password, dir }) {
  // With a password: ssh asks a tiny program of Pylon's for it (SSH_ASKPASS), which answers a
  // password prompt from a 0600 file removed right after, and nothing else (a code, a passphrase).
  let pwFile = '', env = process.env;
  if (password && dir) {
    const ask = path.join(dir, 'askpass.sh');
    fs.writeFileSync(ask, '#!/bin/sh\ncase "$1" in *assword*) cat "$PYL_PW_FILE";; *) exit 1;; esac\n', { mode: 0o700 });
    pwFile = path.join(dir, 'pw-' + crypto.randomBytes(6).toString('hex'));
    fs.writeFileSync(pwFile, password + '\n', { mode: 0o600 });
    env = Object.assign({}, process.env, { SSH_ASKPASS: ask, SSH_ASKPASS_REQUIRE: 'force', DISPLAY: process.env.DISPLAY || ':0', PYL_PW_FILE: pwFile });
  }
  const args = ['-o', `BatchMode=${pwFile ? 'no' : 'yes'}`, '-o', 'NumberOfPasswordPrompts=1', '-o', 'ConnectTimeout=10', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null',
    '-o', 'LogLevel=ERROR', '-o', 'ControlPath=none', '-p', String(port || 22)];
  if (keyPath) args.push('-o', 'IdentitiesOnly=yes', '-i', keyPath);
  args.push('--', user ? `${user}@${host}` : host, 'true'); // (“--”: the address is never one of ssh's own options)
  return new Promise((resolve) => execFile('/usr/bin/ssh', args, { timeout: 25000, env }, (err, stdout, stderr) => {
    dropKeyFile(pwFile);
    const e = String(stderr || '');
    const how = keyPath && pwFile ? 'The key or password works' : pwFile ? 'The password works' : 'The key works';
    if (!err) return resolve({ result: 'ok', note: how });
    const denied = /Permission denied \(([^)]*)\)/.exec(e);
    if (denied) {
      if (passphrase && !pwFile) return resolve({ result: 'passphrase', note: 'Key has a passphrase: type it when you sign in' });
      if (pwFile) return resolve({ result: 'refused', note: keyPath ? 'Key and password refused' : 'Password refused' });
      if (/password|keyboard-interactive/.test(denied[1])) return resolve({ result: 'interactive', note: keyPath ? 'Key refused; it also takes a password or code' : 'Takes a password or code: sign in on its terminal' });
      return resolve({ result: 'refused', note: keyPath ? 'Key refused' : 'Needs a key' });
    }
    const why = err.killed ? { result: 'unreachable', note: `Can’t reach ${host} (timed out)` } : whyNot(e, host, !!keyPath);
    if (why) return resolve({ result: why.result, note: why.note });
    return resolve({ result: 'error', note: (e.trim().split('\n').pop() || 'ssh failed').slice(0, 160) });
  }));
}

module.exports = { importKey, keyFile, dropKeyFile, dropAll, check, whyNot, fingerprint, looksLikeKey };
