'use strict';
const { wsOf, isEssential, serverAt } = require('./connections');
const { hostOf } = require('./vault');
const SV = require('./services');
const { PARTITION } = require('./tabs');
const { session, app } = require('electron');
const { execFile } = require('child_process');
const AS = require('./assistant');
const { hang: HANG } = require('./terminal');
const SCR = require('./screens');
const KEYSITE = require('./key-site');
const { titleOf } = require('./settingup');
const { nameTask } = require('./claude');
const { asksPassword } = require('./signed-out');
const { placesOf } = require('./mail-box');
const fs = require('fs');
// Handed in (main.js, give):
//   agents-main: deleteTask
//   asks-main: calledOff signWaits askShown asks
//   commands-main: pylContext
//   ground: HOME pushState wsNow sendPages allTabs param kindOf wsOfTask trace cmdScope taskName AGENT_LABEL
//   hooks-main: hookName hookAgent
//   mail-main: mailNow
//   main: apps conns workspaces pylon vault watchWaits settings settingUp
//   messages-main: fromOf messageFor replyTask
//   paykey-main: keyWaits payWaits
//   run-main: runTask
//   shelf-main: openFiles
//   signin-main: accountsOf
//   sites-main: ensureWebTab looksSignedIn homeFrom learnIcon look
//   tabs-main: openPage connOfTab along openTask
//   taskview-main: taskUses
//   terminal-main: checkSsh adoptKey terms keysToTerm sshConnect termFor sshPassword sshKey
//   workspaces-main: bundle usable switchWs
let apps, conns, openFiles, openPage, HOME, workspaces, pushState, bundle, wsNow, hookName, hookAgent, ensureWebTab, pylon,
  looksSignedIn, homeFrom, checkSsh, vault, accountsOf, adoptKey, learnIcon, sendPages, allTabs, mailNow, terms, param, kindOf,
  connOfTab, watchWaits, deleteTask, settings, fromOf, wsOfTask, settingUp, runTask, messageFor, trace, pylContext, calledOff,
  cmdScope, signWaits, keysToTerm, along, openTask, usable, replyTask, sshConnect, switchWs, termFor, askShown, asks, keyWaits,
  payWaits, taskUses, taskName, AGENT_LABEL, sshPassword, look, sshKey;
function take(o) {
  ({ apps = apps, conns = conns, openFiles = openFiles, openPage = openPage, HOME = HOME, workspaces = workspaces,
    pushState = pushState, bundle = bundle, wsNow = wsNow, hookName = hookName, hookAgent = hookAgent,
    ensureWebTab = ensureWebTab, pylon = pylon, looksSignedIn = looksSignedIn, homeFrom = homeFrom, checkSsh = checkSsh,
    vault = vault, accountsOf = accountsOf, adoptKey = adoptKey, learnIcon = learnIcon, sendPages = sendPages, allTabs = allTabs,
    mailNow = mailNow, terms = terms, param = param, kindOf = kindOf, connOfTab = connOfTab, watchWaits = watchWaits,
    deleteTask = deleteTask, settings = settings, fromOf = fromOf, wsOfTask = wsOfTask, settingUp = settingUp, runTask = runTask,
    messageFor = messageFor, trace = trace, pylContext = pylContext, calledOff = calledOff, cmdScope = cmdScope,
    signWaits = signWaits, keysToTerm = keysToTerm, along = along, openTask = openTask, usable = usable, replyTask = replyTask,
    sshConnect = sshConnect, switchWs = switchWs, termFor = termFor, askShown = askShown, asks = asks, keyWaits = keyWaits,
    payWaits = payWaits, taskUses = taskUses, taskName = taskName, AGENT_LABEL = AGENT_LABEL, sshPassword = sshPassword,
    look = look, sshKey = sshKey } = o);
}

