'use strict';
// Signing in with Chrome: some sites (Google first of all) refuse a sign-in inside an app's browser.
// The user signs in in their own Chrome (or Arc, Brave, Edge), where the site trusts the browser
// and their passwords and passkeys already are, and Pylon copies that one site's cookies into its
// own tab. Nothing else is read: only the cookies of the site being signed in to.
//
// Chrome keeps cookies in a SQLite file, their values encrypted with a key in the login Keychain
// ("Chrome Safe Storage"). Reading that key is the user's choice: macOS asks them the first time.
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const AS = path.join(os.homedir(), 'Library', 'Application Support');
const BROWSERS = [
  { id: 'chrome', name: 'Chrome', app: 'Google Chrome', bundle: 'com.google.chrome', dir: path.join(AS, 'Google', 'Chrome'), keychain: 'Chrome Safe Storage' },
  { id: 'arc', name: 'Arc', app: 'Arc', bundle: 'company.thebrowser.browser', dir: path.join(AS, 'Arc', 'User Data'), keychain: 'Arc Safe Storage' },
  { id: 'brave', name: 'Brave', app: 'Brave Browser', bundle: 'com.brave.browser', dir: path.join(AS, 'BraveSoftware', 'Brave-Browser'), keychain: 'Brave Safe Storage' },
  { id: 'edge', name: 'Edge', app: 'Microsoft Edge', bundle: 'com.microsoft.edgemac', dir: path.join(AS, 'Microsoft Edge'), keychain: 'Microsoft Edge Safe Storage' },
];

function run(cmd, args, opts) {
  return new Promise((resolve) => execFile(cmd, args, Object.assign({ timeout: 20000, maxBuffer: 32e6 }, opts || {}), (err, stdout, stderr) =>
    resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || '') })));
}
const appPath = (b) => [path.join('/Applications', b.app + '.app'), path.join(os.homedir(), 'Applications', b.app + '.app')].find((p) => fs.existsSync(p)) || '';
const installed = () => BROWSERS.filter((b) => appPath(b) && fs.existsSync(b.dir));

