'use strict';
// Signing in with Chrome: some sites (Google first of all) refuse a sign-in inside an app's browser.
// The user signs in in their own Chrome (or Arc, Brave, Edge), where the site trusts the browser
// and their passwords and passkeys already are, and Pylon copies that one site's cookies into its
// own tab. Nothing else is read: only the cookies of the site being signed in to.
//
// Chrome keeps cookies in a SQLite file, their values encrypted with a key in the login Keychain
// ("Chrome Safe Storage"). Reading that key is the user's choice: macOS asks them the first time.
//
// Newer macOS (27) keeps other apps out of Chrome's folder. Then the user signs in in a window of the
// same browser that Pylon opens with a folder of its own (fresh()): macOS lets Pylon read that one.
// It knows none of the user's sign-ins, and is closed and deleted once the sign-in is over.
//
// Newer Chrome (159) locks its cookies in a way of its own ("v11"). Those the browser itself hands
// over: started out of sight on a copy of them (askBrowser), for a second or two.
const { execFile, execFileSync, spawn } = require('child_process');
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const appPath = (b) => [path.join('/Applications', b.app + '.app'), path.join(os.homedir(), 'Applications', b.app + '.app')].find((p) => fs.existsSync(p)) || '';
// Newer macOS (27) keeps other apps out of a browser's folder, and shows the user a notice at every try,
// however small: there it's never tried.
const mayRead = () => (parseInt(process.getSystemVersion ? process.getSystemVersion() : os.release(), 10) || 0) < 27;
const installed = () => BROWSERS.filter((b) => appPath(b) && (!mayRead() || fs.existsSync(b.dir)));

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

/* A window of the browser with a folder of its own, for one sign-in. It uses no Keychain, so
   macOS asks nothing; the folder is only the user's to read. */
let freshRoot = path.join(os.tmpdir(), 'pylon-sign-in');
const freshOnes = new Set();
// The browser that has a folder open, from the lock it keeps there ("<this Mac>-<its number>"): 0 when none.
function holder(dir) {
  let pid = 0;
  try { pid = Number(/-(\d+)$/.exec(fs.readlinkSync(path.join(dir, 'SingletonLock')))[1]); } catch (e) { return 0; }
  // Really that one: a number is given out again once its program has ended.
  try { return pid > 1 && execFileSync('/bin/ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 }).includes(dir) ? pid : 0; } catch (e) { return 0; }
}
const end = (pid, how) => { try { process.kill(pid, how); } catch (e) { /* ended already */ } };
const rid = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* deleted when Pylon next starts */ } };
// Where those folders go. What a Pylon that ended badly left there is closed and deleted.
function keepIn(dir) {
  freshRoot = dir;
  let left = [];
  try { left = fs.readdirSync(dir); } catch (e) { /* none */ }
  for (const d of left) { const pid = holder(path.join(dir, d)); if (pid) end(pid, 'SIGKILL'); }
  rid(dir);
}
// A browser's files copied to be read (its cookies, its history): there too, closed to agents. Among the temporary files
// one could take the copy while it was there, and with a fresh window's, which any program can open, the sign-in.
function aside() {
  fs.mkdirSync(freshRoot, { recursive: true, mode: 0o700 });
  return fs.mkdtempSync(path.join(freshRoot, 'copy-'));
}
function fresh(b) {
  // Arc has no window with a folder of its own: another browser here.
  const own = b.id === 'arc' ? installed().find((x) => x.id !== 'arc') : b;
  if (!own) throw new Error('macOS doesn’t let Pylon read Arc’s sign-ins. Install Chrome, Brave or Edge to sign in with, then try again.');
  fs.mkdirSync(freshRoot, { recursive: true, mode: 0o700 });
  const f = Object.assign({}, own, { id: own.id + '-fresh', fresh: true, dir: fs.mkdtempSync(path.join(freshRoot, own.id + '-')), opened: 0, gone: false });
  freshOnes.add(f);
  return f;
}
let behind = false; // a test copy's browser opens without a window: asked to open hidden, it was on screen all the same
const quiet = () => { behind = true; };
// Opened by macOS, as from the Finder, not as a part of Pylon: what the browser does to itself (its
// updates) would else be said of Pylon. With one open already, this only shows it the page, and ends.
async function openFresh(b, url, away) { // url '': where it was
  if (b.gone) return;
  b.opened = Date.now();
  const r = await run('/usr/bin/open', [...(behind || away ? ['-g'] : []), '-n', '-a', appPath(b), '--args', `--user-data-dir=${b.dir}`, '--use-mock-keychain', '--no-first-run', '--no-default-browser-check', ...(behind ? ['--headless=new'] : []), ...(url ? ['--new-window', url] : ['--restore-last-session'])]);
  if (!r.ok) throw new Error(`${b.name} didn’t open: ${r.err.trim().slice(0, 200)}`);
}
// The sign-in is over: its window closes, and its folder goes once it has.
async function done(b) {
  if (!b || !b.fresh || b.gone) return;
  b.gone = true;
  // Opened a moment ago, it may not have its lock yet.
  let pid = holder(b.dir);
  while (!pid && Date.now() - b.opened < 8000) { await sleep(250); pid = holder(b.dir); }
  if (pid) {
    end(pid, 'SIGTERM');
    for (let i = 0; i < 20 && holder(b.dir); i++) await sleep(250);
    if (holder(b.dir)) { end(pid, 'SIGKILL'); await sleep(500); }
  }
  freshOnes.delete(b);
  rid(b.dir);
}
// The number of the browser that has a fresh folder open; 0 when it isn't running.
const pidOf = (b) => (b && b.fresh && !b.gone ? holder(b.dir) : 0);
// The browser writes its cookies down up to half a minute late, but all of them as it quits. So when they're in,
// their window (a fresh one only) closes, and what's read then is what they have. → whether it did.
async function settle(b) {
  const pid = b && b.fresh && !b.gone ? holder(b.dir) : 0;
  if (!pid) return false;
  end(pid, 'SIGTERM');
  for (let i = 0; i < 40 && holder(b.dir); i++) await sleep(200);
  return !holder(b.dir);
}
// Pylon quits: none stays open. (Their folders go when it next starts.)
function doneAll() { for (const b of freshOnes) { b.gone = true; const pid = holder(b.dir); if (pid) end(pid, 'SIGTERM'); } }