const openConn = (id) => { if (/^app:/.test(String(id)) && apps) return apps.openApp(String(id).slice(4)); const c = conns.get(id); if (c && c.kind === 'app' && c.app === 'files') return openFiles(); if (c && c.kind === 'app' && c.app === 'builder') return openPage(HOME + '?view=apps'); return openPage(c && c.kind === 'app' ? `browser://${c.app}/?id=${encodeURIComponent(id)}` : `browser://connection/?id=${encodeURIComponent(id)}`); };
/* ---------- Dashboards ---------- */
// Tiles agents make; Pylon refreshes the kept ones on their schedule while their dashboard is open.
// The sidebar's Add to / Move to: add: workspaces to put them in, remove: ones to take them out of.
// Says which changed, so Undo puts back only those; a connection that would be in no workspace stays.
function connsWs(a) {
  const ids = (Array.isArray(a.ids) ? a.ids : []).map(String);
  const add = (a.add || []).map(String).filter((w) => workspaces.get(w)), remove = (a.remove || []).map(String);
  const out = { added: [], removed: [], kept: [] };
  for (const id of ids) {
    const c = conns.get(id);
    if (!c || c.kind === 'app') continue;
    const now = wsOf(c);
    const all = Array.from(new Set(now.concat(add)));
    let next = all.filter((w) => !remove.includes(w));
    if (!next.length) { out.kept.push(c.name); next = all; }
    if (add.some((w) => !now.includes(w))) out.added.push(id);
    if (now.some((w) => !next.includes(w))) out.removed.push(id);
    if (next.join() !== now.join()) conns.update(id, { ws: next });
  }
  pushState();
  return out;
}
// What stops working in a workspace when these connections leave it: its dashboards' tiles, its
// hooks and its Pylon apps that use them.
function connsWsCheck(a) {
  const ids = new Set((Array.isArray(a.ids) ? a.ids : []).map(String));
  const B = bundle(String(a.from || wsNow()));
  const names = (list) => [...new Set(list.map((id) => (conns.get(id) || {}).name || id))].join(', ');
  const out = [];
  try {
    for (const d of B.dashboards.list()) {
      const hit = B.dashboards.meta(d.item).tiles.filter((t) => t.src && t.src.kind === 'script' && (t.src.conns || []).some((c) => ids.has(c)));
      if (hit.length) out.push({ kind: 'dashboard', name: d.title, what: `${hit.length === 1 ? 'Its tile' : `${hit.length} tiles:`} ${hit.slice(0, 3).map((t) => `“${t.title}”`).join(', ')}${hit.length > 3 ? '…' : ''} read${hit.length === 1 ? 's' : ''} ${names(hit.flatMap((t) => t.src.conns.filter((c) => ids.has(c))))}` });
    }
  } catch (e) { /* no dashboards */ }
  for (const id of ids) for (const t of B.hooks.listening(id)) out.push({ kind: 'hook', name: hookName(t), what: `${(conns.task(hookAgent(t)) || {}).name || 'An agent'}'s hook on ${names([id])}` });
  try {
    for (const x of B.apps.list()) {
      const roles = (B.apps.local(x.cmd) || {}).roles || {};
      const used = Object.values(roles).map(String).filter((c) => ids.has(c));
      if (used.length) out.push({ kind: 'app', name: x.name, what: `Its functions use ${names(used)}` });
    }
  } catch (e) { /* no apps */ }
  return { breaks: out };
}