// The Mac's default browser for web links, if it's one of these; else Chrome; else the first found.
async function defaultBundle() {
  const r = await run('/usr/bin/defaults', ['read', 'com.apple.LaunchServices/com.apple.launchservices.secure', 'LSHandlers']);
  const m = /LSHandlerRoleAll = "([^"]+)";\s*LSHandlerURLScheme = https;/i.exec(r.out) || /LSHandlerURLScheme = https;\s*[^}]*?LSHandlerRoleAll = "([^"]+)"/i.exec(r.out);
  return m ? m[1].toLowerCase() : '';
}
let picked = null;
async function pick(force) {
  if (picked && !force) return picked;
  const have = installed();
  const def = await defaultBundle();
  picked = have.find((b) => b.bundle === def) || have.find((b) => b.id === 'chrome') || have[0] || null;
  return picked;
}

// The profile the user last used (Local State), else Default.
function profileDir(b) {
  let name = 'Default';
  try { name = JSON.parse(fs.readFileSync(path.join(b.dir, 'Local State'), 'utf8')).profile.last_used || name; } catch (e) { /* Default */ }
  const p = path.join(b.dir, name);
  return fs.existsSync(p) ? p : path.join(b.dir, 'Default');
}

function open(b, url) { return run('/usr/bin/open', ['-a', appPath(b) || b.app, url]); }

// The site: its registrable part (notion.so, app.example.co.uk → example.co.uk), letters only.
function siteOf(host) {
  const h = String(host || '').toLowerCase().replace(/^\.+/, '').replace(/[^a-z0-9.-]/g, '');
  if (/^[0-9.]+$/.test(h) || !h.includes('.')) return h; // an address, or localhost
  const parts = h.split('.');
  const two = /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(parts.slice(-2).join('.'));
  return parts.slice(two ? -3 : -2).join('.');
}

// The site's rows, read from a copy of the file (Chrome keeps it open and locked).
async function rows(b, site) {
  site = siteOf(site);
  if (!site) return { rows: [], version: 0 };
  const src = path.join(profileDir(b), 'Cookies');
  if (!fs.existsSync(src)) return { rows: [], version: 0 };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-ck-'));
  try {
    try {
      for (const ext of ['', '-wal', '-journal']) if (fs.existsSync(src + ext)) fs.copyFileSync(src + ext, path.join(dir, 'Cookies' + ext));
    } catch (e) {
      // macOS's privacy protection: Pylon may not read another app's data until the user allows it.
      if (e.code === 'EPERM' || e.code === 'EACCES') throw Object.assign(new Error(`macOS doesn’t let Pylon read ${b.name}’s sign-ins.`), { blocked: true });
      throw e;
    }
    const db = path.join(dir, 'Cookies');
    const cols = (await run('/usr/bin/sqlite3', [db, 'PRAGMA table_info(cookies);'])).out;
    const has = (c) => new RegExp(`\\|${c}\\|`).test(cols);
    const q = `SELECT host_key, name, path, expires_utc, is_secure, is_httponly, ${has('samesite') ? 'samesite' : '-1'} AS ss, hex(encrypted_value) AS ev, value FROM cookies WHERE host_key = '${site}' OR host_key = '.${site}' OR host_key LIKE '%.${site}';`;
    const r = await run('/usr/bin/sqlite3', ['-json', db, q]);
    const v = await run('/usr/bin/sqlite3', [db, "SELECT value FROM meta WHERE key = 'version';"]);
    let list = [];
    try { list = r.out.trim() ? JSON.parse(r.out) : []; } catch (e) { list = []; }
    return { version: parseInt(v.out, 10) || 0, rows: list.map((x) => ({ host: x.host_key, name: x.name, path: x.path, expires: Number(x.expires_utc) || 0, secure: !!x.is_secure, httpOnly: !!x.is_httponly, sameSite: Number(x.ss), enc: x.ev || '', value: x.value || '' })) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// What the site's cookies are now, as one string: it changes when the user signs in. Encrypted
// values are compared as they are (same value, same bytes), so this needs no key.
async function mark(b, site) {
  const { rows: list } = await rows(b, site);
  return list.map((x) => `${x.host}|${x.name}|${x.path}|${x.enc || x.value}`).sort().join('\n');
}

const keys = new Map(); // browser id → key, for as long as Pylon runs
async function key(b) {
  if (keys.has(b.id)) return keys.get(b.id);
  const r = await run('/usr/bin/security', ['find-generic-password', '-w', '-s', b.keychain], { timeout: 120000 });
  if (!r.ok || !r.out.trim()) throw new Error(`Pylon couldn’t read ${b.name}’s sign-ins: macOS didn’t allow it.`);
  const k = crypto.pbkdf2Sync(r.out.trim(), 'saltysalt', 1003, 16, 'sha1');
  keys.set(b.id, k);
  return k;
}
function decrypt(hex, k, version) {
  const buf = Buffer.from(hex, 'hex');
  if (!buf.length) return '';
  if (buf.slice(0, 3).toString() !== 'v10') return buf.toString('utf8');
  const d = crypto.createDecipheriv('aes-128-cbc', k, Buffer.alloc(16, ' '));
  let out = Buffer.concat([d.update(buf.slice(3)), d.final()]);
  if (version >= 24) out = out.slice(32); // newer files put a hash of the host first
  return out.toString('utf8');
}
const SAME = { 0: 'no_restriction', 1: 'lax', 2: 'strict' };
// Chrome's time: microseconds since 1601. Electron's: seconds since 1970.
const unix = (t) => (t ? t / 1e6 - 11644473600 : 0);

// Copies the site's cookies into an Electron session. Returns what happened, for the sign-in's
// trace: how many rows, copied, ended, undecryptable or refused (names and hosts, never values).
async function copy(b, site, ses) {
  const st = { rows: 0, copied: 0, expired: 0, badDecrypt: 0, refused: [], hosts: {}, version: 0, keyMs: 0 };
  const { rows: list, version } = await rows(b, site);
  st.rows = list.length; st.version = version;
  if (!list.length) return st;
  const t0 = Date.now();
  const k = list.some((x) => x.enc) ? await key(b) : null;
  st.keyMs = Date.now() - t0;
  let n = 0;
  for (const x of list) {
    let value = x.value;
    try { if (x.enc) value = decrypt(x.enc, k, version); } catch (e) { st.badDecrypt++; continue; }
    // A value that isn't text: the key or the format is wrong (counted, not copied as garbage).
    if (/[\u0000-\u0008\uFFFD]/.test(value)) { st.badDecrypt++; continue; }
    const exp = unix(x.expires);
    if (exp && exp < Date.now() / 1000) { st.expired++; continue; }
    const host = x.host.replace(/^\./, '');
    const c = { url: `http${x.secure ? 's' : ''}://${host}${x.path || '/'}`, name: x.name, value, path: x.path || '/', secure: x.secure, httpOnly: x.httpOnly };
    if (x.host.startsWith('.')) c.domain = x.host;
    if (exp) c.expirationDate = exp;
    const same = SAME[x.sameSite];
    if (same && (same !== 'no_restriction' || x.secure)) c.sameSite = same;
    try { await ses.cookies.set(c); n++; st.hosts[x.host] = (st.hosts[x.host] || 0) + 1; } catch (e) { if (st.refused.length < 8) st.refused.push(`${x.host} ${x.name}: ${e.message}`); }
  }
  st.copied = n;
  return st;
}

// Whether macOS lets Pylon read the browser's sign-ins (Full Disk Access, on newer macOS).
function readable(b) {
  const f = path.join(profileDir(b), 'Cookies');
  try { fs.closeSync(fs.openSync(f, 'r')); return true; } catch (e) { return !(e.code === 'EPERM' || e.code === 'EACCES'); }
}

module.exports = { pick, installed, open, mark, copy, siteOf, decrypt, readable, BROWSERS };
