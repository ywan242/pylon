'use strict';
const CHROME = require('./chrome');
const path = require('path');
const { app, session } = require('electron');
const UNSEEN = require('./unseen');
const fs = require('fs');
const { PARTITION } = require('./tabs');
const SCR = require('./screens');
const PP = require('./phone-page');
const GID = require('./google-id');
const ACCOUNT = require('./account-main');
// Handed in (main.js, give):
//   asks-main: signWaits answer lateSaid prompt approvalWait calledOff cancelAsk askUser
//   connections-main: removeConn
//   ground: TEST_COPY trace sendPages pushState allTabs
//   layout-main: showTab paneNow
//   main: settings conns workspaces devices
//   phone-main: drawnHere
//   sites-main: learnIcon letGo
//   tabs-main: openTask along
//   window-main: usedThere
let TEST_COPY, trace, settings, conns, removeConn, workspaces, learnIcon, sendPages, pushState, showTab, openTask, along, allTabs,
  paneNow, letGo, usedThere, signWaits, answer, lateSaid, prompt, approvalWait, calledOff, drawnHere, devices, cancelAsk,
  askUser;
function take(o) {
  ({ TEST_COPY = TEST_COPY, trace = trace, settings = settings, conns = conns, removeConn = removeConn, workspaces = workspaces,
    learnIcon = learnIcon, sendPages = sendPages, pushState = pushState, showTab = showTab, openTask = openTask, along = along,
    allTabs = allTabs, paneNow = paneNow, letGo = letGo, usedThere = usedThere, signWaits = signWaits, answer = answer,
    lateSaid = lateSaid, prompt = prompt, approvalWait = approvalWait, calledOff = calledOff, drawnHere = drawnHere,
    devices = devices, cancelAsk = cancelAsk, askUser = askUser } = o);
}

// Google's own sign-in pages: never where Chrome begins, nor what's loaded again after (the site's own page is).
const REFUSES = /^https:\/\/accounts\.google\.com\//;
/* The user's email (src/email.js): signed in to on the card an agent raises when it first needs the mail. Who the user
   is comes before that, from “Continue with Google” (src/google-id.js). */
