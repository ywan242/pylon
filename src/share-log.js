'use strict';
// A share's log (share.js) made short again: which of its messages still say something, so that the
// relay can leave the rest. Only the owner's Pylon asks for it; the relay can't read them.
//
// The ones that stay are the messages as they were sent, with their own numbers. So whoever reads the
// log after that, from the start or from anywhere in it, a Pylon of before this too, comes to the
// same as with all of it:
// - a value: the message with its latest clock. (A deletion too: someone away may still hold it.)
// - a text: the last that counted. A change that didn't count can only be left by one who has the
//   change that counted before it: where such a one stays (for something else in it), that one does too.
//   And each sender's own last one: it writes no further until it has read that back (share.js, T.sent).
// - a value sent in pieces: all of them, or none. One still on its way stays, unless a later value came already.
// - what it's called: the last that says so. And the last of all.
const later = (a, b) => (!b || a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]));
const GROUP = 600 * 1024; // as share.js sends them
const breathe = () => new Promise((r) => setImmediate(r));

// log: [{seq, d}]; open(d) → what's in it, null when it can't be read; texts: this app's texts are put together.
// → { to, keep: [seq], move: [{ ops, from: [seq] }] }: up to number `to` only keep's stay. Once a move's ops
// are in the log again (with the clocks they had), its messages can go too: they were mostly of the past.
async function slim(log, { open, texts }) {
  const keys = new Map(); // key → { text, plain, all: [event], win, last }
  const evs = new Map(); // number → what it says: [event]
  const sets = new Map(), whole = new Set(), need = new Set();
  let title = 0, n = 0;
  const say = (who, k, v, t, more, seq, seqs, size) => {
    if (!Array.isArray(t)) return;
    const K = keys.get(k) || { all: [] }, e = { k, seq, seqs, size, before: null };
    keys.set(k, K); K.all.push(e);
    for (const q of seqs) evs.set(q, (evs.get(q) || []).concat(e));
    if (texts && typeof v === 'string') {
      K.text = true;
      // (The same one twice, from a sender that was cut off: both, as the first is the one that counted.)
      const own = (K.of = K.of || new Map()).get(who), id = more && more.id;
      if (own && id && own.id === id) own.all.push(e); else K.of.set(who, { id, all: [e] });
      const counts = !more || !K.last || more.on >= K.last.seq;
      if (!counts || (more && more.over)) e.before = K.last || null;
      if (counts) K.last = e;
      return;
    }
    K.plain = true;
    if (later(t, K.win && K.win.t)) { K.win = e; e.t = t; }
  };
  for (const m of log) {
    if ((n += m.d.length) > 4 << 20) { n = 0; await breathe(); }
    const x = open(m.d);
    if (!x) continue; // nobody can read it
    if (!Array.isArray(x.ops)) { need.add(m.seq); continue; } // of a later Pylon: not ours to judge
    if (x.title) title = m.seq;
    for (const [k, v, t, more] of x.ops) say(x.from, k, v, t, more, m.seq, [m.seq], Buffer.byteLength(JSON.stringify([k, v, t])));
    const p = x.piece;
    if (!p || !p.id || whole.has(p.id) || !(p.of > 0 && p.of < 10000 && p.i >= 0 && p.i < p.of)) continue;
    const S = sets.get(p.id) || { k: p.k, t: p.t, got: new Set(), seqs: [], size: 0, d: [] };
    sets.set(p.id, S); S.got.add(p.i); S.seqs.push(m.seq); S.size += m.d.length; S.d[p.i] = String(p.d);
    if (S.got.size < p.of) continue;
    sets.delete(p.id); whole.add(p.id);
    let v; try { v = JSON.parse(S.d.join('')); } catch (e) { continue; }
    say(x.from, p.k, v, p.t, p.more, m.seq, S.seqs, S.size);
  }
  const wants = new Map(); // number → the values it's kept for, when it's for those only
  const must = (seq) => {
    for (const l = [seq]; l.length;) { // (a list: one text can have thousands in a row)
      const q = l.pop();
      if (need.has(q)) continue;
      need.add(q);
      for (const e of evs.get(q) || []) if (e.before) l.push(...e.before.seqs);
    }
  };
  for (const q of [...need]) { need.delete(q); must(q); }
  if (title) must(title);
  if (log.length) must(log[log.length - 1].seq); // (the relay's next number goes by the last)
  for (const S of sets.values()) {
    const K = keys.get(S.k);
    if (!(K && K.win && !K.text && Array.isArray(S.t) && later(K.win.t, S.t))) S.seqs.forEach(must);
  }
  for (const K of keys.values()) {
    if (K.text && K.plain) for (const e of K.all) e.seqs.forEach(must); // both ways: what comes of it goes by all of them
    else if (K.text) for (const e of [K.last, ...[...K.of.values()].flatMap((x) => x.all)]) e.seqs.forEach(must);
    else if (K.win && K.win.seqs.length > 1) K.win.seqs.forEach(must);
    else if (K.win) wants.set(K.win.seq, (wants.get(K.win.seq) || []).concat(K.win));
  }
  // A message kept for a small part of it: that part can be said again in a new one.
  const by = new Map(log.map((m) => [m.seq, m])), move = [];
  let cur = null, size = 0;
  for (const [seq, l] of wants) {
    if (need.has(seq)) continue;
    const own = l.reduce((a, e) => a + e.size, 0);
    if (own * 1.34 > by.get(seq).d.length / 2) { must(seq); continue; }
    // (Nor one with a text's change that didn't count: until its move it stays, and would count without the one before it.)
    if (evs.get(seq).some((e) => e.before)) { must(seq); continue; }
    if ((n += by.get(seq).d.length) > 4 << 20) { n = 0; await breathe(); }
    if (!cur || size + own > GROUP) { move.push(cur = { ops: [], from: [] }); size = 0; }
    const alive = new Set(l.map((e) => e.k)), seen = new Map();
    for (const [k, v, t] of open(by.get(seq).d).ops) if (alive.has(k) && Array.isArray(t) && (!seen.has(k) || later(t, seen.get(k)[2]))) seen.set(k, [k, v, t]);
    cur.ops.push(...seen.values()); cur.from.push(seq); size += own;
  }
  // (One alone gains nothing by a new message.)
  const worth = move.filter((x) => x.from.reduce((a, q) => a + by.get(q).d.length, 0) > 2 * Buffer.byteLength(JSON.stringify(x.ops)) * 1.34);
  for (const x of move) if (!worth.includes(x)) x.from.forEach(must);
  // What stays for something else in it isn't let go of after a move.
  for (const x of worth) x.from = x.from.filter((q) => !need.has(q));
  return { to: log.length ? log[log.length - 1].seq : 0, keep: [...need].sort((a, b) => a - b), move: worth.filter((x) => x.from.length) };
}

module.exports = { slim };
