'use strict';
// “Continue with Google” for Pylon itself: the user's Google name and email address, nothing else (docs/CONNECTIONS.md,
// "Your Google name"). Gmail, Calendar and websites have sign-ins of their own and don't come by here.
// Google's sign-in for installed apps (code flow with PKCE), in the user's own browser: Google refuses it in an app's.
// The answer is a link of this client's own scheme, which macOS brings to Pylon (share-main.js, open-url → took).
// Name and address are read from that one answer and its tokens dropped. They're kept in a file of this Mac; agents sign up for
// services with them (pyl email). No log or report has them: what's told there is only how it went. Pages and agents get
// them together with the email's own sign-in (mail-main.js, googleView), which is only for the mail itself.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, shell, net } = require('electron');
const KEEP = require('./keep');
const { HERE } = require('./where');

// The client in Google's console is of the kind iOS, which is Google's for Mac apps too, and has no secret. Its ID is in
// package.json (googleClient), where scripts/make-app.sh reads it as well: the app's Info.plist has to name the scheme.
const CLIENT = String(require('../package.json').googleClient || '');
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth', TOKEN = 'https://oauth2.googleapis.com/token';
const ISS = ['https://accounts.google.com', 'accounts.google.com'];
const WAIT = 10 * 60000; // A browser page that's closed tells nobody: after this it's over by itself.
const FAULTS = {
  refused: 'Cancelled in the browser. Nothing was saved.',
  late: 'Nothing came back from Google. Try again.',
  browser: 'Your browser didn’t open. Try again.',
  offline: 'Pylon couldn’t reach Google. Check your internet connection and try again.',
  unsaved: `Pylon couldn’t save your name and address on ${HERE}. Is its disk full?`,
  wrong: 'Google’s answer wasn’t right, so Pylon didn’t use it. Try again.',
};

const file = () => path.join(app.getPath('userData'), 'google-id.json');
// A test copy's pretend Google: { client, auth, token }.
const test = !!(process.env.PYLON_TEST_COPY === '1' && process.env.PYLON_DATA_DIR);
function google() {
  if (test) try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'test-google-id.json'), 'utf8')); } catch (e) { /* none */ }
  return { client: CLIENT, auth: AUTH, token: TOKEN };
}
const schemeOf = (client) => client.split('.').reverse().join('.');
// Can the answer come back? An app made before this, or run from its source, doesn't have the scheme.
let named = null;
function comes(client) {
  if (test) return true;
  if (named === null) try { named = fs.readFileSync(path.resolve(process.execPath, '..', '..', 'Info.plist')).includes(schemeOf(client)); } catch (e) { named = false; }
  return named;
}

// (Not KEEP.readJson: of a damaged file it prints some of what's in it.)
function kept() { try { const v = JSON.parse(fs.readFileSync(file(), 'utf8')); return v && typeof v.address === 'string' ? v : null; } catch (e) { return null; } }
let o = { settings: null, tell() {}, log() {} }; // tell: it changed; log(how)
const setUp = (x) => { o = x; };
let now = null;  // the sign-in that goes on: { url, back, state, nonce, verifier, client, token, step, timer }
let fault = '';  // how the last one ended, if not well

// → { ready, step, fault }. ready: false when it isn't set up in this Pylon. step: '', 'waiting' (for the user, in their browser) or 'checking'.
function state() {
  const g = google();
  return { ready: !!g.client && comes(g.client), step: now ? now.step : '', fault: fault && FAULTS[fault] };
}
// Who it is: { name, address }, or null.
function who() { const k = kept(); return k && { name: k.name || '', address: k.address }; }

