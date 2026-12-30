'use strict';
const { fromForm, guess, KINDS, hostOf } = require('./vault');
const { signInUrl } = require('./pylon');
const { ipcMain } = require('electron');
const { signsIn, nameIn } = require('./signed-as');
// Handed in (main.js, give):
//   ai-main: agentName
//   asks-main: prompt
//   ground: sendPages allTabs
//   main: vault settings pylon tools
//   signin-main: accountsOf
//   tabs-main: connOfTab
let vault, settings, accountsOf, connOfTab, prompt, agentName, sendPages, pylon, allTabs, tools;
function take(o) {
  ({ vault = vault, settings = settings, accountsOf = accountsOf, connOfTab = connOfTab, prompt = prompt, agentName = agentName,
    sendPages = sendPages, pylon = pylon, allTabs = allTabs, tools = tools } = o);
}

// Offering to save what was typed into a sign-in form, once it worked (see form-sent below).
const partial = new Map(); // host → { username, at }: the first step of a two-step sign-in
const offered = new Map(); // host+kind → time, so one form doesn't ask twice
function offerForm(host, fields, who, tab) {
  if (!vault.available()) return 'The vault needs the macOS Keychain, which isn’t available.';
  if (settings.get('vaultNever').includes(host)) return `The user turned off saving for ${host}.`;
  const offers = fromForm(fields);
  const name = fields.map((f) => ({ g: guess(f), v: f.value })).find((x) => (x.g === 'username' || x.g === 'email') && x.v);
  if (!offers.length && name && !fields.some((f) => f.type === 'password')) { partial.set(host, { username: name.v, at: Date.now() }); return 'Nothing to save yet.'; }
  const before = partial.get(host);
  for (const o of offers) if (o.kind === 'login' && !o.fields.username && before && Date.now() - before.at < 5 * 60 * 1000) o.fields.username = before.username;
  const asked = [];
  for (const o of offers) {
    let c;
    try { c = vault.consider(o, host); } catch (e) { return e.message; }
    const its = () => { if (o.kind === 'login' && tab) accountsOf().signedInWith(connOfTab(tab), host, o.fields.username); };
    if (!c) { its(); continue; }
    const key = host + o.kind;
    if (Date.now() - (offered.get(key) || 0) < 8000) continue;
    offered.set(key, Date.now());
    asked.push(KINDS[o.kind].name.toLowerCase());
    const rows = KINDS[o.kind].fields.filter(([k]) => o.fields[k]).map(([k, label, secret]) => ({ label, value: secret ? '•'.repeat(Math.min(12, Math.max(6, o.fields[k].length))) : o.fields[k] }));
    const title = c.update ? `Update the saved password for ${host}?` : o.kind === 'login' ? `Save your sign-in for ${host}?` : `Save this ${KINDS[o.kind].name.toLowerCase()} to your vault?`;
    prompt({
      tab: tab && tabs.get(tab.id) ? tab.id : '',
      type: 'save', tone: 'needs', from: who ? `${agentName(who)} asks · ${host}` : host, state: '', title, rows,
      detail: '',
      why: 'Kept in your Keychain. Agents never see it.',
      buttons: [{ id: 'save', label: c.update ? 'Update' : 'Save', primary: true }, { id: 'no', label: 'Not now' }, { id: 'never', label: 'Never here' }],
    }, (choice) => {
      if (choice === 'save') {
        try {
          if (c.update) vault.update(c.update, { fields: { password: o.fields.password } });
          else vault.add(o.kind, o.fields, { site: host });
          its();
          partial.delete(host);
          sendPages('vault', vault.forUser());
        } catch (e) { console.error(e); }
      } else if (choice === 'never') settings.set('vaultNever', settings.get('vaultNever').concat(host));
    }, 3 * 60 * 1000);
  }
  return asked.length ? `Asked the user whether to save: ${asked.join(', ')}. You won’t see the values.` : 'Nothing new to save.';
}
// A form was sent. Offer to save only once it worked: the password (or card number) box is gone,
// and for a password, the tab has also left the sign-in pages (a wrong password brings the box
// back; a code, passkey or account step comes next on the same sign-in pages). Checked as pages
// load and every few seconds; a password waits up to 5 minutes (a code takes time), a card 15 s.
// A form sent again (a second try) replaces the first, so only what worked is offered.
const pendingForms = new Map(); // tab id → { host, fields, timers }
const SENSITIVE = (f) => f.type === 'password' || /card.?num|cc.?num|cardnumber|cc-number/i.test(`${f.name} ${f.id} ${f.ac}`);
async function formGone(t, p) {
  if (t.wc.isDestroyed()) return false;
  const watch = p.fields.filter(SENSITIVE);
  const keys = (watch.length ? watch : p.fields).map((f) => ({ type: f.type, name: f.name, id: f.id }));
  const code = `(() => {
    const keys = ${JSON.stringify(keys)};
    const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const inputs = Array.from(document.querySelectorAll('input')).filter(shown);
    if (keys.some((k) => k.type === 'password') && inputs.some((el) => el.type === 'password')) return false;
    return !keys.some((k) => inputs.some((el) => (k.id && el.id === k.id) || (k.name && el.name === k.name)));
  })()`;
  try { return !!(await t.evalIsolated(code, 'pylon-forms')); } catch (e) { return false; }
}
function dropPending(id) {
  const p = pendingForms.get(id);
  if (p) for (const timer of p.timers) { clearTimeout(timer); clearInterval(timer); }
  pendingForms.delete(id);
}
async function formWorked(t, p) {
  if (!(await formGone(t, p))) return false;
  if (!p.fields.some((f) => f.type === 'password')) return true;
  if (t.wc.isDestroyed() || t.wc.isLoading() || signInUrl(t.wc.getURL())) return false;
  // Some sites keep the sign-in steps at an ordinary address: a password or code box still shown.
  try {
    return !(await t.evalIsolated(`Array.from(document.querySelectorAll('input')).some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (el.type === 'password' || el.autocomplete === 'one-time-code'); })`, 'pylon-forms'));
  } catch (e) { return false; }
}
async function checkPending(t, last) {
  const p = pendingForms.get(t.id);
  if (!p || p.checking) return;
  p.checking = true;
  let ok = false;
  try { ok = await formWorked(t, p); } finally { p.checking = false; }
  if (pendingForms.get(t.id) !== p) return; // a newer form was sent meanwhile
  if (ok && p.signs && t.signName) { const c = connOfTab(t); if (c && c.kind === 'web') pylon.signedInAs(c.id, t.signName); }
  if (ok) { dropPending(t.id); try { offerForm(p.host, p.fields, null, t); } catch (err) { console.error(err); } } else if (last) dropPending(t.id);
}
// A tab's very first page asks for its passkey help itself: the debugger, which gives it to every later one, comes too late for
// that one (src/tabs.js). None in manual mode, where nothing of Pylon's is in the page.
ipcMain.on('passkey-help', (e) => {
  const t = allTabs().find((x) => x.wc === e.sender);
  e.returnValue = t ? t.passkeyHelp() : '';
});
ipcMain.on('form-sent', (e, data) => {
  const t = tabs && tabs.all().find((x) => x.wc === e.sender);
  if (!t || t.isInternal() || !data || !Array.isArray(data.fields)) return;
  // Who signs in, for whether it's the same account as before (in a window the page opened too).
  // Only a form one signs in with, while a sign-in is waited for there or on a sign-in page: one inside the site has other people's names.
  const chain = []; for (let x = t; x && chain.length < 5; x = x.opener) chain.push(x);
  const signs = signsIn(data.fields) && (chain.some((x) => x.signing && !x.leftOff) || !!signInUrl(data.url || t.url)), name = signs ? nameIn(data.url || t.url, data.fields) : null;
  if (name) for (const x of chain) x.signName = Object.assign({ at: Date.now() }, name);
  if (!settings || !settings.get('vaultOffer')) return;
  const host = hostOf(data.url || t.url);
  if (!host) return;
  // A step after the password (a code, "trust this device") doesn't replace it: the password
  // still waits for the sign-in to finish.
  const waiting = pendingForms.get(t.id);
  if (waiting && waiting.fields.some((f) => f.type === 'password') && !data.fields.some((f) => f.type === 'password')) return;
  dropPending(t.id);
  const p = { host, fields: data.fields.slice(0, 60), timers: [] };
  pendingForms.set(t.id, p);
  const login = p.fields.some((f) => f.type === 'password');
  p.signs = signs && p.fields.some((f) => f.type === 'password' || f.pw);
  for (const ms of [1500, 4000, 8000]) p.timers.push(setTimeout(() => checkPending(t, false), ms));
  if (login) p.timers.push(setInterval(() => checkPending(t, false), 3000));
  p.timers.push(setTimeout(() => checkPending(t, true), login ? 5 * 60 * 1000 : 15000));
});
async function offerSave(t, refs, who) {
  const host = hostOf(t.url);
  if (!host) return 'This page isn’t a website, so there’s nothing to save.';
  const fields = await tools.inPage(t, `__cb.values(${JSON.stringify(Array.isArray(refs) ? refs : [])})`);
  if (!fields.length) return 'The fields on this page are empty.';
  return offerForm(host, fields, who || 'An agent', t);
}

module.exports = { take,
  pendingForms, checkPending, offerSave };