let EMAIL = null, emailNamed = '';
const mailNow = () => EMAIL;
const emailNamedNow = () => emailNamed;
const setEmailNamed = (v) => { emailNamed = v; };
const emailNames = () => (EMAIL ? JSON.stringify(EMAIL.view().others) : ''); // emailNamed: as Settings last heard them
// Who the user is, or their mail, changed: the pages look again, and a card that waited for it ends.
const told = () => { sendPages('google-id', null); pushState(); for (const c of mailCards.values()) c.show(); };
function makeMail() {
  CHROME.keepIn(path.join(app.getPath('userData'), 'Sign-in windows'));
  if (UNSEEN.on) CHROME.quiet();
  const { makeEmail } = require('./email');
  // A test copy's own Google: pages on this Mac, and a browser that's only a file.
  let fake = null;
  if (TEST_COPY && process.env.PYLON_DATA_DIR) try { fake = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'test-google.json'), 'utf8')); } catch (e) { /* the real one */ }
  GID.setUp({ settings, tell: told, log: (how) => trace('google name', how) });
  EMAIL = makeEmail({
    // Who they are at Google, which an inbox's sign-in begins with: a Pylon account says it only when it's Google they signed in to it with.
    google: atGoogle, who: () => atGoogle() || ACCOUNT.who(),
    trace: (...a) => trace('email', ...a),
    settings, conns, session: () => session.fromPartition(PARTITION), aside: () => session.fromPartition('persist:email-before'), remove: (id) => removeConn(id), wsIds: () => workspaces.list().map((w) => w.id), icon: (c) => { learnIcon(c, '').catch(() => {}); },
    changed: () => { emailNamed = emailNames(); told(); },
    window: () => {
      const { BrowserWindow } = require('electron');
      const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
      w.webContents.setAudioMuted(true);
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      return w;
    },
    // A tab in front; or beside the conversation whose card it's for. Theirs alone, as any sign-in's (setSigning).
    page: (url, task) => {
      const from = tabs.active, T0 = task && conns.task(task) ? task : '', t = tabs.open(url, { activate: !T0 }), gone = () => t.wc.isDestroyed();
      t.setSigning(true);
      if (T0) { t.signFor = T0; showTab(t, T0); }
      const show = () => { if (gone()) return; if (T0) { openTask(T0); showTab(t, T0); } else tabs.select(t.id); };
      return { tab: t, url: () => (gone() ? null : t.wc.getURL()), loading: () => gone() || t.wc.isLoadingMainFrame(), show,
        close: () => { if (gone()) return; const on = tabs.active === t; along(t, () => { tabs.close(t.id); if (on && from && !from.wc.isDestroyed()) tabs.select(from.id); }); } };
    },
    ...(fake ? { google: fake, chrome: { siteOf: CHROME.siteOf, pick: async () => (fake.none ? null : { name: 'Chrome' }), mark: async () => { try { return fs.readFileSync(fake.jar, 'utf8'); } catch (e) { return ''; } }, copy: async (b, site, ses) => { await ses.cookies.set({ url: 'https://accounts.google.com', domain: '.google.com', name: 'SID', value: 'pretend', secure: true }); return { copied: 1 }; }, open: async () => {} } } : {}),
  });
  // The mail closed to agents (the switch is off): what their tabs ask of it goes nowhere, whichever
  // way they came (an address, a link, a script). The user going there in such a tab takes it over;
  // their own tabs, and Pylon's windows for confirming, go on as ever.
  session.fromPartition(PARTITION).webRequest.onBeforeRequest({ urls: [...new Set(['https://mail.google.com/*', 'https://inbox.google.com/*', 'https://gmail.com/*', 'https://www.gmail.com/*', new URL(EMAIL.mailUrl).origin + '/*'])] }, (d, cb) => {
    const t = d.webContentsId && allTabs().find((x) => !x.wc.isDestroyed() && x.wc.id === d.webContentsId);
    const by = t && !t.letGo && (t.agentTab ? t : t.opener && t.opener.agentTab ? t.opener : null);
    if (!by) return cb({});
    const at = Date.now(), conn = conns.get(by.conn);
    EMAIL.look().catch(() => {}).then(() => {
      // (Google's hop on the way into the mail shows none; where it goes on to is asked about again.)
      if (!EMAIL.shut(conn, d.url) || (conn && EMAIL.isMail(conn.url) && /^\/accounts\//.test(new URL(d.url).pathname))) return cb({});
      if (d.resourceType === 'mainFrame' && !t.wc.isDestroyed() && (t.far || t.mgr.active === t || paneNow() === t) && at - Math.max(t.touched || 0, by.touched || 0, t.born || 0) > 10000) { letGo(t); return cb({}); }
      cb({ cancel: true });
    });
  });
}
// where: from another Mac, the browser to finish in is on this one, and the page says so.
const atGoogle = () => { const a = ACCOUNT.who(); return a && a.way === 'google' ? a : GID.who(); };
const emailView = () => Object.assign(EMAIL.view(), { where: usedThere() ? ` on ${require('./link').deviceName()}` : '' });
// “You”, for its page. ready: “Continue with Google” works here; why not: 'there' (on another Mac's screen: the answer comes to
// the Mac its browser is on) or 'none' (not set up in this Pylon). step: '', 'waiting' or 'checking'; fault: how the last try
// ended, in words. on: known who they are (name may be ''). inbox: the address of the mail Pylon is signed in to, if it is;
// others: the user's own connections that keep Google signed in after “Sign out” (“Stop using it”).
function googleView() {
  const s = GID.state(), m = EMAIL.me(), w = GID.who() || m, there = !!usedThere();
  return Object.assign(s, { ready: s.ready && !there, why: there ? 'there' : s.ready ? '' : 'none', on: !!w, name: (w && w.name) || '', address: (w && w.address) || '', inbox: m ? m.address : '', others: EMAIL.view().others });
}
// begin, cancel, or out: signed out of both, who they are and the mail.
async function googleDo(what) {
  if (what === 'begin') { if (!googleView().on && !usedThere()) await GID.begin(); } else if (what === 'cancel') GID.cancel(); else { GID.out(); if (EMAIL.me()) await EMAIL.signOut(); else if (EMAIL.view().state) EMAIL.cancel(); }
  return googleView();
}
// What the sign-in's buttons do on the card.
function emailDo(what, arg, task) {
  if (what === 'start') EMAIL.start(false, { task }); else if (what === 'chrome') EMAIL.start(false, { chrome: true }); else if (what === 'other') EMAIL.start(true, { task }); else if (what === 'choose') EMAIL.choose(String(arg || ''));
  else if (what === 'again') EMAIL.again(); else if (what === 'cancel') EMAIL.cancel(); else if (what === 'signout') return EMAIL.signOut();
  return true;
}
// The one card that signs in to the email; the sign-in goes on in it. why: 'who' (a sign-up, and Pylon doesn't know who the
// user is: “Continue with Google” in Settings answers it too), 'code' (a sign-up to confirm), 'mail' (an agent is to read or
// write it) or 'again' (Google ended it). → 'in', 'self' (they do it themselves), 'no' (Stop), 'later' (no answer in time).
const INBOX_DOES = 'Agents can then read and write your mail, and open Drive, Photos and other Google sites.';
const mailCards = new Map(); // task id → its card
function emailCard(name, taskId, why, signal) {
  const had = mailCards.get(taskId);
  // (A sign-up's card is over once it's known who they are. Who waits on it for the mail then asks with a card of its own.)
  if (had) { had.join(signal); return had.wait.then((r) => (r !== 'in' || why === 'who' || EMAIL.me() ? r : signal && signal.aborted ? 'later' : emailCard(name, taskId, why, signal))); }
  const key = { name: why === 'mail' ? 'your email' : name }, before = EMAIL.me() && EMAIL.me().at, mine = why === 'who' ? `sign up to ${name}` : `confirm ${name}`;
  let id = '', done, waiting = 0; // waiting: its commands still there. None (a time limit): what the user did is told to the agent
  const wait = new Promise((r) => { done = r; });
  const end = (r) => { if (mailCards.get(taskId) !== me) return; clearTimeout(timer); mailCards.delete(taskId); signWaits.drop(taskId, key); const old = id; id = ''; answer(old, r === 'in' ? 'done' : r === 'self' ? 'self' : 'stop'); done(r);
    const how = r !== 'in' ? '' : EMAIL.me() ? 'signed in to their email' : `${ACCOUNT.who() ? 'signed in to their Pylon account' : 'continued with Google'}: Pylon knows their name and email address now`;
    if (!waiting && (r === 'in' || r === 'self')) lateSaid(taskId, r === 'in' ? (EMAIL.me() ? 'Signed in to my email' : ACCOUNT.who() ? 'Signed in to my Pylon account' : 'Continued with Google') : `I’ll ${mine} myself`, `[${r === 'in' ? `The user ${how}` : `The user wants to ${mine} themselves`}, from the card you left open.]\n\n[From Pylon: ${r === 'in' ? 'run your pyl email command again, and carry on' : why === 'who' ? 'say what you need the account for and where to sign up, and go on with what doesn’t need it' : 'say what they have to do, and go on with what doesn’t need it'}.]`); };
  const show = () => {
    const v = emailView(), s = v.state, b = v.browser;
    if (v.me && v.me.at !== before) return end('in');
    // (Known from “Continue with Google”: the sign-in to the mail that this card began isn't needed.)
    if (why === 'who' && EMAIL.who()) { end('in'); if (s && (key.tab || !mailCards.size)) EMAIL.cancel(); return; }
    const btn = (i, label, primary) => ({ id: i, label, primary: !!primary });
    const self = why === 'mail' ? btn('stop', 'Not now') : btn('self', why === 'who' ? 'I’ll sign up myself' : 'I’ll do it myself');
    const [title, detail, buttons] = !s ? [why === 'again' ? 'Sign in to your email again' : why === 'who' ? `${name} needs an account` : `${name} needs to read your inbox`,
        why === 'again' ? 'Google signed Pylon out.' : why === 'who' ? `Sign in to your email once. Agents sign up for services with it and accept their terms. ${INBOX_DOES}` : INBOX_DOES, [btn('start', 'Sign in with Google', true), self]]
      : s.at === 'looking' ? ['Looking for your Google sign-in…', '', [btn('cancel', 'Stop')]]
      : s.at === 'waiting' && v.here ? ['Sign in to Google on the page', (v.want ? `As ${v.want}. ` : '') + 'The agent goes on once you’re in.', [btn('cancel', 'Stop')]]
      : s.at === 'refused' ? ['Google didn’t let you sign in here', s.browser ? `Sign in with ${s.browser} instead. Pylon brings the sign-in over.` : 'Install Chrome to sign in with, then try again.', [s.browser ? btn('chrome', `Sign in with ${s.browser}`, true) : btn('start', 'Try again', true), self]]
      : s.at === 'waiting' ? [`Finish signing in to Google in ${b}${v.where}`, v.fresh ? `In the new ${b} window. It closes once you’re in.` : `If macOS asks about ${b}’s sign-ins, choose Always Allow.`, [btn('again', 'Open again', true), btn('cancel', 'Stop')]]
      : s.at === 'pick' ? ['Which email should agents use?', '', s.accounts.map((a, i) => btn('use:' + a.address, a.address, !i)).concat(btn('other', 'Another account'))]
      : ['Couldn’t sign in to Google', s.message, [btn('start', 'Try again', true), self]];
    const old = id, card = { task: taskId, type: 'signin', tone: 'needs', from: '', state: '', title, detail, buttons, plain: true, mac: 'Sign in to your email on {mac}, on this card there. The agent carries on once you’re in.' };
    const mineTab = SCR.here.tabs.all().find((x) => x.signFor === taskId && !x.wc.isDestroyed());
    key.tab = s && s.at === 'waiting' && v.here ? mineTab || null : null;
    if (key.tab) key.at = key.at || Date.now();
    id = prompt(card, (c) => {
      if (c === 'refresh' || !id) return;
      if (c === 'self') return end('self');
      if (c === 'stop' || c === null || c === undefined) return end('no');
      if (['start', 'cancel', 'other', 'chrome'].includes(c)) return emailDo(c, '', taskId); // (shown afresh as it changes)
      if (String(c).startsWith('use:')) return emailDo('choose', c.slice(4));
      emailDo(c); show();
    });
    signWaits.set(taskId, { id, card, key });
    if (old) answer(old, 'refresh');
    sendPages('tasks', null);
  };
  const timer = setTimeout(() => end('later'), approvalWait());
  const join = (sig) => { waiting++; if (sig) sig.addEventListener('abort', () => { waiting--; if (calledOff(taskId)) end('no'); }); };
  const me = { show, wait, join };
  mailCards.set(taskId, me);
  join(signal);
  show();
  return wait;
}
// A code from the service's message, into its page's own box: the way a phone's goes in, unseen.
const mailCode = (tab, name, text) => PP.pages({ tab: () => ({ tab }), awake: (t) => drawnHere(t), guide: () => null, signin: () => ({ id: 'e', tab, name, went: () => {} }), said: (t) => { t.touched = Date.now(); }, mac: () => 'this Mac' }).code('e', { q: 'e', text });
const signedUp = (taskId, name, conn) => { const t = taskId && conns.task(taskId); if (t) conns.updateTask(taskId, { steps: t.steps.concat([{ kind: 'signup', name, as: EMAIL.signedAs(conn) || (EMAIL.who() || {}).address || '', at: Date.now() }]) }); };
// "Connect your laptop": the code to type there on a card in the conversation, so it can be done from a
// phone too, then the question whether to let that Mac in. The agent is told neither the code nor what it
// opens; without the user's yes a code opens nothing. → { in: its name }, { no }, { end: why }
function deviceCard(taskId, signal) {
  if (devices.cardWaits()) return Promise.resolve({ end: 'the user has a code on a card already, in another conversation' });
  const key = { name: 'the other Mac' };
  let id = '', code = '';
  const close = (c) => { signWaits.drop(taskId, key); const old = id; id = ''; if (old) answer(old, c); };
  return new Promise((resolve) => {
    let over = false, left = false, asked = ''; // left: its command has gone (a time limit): a yes after that is told to the agent
    const end = (r) => {
      if (over) return;
      over = true;
      close(r.in || r.asked ? 'done' : 'stop');
      if (asked && !r.asked && !r.in) cancelAsk(taskId, asked);
      if (!r.in && !r.asked) devices.cardEnd(card);
      resolve(r);
      if (left && r.in) lateSaid(taskId, `Connected ${r.in}`, `[The user let ${r.in} use this Pylon, from the card you left open. Nothing more to do for it.]`);
    };
    // The yes is for the Mac that typed this card's code, and no other.
    const card = {
      ended: () => setTimeout(() => end({ end: 'another code was made in Settings' }), 0), // (a fault of its own is told first)
      ask: async (d) => {
        close('done');
        asked = `Let ${d.name} use this Pylon?`;
        const r = await askUser({ task: taskId, who: 'Pylon', own: true, question: asked, options: [{ label: 'Let it in', desc: d.kind === 'phone' ? 'It can talk to every agent here, and answer what they ask' : 'It can do everything you can do here: agents, files, sign-ins and approvals' }, { label: 'No', desc: 'Nothing is connected' }] });
        const yes = !over && !!r && !r.auto && !!r.picked && r.picked[0] === 'Let it in';
        if (!yes) setTimeout(() => end({ no: true, asked: true }), 0); // (the laptop hears the no from the offer itself)
        return yes;
      },
    };
    const show = () => {
      const c = `${code.slice(0, 4)}-${code.slice(4)}`, how = `Type ${c} on the laptop. In Pylon there: +, “Connect a device”, “Use another Mac’s Pylon here”. It works once, for 10 minutes.`;
      const old = id, shown = { task: taskId, type: 'signin', tone: 'needs', from: '', state: '', title: 'Connect your laptop', detail: how, code: true, mac: how, plain: true, buttons: [{ id: 'stop', label: 'Not now' }], said: { done: 'The laptop typed the code', stop: 'Not connected' } };
      id = prompt(shown, (x) => { if (x !== 'refresh' && id) { id = ''; end({ no: true }); } });
      signWaits.set(taskId, { id, card: shown, key });
      if (old) answer(old, 'refresh');
      sendPages('tasks', null);
    };
    if (signal) signal.addEventListener('abort', () => { left = true; if (calledOff(taskId)) end({ no: true }); });
    devices.offerStart((x) => {
      if (over) return;
      if (x.code) { code = x.code; show(); }
      else if (x.done) end({ in: x.done });
      else if (x.end && x.end !== 'done') end(x.end === 'no' ? { no: true, asked: true } : { end: x.end });
    }, card).catch((e) => end({ end: e.message }));
  });
}

module.exports = { take,
  REFUSES, mailNow, emailNamedNow, setEmailNamed, emailNames, makeMail, emailView, emailDo, googleView, googleDo, emailCard, mailCode, signedUp, told,
  deviceCard };
