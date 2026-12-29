'use strict';
// The words of an answer as they're written, for someone over a link: a phone (phone.js) or a guest (guests.js). Only what's
// new, a few times a second: how evenly they come in is the other end's (ui/pages/words.js). The answer itself follows as a
// step, whole, so words that got lost on the way are never missing for long.
const EVERY = 250;
const isText = (s) => s.kind === 'text' && !s.sub;

// o: { steps(id) → the conversation's, first(id): what was done before these words goes first, send(id, { at, from, text }) }
// at: the step they'll be; from: how many letters of it went before (0: it begins).
class WordsOut {
  constructor(o) { this.o = o; this.all = new Map(); }
  // text: the answer so far.
  more(id, text) {
    const n = this.o.steps(id).length;
    let s = this.all.get(id);
    if (!s) this.all.set(id, s = { n, at: -1, had: '', t: null });
    if (this.o.steps(id).slice(s.n).some(isText)) s.had = ''; // the one before is there: another begins
    s.n = n; s.text = text;
    if (!s.t) s.t = setTimeout(() => { s.t = null; if (this.all.get(id) === s) try { this.go(id, s); } catch (e) { console.error('Words:', e); } }, EVERY);
  }
  go(id, s) {
    const steps = this.o.steps(id);
    if (steps.slice(s.n).some(isText)) return; // its step is there, with all of it
    if (steps.length !== s.at) { s.at = steps.length; this.o.first(id); }
    const from = s.had && s.text.startsWith(s.had) ? s.had.length : 0;
    if (from === s.text.length) return;
    s.had = s.text;
    this.o.send(id, { at: s.at, from, text: s.text.slice(from) });
  }
  // Whoever it's for looks anew: from the beginning.
  clear() { for (const s of this.all.values()) clearTimeout(s.t); this.all.clear(); }
}
module.exports = { WordsOut };
