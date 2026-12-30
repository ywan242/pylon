'use strict';
// Talking to Pylon, before a call: is ChatGPT connected, and connecting it from right there (docs/VOICE.md, Before a call).
const fs = require('fs');
const os = require('os');
const path = require('path');
const TALK = require('./talk');
const { account, CodeSignIn } = require('./codex-account');
const { findCodex, codexAuth, codexEnv } = require('./codex');
const SERVER = require('./on-server');
const { readJson, writeJson } = require('./ground');
// Handed in (main.js, give):
//   ai-main: installed onSignInDone testAuthNow
//   ground: trace signIns pushState
//   main: voice devices
//   window-main: usedThere talkKeys
let installed, onSignInDone, testAuthNow, trace, signIns, pushState, voice, devices, usedThere, talkKeys;
function take(o) {
  ({ installed = installed, onSignInDone = onSignInDone, testAuthNow = testAuthNow, trace = trace, signIns = signIns,
    pushState = pushState, voice = voice, devices = devices, usedThere = usedThere, talkKeys = talkKeys } = o);
}

const pretend = () => (testAuthNow() || {}).codex; // (a test copy's: ai-main.js, agentStatus)
let watched = '';
// Signed in or out by anyone, a terminal too: Codex writes this file then. Only that it changed is looked at, never what's in it.
function watch() {
  const f = path.join(process.env.CODEX_HOME || codexEnv().CODEX_HOME || path.join(os.homedir(), '.codex'), 'auth.json');
  if (f === watched) return;
  if (watched) fs.unwatchFile(watched);
  watched = f;
  fs.watchFile(f, { interval: 2000, persistent: false }, () => talk.look().catch(() => {}));
}
// How it stood when it was last known ('': they could talk; null: never known), so nothing blinks while Pylon that just opened looks.
const STOOD = 'talk.json';
let stood;
const stoodNow = () => { if (stood === undefined) { const x = readJson(STOOD, null); stood = x && typeof x.why === 'string' ? x.why : null; } return stood; };
function keepStood() {
  const v = talk.view();
  if (v.ready !== null && talk.sure() && v.why !== stoodNow()) { stood = v.why; writeJson(STOOD, { why: stood }); }
  talkKeys(canTalk());
}
const canTalk = () => { const v = talk.view(); return v.ready === null ? stoodNow() === '' : v.ready; };
const talk = TALK.setUp({ account, trace: (...x) => trace('talk', ...x),
  find: async () => { const c = await findCodex(true); watch(); return pretend() === 'missing' ? { ok: false } : c; },
  auth: async () => (pretend() === false ? { signedIn: false, detail: 'Not logged in' } : codexAuth()),
  changed: () => { over(); keepStood(); tellAll(); if (devices) devices.phones.talks(); }, other: () => { if (voice) voice.renew(); } });

/* ---------- Connecting ----------
   On this Mac as Settings › AI does it: installed if it's missing, then ChatGPT's page in the user's own browser, which comes
   back to this Mac by itself. On another Mac's screen it can't come back, so there it's a code (codex-account.js). */
