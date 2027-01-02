'use strict';
// Which files may hold a key or a sign-in: these don't go to another Pylon by themselves, and are named (docs/MOVING.md).
// By the name, then by how it begins. A file left out of a project by mistake breaks it there, so what's in it counts
// only when it looks like a real one: not a placeholder, not code that only reads keys. No Electron here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA = '(json|ya?ml|toml|ini|txt|conf|cfg|properties|xml|csv)';
const KEYS = [/^\.env(\..*)?$/i, /\.(pem|key|p12|pfx|p8|jks|keystore|kdbx|ppk|ovpn|tfstate|tfvars)$/i, /\.(tfstate\.backup|tfvars\.json)$/i, /^id_(rsa|ed25519|ecdsa|dsa)$/i,
  /^\.(npmrc|netrc|pypirc|git-credentials|pgpass|htpasswd|dockercfg|(aws|gcp|gcloud|azure)-credentials)$/i, /^\.?kube[-_]?config$/i, /^wp-config\.php$/i, /^secret_key_base$/i,
  /^(credentials|auth|\.credentials)(\.json)?$/i, /^auth\.(txt|ya?ml)$/i, /^cookies(\.(txt|sqlite|json))?$/i, /^local\.settings\.json$/i,
  /^(service[-_]?account|client_secret|application_default_credentials|oauth).*\.json$/i, /^token\.json$/i, /firebase-adminsdk.*\.json$/i,
  new RegExp(`^\\.?(secrets?|passwords?|api[-_]?keys?|access[-_]?keys?|(api|auth|access|refresh)[-_]?tokens?|connection[-_]?strings?)(\\.${DATA})?$`, 'i'), /^tokens?\.txt$/i, /^rootkey.*\.csv$|access_?keys?( \(\d+\))?\.csv$/i,
  new RegExp(`(^|[-_.])(gcloud|gcp|aws|azure|firebase|service|account|sa|api|private|rsa|ssh|deploy|signing)[-_]?key(\\.${DATA})?$`, 'i')];
// (tokens.json and its like are a design's colours and sizes)
const FINE = /^tokens.*\.json$|\.(example|sample|template|dist)(\.(json|ya?ml|toml|ini|txt|conf))?$/i;
const mayHoldKey = (n) => !FINE.test(n) && KEYS.some((r) => r.test(n));
// A repository's settings may have a password in an address, or a header that signs in.
const keyInConfig = (s) => /:\/\/[^/\s@]+@/.test(s.replace(/:\/\/git@/g, '://')) || /extraheader|^\s*(password|token|helper)\s*=/im.test(s);

const LOOK = 1 << 16;
const NO_TEXT = /\.(zip|gz|tgz|tar|dmg|pkg|rar|7z|bz2|xz|mp3|m4a|wav|aiff|flac|ogg|mp4|mov|m4v|webm|avi|mkv|png|jpe?g|gif|webp|heic|ico|icns|psd|ttf|otf|woff2?|glb|pdf|sqlite|qcow2|iso)$/i;
const SETTINGS = /\.(json|jsonc|json5|ya?ml|toml|ini|conf|cfg|properties|config|env|txt|plist)$|^\.env|^config$|^\.[\w-]+rc$/i;
// A private key with something in it, not only its first line.
const PRIVATE = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,400}?[A-Za-z0-9+/]{40}|PuTTY-User-Key-File-\d/;
// What services' keys look like. (Google's AIza… and the name of an AWS key only in settings: in a web page's code the first is there for everyone to read.)
const TOKEN = /\b(?:sk-(?:ant|proj)-|[sr]k_live_|gh[pousr]_|github_pat_|glpat-|xox[abeprs]-|xapp-|npm_|hf_|dop_v1_|shpat_|SG\.)([\w.-]{16,})/g;
const IDS = /\b(?:AKIA|ASIA)([0-9A-Z]{16})\b|\bAIza([\w-]{35})/g;
const AWS = /\baws_?secret_?access_?key["']?\s*[:=]\s*["']?([A-Za-z0-9/+]{40})(?![A-Za-z0-9/+])/gi;
const ADDRESS = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|smtps?|s?ftp):\/\/[^\s:/@"']{0,80}:([^\s@/"']{6,200})@(?!localhost|127\.|0\.0\.0\.0|\[::1\])/gi;
// In a file of settings: a name that says so, and a value of its own.
const SAID = /(?:password|passwd|secret|secret[-_]?key|api[-_]?key|access[-_]?key|(?:access|refresh|auth|bot|id)[-_]?token|private[-_]?key|client-key-data)["']?[ \t]*[:=][ \t]*["']?([^\s"',]{8,4000})["']?[ \t]*(?:[,}\]#;]|$)/gim;
const LONG = /\b_?(?:token|auth(?:token)?)["']?[ \t]*[:=][ \t]*["']?([A-Za-z0-9+/_.=-]{20,4000})["']?[ \t]*(?:[,}\]#;]|$)/gim;
const STANDS_IN = /^[$<{%!&*[(]|x{4,}|\*{3,}|\.{3}|your|example|change[-_]?me|placeholder|dummy|^(arn:|https?:|file:|\.{0,2}\/|[\^~>=<v]*\d+\.\d)/i;
const own = (v) => /\d/.test(v) && /[a-z]/i.test(v) && !STANDS_IN.test(v);
function keyInText(name, s) {
  const any = (r, is) => { for (const m of s.matchAll(r)) if (is(m[1] || m[2])) return true; return false; };
  return PRIVATE.test(s) || any(TOKEN, own) || any(AWS, own) || any(ADDRESS, (v) => !STANDS_IN.test(v) && !/^(pass(word)?|secret|postgres|root)$/i.test(v))
    || (SETTINGS.test(name) && (any(IDS, own) || any(SAID, own) || any(LONG, own)));
}
const mayBeText = (n) => !NO_TEXT.test(n);
const keyInBytes = (n, b) => !b.includes(0) && keyInText(n, b.toString('utf8'));
// Its first 64 KB, never through a link.
async function keyInside(p) {
  const n = path.basename(p);
  if (!mayBeText(n)) return false;
  let f;
  try {
    f = await fs.promises.open(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const b = Buffer.allocUnsafe(LOOK), { bytesRead } = await f.read(b, 0, LOOK, 0);
    return keyInBytes(n, b.subarray(0, bytesRead));
  } catch (e) { return false; } finally { if (f) await f.close(); } // (one that can't be read is named for that, by who copies it)
}

// A file's number in git (as git hash-object says it), to know it in a repository's history. like: one of that repository's own.
async function gitNumber(p, like) {
  const st = await fs.promises.lstat(p), h = crypto.createHash(String(like).length === 64 ? 'sha256' : 'sha1');
  h.update(`blob ${st.size}\0`);
  for await (const b of fs.createReadStream(p)) h.update(b);
  return h.digest('hex');
}

module.exports = { mayHoldKey, keyInConfig, keyInText, keyInBytes, mayBeText, keyInside, LOOK, gitNumber };
