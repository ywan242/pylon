'use strict';
// Signs a build for servers (docs/SERVER-SETUP.md, "Its signature"). Only on the Mac of whoever releases Pylon, by them:
//
//   node scripts/server-sign.js make <file>     once: the two keys. One goes into this Mac's Keychain, the spare one into
//                                               <file>, to be kept off this Mac. Their public halves into server/pylon-root
//        --beside: another two, beside those servers know already (one of them is lost, or in the wrong hands)
//   node scripts/server-sign.js sign <build>    dist/Pylon-linux-x64.tar.xz → the same with .sig beside it, to go in the release
//   node scripts/server-sign.js sign <build> --spare <file>     with the spare one, when the first is lost
//
// The Keychain asks before anything reads the key: no program is allowed to by itself, this one neither.
const { execFileSync, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..'), SIGNERS = path.join(ROOT, 'server', 'pylon-root');
const NAME = 'Pylon server builds', WHO = 'pylon-release';
const die = (s) => { console.error(s); process.exit(1); };
const priv = (b64) => crypto.createPrivateKey({ key: Buffer.from(String(b64).trim(), 'base64'), format: 'der', type: 'pkcs8' });
const pub = (key) => crypto.createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64');
const signers = () => (/^SIGNERS='([^']*)'/m.exec(fs.readFileSync(SIGNERS, 'utf8')) || die('server/pylon-root has no line for the signers.'))[1].split(/\s+/).filter(Boolean);

function make(file, beside) {
  if (!file) die('Where is the spare key to go? node scripts/server-sign.js make <file>, on a USB stick for one.');
  const had = signers();
  if (had.length && !beside) die('There are keys already: docs/SERVER-SETUP.md says how one is changed.');
  if (fs.existsSync(file)) die(`${file} is there already.`);
  const two = [0, 1].map(() => crypto.generateKeyPairSync('ed25519').privateKey), text = (k) => k.export({ format: 'der', type: 'pkcs8' }).toString('base64');
  fs.writeFileSync(file, `${text(two[1])}\n`, { mode: 0o600, flag: 'wx' });
  // (By its input, so that it's in no list of processes. -T "": the Keychain asks each time.)
  if (beside) spawnSync('/usr/bin/security', ['delete-generic-password', '-a', WHO, '-s', NAME], { stdio: 'ignore' });
  const r = spawnSync('/usr/bin/security', ['-i'], { input: `add-generic-password -a "${WHO}" -s "${NAME}" -T "" -w "${text(two[0])}"\n`, encoding: 'utf8' });
  const there = !r.status && !spawnSync('/usr/bin/security', ['find-generic-password', '-a', WHO, '-s', NAME], { stdio: 'ignore' }).status;
  if (!there) { fs.rmSync(file); die(`The Keychain didn’t take the key: ${String(r.stderr).trim()}`); }
  fs.writeFileSync(SIGNERS, fs.readFileSync(SIGNERS, 'utf8').replace(/^SIGNERS='[^']*'/m, `SIGNERS='${had.concat(two.map(pub)).join(' ')}'`));
  console.log(`Made. The first is in this Mac’s Keychain (“${NAME}”), the spare one in ${file}: keep that somewhere else than on this Mac.\nTheir public halves are in server/pylon-root: commit that.`);
}

function sign(build, spare) {
  const m = /^Pylon-linux-(x64|arm64)\.tar\.xz$/.exec(path.basename(build || ''));
  if (!m) die('Which build? node scripts/server-sign.js sign dist/Pylon-linux-x64.tar.xz');
  // What's in it, not what this folder has: the version is signed too, so an old build can't be passed off as a new one.
  const version = JSON.parse(execFileSync('/usr/bin/tar', ['-xOf', build, './package.json'], { maxBuffer: 1e7 })).version;
  let key;
  if (spare) key = priv(fs.readFileSync(spare, 'utf8'));
  else {
    let got;
    try { got = execFileSync('/usr/bin/security', ['find-generic-password', '-a', WHO, '-s', NAME, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { die('The key isn’t in this Mac’s Keychain, or it wasn’t allowed. Lost: sign with --spare <file>.'); }
    key = priv(got);
  }
  if (!signers().includes(pub(key))) die('That key isn’t one that servers know (SIGNERS in server/pylon-root).');
  const sum = crypto.createHash('sha256').update(fs.readFileSync(build)).digest('hex');
  const words = `pylon-linux-${m[1]} ${version} ${sum}`;
  fs.writeFileSync(build + '.sig', `${words}\n${crypto.sign(null, Buffer.from(words), key).toString('base64')}\n`);
  console.log(`Signed ${path.basename(build)}, Pylon ${version}.`);
}

const [, , what, file, flag, spare] = process.argv;
if (what === 'make') make(file, flag === '--beside');
else if (what === 'sign') sign(file, flag === '--spare' ? spare || die('Which file is the spare key in?') : '');
else die('server-sign.js make <file> | sign <build> [--spare <file>]');