async function connCheck(c) {
  if (c.kind === 'web') {
    // Signed in means its signed-in page opens and asks for no password. A site never seen signed in can't be called so.
    const t = await ensureWebTab(c);
    if (c.home && hostOf(t.url) !== hostOf(c.home)) { t.wc.loadURL(c.home).catch(() => {}); await new Promise((r) => setTimeout(r, 300)); await t.waitLoad(20000); }
    const ok = !(await asksPassword(t));
    if (ok && !c.home && (await looksSignedIn(t))) { homeFrom(t, c); return null; }
    conns.setState(c.id, !ok ? { state: 'needs', note: 'Needs you to sign in' } : c.home ? { state: 'ok', note: 'Signed in' } : { state: '', note: 'Not signed in yet' });
  } else if (c.kind === 'api') {
    // A client ID and secret: getting a token is the check.
    if (!c.testPath && c.auth.type === 'client' && c.secretId) {
      try { await pylon.renewToken(c.id); conns.setState(c.id, { state: 'ok', note: 'Token works' }); return null; }
      catch (e) { conns.setState(c.id, { state: 'needs', note: 'Client ID or secret refused' }); return e.message; }
    }
    if (!c.testPath) { conns.setState(c.id, c.secretId || c.auth.type === 'none' ? { state: 'ok', note: 'Token saved' } : { state: 'needs', note: 'No token yet' }); return null; }
    const r = await pylon.command(['api', c.id, 'GET', c.testPath], { who: 'You', onWait() {}, onResume() {} });
    return r.out.split('\n')[0];
  } else {
    const open = await pylon.sessionOpen(c);
    if (open) conns.setState(c.id, { state: 'ok', note: 'Session open' });
    else return (await checkSsh(c)).note;
  }
  return null;
}
// An API connection's secret, kept in the vault.
function apiSecret(spec, name) {
  const type = spec.authType || 'bearer';
  if (type === 'none') return '';
  if (type === 'basic' || type === 'aws' || type === 'client') { if (!spec.username) return ''; return vault.add('login', { username: spec.username, password: spec.password || '' }, { site: hostOf(spec.baseUrl), title: name + (type === 'aws' ? ' (AWS access key)' : type === 'client' ? ' (client ID and secret)' : ' (API)') }).id; }
  if (!spec.token) return '';
  return vault.add('token', { value: spec.token }, { site: hostOf(spec.baseUrl), title: name + ' token' }).id;
}
async function connAdd(spec) {
  const s = Object.assign({}, spec, { ws: [wsNow()] });
  if (s.kind === 'api') {
    if (s.authType === 'client' && !/^https?:\/\//i.test(String(s.tokenUrl || ''))) throw new Error('Give the token address, where tokens come from.');
    if (s.authType !== 'none' && !vault.available()) throw new Error('Keeping a token needs the macOS Keychain, which isn’t available.');
    // Its name, when none was given, is worked out as it's added: its address's host until then.
    s.secretId = apiSecret(s, s.name || hostOf(s.baseUrl));
  }
  delete s.token; delete s.password; delete s.username;
  if (s.kind === 'web') { const a = accountsOf().choose(s.url, { ws: wsNow(), said: s.account }); if (a) s.store = a.store; }
  delete s.account;
  if (s.kind === 'ssh') { serverAt(s); adoptKey(s); }
  let c;
  try { c = conns.add(s); } catch (e) { dropSecret(s.secretId); throw e; } // (an address that isn't one: its key isn't left in the vault)
  if (c.kind === 'ssh' && !spec.setup) checkSsh(c).catch((e) => console.error('SSH check:', e.message)); // (set up: signed in to at once, which tells the same)
  if (c.kind !== 'ssh') learnIcon(c, '').catch(() => {});
  if (!spec.setup) {
    pushState();
    openConn(c.id);
    if (c.kind !== 'ssh') connCheck(c).catch(() => {});
    return c;
  }
  setUp(c);
  openConn(c.id);
  return c;
}
// connection.json as edited: what's right is applied, the rest is put back as it was (the file is
// written again from the connection), so what the file says is always what Pylon has.
function applyConnInfo(id, d) {
  const c = conns.get(id);
  if (!c || c.kind === 'app' || !d) return;
  try { if (typeof d.name === 'string' && d.name.trim() && d.name.trim() !== c.name) renameConn(c.id, d.name); } catch (e) { console.error('connection.json of', id + ':', e.message); }
  const patch = {};
  if (typeof d.about === 'string' && d.about.trim().slice(0, 300) !== (c.about || '')) patch.about = d.about.trim().slice(0, 300);
  if (Array.isArray(d.workspaces)) {
    const all = workspaces.list();
    const ws = Array.from(new Set(d.workspaces.map((x) => { const v = String(x).trim().toLowerCase(); const w = all.find((y) => y.id === v || y.name.toLowerCase() === v); return w && w.id; }).filter(Boolean)));
    if (ws.length && ws.join() !== wsOf(c).join()) patch.ws = ws;
  }
  const mail = placesOf(d.mail);
  if (mail.join() !== (c.mail || []).join()) patch.mail = mail;
  if (Object.keys(patch).length) conns.update(c.id, patch); else conns.writeInfos();
  pushState();
}
function renameConn(id, raw) {
  const c = conns.get(id);
  if (!c || c.kind === 'app') return null;
  const name = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) throw new Error('Give it a name.');
  const other = conns.list().find((x) => x.id !== c.id && x.name.toLowerCase() === name.toLowerCase());
  if (other) throw new Error(`There’s already a connection named ${other.name}.`);
  conns.update(c.id, { name });
  pushState();
  sendPages('tasks', null);
  return c;
}

