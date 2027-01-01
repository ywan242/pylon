'use strict';
// Talking to Pylon, before a call: is ChatGPT connected (docs/VOICE.md, Before a call). Connecting it is in Settings › AI.
const fs = require('fs');
const os = require('os');
const path = require('path');
const TALK = require('./talk');
const { account } = require('./codex-account');
const { findCodex, codexAuth, codexEnv } = require('./codex');
const { readJson, writeJson } = require('./ground');
// Handed in (main.js, give):
//   ai-main: testAuthNow
//   ground: trace signIns pushState
//   main: voice devices
//   window-main: talkKeys
let testAuthNow, trace, signIns, pushState, voice, devices, talkKeys;
function take(o) {
  ({ testAuthNow = testAuthNow, trace = trace, signIns = signIns, pushState = pushState, voice = voice, devices = devices,
    talkKeys = talkKeys } = o);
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
  changed: () => { keepStood(); pushState(); if (devices) devices.phones.talks(); }, other: () => { if (voice) voice.renew(); } });

// Once, as Pylon starts.
function talkStart() {
  signIns.codex.on('done', (r) => { if (r.ok) talk.look({ signed: true }).catch(() => {}); });
  talkKeys(canTalk());
  talk.look().catch(() => {});
}

// (A test copy's pretended sign-in changed.)
const talkLook = () => talk.look({ signed: true });

// A call begins only when it can: else why not, in the words for it.
async function talkOk() { const v = await talk.ask(); if (v.ready === false) { trace('talk', 'not started:', v.why); throw new Error(v.line); } }
// What the window is told (S.talk).
const talkHere = () => Object.assign(talk.view(), { stood: stoodNow() });
// A call asked for while Pylon still looks: once it has.
const talkAsk = () => talk.ask().then(talkHere);
// A phone's: only whether they can talk, and why not; ChatGPT is connected on the Mac. wait: once Pylon has looked.
const phoneHas = (v) => Object.assign({}, v, { stood: stoodNow() });
const talkPhone = (wait) => (wait ? talk.ask().then(phoneHas) : phoneHas(talk.view()));
// Back at Pylon, maybe from connecting ChatGPT, or from its plans.
const talkSeen = () => talk.seen();
const talkRefused = (w) => talk.refused(w);

module.exports = { take, talkAsk, canTalk, talkPhone, talkHere, talkOk, talkSeen, talkRefused, talkLook, talkStart };