const HERE = 'here';
const by = new Map(); // whose screen (HERE, another Mac's id) → { how: 'browser' | 'code', state, message, url, code }
const codes = new CodeSignIn({ find: () => findCodex() });
const tellAll = () => pushState();
// What a screen is told. connect: how connecting goes, on the screen it was begun on; its code only there.
function talkView(id) {
  const x = by.get(id) || (id === HERE && talk.view().ready !== true && signIns.codex && signIns.codex.busy ? { how: 'browser', state: signIns.codex.opened ? 'waiting' : 'starting' } : null);
  return Object.assign(talk.view(), { stood: stoodNow(), connect: x ? Object.assign({}, x) : null });
}
async function connect(id) {
  const was = by.get(id);
  if (was && was.state !== 'failed') return talkView(id);
  const me = { how: id === HERE && !SERVER.on ? 'browser' : 'code', state: talk.view().why === 'none' ? 'installing' : 'starting' };
  const still = () => by.get(id) === me, set = (o) => { if (still()) { Object.assign(me, o); tellAll(); } return talkView(id); };
  by.set(id, me); tellAll();
  try {
    const r = await installed('codex');
    if (!still()) return talkView(id);
    if (!r.ok) return set({ state: 'failed', message: r.message || 'It didn’t install.' });
    // (Signed in meanwhile, or all along: nothing left to do.)
    if ((await talk.look()).ready) { if (still()) { by.delete(id); tellAll(); } return talkView(id); }
    if (!still()) return talkView(id);
    set({ state: 'starting' });
    const s = await (me.how === 'code' ? codes : signIns.codex).start();
    if (!still()) return talkView(id);
    if (!s.ok) return set({ state: 'failed', message: s.message || 'Sign-in didn’t start.' });
    return me.how === 'code' ? set({ state: 'waiting', url: s.url, code: s.code }) : set(signIns.codex.opened ? { state: 'waiting' } : {});
  } catch (e) { return set({ state: 'failed', message: e.message }); }
}
function connectStop(id) {
  const x = by.get(id);
  by.delete(id);
  if (id === HERE && (!x || x.how === 'browser')) { if (signIns.codex) signIns.codex.cancel(); } else if (x && ![...by.values()].some((y) => y.how === 'code' && y.state !== 'failed')) codes.cancel();
  tellAll();
  return talkView(id);
}
// Ready by now, in whatever way (signed in from a terminal): nobody waits any more, and the code they had ends too. A
// moment later: Codex writes its sign-in down just before it says it's through, and that end is to be heard.
function over() {
  if (talk.view().ready !== true || !talk.sure() || !by.size) return;
  const code = codes.on_, page = [...by.values()].some((x) => x.how === 'browser') && signIns.codex && signIns.codex.proc;
  by.clear();
  setTimeout(() => { if (code && codes.on_ === code) codes.cancel(); if (page && signIns.codex.proc === page) signIns.codex.cancel(); }, 5000).unref();
}
// Another Mac taken off this one: a code that's out is no good from then on, whoever had it (it may have been
// stopped there and wait on another, who asks for a new one), or who sits at that Mac could still sign this Mac in as someone else.
function taken(id, late) {
  const had = by.delete(id);
  if (had || !late) codes.cancel();
}
// How a sign-in ended, for the screens that wait for it. Signed in: over for all of them, however they went about it.
function ended(how, r) {
  for (const [id, x] of by) if (x.how === how && x.state !== 'failed') { if (r.cancelled) by.delete(id); else if (!r.ok) Object.assign(x, { state: 'failed', message: r.message || 'Sign-in didn’t finish.', url: '', code: '' }); }
  if (!r.ok) { tellAll(); return; }
  talk.look({ signed: true }).catch(() => {}).then(() => { by.clear(); codes.cancel(); if (signIns.codex) signIns.codex.cancel(); tellAll(); });
}
codes.on('done', (r) => { if (r.ok) onSignInDone('codex', r); ended('code', r); });
// Once, as Pylon starts. Codex's sign-in on this Mac, begun here or in Settings: its page opened, or it's over.
function talkStart() {
  signIns.codex.on('open', () => { for (const x of by.values()) if (x.how === 'browser' && x.state === 'starting') x.state = 'waiting'; tellAll(); });
  signIns.codex.on('done', (r) => ended('browser', r));
  devices.on('off', (d) => { if (d.kind === 'phone') return; taken(d.id); setTimeout(taken, 2000, d.id, true).unref(); }); // (once more: its link ends a moment later)
  talkKeys(canTalk());
  talk.look().catch(() => {});
}

// A call begins only when it can: else why not, in the words for it.
async function talkOk() { const v = await talk.ask(); if (v.ready === false) { trace('talk', 'not started:', v.why); throw new Error(v.line); } }
// The window's: talk-ready (again: look anew), talk-connect, talk-connect-open (its page once more), talk-connect-stop,
// talk-plans (ChatGPT's plans, in the browser).
async function talkCmd(cmd, a) {
  const id = usedThere() ? usedThere().id : HERE;
  if (cmd === 'talk-connect') return connect(id);
  if (cmd === 'talk-connect-stop') return connectStop(id);
  if (cmd === 'talk-connect-open') { const x = by.get(id), url = (x && x.url) || (id === HERE && signIns.codex && signIns.codex.url); if (url) require('electron').shell.openExternal(url).catch(() => {}); return !!url; }
  if (cmd === 'talk-plans') { plansAt = Date.now(); require('electron').shell.openExternal(PLANS).catch(() => {}); return true; }
  await (a && a.again ? talk.again() : talk.ask());
  return talkView(id);
}
// A phone's: only whether they can talk, and why not; ChatGPT is connected on the Mac. wait: once Pylon has looked.
const phoneHas = (v) => Object.assign({}, v, { stood: stoodNow() });
const talkPhone = (wait) => (wait ? talk.ask().then(phoneHas) : phoneHas(talk.view()));
// Back from ChatGPT's plans: maybe they have Plus now, so it's asked again at once (for an hour after they looked).
const PLANS = 'https://chatgpt.com/pricing';
let plansAt = 0;
function talkSeen() {
  if (talk.view().why === 'noplus' && Date.now() - plansAt < 3600000) talk.again().catch(() => {}); else talk.seen();
}
const talkRefused = (w) => talk.refused(w);
const talkHere = () => talkView(usedThere() ? usedThere().id : HERE);

module.exports = { take, talkCmd, talkPhone, talkHere, talkOk, talkSeen, talkRefused, talkStart };
