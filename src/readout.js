'use strict';
// What Pylon has the voice say, one short piece at a time (src/voice.js). Given more than about 500 letters
// at once, the voice sums it up and leaves out the end; so a long text goes in pieces cut at sentence ends,
// each sent once the one before was said. An agent's long answer: its start, then "Want the rest?".
// send(text, line) says a piece: text is what's read, line how the voice is asked for it; did(line) is for pyl pylon log (letters, never what was said).
const MAX = 415; // bytes: Codex passes speech on in parts of 500, with the line around it
// Asked for like this it reads every word, also before the user has said anything. Given only the text it puts it its own
// way or says nothing, and "exactly as it is written" left it silent on amounts, dates and file names (all tried, 23 Dec).
const aloud = (s) => `Speak now, without waiting for the user. Say this, word for word: ${s}`;
const bytes = (s) => Buffer.byteLength(s);
const REST = ' Want the rest?';

// Whole sentences together up to max; a longer sentence at a comma or a space, or else where it must.
function pieces(text, max = MAX) {
  const out = [];
  let cur = '';
  const put = (s) => { if (cur && bytes(cur + s) > max) { out.push(cur.trim()); cur = ''; } cur += s; };
  for (let s of String(text || '').trim().match(/[\s\S]+?(?:[.?!]["”’)]*(?=\s|$)\s*|[。？！]\s*|$)/g) || []) {
    while (bytes(s) > max) {
      let n = 0, b = 0;
      for (const ch of s) { b += bytes(ch); if (b > max) break; n += ch.length; }
      const c = s.slice(0, n), at = [Math.max(c.lastIndexOf(', '), c.lastIndexOf('; '), c.lastIndexOf('，')) + 1, c.lastIndexOf(' ') + 1].find((x) => x > n / 2) || n;
      put(s.slice(0, at)); s = s.slice(at);
    }
    put(s);
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const words = (s) => String(s || '').toLowerCase().match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}]+/gu) || [];
// What the voice said, beside the piece it was given: 'done', 'cut' (talked over before its end), or '' (something else).
function heard(piece, said) {
  const p = words(piece), s = words(said);
  if (!p.length || !s.length) return '';
  const inP = new Set(p), end = p.slice(-8), last = new Set(s.slice(-14));
  if (s.filter((w) => inP.has(w)).length < s.length / 2) return '';
  return end.filter((w) => last.has(w)).length >= end.length / 2 ? 'done' : 'cut';
}

const QUIET = 8000; // nothing said this long after a piece was sent: it's sent once more
const OPEN = 60000; // how long "Want the rest?" can be answered with a bare yes, and a stop with "go on"
const NEXT = 20000; // spoken over, or asked "Want the rest?", the next agent's answer waits this long

function setUp({ send, did }) {
  let q = [], cur = null, timer = null, next = null; // q: what's still to say; cur: what's being said
  let all = [], rest = [], kept = []; // the last thing read, what of it isn't read yet, and what was left of the ones before
  let until0 = 0, topAt = 0, topTill = Infinity, whole = false; // when it will have stopped speaking; when the last answer began to be read, and its first piece ended; and whether all of it was
  let waiting = []; // agents' answers that came while another was read
  let open = '', until = 0; // 'asked' ("Want the rest?") or 'paused' (spoken over), and till when that holds
  const now = () => Date.now();
  const opens = (x) => { open = x; until = now() + OPEN; };
  const isOpen = (x) => open === x && now() < until;
  const reading = () => !!(cur && cur.read) || q.some((x) => x.read);
  const line = (x) => x.text + (x.ask ? REST : '');
  // Read again from its start when they want to go on.
  const back = (x) => { rest.unshift(x.text); opens('paused'); };
  function watch(x) {
    clearTimeout(timer);
    // Never a word of it: sent once more. Still none: kept, not passed over.
    timer = setTimeout(() => {
      if (!x.began && !x.over && !x.again) { x.again = true; did('a piece wasn’t said: sent again'); send(line(x), aloud(line(x)), !!(x.read || x.quiet)); watch(x); return; }
      if (x.began && !x.over && !x.late) { x.late = true; timer = setTimeout(() => end(x, x.hit ? 'cut' : 'done'), line(x).length * 110); return; }
      if (x.read && (x.over || !x.began)) { hold(); back(x); }
      end(x, x.began ? 'done' : 'none');
    }, QUIET);
  }
  // how: it was said 'done', 'cut' (talked over before its end), or 'none' (never a word of it).
  function end(x, how) {
    if (cur !== x) return;
    clearTimeout(timer); cur = null;
    // Written down before it's heard to its end: about this long in all.
    until0 = Math.max(until0, how === 'cut' ? now() : x.at + line(x).length * 62, now());
    if (x.top) topTill = until0;
    if (x.ask) opens('asked');
    if (x.done) x.done(how);
    pump();
  }
  function pump() {
    if (cur) return;
    const x = q.shift();
    if (x) { cur = x; x.at = now(); if (x.top) topAt = x.at; send(line(x), aloud(line(x)), !!(x.read || x.quiet)); watch(x); return; }
    if (!waiting.length || next) return;
    const go = () => { next = null; if (cur || q.length) return; const w = waiting.shift(); if (w) begin(w.name, w.text); };
    if (open === 'paused' || open === 'asked') next = setTimeout(go, NEXT); else go();
  }
  // The pieces still to come wait until the user asks for them.
  function hold() {
    const l = q.filter((x) => x.read);
    if (!l.length) return;
    rest = l.map((x) => x.text).concat(rest); q = q.filter((x) => !x.read);
    opens('paused');
  }
  const keep = () => { if (rest.length) kept.unshift(rest); rest = []; };
  function begin(name, text) {
    keep();
    const l = pieces(name ? `${name} says: ${text}` : text, MAX - REST.length);
    whole = l.length < 2 || (l.length === 2 && bytes(l[1]) < 200); topTill = Infinity;
    all = l.slice(); open = '';
    did(`reading ${whole ? 'all' : l[0].length} of ${l.join(' ').length} letters`);
    if (!whole) rest = l.slice(1);
    q.push(...(whole ? l : [l[0]]).map((t, i) => ({ text: t, read: true, ask: !whole, top: !i })));
    pump();
  }
  return {
    clear() { until0 = topAt = 0; topTill = Infinity; whole = false; clearTimeout(timer); clearTimeout(next); next = null; q = []; cur = null; all = []; rest = []; kept = []; waiting = []; open = ''; },
    // A line of Pylon's own: what's more than a piece is left out.
    tell(text) { q.push(...pieces(text).slice(0, 1).map((t) => ({ text: t }))); pump(); },
    // Pylon's own words in a call (src/voice-call.js), all of them. quiet: they're in the conversation on show already.
    // done(how) once it's over: 'done', 'cut' or 'none'.
    say(text, x) {
      const l = pieces(text);
      if (x && x.asks) { open = ''; all = l; } // (a yes from here on is for this)
      q.push(...l.map((t, i) => ({ text: t, more: i > 0, quiet: x && x.quiet, done: i === l.length - 1 && x ? x.done : null }))); pump();
    },
    // Whether nothing is being said, or waits to be ("Want the rest?" and a reading spoken over: for a while).
    idle: () => !cur && !q.length && !waiting.length && !next && !(['asked', 'paused'].includes(open) && now() < until - OPEN + 15000),
    until: () => (cur ? now() : until0),
    // Whether at that time an answer had only just begun, and its first words weren't through; and whether the last was read whole.
    fresh: (at) => at >= topAt && at < topTill && at - topAt < 4000,
    whole: () => whole && !rest.length,
    // An agent's answer: a short one whole. One that comes while another is read waits its turn.
    answer(name, text) { if (reading() || waiting.length) waiting.push({ name, text }); else begin(name, text); },
    // The user wants the rest (or the last thing again): read by Pylon, not the desk (it takes seconds to copy a piece out). false: nothing is left.
    more(again) {
      if (cur && cur.first && !cur.over && now() - cur.at < 10000) return true; // the desk asked twice
      hold();
      if (cur && cur.read) { rest.unshift(cur.text); cur = null; }
      clearTimeout(next); next = null;
      if (again) { keep(); rest = all.slice(); } else if (!rest.length && kept.length) rest = kept.shift();
      open = '';
      if (!rest.length) { const w = !again && waiting.length > 0; pump(); return w; } // (then it's the answer that waited)
      const l = rest; rest = [];
      did(`reading ${again ? 'again' : 'on'}: ${l.join(' ').length} letters`);
      q = l.map((text, i) => ({ text, read: true, first: !i })).concat(q);
      pump();
      return true;
    },
    // The voice has begun to say something. (said → whether those words are in the conversation on show)
    began() { if (cur) cur.began = true; },
    said(role, text) {
      if (role === 'user') {
        if (!words(text).length) return; // (it comes now and then with nobody speaking)
        // Their words may be written down only after what they asked for has begun: the piece being said goes on.
        if (cur && cur.first) return;
        hold(); const off = q.filter((x) => x.more && x.done); q = q.filter((x) => !x.more); for (const x of off) x.done('cut');
        if (next) { clearTimeout(next); next = null; pump(); } // they're talking: it waits anew
        if (cur && cur.read) cur.over = true; else if (cur) cur.hit = true;
        if (/^(no|nope|nah|not now|no thanks|no thank you|that s enough|that s all)\b/.test(words(text).join(' '))) open = '';
        return;
      }
      const x = cur, h = x && heard(line(x), text), quiet = !!(h && (x.read || x.quiet));
      // Told to go on, the voice may finish the piece by itself: then on with the ones after it.
      if (!h && open === 'paused' && rest.length && heard(rest[0], text) === 'done') { const l = rest.slice(1); rest = []; open = ''; q = l.map((t) => ({ text: t, read: true })).concat(q); if (!cur) pump(); return true; }
      if (!h) return false;
      if (h === 'cut' && x.read) { hold(); back(x); x.ask = false; }
      end(x, h);
      return quiet;
    },
    // Whether these words, for an agent, are about the reading instead ("yes" to "Want the rest?").
    meant(text) {
      const s = words(text).join(' '), on = isOpen('asked') || !!(cur && cur.ask);
      return (on && /^(yes|yeah|yep|sure|ok|okay|please|yes please|sure please|the rest|yes the rest|go ahead|yes go ahead)$/.test(s))
        || ((on || isOpen('paused')) && /^(yes |ok |okay |please )?(go on|keep going|continue|carry on|keep reading|read on|continue reading|read (me )?(the rest|it all|all of it|everything))( please)?$/.test(s));
    },
    // Something else was said to an agent: a later "yes" is for it.
    past() { open = ''; },
  };
}
module.exports = { setUp, pieces, heard };
