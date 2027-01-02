'use strict';
// What's said while the Mac something is on can't be reached (docs/DEVICES.md, "When a Mac is offline"), on the Mac and the phone alike:
// in the head since when, under what was written what it waits for, and why something didn't go. The last screen stays as it is.
function offSince(at, word = 'Offline') {
  if (!at) return word;
  const d = new Date(at), today = d.toDateString() === new Date().toDateString();
  return `${word} since ${today ? '' : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, `}${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}
// m: what was written: { box: 'full' (too big or too many to wait on the relay) | 'there' (that Mac has read it), why, no (in words, when why has none of its own) }.
// o: { who: whose Mac, as it's said (“MacBook”, “Lily’s Mac”), from: whose agent it is, name: the agent's, both: those two }
// → { text, act: back (take it back), copy }
function waitSays(m, o) {
  if (m.why === 'days') return { text: `Not sent: ${o.who} was off for 7 days`, act: 'back' };
  if (m.why === 'unshared') return { text: `Not sent: ${o.from} stopped sharing ${o.name}`, act: 'copy' };
  if (m.why === 'gone') return { text: `Not sent: ${o.name} is gone`, act: 'copy' };
  if (m.no) return { text: `Not sent: ${m.no}`, act: 'back' };
  if (m.box === 'there') return { text: `${o.who[0].toUpperCase()}${o.who.slice(1)} has it already`, act: 'copy' };
  if (navigator.onLine === false) return { text: 'Goes when you’re online', act: 'back' };
  return { text: `Goes when ${m.box === 'full' ? `${o.both} are` : `${o.who} is`} on`, act: 'back' };
}
// A message that waits here, which the user may take back: their own words and files. (Not an answer, nor what's more than it shows.)
const mayTake = (m) => !m.out && !m.fixed && !m.from && !m.who && !m.by && !m.comments && !m.re && !m.on && !m.safe && !m.full && !m.alone && !m.things;
// One that waits and is longer than this is folded, till it's tapped (ui/pages/steps.js, isLong).
const WAIT_LINES = 12;
if (typeof module !== 'undefined') module.exports = { offSince, waitSays, mayTake, WAIT_LINES };
