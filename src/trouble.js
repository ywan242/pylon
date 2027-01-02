'use strict';
// The AI's trouble: what a coding agent's error words mean for every agent that runs on it, in one
// of five kinds, so each conversation can say it the same way (a quiet line above the box) and
// Pylon can carry on by itself once it's over. Pure: no Electron, no state (ai-main.js keeps that).
//
//   signedout  its account isn't signed in (or the sign-in ran out)      → waits for Sign in
//   missing    its command isn't on this Mac, or the server               → waits for Install
//   limit      its plan's usage is used up; `until` when it resets, if said → goes by itself then
//   offline    no internet, or the service busy or down                    → tries again by itself
//   crash      it stopped without an answer, for no reason it gave         → tried again once, then Start again

const HERE = process.platform === 'linux' ? 'your server' : 'this Mac'; // where Pylon runs, as the user reads it
const SIGNED_OUT = /not logged in|log ?in again|please (run )?\/?login|authenticat|unauthori[sz]ed|\b401\b|invalid (api )?key|oauth token|token (has )?expired|not signed in|isn[’']t signed in|sign in again/i;
const MISSING = /isn[’']t installed|not installed|command not found|ENOENT/i;
const LIMIT = /usage limit|limit reached|hit your (usage )?limit|rate[- ]limit|quota|out of credits|credit balance|too many requests|\b429\b|5-hour limit|weekly limit/i;
const OFFLINE = /ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|fetch failed|socket hang up|overloaded|\b52[0-9]\b|\b50[234]\b|service unavailable|internal server error|timed? ?out|stream disconnected|connection (closed|error|reset)/i;

// When a limit resets, from the words that say it. now: for tests. 0: not said.
function resetAt(s, now) {
  s = String(s || '');
  now = now || Date.now();
  // Claude Code, older: "Claude AI usage limit reached|1760000000" (seconds).
  const epoch = /limit reached\|(\d{10,13})/i.exec(s);
  if (epoch) { const n = Number(epoch[1]); return n < 1e12 ? n * 1000 : n; }
  // "try again in 2 hours 13 minutes", "in 45 min", "in 30 seconds"
  const rel = /(?:try again|resets?|available again)\s+in\s+((?:\d+\s*(?:d(?:ays?)?|h(?:ours?|rs?)?|m(?:in(?:utes?)?)?|s(?:ec(?:onds?)?)?)[\s,and]*)+)/i.exec(s);
  if (rel) {
    let ms = 0;
    for (const [, n, u] of rel[1].matchAll(/(\d+)\s*(d|h|m|s)/gi)) ms += Number(n) * { d: 86400000, h: 3600000, m: 60000, s: 1000 }[u.toLowerCase()];
    if (ms) return now + ms;
  }
  // "resets 3pm", "resets at 3:30 PM", "try again at 15:05", "resets Dec 21, 9am"
  const at = /(?:resets?|try again|available again)(?:\s+at|\s+on)?\s+(?:([A-Z][a-z]{2,8})\s+(\d{1,2}),?\s+)?(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(s);
  if (at && (at[4] || at[5])) {
    let h = Number(at[3]) % 24;
    const m = Number(at[4] || 0), ap = (at[5] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    const d = new Date(now);
    if (at[1]) {
      const mon = new Date(`${at[1]} 1, 2000`).getMonth();
      if (!Number.isNaN(mon)) { d.setMonth(mon); d.setDate(Number(at[2])); }
    }
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1); // a time already past today: tomorrow
    return d.getTime();
  }
  return 0;
}

// What an error from agent `agent` means. null: not the AI's trouble (the agent's own mistake,
// a tool that failed): shown as it is.
function classify(text, o) {
  const s = String(text || '');
  o = o || {};
  if (!s.trim()) return o.exitedEmpty ? { kind: 'crash' } : null;
  if (MISSING.test(s) && /claude|codex|agy|antigravity/i.test(s)) return { kind: 'missing' };
  if (LIMIT.test(s)) return { kind: 'limit', until: resetAt(s, o.now) };
  if (SIGNED_OUT.test(s)) return { kind: 'signedout' };
  if (OFFLINE.test(s)) return { kind: 'offline' };
  if (o.exitedEmpty || /stopped without an answer|exited unexpectedly|crashed|panicked|SIGSEGV|SIGABRT/i.test(s)) return { kind: 'crash' };
  return null;
}

// How long to wait before trying again when it's offline: 20 s, then longer, at most 5 min.
const retryIn = (tries) => Math.min(20000 * 2 ** Math.max(0, tries), 300000);

// When that is: the time, with its day when it isn't today.
function day(ms, now) {
  const time = new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return new Date(ms).toDateString() === new Date(now || Date.now()).toDateString() ? time : new Date(ms).toLocaleDateString([], { weekday: 'short' }) + ' ' + time;
}

// Its words, for the line above the box and the panel's foot. name: "Claude" or "ChatGPT".
function words(t, name, now) {
  switch (t.kind) {
    case 'signedout': return { line: `${name} is signed out.`, act: 'Sign in', short: `${name} is signed out`, needs: true };
    case 'missing': return { line: `${name} isn’t on ${HERE} any more.`, act: 'Install', short: `${name} isn’t installed`, needs: true };
    case 'limit': return t.until
      ? { line: `${name}’s limit is used up until ${day(t.until, now)}. Your message goes by itself then.`, act: '', short: `${name}: until ${day(t.until, now)}` }
      : { line: `${name}’s limit is used up. Your message goes by itself once it resets.`, act: '', short: `${name}: limit reached` };
    case 'offline': return { line: `Can’t reach ${name}. Trying again by itself.`, act: t.tries > 1 ? 'Try now' : '', short: `Can’t reach ${name}` };
    case 'crash': return { line: `${name} stopped unexpectedly. Your message is kept.`, act: 'Start again', short: `${name} stopped`, needs: true };
    default: return null;
  }
}

// What the mark of a paused agent says (until: 0 when it isn't known, or is past).
const paused = (until, now) => (until > (now || Date.now()) ? `Paused until ${day(until, now)}` : 'Paused');

module.exports = { classify, resetAt, retryIn, words, day, paused };
