'use strict';
// What Pylon has the voice say, one short piece at a time (src/voice.js). Given more than about 500 letters
// at once, the voice sums it up and leaves out the end; so a long text goes in pieces cut at sentence ends,
// each sent once the one before was said. An agent's long answer: its start, then "Want the rest?".
// send(text, line) says a piece: text is what's read, line how the voice is asked for it; did(line) is for pyl pylon log (letters, never what was said).
const MAX = 430; // bytes: Codex passes speech on in parts of 500, with the line around it
// Asked for like this it reads every word; given only the text it puts it its own way (both tried, 23 Dec).
const aloud = (s) => `Read this aloud exactly as it is written, every word: "${s.replace(/"/g, "'")}"`;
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

function setUp({ send, did }) {
  let q = [], cur = null, timer = null;
  let all = [], rest = [], asked = false, paused = false; // the last long answer: its pieces, those not read yet
  const now = (x, wait) => {
    cur = x; clearTimeout(timer);
    // Never said (or in words of its own): on with the next after the time it takes.
    timer = setTimeout(() => { if (x.over) back(); cur = null; pump(); }, (wait || 8000) + x.text.length * 110);
  };
  // The piece they spoke over is read again from its start when they want to go on.
  const back = () => { rest.unshift(cur.text); paused = true; };
  function pump() {
    if (cur || !q.length) return;
    const x = q.shift();
    now(x);
    const s = x.text + (x.ask ? REST : '');
    send(s, aloud(s));
  }
  const add = (list, read) => { q.push(...list.map((text) => ({ text, read: !!read, ask: read === 'ask' }))); pump(); };
  // The pieces still to come wait until the user asks for them.
  const hold = () => { const l = q.filter((x) => x.read); if (!l.length) return; rest = l.map((x) => x.text).concat(rest); q = q.filter((x) => !x.read); paused = true; };
  return {
    clear() { clearTimeout(timer); q = []; cur = null; all = []; rest = []; asked = paused = false; },
    tell(text) { asked = false; add(pieces(text)); },
    // An agent's answer: a short one whole.
    answer(name, text) {
      q = q.filter((x) => !x.read);
      if (cur) cur.read = false; // (the last answer's: not kept for this one)
      const l = pieces(`${name} says: ${text}`, MAX - REST.length);
      all = l.slice(); asked = paused = false;
      const whole = l.length < 2 || (l.length === 2 && bytes(l[1]) < 200);
      rest = whole ? [] : l.slice(1);
      did(`reading ${whole ? 'all' : l[0].length} of ${l.join(' ').length} letters`);
      add(whole ? l : [l[0]], whole || 'ask');
      asked = !whole;
    },
    // The user wants the rest (or all of it again): the first piece for the desk to say, the others follow it. '': nothing is left.
    more(again) {
      hold();
      if (cur && cur.read) { back(); cur = null; }
      if (again) rest = all.slice();
      if (!rest.length) return '';
      const l = rest; rest = []; asked = paused = false;
      did(`reading ${again ? 'again' : 'on'}: ${l.join(' ').length} letters`);
      now({ text: l[0], read: true, first: true }, 20000);
      q = l.slice(1).map((text) => ({ text, read: true })).concat(q);
      return aloud(l[0]);
    },
    said(role, text) {
      // Their words may be written down only after what they asked for has begun: the piece being said goes on.
      if (role === 'user') { if (!cur || !cur.first) { hold(); if (cur && cur.read) cur.over = true; } return; }
      const h = cur && heard(cur.text + (cur.ask ? REST : ''), text);
      if (!h) return;
      const x = cur;
      clearTimeout(timer);
      if (h === 'cut' && x.read) { hold(); back(); }
      cur = null;
      pump();
    },
    // Whether these words, for an agent, are about the reading instead ("yes" to "Want the rest?").
    meant(text) {
      const s = words(text).join(' ');
      return (asked && /^(yes|yeah|yep|sure|ok|okay|please|yes please|sure please|the rest|yes the rest|go ahead|yes go ahead)$/.test(s))
        || ((asked || paused) && /^(yes |ok |okay |please )?(go on|keep going|continue|carry on|keep reading|read on|continue reading|read (me )?(the rest|it all|all of it|everything))( please)?$/.test(s));
    },
    // Something else was said to an agent: a later "yes" is for it.
    past() { asked = paused = false; },
  };
}
module.exports = { setUp, pieces, heard };