// In their own browser: a window with only that page, not one more tab among theirs. (Arc takes no such option.)
function open(b, url) { return b.fresh ? openFresh(b, url) : run('/usr/bin/open', b.id === 'arc' ? ['-a', appPath(b) || b.app, url] : ['-n', '-a', appPath(b) || b.app, '--args', '--new-window', url]); }
// A fresh window that settle() closed, open again as it was: the same page, and what it was signed in to so far.
// away: they've gone on to another app (their mail, for a code), so it comes back behind that.
const reopen = (b, away) => openFresh(b, '', away);

// The site: its registrable part (notion.so, app.example.co.uk → example.co.uk), letters only.
function siteOf(host) {
  const h = String(host || '').toLowerCase().replace(/^\.+/, '').replace(/[^a-z0-9.-]/g, '');
  if (/^[0-9.]+$/.test(h) || !h.includes('.')) return h; // an address, or localhost
  const parts = h.split('.');
  const two = /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(parts.slice(-2).join('.'));
  return parts.slice(two ? -3 : -2).join('.');
}

// Where siteOf says one site and many own a part of it each (anna.github.io, ben.github.io): nobody's sign-in for one goes to another.
const SHARED_SITES = new RegExp(`^\\.(?:${('myshopify.com github.io gitlab.io vercel.app netlify.app pages.dev workers.dev web.app firebaseapp.com herokuapp.com onrender.com fly.dev railway.app azurewebsites.net '
  + 'azurestaticapps.net windows.net cloudapp.net cloudfront.net amazonaws.com awsapps.com amazoncognito.com elasticbeanstalk.com appspot.com run.app blogspot.com wordpress.com wixsite.com wixstudio.io webflow.io squarespace.com weebly.com '
  + 'zendesk.com freshdesk.com atlassian.net notion.site replit.app replit.dev repl.co streamlit.app surge.sh glitch.me ngrok.io ngrok.app ngrok-free.app ngrok-free.dev ngrok.dev trycloudflare.com bubbleapps.io framer.app framer.website '
  + 'carrd.co substack.com tumblr.com okta.com auth0.com salesforce.com force.com sharepoint.com deno.dev hf.space lovable.app supabase.co typepad.com godaddysites.com mystrikingly.com ghost.io readthedocs.io '
  + 'digitaloceanspaces.com ondigitalocean.app gitbook.io duckdns.org uk.com us.com eu.com de.com co.com').replace(/\./g, '\\.').replace(/ /g, '|')}|(?:co|com|org|net|edu|ac|ne|or|go|gob|gov|gouv|gv|ltd|plc|me|nom|web|sch|in|gen|firm|asn|id|ind|info|biz|name|my|nic|mil|res|art|adv)\\.[a-z]{2})$`);

