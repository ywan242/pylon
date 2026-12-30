'use strict';
// How much of each AI's plan is used, kept for the screens that show it (ai-usage.js asks the AIs). Read when such a screen
// opens and after an AI's turns, at most every GAP; sooner only after its limit was hit, a window reset, or a sign-in.
//
// A page: ai-usage (command) answers at once with what's known: { claude, codex, antigravity }, each { at, plan, windows, full,
// until, credits? } or { at, why, line }; one not read yet isn't there. Whenever that changes, the event ai-usage has it all.
// The user's own phones have the two windows Settings shows (phone-main.js, limits). It stays on the user's own screens: not in the usage report, not to guests, not in the log.
const ASK = require('./ai-usage');
// Handed in (main.js, give):
//   ai-main: aiTrouble aiUntil testAuthNow
//   ground: sendPages findAgy signIns trace
let aiTrouble, aiUntil, testAuthNow, sendPages, findAgy, signIns, trace;
function take(o) {
  ({ aiTrouble = aiTrouble, aiUntil = aiUntil, testAuthNow = testAuthNow, sendPages = sendPages, findAgy = findAgy,
    signIns = signIns, trace = trace } = o);
}

const AIS = ['claude', 'codex', 'antigravity'];
const GAP = 3 * 60000;
const HOUR = 3600000;
const LONG = 90000; // a program that hasn't said by then won't
const SOON = 4000; // after a turn: what comes right behind it goes first
const known = new Map(); // ai → what it said last, and at
const reading = new Map(); // ai → { p: the promise of it, again: asked for anew meanwhile }
const tried = new Map(); // ai → when it was last asked, whatever came of it
const soon = new Map(); // ai → timer
const signed = new Set(); // signed in since it was last asked
const again = new Set(); // asked to see whether its limit is lifted
const watched = new Map(); // ai → timer
let told = '';

// A limit an agent ran into is one here too, whatever the numbers say; one whose time has come is over.
function usageNow() {
  const o = {}, now = Date.now();
  for (const ai of AIS) {
    const r = known.get(ai), t = aiTrouble.get(ai), hit = !!t && t.kind === 'limit';
    if (!r && !hit) continue;
    const x = Object.assign({ at: 0 }, r || { why: 'failed', line: ASK.WHY.failed }), full = hit || (!!x.full && !(x.until && x.until <= now));
    if (hit || !x.why) Object.assign(x, { full, until: full ? (hit && t.until) || x.until || 0 : 0 });
    o[ai] = x;
  }
  return o;
}
function tell() {
  const o = usageNow(), s = JSON.stringify(o, (k, v) => (k === 'at' ? undefined : v));
  if (s === told) return;
  told = s; sendPages('ai-usage', o);
}
function due(ai) {
  const r = known.get(ai), at = tried.get(ai) || 0, now = Date.now();
  return now - at >= GAP || !!(r && (r.windows || []).some((w) => w.resets && w.resets <= now && w.resets > at));
}
function pretended(ai) { const f = (testAuthNow() || {})[ai]; return f === false ? { why: 'signedout' } : f === 'missing' ? { why: 'none' } : f && typeof f === 'object' ? f : null; } // (a test copy's: test-fake-ai)
function read(ai) {
  const on = reading.get(ai);
  if (on) return on.p;
  const me = { again: false };
  tried.set(ai, Date.now());
  reading.set(ai, me);
  let timer;
  const long = new Promise((ok) => { timer = setTimeout(() => ok({ why: 'failed', said: 'no answer' }), LONG); });
  me.p = Promise.race([(async () => pretended(ai) || ASK[ai](findAgy))(), long]).catch((e) => ({ why: 'failed', said: e.message })).then((r) => {
    clearTimeout(timer); reading.delete(ai);
    if (me.again) return read(ai);
    if (r.why === 'failed') trace('ai-usage', ai, 'didn’t say', r.said || '');
    // It couldn't say this once: what it said before stands, with its own time.
    if (r.why !== 'failed' || !known.has(ai) || known.get(ai).why) known.set(ai, Object.assign({ at: Date.now() }, r.why ? { why: r.why, line: ASK.WHY[r.why] } : r));
    aiUntil(ai, r, { signedIn: signed.delete(ai), again: again.delete(ai) });
    watch(ai);
    tell();
  });
  return me.p;
}
// Now, though it was asked a moment ago: that answer may be from before.
function anew(ai) { const on = reading.get(ai); if (on) { on.again = true; return on.p; } return read(ai); }

// Tasks wait for a time that's from these numbers: read again every hour, as the limit may be lifted before (ai-main.js, aiUntil).
function watch(ai) {
  const counted = () => { const t = aiTrouble.get(ai); return !!t && t.kind === 'limit' && !!t.counted; };
  if (counted() && !watched.has(ai)) watched.set(ai, setTimeout(() => { watched.delete(ai); if (counted()) { again.add(ai); anew(ai); } }, HOUR));
}

// All of them, now (a test copy's: what they're pretended to say changed).
const usageAnew = () => { for (const ai of AIS) { known.delete(ai); anew(ai); } };

let heard = false;
function hear() {
  if (heard) return;
  heard = true;
  for (const ai of AIS) if (signIns[ai]) signIns[ai].on('done', (r) => { if (r && r.ok) { known.delete(ai); signed.add(ai); anew(ai); } }); // (maybe another account)
}
// A screen that shows it opened. → what's known now; what's new comes as the event.
function usageAsk() {
  hear();
  for (const ai of AIS) if (due(ai)) read(ai);
  return usageNow();
}
// The same, once those asked have said (pyl), waited for at most `ms`.
async function usageRead(ms) {
  usageAsk();
  let timer;
  await Promise.race([Promise.all([...reading.values()].map((x) => x.p)), new Promise((ok) => { timer = setTimeout(ok, ms); })]);
  clearTimeout(timer);
  return usageNow();
}
// A turn on it ended; limit: on its limit. Nothing waits for this.
function usageTurn(ai, limit) {
  if (!AIS.includes(ai)) return;
  hear();
  if (limit) { tell(); clearTimeout(soon.get(ai)); soon.delete(ai); anew(ai); return; }
  if (soon.has(ai)) return;
  soon.set(ai, setTimeout(() => { soon.delete(ai); tell(); if (due(ai)) read(ai); }, SOON).unref());
}
// For pyl pylon state: a line each.
function usageLines() {
  const day = (ms) => new Date(ms).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return Object.entries(usageNow()).map(([ai, x]) => `${ai.padEnd(12)} ` + (x.full ? `LIMIT REACHED${x.until ? ' until ' + day(x.until) : ''}  ` : '') + (x.why ? x.line : [x.plan, ...x.windows.map((w) => `${w.model ? w.model + ' ' : ''}${w.name} ${w.used}%${w.resets ? ` (resets ${day(w.resets)})` : ''}`)].filter(Boolean).join(' · ')));
}

module.exports = { take, usageAnew, usageNow, usageAsk, usageRead, usageTurn, usageLines };
