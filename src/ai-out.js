'use strict';
// An AI that's signed out where Pylon runs on a server (docs/SERVER-SIGNIN.md, "Signed out"): when it's sure enough to ask the person
// for a sign-in, when to try again by itself, and whom it was told. Nobody sits at that machine, so it's asked once and only when it
// helps. On a Mac none of this is used (on). Pure but for one small file: ai-main.js keeps the AI's trouble (t here is its entry),
// farsign-main.js shows it, notify-main.js says it.
const fs = require('fs');
const { EventEmitter } = require('events');
const FAR = require('./signin-far');
const TROUBLE = require('./trouble');

// A refused sign-in in so many words; without them, a network's fault on the way to signing in isn't one.
const SURELY = /not logged in|not signed in|isn[’']t signed in|log ?in again|sign in again|please (run )?\/?login|\b401\b|unauthori[sz]ed|invalid (api )?key|(revoked|expired)/i;
const NETWORK = /ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|fetch failed|socket hang up|overloaded|\b52[0-9]\b|\b50[0234]\b|service unavailable|internal server error|timed? ?out|stream disconnected|connection (closed|error|reset)/i;

class SignedOut extends EventEmitter {
  constructor(on) { super(); this.on_ = on; this.file = ''; this.told = {}; this.resumed = false; this.soon = 20000; this.later = 10 * 60000; }
  get here() { return this.on_ === undefined ? FAR.on : this.on_; }
  // Whether this trouble is one a sign-in (or an install first) mends. Gemini has no way for a server yet.
  asks(t) { return this.here && !!t && ['signedout', 'missing'].includes(t.kind); }
  // What an error of its turn means (trouble.js). It may say "isn't signed in" of any error with "login" in it (claude.js, explain),
  // so here its own words (why) go first: a limit or the network's fault on the way to signing in is that.
  meant(it, o) {
    const why = this.here && it.why ? String(it.why) : '';
    const tr = (why && TROUBLE.classify(why, o)) || TROUBLE.classify(it.text, o), said = why || String(it.text || '');
    return this.here && tr && tr.kind === 'signedout' && NETWORK.test(said) && !SURELY.test(said) ? { kind: 'offline' } : tr;
  }

  // Kept with a task that waits: only its message does, no turn was cut. After a restart that goes, and no turn before it.
  only(yes) { return this.here ? { onlyQueue: yes } : {}; }

  // A turn just ended on it. Nothing done since counts any more.
  hit(t) { if (this.asks(t)) { t.refused = !!t.again; t.signed = false; } }
  // What its own program says of it (st: { found, signedIn }). Not there, or not signed in: sure at once. Signed in, and refused:
  // a slip of the AI's may look like that, so it's sure once it was tried again and refused again.
  look(t, st) {
    if (!this.asks(t) || t.signed) return;
    if (!st.found) { t.kind = 'missing'; t.sure = 'missing'; }
    else if (!st.signedIn) { t.kind = 'signedout'; t.sure = 'out'; }
    else if (!t.refused) return;
    else if (t.kind === 'missing') { t.kind = 'crash'; t.tries = 2; t.sure = ''; } // (its program is there: it's something else)
    else t.sure = 'refused';
  }
  // Whether it goes on now, by the same look. One that's refused says it's signed in all along: after a sign-in, or now and then.
  back(t, st, now) {
    if (!st.found || !st.signedIn) return false;
    if (t.sure === 'refused' && !t.signed && (now || Date.now()) - (t.triedAt || 0) < this.later * 0.99) return false;
    return true;
  }
  tried(t) { if (this.asks(t)) { t.again = true; t.triedAt = Date.now(); } }
  signed(t) { if (this.asks(t)) t.signed = true; }
  wait(t) { return t.sure === 'refused' && !t.signed ? this.later : this.soon; }
  // To be shown, and asked for. (Signed in a moment ago: it's being tried.)
  sure(t) { return this.asks(t) && !!t.sure && !t.signed; }
  // Its program says it's signed in, and the AI takes it no more: as signed out everywhere a sign-in begins.
  refused(t) { return this.sure(t) && t.sure === 'refused'; }

  /* ---------- Told once ---------- */
  // Over a restart too: { claude: { at, mac, phone } }.
  keep(file) { this.file = file; try { this.told = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { this.told = {}; } }
  save() { if (this.file) try { fs.writeFileSync(this.file, JSON.stringify(this.told), { mode: 0o600 }); } catch (e) { console.error('Signed out:', e.message); } }
  toldOf(id) { return this.told[id] || {}; }
  tell(id, where) { if (this.toldOf(id)[where]) return false; this.told[id] = Object.assign({ at: Date.now() }, this.told[id], { [where]: true }); this.save(); return true; }
  forget(id) { if (this.told[id]) { delete this.told[id]; this.save(); } }
}

module.exports = Object.assign(new SignedOut(), { SignedOut });