function end(how) {
  const x = now;
  if (!x) return;
  clearTimeout(x.timer);
  now = null; fault = FAULTS[how] ? how : '';
  o.log(how);
  o.tell();
}
// Begun while one waits: the same one, its page opened again.
async function begin() {
  if (!state().ready) return state();
  if (!now) {
    const g = google(), r = () => crypto.randomBytes(32).toString('base64url');
    const x = now = { state: r(), nonce: r(), verifier: r(), client: g.client, token: g.token, step: 'waiting' };
    x.back = `${schemeOf(g.client)}:/oauth2redirect`;
    x.url = `${g.auth}?${new URLSearchParams({ client_id: g.client, redirect_uri: x.back, response_type: 'code', scope: 'openid email profile', state: x.state, nonce: x.nonce,
      code_challenge: crypto.createHash('sha256').update(x.verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' })}`;
    x.timer = setTimeout(() => { if (now === x && x.step === 'waiting') end('late'); }, WAIT);
    x.timer.unref();
    fault = '';
    o.tell();
  }
  const x = now;
  if (!test) app.setAsDefaultProtocolClient(schemeOf(x.client)); // (of two Pylons on this Mac, the answer goes to where it was pressed last)
  if (x.step === 'waiting') try { await shell.openExternal(x.url); } catch (e) { if (now === x && x.step === 'waiting') end('browser'); }
  return state();
}
function cancel() { end('cancelled'); fault = ''; return state(); }
// Signed out: both forgotten, and “Your name” too while it's still the one Google gave.
function out() {
  end('cancelled'); fault = '';
  const k = kept();
  try { fs.unlinkSync(file()); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (k && k.filled && o.settings.get('yourName') === k.filled) o.settings.set('yourName', '');
  o.log('signed out'); o.tell();
  return state();
}

// A link macOS brought to Pylon. → true: it was Google's answer (or made to look like it), and nobody else's.
function took(url) {
  const g = google(), own = g.client && schemeOf(g.client) + ':';
  if (!own || !String(url).toLowerCase().startsWith(own.toLowerCase())) return false;
  const q = new URLSearchParams(String(url).split('#')[0].split('?').slice(1).join('?')), x = now;
  // Any page can open such a link. One without this sign-in's state changes nothing: the real answer may still come.
  if (!x || x.step !== 'waiting' || q.get('state') !== x.state) return true;
  if (q.get('error')) end(q.get('error') === 'access_denied' ? 'refused' : 'wrong');
  else if (!q.get('code')) end('wrong');
  else { x.step = 'checking'; o.tell(); finish(x, q.get('code')); }
  return true;
}
async function finish(x, code) {
  let how = 'offline';
  try {
    const r = await net.fetch(x.token, { method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000), headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: x.client, code, code_verifier: x.verifier, redirect_uri: x.back, grant_type: 'authorization_code' }).toString() });
    how = r.status >= 500 ? 'offline' : 'wrong';
    const it = r.ok ? read((await r.json()).id_token, x) : null;
    if (now !== x) return; // (cancelled meanwhile)
    if (it) { how = 'unsaved'; keep(it); how = 'signed in'; }
  } catch (e) { /* how says it: the error's own words could hold what was sent */ }
  if (now === x) end(how);
}
// Who it is, or null. It comes straight from Google over HTTPS, so its signature needn't be checked (Google's own rule); what it says does.
function read(token, x) {
  const c = JSON.parse(Buffer.from(String(token).split('.')[1] || '', 'base64url').toString('utf8'));
  const flat = (s, n) => (typeof s === 'string' ? s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, n) : '');
  if (c.aud !== x.client || !ISS.includes(c.iss) || c.nonce !== x.nonce || !(c.exp * 1000 > Date.now() - 5 * 60000)) return null; // (five minutes: a Mac's clock that's off)
  if (String(c.email_verified) !== 'true' || !/^[^\s@]+@[^\s@]+$/.test(c.email || '')) return null;
  return { name: flat(c.name, 100), address: flat(c.email, 254).toLowerCase() };
}
// “Your name” is filled only when it's empty, or still what Google gave for the account before.
function keep(who) {
  const settings = o.settings;
  const was = kept(), mine = settings.get('yourName');
  let filled = '';
  if (who.name && (!mine || (was && was.filled === mine))) { settings.set('yourName', who.name); filled = settings.get('yourName'); }
  try { KEEP.writeJson(file(), { name: who.name, address: who.address, filled }, { mode: 0o600 }); } catch (e) { if (filled) settings.set('yourName', mine || ''); throw e; }
}

module.exports = { setUp, state, who, begin, cancel, out, took };