// The pages in what a browser keeps to open its tabs again ("SNSS": a length, a kind, the rest), in the order they
// were gone to, the one showing last. [] when it's kept another way. Kind 6: a page of a tab (a size, the tab, its
// place there, the address), written again later, also after it was left. Kind 7: the tab, the place showing.
function pagesIn(buf) {
  const out = [], page = new Map();
  let now = '';
  if (buf.length < 8 || buf.toString('latin1', 0, 4) !== 'SNSS') return out;
  for (let i = 8; i + 3 <= buf.length;) {
    const n = buf.readUInt16LE(i), end = i + 2 + n, kind = buf[i + 2];
    if (!n || end > buf.length) break; // (the last one, half written)
    if (kind === 7 && n >= 9) now = buf.readUInt32LE(i + 3) + ' ' + buf.readInt32LE(i + 7);
    if (kind === 6 && n > 17) {
      const key = buf.readUInt32LE(i + 7) + ' ' + buf.readInt32LE(i + 11), len = buf.readUInt32LE(i + 15), url = i + 19 + len <= end ? buf.toString('utf8', i + 19, i + 19 + len) : '';
      if (url && page.get(key) !== url) { page.set(key, url); out.push(url); }
    }
    i = end;
  }
  const last = page.get(now);
  if (last && out[out.length - 1] !== last) out.push(last);
  return out;
}
// Where the user went in a fresh window, the oldest first: [{ url, title, at }]. The browser writes an address down
// for its tabs within three seconds, in its history within ten, the sign-in itself only after thirty: so this
// tells first that they're in. Only there: it holds nothing but this sign-in. What the user visits in their
// own browser is never read.
async function trail(b) {
  if (!b || !b.fresh || b.gone) return [];
  const past = await visits(b);
  try {
    const at = path.join(profileDir(b), 'Sessions'), f = fs.readdirSync(at).filter((x) => /^Session_\d+$/.test(x)).sort().pop();
    const list = f ? pagesIn(fs.readFileSync(path.join(at, f))) : [];
    // (a page's title is only in the history)
    if (list.length) { const when = fs.statSync(path.join(at, f)).mtimeMs; return list.map((url) => ({ url, title: (past.filter((x) => x.url === url).pop() || { title: '' }).title, at: when })); }
  } catch (e) { /* its history then */ }
  return past;
}
async function visits(b) {
  const src = path.join(profileDir(b), 'History');
  if (!fs.existsSync(src)) return [];
  const dir = aside();
  try {
    const db = path.join(dir, 'History');
    for (const ext of ['', '-wal', '-journal']) if (fs.existsSync(src + ext)) fs.copyFileSync(src + ext, db + ext);
    // (3 and 4: a frame inside a page)
    const r = await run('/usr/bin/sqlite3', ['-json', db, 'SELECT u.url AS url, u.title AS title, v.visit_time AS at FROM visits v JOIN urls u ON u.id = v.url WHERE (v.transition & 255) NOT IN (3, 4) ORDER BY v.id DESC LIMIT 200;']);
    return (r.out.trim() ? JSON.parse(r.out) : []).reverse().map((x) => ({ url: x.url, title: x.title || '', at: unix(Number(x.at)) * 1000 }));
  } catch (e) { return []; } finally { fs.rmSync(dir, { recursive: true, force: true }); } // (caught as it was being written: read again soon)
}
// What an agent may be told of a page someone signs in at: never a code, a mail address or a one-time link, which
// titles and paths do hold (“482913 is your code”, /magic-login/z-8Kq…). Nor marks that would close Pylon's quote of it.
const told = {
  title: (t) => String(t || '').replace(/[“”„‟«»"‘’‚‛`]/g, ' ').replace(/\S+@\S+/g, '…').replace(/\d(?:[\s.-]?\d){3,}/g, '…')
    .replace(/\b(?=\w*\d)(?=\w*[a-z])\w{5,}\b/gi, '…').replace(/\s+/g, ' ').trim().slice(0, 120),
  // (after ? only the names; after # a path is the page in some apps: /app#/enter-code)
  url: (url) => { try { const u = new URL(url), hide = (s) => s.split('/').map((x) => (secretish(x) ? '…' : x)).join('/'), names = [...new Set(u.searchParams.keys())].filter((k) => !secretish(k)).slice(0, 6).join('&'), at = u.hash.split(/[?&=]/)[0]; return (u.origin + hide(u.pathname).replace(/\/+$/, '') + (names ? '?' + names : '') + (at.length > 1 ? '#' + hide(at.slice(1)) : '')).slice(0, 200); } catch (e) { return ''; } },
};
const secretish = (x) => /\d{4}|@|%40/.test(x) || x.length >= 32 || (x.length >= 8 && ((/\d/.test(x) && /[a-z]/i.test(x)) || (/[a-z]/.test(x) && /[A-Z]/.test(x))));
// Two addresses of the same page: www. and a last slash don't count, what comes after ? and # does (/?step=code).
const plain = (url) => { try { const u = new URL(url); return u.host.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + u.search + u.hash; } catch (e) { return ''; } };
const samePage = (a, b) => !!plain(a) && plain(a) === plain(b);
// In, by where they are: for a moment now at a page behind the sign-in (behind(url)), after having been at one of
// signing in (signing(url)) or at another site (Google's). Only at a page known to be behind it: the window is closed
// then, and one closed at a page in between (a code just sent, an account to choose) can lose that step.
function landed(list, behind, signing, now = Date.now()) {
  const last = list[list.length - 1], site = (x) => { try { return siteOf(new URL(x.url).hostname); } catch (e) { return ''; } };
  if (!last || now - last.at < 1000 || !behind(last.url) || signing(last.url)) return false;
  return list.slice(0, -1).some((x) => signing(x.url) || (site(x) && site(x) !== site(last)));
}

const blocked = (b) => Object.assign(new Error(`macOS doesn’t let Pylon read ${b.name}’s sign-ins.`), { blocked: true });
// The site's rows, read from a copy of the file (Chrome keeps it open and locked).
async function rows(b, site) {
  site = siteOf(site);
  if (!site) return { rows: [], version: 0 };
  if (!b.fresh && !mayRead()) throw blocked(b);
  const src = path.join(profileDir(b), 'Cookies');
  if (!fs.existsSync(src)) return { rows: [], version: 0 };
  const dir = aside();
  try {
    try {
      for (const ext of ['', '-wal', '-journal']) if (fs.existsSync(src + ext)) fs.copyFileSync(src + ext, path.join(dir, 'Cookies' + ext));
    } catch (e) {
      // macOS's privacy protection: Pylon may not read another app's data until the user allows it.
      if (e.code === 'EPERM' || e.code === 'EACCES') throw blocked(b);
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
  const r = b.fresh ? { ok: true, out: 'mock_password' } : await run('/usr/bin/security', ['find-generic-password', '-w', '-s', b.keychain], { timeout: 120000 });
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

// The site's cookies as the browser itself reads them, from a copy of its file: rows as rows() gives,
// with their values open. Asked over a pipe, which nothing else on the Mac can listen to.
async function askBrowser(b, site) {
  site = siteOf(site);
  const dir = aside(), from = profileDir(b), to = path.join(dir, 'Default');
  let p = null, timer = null;
  try {
    fs.mkdirSync(to);
    for (const ext of ['', '-wal', '-journal']) if (fs.existsSync(path.join(from, 'Cookies' + ext))) fs.copyFileSync(path.join(from, 'Cookies' + ext), path.join(to, 'Cookies' + ext));
    try { fs.copyFileSync(path.join(b.dir, 'Local State'), path.join(dir, 'Local State')); } catch (e) { /* it makes one */ }
    // Only this site's. Those that last until the browser closes it would drop as it starts: they get
    // an end, to be told apart by after.
    const far = (Math.floor(Date.now() / 1000) + 11644473600 + 86400) * 1e6 + 424242;
    const cut = await run('/usr/bin/sqlite3', [path.join(to, 'Cookies'), `DELETE FROM cookies WHERE NOT (host_key = '${site}' OR host_key LIKE '%.${site}'); UPDATE cookies SET is_persistent = 1, has_expires = 1, expires_utc = ${far} WHERE is_persistent = 0 OR has_expires = 0;`]);
    if (!cut.ok) throw new Error(`Couldn’t read ${b.name}’s sign-ins: ${cut.err.trim().slice(0, 200)}`);
    p = spawn(path.join(appPath(b), 'Contents', 'MacOS', b.app), ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', ...(b.fresh ? ['--use-mock-keychain'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    const list = await new Promise((resolve, reject) => {
      const no = (why) => reject(new Error(`${b.name} didn’t hand its sign-in over${why ? ': ' + why : '.'}`));
      timer = setTimeout(() => no('it took too long'), 30000);
      p.once('error', (e) => no(e.message));
      p.once('exit', () => no('it closed'));
      p.stdio[3].on('error', () => {});
      let got = Buffer.alloc(0);
      p.stdio[4].on('data', (d) => {
        got = Buffer.concat([got, d]);
        for (let z; (z = got.indexOf(0)) >= 0;) {
          let m = null;
          try { m = JSON.parse(got.slice(0, z).toString('utf8')); } catch (e) { /* not for us */ }
          got = got.slice(z + 1);
          if (m && m.id === 1) { if (m.error) no(m.error.message); else resolve(m.result.cookies); }
        }
      });
      p.stdio[3].write(JSON.stringify({ id: 1, method: 'Storage.getCookies' }) + '\0');
    });
    const end = unix(far);
    return list.filter((c) => { const h = c.domain.replace(/^\./, ''); return h === site || h.endsWith('.' + site); })
      .map((c) => ({ host: c.domain, name: c.name, path: c.path, expires: c.session || Math.abs(c.expires - end) < 0.001 ? 0 : (c.expires + 11644473600) * 1e6, secure: c.secure, httpOnly: c.httpOnly, sameSite: { None: 0, Lax: 1, Strict: 2 }[c.sameSite], enc: '', value: c.value }));
  } finally {
    clearTimeout(timer);
    if (p && p.pid && p.exitCode === null && !p.signalCode) await new Promise((r) => { p.once('exit', r); p.kill('SIGKILL'); setTimeout(r, 3000); });
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* the Mac clears it */ }
  }
}

// Copies the site's cookies into an Electron session. Returns what happened, for the sign-in's
// trace: how many rows, copied, ended, undecryptable or refused (names and hosts, never values).
// on: still wanted? Asked last before the first is set: stopped by then, none is.
async function copy(b, site, ses, on) {
  const st = { rows: 0, copied: 0, expired: 0, badDecrypt: 0, refused: [], hosts: {}, version: 0, keyMs: 0 };
  let { rows: list, version } = await rows(b, site);
  st.rows = list.length; st.version = version;
  if (!list.length) return st;
  const t0 = Date.now();
  if (list.some((x) => x.enc && !x.enc.startsWith('763130'))) { list = await askBrowser(b, site); st.asked = list.length; } // not "v10"
  const k = list.some((x) => x.enc) ? await key(b) : null;
  st.keyMs = Date.now() - t0;
  if (on && !on()) { st.stopped = true; return st; }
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

module.exports = { pick, installed, open, reopen, trail, pagesIn, landed, samePage, told, fresh, settle, quiet, pidOf, done, doneAll, keepIn, mark, copy, siteOf, SHARED_SITES, decrypt, BROWSERS };