// A website's sign-in goes with its connection: its cookies and what its pages kept, so adding it again
// starts from nothing. Not while another connection is on the same site; nor Google's, which is the sign-in
// to other sites (and the user's email) too.
function signOutOf(c) {
  const at = (u) => SV.siteOf(u) || hostOf(u); // (an address by number has no site: itself)
  const site = at(c.url), part = c.partition || PARTITION, ses = session.fromPartition(part);
  if (!site || site === 'google.com' || conns.list().some((x) => x.id !== c.id && x.kind === 'web' && (x.partition || PARTITION) === part && at(x.url) === site)) return;
  ses.cookies.get({}).then(async (all) => {
    const hosts = new Set([hostOf(c.url), site, 'www.' + site].concat((c.hosts || []).filter((h) => at('https://' + h) === site)));
    for (const k of all) {
      const h = String(k.domain || '').replace(/^\./, '');
      if (at('https://' + h) !== site) continue;
      hosts.add(h);
      await ses.cookies.remove(`http${k.secure ? 's' : ''}://${h}${k.path || '/'}`, k.name).catch(() => {});
    }
    const origins = new Set([...hosts].filter(Boolean).map((h) => 'https://' + h));
    try { origins.add(new URL(c.url).origin); } catch (e) { /* none */ }
    for (const o of origins) await ses.clearStorageData({ origin: o }).catch(() => {});
    // A page of it still open would go on showing what it did, signed in.
    for (const x of allTabs()) if ((x.partition || PARTITION) === part) if (!x.wc.isDestroyed() && /^https?:/.test(x.wc.getURL()) && at(x.wc.getURL()) === site) x.wc.reload();
  }).catch((e) => console.error('Signing out of', site, e.message));
}
// Google's sign-in went with its last connection (src/email.js): what its pages kept goes too, and one still open shows it.
function googleGone(c) {
  const ses = session.fromPartition(PARTITION), open = allTabs().filter((x) => (x.partition || PARTITION) === PARTITION && !x.wc.isDestroyed() && /^https?:/.test(x.wc.getURL()) && mailNow().isGoogle(hostOf(x.wc.getURL())));
  const origins = new Set(open.map((x) => new URL(x.wc.getURL()).origin).concat('https://accounts.google.com'));
  try { origins.add(new URL(c.url).origin); } catch (e) { /* none */ }
  Promise.all([...origins].map((origin) => ses.clearStorageData({ origin }).catch(() => {}))).then(() => { for (const x of open) if (!x.wc.isDestroyed()) x.wc.reload(); });
}
// Removing a connection (from its page, or an agent's pyl remove the user approved): its sign-in or
// token goes, a server's key or password stays in the vault, its pages close, its memo is set aside (<id>.md.removed).
// slip: an agent takes back what it only just added: the user's own sign-in to the site stays.
function removeConn(id, keep, by, slip) {
  const c = conns.get(id);
  if (!c || isEssential(c)) return false;
  if (c.kind === 'ssh') { endSsh(c); terms.delete(id); }
  for (const x of allTabs()) if (x !== keep && /^browser:\/\/(connection|term|memo)/.test(x.wc.getURL()) && param(x, 'id') === id) x.mgr.close(x.id);
  // Others are in its store (another account's Gmail and Calendar): only its own pages close, and the account stays.
  const shares = !!c.partition && conns.list().some((x) => x.id !== id && x.partition === c.partition), its = shares ? allTabs().filter((x) => x !== keep && kindOf(x) === 'web' && connOfTab(x) === c) : [];
  for (const x of its) x.mgr.close(x.id);
  for (const x of allTabs()) { if (x.conn === id) { x.conn = ''; x.agentTab = false; } if (x.src === id) x.src = ''; }
  // Another account's own cookie store: its pages close, and what it kept goes.
  if (c.partition && !shares) {
    for (const x of allTabs()) if (x !== keep && x.partition === c.partition) x.mgr.close(x.id);
    session.fromPartition(c.partition).clearStorageData().catch(() => {});
    session.fromPartition(c.partition).clearCache().catch(() => {});
  }
  else if (c.kind === 'web' && !slip) signOutOf(c);
  pylon.forget(id);
  // The task that was setting it up has nothing left to do: it stops, and goes to the archive (when
  // it removed the connection itself, once it has said so: the end of its turn).
  const t = c.setup && conns.task(c.setup.task);
  if (mailNow()) mailNow().gone(c);
  conns.remove(id);
  if (watchWaits) watchWaits.gone(id);
  if (mailNow() && !slip) mailNow().left(c).then((out) => { if (out) googleGone(c); }).catch((e) => console.error('Signing out of Google:', e.message));
  if (t && t.setup && t.connId === id && !t.archived && t.id !== by) deleteTask(t.id);
  dropSecret(c.secretId);
  pushState();
  return true;
}
// An SSH host's session ends and its terminal closes: a session left open would be the next
// connection's, one that gets the same name.
async function endSsh(c) {
  const tm = terms.get(c.id);
  if (tm && tm.proc) tm.proc.kill(HANG);
  await new Promise((r) => execFile('/usr/bin/ssh', ['-S', pylon.sockOf(c), '-O', 'exit', ...pylon.sshTo(c)], { timeout: 8000 }, () => r()));
}
// A key no connection uses any more goes from the vault; one another still uses stays.
function dropSecret(sid) {
  if (!sid || conns.list().some((c) => c.secretId === sid)) return;
  try { vault.remove(sid); } catch (e) { /* gone */ }
}
// Set it up: a task like any other, whose prompt is written for the user. The connection's page says
// who is at it (src/settingup.js); a click there opens the conversation. more: what the user asked
// for on that page, when there's no conversation to carry on.
// from: the task that needs it (pyl connect): its result goes back to that one, which goes on. said: what that one
// wrote: { use: what it's needed for, whole; had: the connection had a use already; name: what to call the job }.
function setUp(c, more, { ws, from, said } = {}) {
  const lower = (x) => (/^[A-Z][a-z]/.test(x) ? x[0].toLowerCase() + x.slice(1) : x);
  const given = said ? String(said.name || '').replace(/\s+/g, ' ').trim().slice(0, 80) : '', name = said ? given || titleOf(said.use) : `Set up ${c.name}`;
  if (said && said.had) more = `Needed now: ${said.use}`;
  const use = said ? said.use : c.usedFor, long = !!use && /\n/.test(use);
  const task = conns.addTask({ connId: c.id, setup: true, name, agent: settings.get('agent'), ws: ws || wsNow(),
    prompt: `Set up ${c.name}${use && !more && !long ? ' for ' + lower(use).replace(/[.\s]+$/, '') : ''}.${more ? ' ' + more : long ? '\n\n' + use : ''}` });
  if (said) conns.updateTask(task.id, { titled: true }); // (its name says more than the address: src/settingup.js)
  if (said && !given) nameTask(said.use).then((n) => { const t = conns.task(task.id); if (n && t && t.name === name) { conns.updateTask(t.id, { name: n }); pushState(); } }).catch(() => {}); // (as any task's: ground.js)
  if (from) conns.updateTask(task.id, { from: fromOf(from) });
  if (from && from.assistant) conns.updateTask(from.id, { gave: AS.giveTo(task.id, from.reach || wsOfTask(from), from.gave) }); // (as agentNewTask)
  settingUp.begin(c, task.id);
  runTask(task, from ? messageFor(fromOf(from), task.prompt) : task.prompt, true);
  // (A website an agent asked for: it may need no sign-in, or a new account. The one that sets it up reads the page, and says.)
  if ((c.kind === 'ssh' || (c.kind === 'web' && !from)) && !more) signInAtOnce(c, task, !from);
  if (c.kind === 'api' && !more) keySiteAtOnce(c, task, !from).catch((e) => trace('sign-in ' + c.id, 'its website', e.message));
  pushState();
  return task;
}
// Its sign-in page at once (a server: Pylon signs in, and its terminal comes when it asks for something). Still on the page of the connection they just added: the conversation comes, with the
// sign-in beside it. door: also from its front page (added by the user: a website is added to be signed in to; one an
// agent asked for may need none, and that agent finds out).
// added: the connection they added, when that's another (an API, whose key is made on this website).
function signInAtOnce(c, task, door, added = c) {
  const ac = new AbortController(), ctx = Object.assign(pylContext({ task: task.id }), { signal: ac.signal, noLook: true, gone: () => off() });
  const off = () => { const t = conns.task(task.id); return !t || t.archived || !conns.get(c.id) || calledOff(task.id); };
  const look = setInterval(() => { if (off()) ac.abort(); }, 1500);
  const scope = { prompts: new Set(), task: task.id, trigger: '' };
  SCR.outside(() => cmdScope.run(scope, () => (c.kind === 'ssh' ? pylon.serverFirst : pylon.signInFirst)(c, ctx, { door, there: () => {
    if (off()) return false; // (Stop pressed since the last look: nothing comes forward)
    // (On each screen that's there, a device's too. Not an agent's doing, which leaves the screen as it is: their own “+” leads here.)
    if (door && added) cmdScope.exit(() => { for (const S of SCR.open()) comeForward(S, added, c, task.id, off); });
    return true;
  } }))).catch((e) => trace('sign-in ' + c.id, 'not at once', e.message)).finally(() => clearInterval(look));
}
// The conversation, for one still on the page of the connection they added. Not while they're filling something in there: the
// letters would go on in the message box, a password too. That page says it needs them (its box); it comes once they're done: free
// for a second, as nothing is open on the way from one box to the next. site: what is signed in to, that one or the website its key is made on.
async function comeForward(S, c, site, taskId, off) {
  const from = Date.now(); // (its card is there a moment after this begins)
  for (let waited = false, free = 0; ; waited = true) { // free: since when, once it was busy
    const on = S.run(() => tabs && tabs.active);
    if (off() || !on || on.wc.isDestroyed() || kindOf(on) !== 'connection' || param(on, 'id') !== c.id) return;
    if (waited && ((!signWaits.has(taskId) && Date.now() - from > 1000) || (conns.get(site.id) || {}).state === 'ok' || (site !== c && (conns.get(c.id) || {}).secretId))) return; // in meanwhile, its key given there, or stopped
    // (loading: nothing is filled in yet)
    const busy = !on.wc.isLoading() && await on.wc.executeJavaScript('atIt()').catch(() => false);
    if (busy) free = 0; else if (waited && !free) free = Date.now();
    if (!busy && (!waited || Date.now() - free >= 1000)) {
      if (S.run(() => tabs.active) === on && !off()) S.run(() => { if (c.kind === 'ssh') keysToTerm(S, c, taskId, on); along(on, () => openTask(taskId)); });
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}
// An API without its key: the key is made on the service's website, so that one's sign-in comes at once too. The one
// there is, or a new one (src/key-site.js), which this setup has as if its agent had added it. Left to the agent: a key
// in the vault that may fit, several accounts of the site, a website that can't be told from the address.
async function keySiteAtOnce(c, task, door) { // door: from their own “+”; asked for by an agent, only the website is added
  if (c.secretId || !['bearer', 'header', 'client'].includes((c.auth || {}).type)) return;
  const site = SV.serviceOf(c, conns.list()), ws = wsOfTask(task), at = KEYSITE.frontOf(c.baseUrl), own = KEYSITE.isOwn(at);
  const theirs = () => conns.list().filter((x) => x.id !== c.id && SV.serviceOf(x, conns.list()) === site);
  const websites = () => theirs().filter((x) => x.kind === 'web' && (!own || hostOf(x.url) === hostOf(at))); // (another customer's, on the same domain, isn't it)
  if (!at || theirs().some((x) => x.kind === 'api' && x.secretId) || (vault.available() && vault.load().some((i) => i.kind === 'token' && KEYSITE.names(i.title, site)))) return;
  const front = websites().length ? '' : await KEYSITE.find(c.baseUrl, { fetch, agent: app.userAgentFallback });
  if (!conns.get(c.id) || conns.get(c.id).secretId || calledOff(task.id)) return; // (removed, given its key, or stopped meanwhile)
  const webs = websites(); // (the agent may have added it meanwhile)
  let web = webs[0];
  if (webs.length > 1 || (web && !usable(web, { task: task.id }))) return; // (the user can have turned it off for this agent)
  if (!web) {
    if (!front || accountsOf().choose(front, { ws })) return; // (one of several Google accounts: the agent says which)
    web = conns.add({ kind: 'web', url: front, name: own ? '' : SV.defaultName(site), usedFor: `Where the key of ${c.name} is made`, ws: [ws] });
    learnIcon(web, '').catch(() => {});
    pylon.addedBy(web.id, task.id);
    settingUp.begin(web, task.id);
    pushState();
  }
  if (door) signInAtOnce(web, task, true, c);
}
// "Ask for more" on a connection's page: the conversation that set it up goes on, back from the
// archive; without one, a new setup.
function setUpMore(c, text) {
  const t = c.setup && conns.task(c.setup.task);
  if (!t || (t.kind === 'agent' && t.archived) || !workspaces.list().some((w) => w.id === wsOfTask(t))) return setUp(c, text);
  const full = `${text}\n\n[The user asked this on the page of the connection ${c.name} (${c.id}), which you set up. Do it here, as you set it up. What they ask for, they have said yes to, changes too. When it's done, report the whole again: pyl setup ${c.id} done --works "…" --untested "…", with all it can do now, not only what's new.]`;
  settingUp.again(c, text);
  replyTask(t, text, [], { full });
  pushState();
  return t;
}
// A server's key or password, given on its page: checked, and when it was all that was missing, setting it up goes on. → what the check says.
async function serverGoesOn(id, what) {
  const r = await checkSsh(conns.get(id)), c = conns.get(id), tm = terms.get(id), proc = tm && tm.proc;
  // Its terminal still asks, from before it was given: begun again, with it.
  if (c && r.result === 'ok' && proc && !(await pylon.sessionOpen(c)) && tm.proc === proc) { // (still that one: given twice at once, the other may have begun it again)
    await new Promise((done) => { const t = setTimeout(done, 3000); proc.once('exit', () => { clearTimeout(t); done(); }); proc.kill(HANG); });
    await sshConnect(c);
  }
  if (c && ['ok', 'passphrase'].includes(r.result) && settingUp.stateOf(c) === 'stopped') setUpMore(c, `${what} Carry on setting it up.`);
  return r.note;
}
// The one click on its row or button: goes on when it stopped; its conversation shows either way.
function setUpGo(c) {
  if (settingUp.stateOf(c) === 'stopped') { const t = setUpMore(c, 'Carry on setting it up.'); if (t) openTask(t.id); return true; }
  return setUpOpen(c);
}
// Opens the conversation that sets it up, in its own workspace, archived or not.
function setUpOpen(c) {
  const t = c.setup && conns.task(c.setup.task);
  if (!t) return false;
  const w = wsOfTask(t);
  if (w !== wsNow() && workspaces.list().some((x) => x.id === w)) switchWs(w);
  openTask(t.id);
  termFor(c, t.id);
  return true;
}
// What a setup waits for from the user, in words: its question, or what kind of step.
function setUpAsks(t) {
  const q = askShown(t.id), why = t.waiting || '';
  const text = q ? q.ask || q.title || '' : '';
  // at: when each thing it waits for was first asked: the same words later in the setup are a new question.
  const at = [signWaits, asks, keyWaits, payWaits].map((W) => (W.get(t.id) || {}).at || '').join(' ');
  return { question: !!q && q.type === 'question', text: String(text).replace(/\s+/g, ' ').slice(0, 200), why, at };
}
function connView(id) {
  const c = conns.get(id);
  if (!c) return null;
  let secret = null;
  if (c.secretId) { try { const i = vault.load().find((x) => x.id === c.secretId); secret = i ? { title: i.title, kind: i.kind } : null; } catch (e) { /* none */ } }
  const tasks = conns.tasks.filter((t) => !t.archived && wsOfTask(t) === wsNow() && taskUses(t).has(id)).sort((a, b) => b.created - a.created).slice(0, 30).map((t) => ({ id: t.id, title: taskName(t), prompt: t.prompt.split('\n')[0].slice(0, 200), status: t.status, waiting: t.waiting || '', steps: t.steps.filter((s) => s.kind === 'cmd').length, created: t.created, agent: AGENT_LABEL[t.agent] || t.agent, setup: !!t.setup }));
  let memoAt = 0;
  try { memoAt = fs.statSync(conns.memoPath(id)).mtimeMs; } catch (e) { /* none */ }
  const pwi = c.kind === 'ssh' ? sshPassword(c) : null;
  // Another account of a site: the connection whose sign-in it's kept apart from.
  const first = c.partition ? conns.forUrl(c.url) : null;
  return { twin: first && first.id !== c.id ? first.name : '', setup: settingUp.view(c), conn: Object.assign({}, c, look(c)), sshKey: c.kind === 'ssh' ? sshKey(c) : undefined, sshPassword: pwi ? { title: pwi.title, user: pwi.user } : null, memo: conns.memoParts(id), memoAt, memoPath: conns.memoPath(id), tasks, secret, token: c.kind === 'api' && pylon ? pylon.tokenInfo(id) : null,
    ws: c.kind === 'app' ? null : workspaces.list().map((w) => ({ id: w.id, name: w.name, on: wsOf(c).includes(w.id) })), wsNow: wsNow(),
    pace: (() => { const p = pylon.paceOf(c); return { name: p.name, words: pylon.paceWords(p) }; })(),
    handover: pylon && pylon.handover ? pylon.handover.view(c) : null };
}

module.exports = { take,
  openConn, connsWs, connsWsCheck, connCheck, apiSecret, connAdd, applyConnInfo, renameConn, removeConn, endSsh, dropSecret,
  setUp, setUpMore, serverGoesOn, setUpGo, setUpOpen, setUpAsks, connView };
