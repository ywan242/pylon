'use strict';
// Two changes to one text, put together: line by line, and where both changed the same line, word by
// word. Both people's words stay. Only where both rewrote the same long part can't it be done: then
// mine is taken and `over` says that theirs (as it was) needs keeping beside it.
const CELLS = 4e6; // how much comparing is worth it; more than that counts as rewritten

// What changed from A to B: [{ from, to, put }], parts of A and what took their place, in order.
function changes(A, B) {
  let a = 0, z = 0;
  while (a < A.length && a < B.length && A[a] === B[a]) a++;
  while (z < A.length - a && z < B.length - a && A[A.length - 1 - z] === B[B.length - 1 - z]) z++;
  const n = A.length - z - a, m = B.length - z - a;
  if (!n && !m) return [];
  if (!n || !m || n * m > CELLS) return [{ from: a, to: a + n, put: B.slice(a, a + m) }];
  // The longest run of things both have, in order; from its end back, so it can be walked forward.
  const w = m + 1, L = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = A[a + i] === B[a + j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const out = [];
  let i = 0, j = 0, cur = null;
  while (i < n || j < m) {
    if (i < n && j < m && A[a + i] === B[a + j]) { cur = null; i++; j++; continue; }
    if (!cur) out.push(cur = { from: a + i, to: a + i, put: [] });
    if (j >= m || (i < n && L[(i + 1) * w + j] >= L[i * w + j + 1])) { i++; cur.to = a + i; } else cur.put.push(B[a + j++]);
  }
  return out;
}
// Walks both lists of changes together: parts only one side changed go in; where they meet,
// clash(base, mine, theirs) says what does.
function weave(base, mine, theirs, clash) {
  const M = changes(base, mine), T = changes(base, theirs), out = [];
  let at = 0, i = 0, j = 0;
  while (i < M.length || j < T.length) {
    const m = M[i], t = T[j], first = !t || (m && m.from <= t.from) ? m : t;
    // A group: changes that overlap, or begin at the same place.
    const from = first.from;
    let to = first.to;
    const gm = [], gt = [];
    for (let more = true; more;) {
      more = false;
      const meets = (c) => c && (c.from < to || (c.from === from && (c.from === to || c.from === c.to || gm.length + gt.length === 0)));
      if (meets(M[i])) { to = Math.max(to, M[i].to); gm.push(M[i++]); more = true; }
      if (meets(T[j])) { to = Math.max(to, T[j].to); gt.push(T[j++]); more = true; }
    }
    out.push(...base.slice(at, from));
    at = to;
    const side = (g) => { const r = []; let p = from; for (const c of g) { r.push(...base.slice(p, c.from), ...c.put); p = c.to; } return r.concat(base.slice(p, to)); };
    if (!gt.length) out.push(...side(gm));
    else if (!gm.length) out.push(...side(gt));
    else {
      const a = side(gm), b = side(gt);
      out.push(...(a.length === b.length && a.every((x, k) => x === b[k]) ? a : clash(base.slice(from, to), a, b)));
    }
  }
  return out.concat(base.slice(at));
}

// Whether B is in A as it is, whole lines or whole words of it ("milk" isn't in "milkshake").
const has = (A, B) => { for (let i = 0; i + B.length <= A.length; i++) if (B.every((x, k) => x === A[i + k])) return true; return false; };
// Words, the space between them, and a table's | (its cells may have no space around them).
const words = (s) => s.match(/\s+|\||[^\s|]+/g) || [];

function mergeText(base, mine, theirs) {
  if (mine === theirs || theirs === base) return { text: mine, over: false };
  if (mine === base) return { text: theirs, over: false };
  let over = false;
  const lines = (b, m, t) => {
    if (!m.length) return t; // taken out by one, changed by the other: the change stays
    if (!t.length) return m;
    if (has(m, t)) return m;
    if (has(t, m)) return t;
    // New lines by both at the same place: one after the other.
    if (!b.length) return t.concat(m);
    const M = m.join('\n'), T = t.join('\n');
    // The same words changed by both stay next to each other; when that's a lot of them, the lines
    // stay whole instead.
    let many = 0;
    const W = weave(words(b.join('\n')), words(M), words(T), (wb, wm, wt) => {
      const m1 = wm.join(''), t1 = wt.join('');
      if (!m1.trim()) return wt;
      if (!t1.trim()) return wm;
      if (has(wm, wt)) return wm;
      if (has(wt, wm)) return wt;
      many += Math.max(1, Math.ceil(Math.min(wm.length, wt.length) / 8));
      return /\s$/.test(t1) || /^\s/.test(m1) ? wt.concat(wm) : wt.concat(' ', wm);
    });
    if (many <= 2) return W.join('').split('\n');
    if (Math.max(m.length, t.length) <= 8 && M.length + T.length < 4000) return t.concat(m);
    over = true;
    return m;
  };
  return { text: weave(base.split('\n'), mine.split('\n'), theirs.split('\n'), lines).join('\n'), over };
}

module.exports = { mergeText, changes };
