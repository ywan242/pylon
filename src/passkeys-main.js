'use strict';
const fs = require('fs');
const path = require('path');
const { app, systemPreferences } = require('electron');
const { parseConnect, parseInvite } = require('./link');
const SCR = require('./screens');
// Handed in (main.js, give):
//   asks-main: prompt
//   ground: kindOf sendPages
//   main: apps vault
//   projects-main: products
//   share-main: connectPage
//   signin-main: signCards
//   sites-main: eachSession
//   window-main: touchId
let eachSession, products, apps, connectPage, prompt, kindOf, vault, sendPages, touchId, signCards;
function take(o) {
  ({ eachSession = eachSession, products = products, apps = apps, connectPage = connectPage, prompt = prompt, kindOf = kindOf,
    vault = vault, sendPages = sendPages, touchId = touchId, signCards = signCards } = o);
}

// Touch ID passkeys: on when scripts/make-app.sh signed the app for them (with a provisioning
// profile and the keychain group it names in webauthn.json). Passkeys made here are kept for this
// app on this Mac; a passkey kept elsewhere (iCloud, a phone, Chrome, a security key) can't be used.
function setUpPasskeys() {
  let group = '';
  try { group = JSON.parse(fs.readFileSync(path.join(process.resourcesPath, 'webauthn.json'), 'utf8')).keychainAccessGroup || ''; } catch (e) { return false; }
  if (!group || typeof app.configureWebAuthn !== 'function') return false;
  try {
    app.configureWebAuthn({ touchID: { keychainAccessGroup: group, promptReason: 'sign in to $1' } });
  } catch (e) { console.error('Touch ID passkeys:', e.message); return false; }
  return true;
}
// A website that wants the microphone, the camera or where you are asks you first, as in any
// browser (Electron would just say yes). The answer holds for that site until Pylon closes.
// An app's answer is its workspace's too: one of that name in another workspace asks for itself.
const said = new Map(); // site + what → true | false
const whatOf = (media) => (media.includes('video') ? (media.includes('audio') ? 'your camera and microphone' : 'your camera') : 'your microphone');
const tabOf = (wc) => { const S = SCR.all().find((x) => x.tabs && x.tabs.all().some((y) => y.wc === wc)); return { S, t: S && S.tabs.all().find((x) => x.wc === wc) }; };
function askUse({ S, t, site, key, does }, callback) {
  if (said.has(key)) { callback(said.get(key)); return; }
  S.run(() => prompt({ tab: t.id, type: 'approve', tone: 'needs', from: site, state: '', title: `Let ${site} ${does}?`, detail: '',
    buttons: [{ id: 'allow', label: 'Allow', primary: true }, { id: 'deny', label: 'Don’t allow' }] }, (c) => {
    if (c === 'allow' || c === 'deny') said.set(key, c === 'allow');
    callback(c === 'allow');
  }, 5 * 60 * 1000));
}
// The app a page is of: its name, and what its answers go by.
function appAt(S, wc, cmd) {
  const ws = apps ? (S || SCR.here).run(() => apps.wsOfPage(wc.session)) : '', x = ws && apps.rows(ws).find((y) => y.cmd === cmd);
  return { site: (x && x.name) || cmd, key: `app/${ws}/${cmd}` };
}
// An app's page on another Mac that uses this Pylon (there.js) wants that Mac's microphone or camera. → true | false
function mayUse(wc, media) {
  const { S, t } = tabOf(wc), m = /^app:\/\/([a-z0-9-]+)\//.exec(wc.getURL());
  if (!t || !m || !media.length) return Promise.resolve(false);
  const a = appAt(S, wc, m[1]), does = `use ${whatOf(media)}`;
  return new Promise((res) => askUse({ S, t, site: a.site, key: `${a.key}\n${does}\n${S.seat ? S.seat.id : ''}`, does }, res)); // (a yes for this Mac's isn't one for that one's)
}
function setUpSiteAsks() {
  eachSession((ses) => ses.setPermissionRequestHandler((wc, permission, callback, d) => {
    // Only Pylon's own pages use them unasked. What a project makes, and an app made here, say their name.
    const { S, t } = tabOf(wc);
    let site = '', key0 = '', own = false;
    for (const at of [d && d.securityOrigin, d && d.requestingUrl, wc.getURL()]) {
      let u;
      try { u = new URL(at); } catch (e) { continue; }
      if (/^https?:$/.test(u.protocol)) site = u.host;
      else if (u.protocol === 'made:') { const it = products().find(u.host); site = it ? it.x.name : 'This page'; key0 = it ? it.p.id + '/' + it.x.id : u.host; }
      else if (u.protocol === 'app:') { const a = appAt(S, wc, u.host); site = a.site; key0 = a.key; }
      else if (/^(browser|file|devtools):$/.test(u.protocol)) own = true;
      else continue;
      break;
    }
    const media = (d && d.mediaTypes) || [];
    const what = permission === 'geolocation' ? 'your location' : permission !== 'media' ? '' : whatOf(media);
    // “Open in Pylon” on a connect link's page opened here: not by way of macOS, which would let any page ask.
    if (permission === 'openExternal' && (parseConnect(d && d.externalURL) || parseInvite(d && d.externalURL))) { callback(false); connectPage(tabs.all().find((x) => x.wc === wc), d.externalURL, true); return; }
    // Another app on the Mac (zoommtg:, vscode:): only Pylon's own page itself opens one unasked.
    const out = permission === 'openExternal', top = !(d && d.isMainFrame === false);
    if (own && (!out || top)) { callback(true); return; }
    // A page no tab shows gets nothing: the user can't see who asks, and an earlier yes was for the tab.
    if (!t) { callback(false); return; }
    // (An app's page on another Mac: its copy here hears and sees nothing. It's asked for there: mayUse.)
    if (what && /^app\//.test(key0) && S.seat && !S.seat.agent) { callback(false); return; }
    if (!what && !out) { callback(true); return; }
    const other = out ? app.getApplicationNameForProtocol(String((d && d.externalURL) || '')).replace(/\.app$/, '') : '';
    if (out && !other) { callback(false); return; } // nothing here opens it
    if (!site) { if (!out) { callback(false); return; } site = 'this page'; }
    const does = out ? `open ${other}` : `use ${what}`, key = (key0 || site) + '\n' + does;
    askUse({ S, t, site, key, does }, callback);
  }));
}
// Several passkeys for one site: the user picks one, or none. With Pylon passkeys the user has
// just approved this site with Touch ID, so a single one is used without asking again.
function setUpPasskeyPicker(touchID) {
  eachSession((ses) => ses.on('select-webauthn-account', (e, d, callback) => {
    e.preventDefault();
    const accounts = d.accounts || [];
    if (!touchID && accounts.length === 1) { callback(accounts[0].credentialId); return; }
    let done = false;
    const finish = (id) => { if (!done) { done = true; callback(id); } };
    try {
      const on = tabs.active && kindOf(tabs.active) === 'web' ? tabs.active.id : '';
      prompt({ tab: on, type: 'approve', tone: 'needs', from: d.relyingPartyId || 'Passkey', state: '',
        title: `Which passkey for ${d.relyingPartyId}?`, detail: '',
        buttons: accounts.map((a, i) => ({ id: 'a' + i, label: a.displayName || a.name || `Passkey ${i + 1}`, primary: i === 0 })).concat([{ id: 'none', label: 'Cancel' }]),
      }, (choice) => { const m = /^a(\d+)$/.exec(choice || ''); finish(m ? accounts[Number(m[1])].credentialId : undefined); }, 2 * 60 * 1000);
    } catch (err) { finish(undefined); }
  }));
}

/* Pylon passkeys: kept in the vault, used through each tab's own authenticator (Chromium's
   virtual one, see tabs.js). The tab's authenticator is empty; when a page asks, Touch ID first,
   then only that site's passkeys go in, for that one request, and come out again when it ends.
   A passkey the site makes then is saved to the vault. Works without Apple's signing, since the
   keys are Pylon's own (like a password manager's passkeys), not iCloud Keychain's. */
const passkeyUse = new Map(); // tab id → { n, rpId, create, loaded: Set of credential ids, timer }
function asCredential(item) {
  const f = item.fields;
  return { credentialId: f.credentialId, isResidentCredential: true, rpId: item.site, privateKey: f.key, userHandle: f.userHandle || undefined, signCount: Number(f.signCount) || 0, userName: f.user || undefined, userDisplayName: f.displayName || undefined };
}
async function passkeyAuth(t) { return (t.authenticator && await t.authenticator) || ''; }
async function passkeyGo(t, m, ok) {
  try { await t.cdp('Runtime.evaluate', { expression: `window.__pylPasskeyGo && window.__pylPasskeyGo(${Number(m.n)}, ${ok ? 'true' : 'false'})`, contextId: m.context }); } catch (e) { /* the page went */ }
}
async function passkeyDone(t, n) {
  const use = passkeyUse.get(t.id);
  if (!use || (n !== undefined && use.n !== n)) return;
  passkeyUse.delete(t.id);
  clearTimeout(use.timer);
  const auth = await passkeyAuth(t);
  if (!auth) return;
  let creds = [];
  try { creds = (await t.cdp('WebAuthn.getCredentials', { authenticatorId: auth })).credentials || []; } catch (e) { /* tab gone */ }
  try {
    for (const c of creds) {
      const known = vault.passkeys(c.rpId).find((i) => i.fields.credentialId === c.credentialId);
      if (known) { if (String(c.signCount) !== known.fields.signCount) vault.update(known.id, { fields: { signCount: String(c.signCount) } }); vault.touch(known.id); }
      else if (use.create && c.rpId === use.rpId) {
        vault.add('passkey', { user: c.userName || use.user || '', credentialId: c.credentialId, userHandle: c.userHandle || '', displayName: c.userDisplayName || '', key: c.privateKey, signCount: String(c.signCount || 0) }, { site: c.rpId, title: c.rpId });
        sendPages('vault', vault.forUser());
      }
    }
  } catch (e) { console.error('Passkeys:', e.message); }
  try { await t.cdp('WebAuthn.clearCredentials', { authenticatorId: auth }); } catch (e) { /* tab gone */ }
}
async function pylonPasskey(t, m) {
  if (m.kind === 'done') return passkeyDone(t, m.n);
  const rpId = String(m.rpId || '').toLowerCase();
  const create = m.kind === 'create';
  const auth = await passkeyAuth(t);
  let have = [];
  try { have = vault.passkeys(rpId); } catch (e) { /* the vault can't open */ }
  if (!auth || !vault.available() || process.platform !== 'darwin' || (!create && !have.length)) { // (a server can't check that it's the user)
    await passkeyGo(t, m, false);
    passkeyCard(t, create ? 'create-unavailable' : 'none');
    return;
  }
  if (passkeyUse.has(t.id)) await passkeyDone(t);
  const site = rpId.replace(/^www\./, '');
  let ok = false;
  try {
    if (systemPreferences.canPromptTouchID()) { ok = await touchId(create ? `save a passkey for ${site}` : `sign in to ${site} with a passkey`, t.id); }
    else ok = await new Promise((res) => prompt({ tab: t.id, type: 'approve', tone: 'needs', from: site, state: '',
      title: create ? `Save a passkey for ${site}?` : `Sign in to ${site} with your passkey?`, detail: '',
      buttons: [{ id: 'yes', label: create ? 'Save passkey' : 'Sign in', primary: true }, { id: 'no', label: 'Cancel' }] }, (c) => res(c === 'yes'), 2 * 60 * 1000));
  } catch (e) { ok = false; }
  if (!ok) { await passkeyGo(t, m, false); return; }
  // The site's passkeys go in (for a new one too, so the site can see it already has one).
  const use = { n: m.n, rpId, create, user: m.user || '', timer: setTimeout(() => passkeyDone(t, m.n), 3 * 60 * 1000) };
  passkeyUse.set(t.id, use);
  for (const item of have) { try { await t.cdp('WebAuthn.addCredential', { authenticatorId: auth, credential: asCredential(item) }); } catch (e) { console.error('Passkey:', e.message); } }
  await passkeyGo(t, m, true);
}

// A page asked for a passkey and it can't be done here. Without Touch ID (tabs.js says no to the
// page at once), or with it when no passkey of this app answered. Said on its sign-in's card in the conversation
// when there is one; nothing is put over the page, which has its own other ways in (the user, 2026-12-29).
function passkeyCard(t, kind) {
  if (Date.now() - (t.passkeyAt || 0) < 30000) return;
  t.passkeyAt = Date.now();
  if (!/^create/.test(kind)) for (let x = t; x; x = x.opener) { const c = signCards.get(x.id); if (c) { x.passkeyAt = t.passkeyAt; c.passkey(); return; } }
}

module.exports = { take,
  setUpPasskeys, setUpSiteAsks, mayUse, setUpPasskeyPicker, pylonPasskey, passkeyCard };
