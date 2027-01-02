'use strict';
// Functions the formula parser gets wrong or hasn't got, as Excel answers them: text compared
// without its case, a blank cell equal to "" (and to 0), blanks and text left out of statistics,
// criteria (">=2026-02-01", "<>", "a*") read the same way everywhere. Checked against Excel's
// answers; each takes the parser's own argument objects ({ value, … }, see `val`).
module.exports = function sheetFns({ FormulaError, val, flat, parseInput }) {
  const F = {};
  const N = FormulaError;
  const fail = (e) => { throw e; };
  const isE = (v) => v instanceof FormulaError;
  const blank = (v) => v === null || v === undefined;
  const one = (a) => { const v = val(a); const x = Array.isArray(v) ? (Array.isArray(v[0]) ? v[0][0] : v[0]) : v; if (isE(x)) throw x; return x; };
  const text = (a) => { const v = one(a); return blank(v) ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? String(Number(v.toPrecision(15))) : String(v); };
  const given = (a) => a !== undefined && !(a && a.omitted);
  const num = (a, d) => {
    if (!given(a) && d !== undefined) return d;
    const v = one(a);
    if (blank(v)) return 0;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const p = parseInput(String(v)).v;
    return typeof p === 'number' ? p : fail(N.VALUE);
  };
  const whole = (a) => { const v = val(a); return Array.isArray(v) && Array.isArray(v[0]) ? v : grid(a); }; // (the range itself, not a copy)
  const grid = (a) => { const v = val(a); return Array.isArray(v) ? v.map((r) => (Array.isArray(r) ? r : [r])) : [[v]]; };
  // The numbers of some ranges: blanks, text and TRUE/FALSE in them don't count; an error does.
  const nums = (...as) => {
    const out = [];
    for (const a of as) {
      const w = val(a), v = w && w._data ? w._data : w; // (A1:A9,C1:C9): all of them
      if (Array.isArray(v)) { for (const x of flat(v)) { if (isE(x)) throw x; if (typeof x === 'number') out.push(x); } } else if (a && a.isCellRef) { if (isE(v)) throw v; if (typeof v === 'number') out.push(v); } else if (given(a)) out.push(num(a));
    }
    return out;
  };
  const wild = (s) => new RegExp('^' + s.replace(/~([*?~])|([.+^${}()|[\]\\])|(\*)|(\?)/g, (m, lit, esc, star) => (lit ? '\\' + lit : esc ? '\\' + esc : star ? '[\\s\\S]*' : '[\\s\\S]')) + '$', 'i');
  const same = (a, b) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);
  // A criterion, as in COUNTIF: a value, or an operator and one ("<>", ">5", "=a*").
  function criterion(c) {
    if (isE(c)) return (v) => isE(v) && String(v) === String(c);
    if (blank(c)) c = 0;
    const m = typeof c === 'string' ? /^(<>|>=|<=|=|<|>)?([\s\S]*)$/.exec(c) : null;
    const op = (m && m[1]) || '=', raw = m ? m[2] : c;
    let want = raw;
    if (typeof raw === 'string') { const p = parseInput(raw[0] === "'" || raw[0] === '=' ? ' ' + raw : raw); if (typeof p.v === 'number' || typeof p.v === 'boolean') want = p.v; }
    if (op === '=' || op === '<>') {
      let hit;
      if (want === '') hit = m && m[1] ? blank : (v) => blank(v) || v === ''; // "=" and "<>": only a cell with nothing in it
      else if (typeof want === 'string') { const re = wild(want); hit = (v) => typeof v === 'string' && re.test(v); } else if (typeof want === 'number') hit = (v) => v === want || (typeof v === 'string' && v.trim() !== '' && parseInput(v).v === want);
      else hit = (v) => v === want;
      return op === '=' ? hit : (v) => !hit(v);
    }
    const than = (v, w) => (op === '>' ? v > w : op === '<' ? v < w : op === '>=' ? v >= w : v <= w);
    return (v) => typeof v === typeof want && (typeof v === 'string' ? than(v.toLowerCase(), want.toLowerCase()) : than(v, want));
  }
  // The cells of `from` where every range meets its criterion.
  function where(from, pairs) {
    const G = from && grid(from), out = [];
    const C = [];
    for (let i = 0; i < pairs.length; i += 2) C.push([grid(pairs[i]), criterion(one(pairs[i + 1]))]);
    if (!C.length) throw N.VALUE;
    // A range shorter than another (the sheet ends there) is blank below.
    const R = Math.max(...C.map((c) => c[0].length)), W = Math.max(...C.map((c) => c[0][0].length));
    for (let r = 0; r < R; r++) for (let c = 0; c < W; c++) if (C.every(([g, ok]) => ok((g[r] || [])[c]))) out.push(G ? (G[r] || [])[c] : 1);
    return out;
  }
  const numsOf = (l) => { for (const v of l) if (isE(v)) throw v; return l.filter((v) => typeof v === 'number'); };
  const sum = (l) => l.reduce((a, b) => a + b, 0);
  const mean = (l) => (l.length ? sum(l) / l.length : fail(N.DIV0));
  // An error in what's added up is the answer: a total that leaves it out looks right and isn't.
  F.SUM = (...a) => { let t = 0; for (const x of nums(...a)) t += x; return t; };
  F.AVERAGE = (...a) => mean(nums(...a));
  F.PRODUCT = (...a) => { const l = nums(...a); return l.length ? l.reduce((x, y) => x * y, 1) : 0; };
  F.MAX = (...a) => { let m; for (const x of nums(...a)) if (!(m >= x)) m = x; return m; };
  F.MIN = (...a) => { let m; for (const x of nums(...a)) if (!(m <= x)) m = x; return m; };
  F.SUMSQ = (...a) => sum(nums(...a).map((x) => x * x));
  F.COUNTIF = (r, c) => where(null, [r, c]).length;
  F.COUNTIFS = (...p) => where(null, p).length;
  F.SUMIF = (r, c, s) => sum(numsOf(where(given(s) ? s : r, [r, c])));
  F.SUMIFS = (s, ...p) => sum(numsOf(where(s, p)));
  F.AVERAGEIF = (r, c, s) => mean(numsOf(where(given(s) ? s : r, [r, c])));
  F.AVERAGEIFS = (s, ...p) => mean(numsOf(where(s, p)));
  F.MAXIFS = (s, ...p) => { const l = numsOf(where(s, p)); return l.length ? l.reduce((a, b) => Math.max(a, b)) : 0; };
  F.MINIFS = (s, ...p) => { const l = numsOf(where(s, p)); return l.length ? l.reduce((a, b) => Math.min(a, b)) : 0; };

  // Looking up: the place in a list. mode 0 exact (with * and ?), 1 the last not above it, -1 the last not below it.
  const order = (v) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
  const cmp = (a, b) => (order(a) !== order(b) ? order(a) - order(b) : typeof a === 'string' ? (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0) : a < b ? -1 : a > b ? 1 : 0);
  function place(key, list, mode) {
    if (blank(key)) key = 0;
    if (!mode) {
      const i = list.findIndex((v) => same(v, key));
      if (i >= 0 || typeof key !== 'string' || !/[*?~]/.test(key)) return i;
      const re = wild(key);
      return list.findIndex((v) => typeof v === 'string' && re.test(v));
    }
    let best = -1;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (blank(v) || isE(v) || order(v) !== order(key)) continue;
      const d = cmp(v, key) * mode;
      if (d <= 0) best = i; else break;
      if (d === 0 && mode < 0) break;
    }
    return best;
  }
  // A list looked through again and again (a VLOOKUP in each row) gets an index the second time.
  const seen = new WeakMap(), at0 = (v) => (typeof v === 'string' ? 's' + v.toLowerCase() : v);
  function find(key, G) {
    let m = seen.get(G);
    if (m === undefined) { seen.set(G, null); return place(key, G.map((r) => r[0]), 0); }
    if (!m) { m = new Map(); G.forEach((r, i) => { const k = at0(r[0]); if (!m.has(k)) m.set(k, i); }); seen.set(G, m); }
    const i = m.get(at0(blank(key) ? 0 : key));
    return i !== undefined ? i : typeof key === 'string' && /[*?~]/.test(key) ? place(key, G.map((r) => r[0]), 0) : -1;
  }
  const look = (key, G, at, approx) => {
    const k = one(key), n = Math.trunc(num(at));
    if (n < 1) return N.VALUE;
    if (n > G[0].length) return N.REF;
    const i = approx !== undefined && !num(approx) ? find(k, G) : place(k, G.map((r) => r[0]), 1);
    return i < 0 ? N.NA : G[i][n - 1];
  };
  F.VLOOKUP = (key, t, c, approx) => look(key, whole(t), c, approx);
  F.HLOOKUP = (key, t, r, approx) => { const G = grid(t); return look(key, G[0].map((_, j) => G.map((x) => x[j])), r, approx); };
  F.MATCH = (key, l, mode) => { const m = Math.sign(num(mode, 1)), G = whole(l), i = !m && G[0].length === 1 ? find(one(key), G) : place(one(key), flat(G), m); return i < 0 ? N.NA : i + 1; };
  F.CHOOSE = (i, ...vs) => { const n = Math.trunc(num(i)); return n < 1 || n > vs.length ? N.VALUE : val(vs[n - 1]); };
  F.SWITCH = (x, ...p) => {
    const v = one(x);
    for (let i = 0; i + 1 < p.length; i += 2) if (same(blank(v) ? 0 : v, one(p[i]))) return val(p[i + 1]);
    return p.length % 2 ? val(p[p.length - 1]) : N.NA;
  };

  // Text.
  F.LEN = (a) => text(a).length;
  F.TRIM = (a) => text(a).replace(/ +/g, ' ').replace(/^ | $/g, '');
  F.SEARCH = (w, t, from) => {
    const what = text(w), s = text(t), at = Math.trunc(num(from, 1));
    if (at < 1 || at > s.length + 1) return N.VALUE;
    const i = s.slice(at - 1).search(new RegExp(wild(what).source.slice(1, -1), 'i'));
    return i < 0 ? N.VALUE : i + at;
  };
  F.VALUE = (a) => num(a);
  F.HYPERLINK = (url, name) => (given(name) ? one(name) : text(url));
  const cutAt = (s, seps, nth, ci) => {
    const hay = ci ? s.toLowerCase() : s, hits = [];
    for (const d of seps) { const x = ci ? d.toLowerCase() : d; if (x) for (let i = hay.indexOf(x); i >= 0; i = hay.indexOf(x, i + x.length)) hits.push([i, x.length]); }
    hits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    return nth > 0 ? hits[nth - 1] : hits[hits.length + nth];
  };
  const around = (after) => (t, d, nth, ci, end, none) => {
    const s = text(t), n = Math.trunc(num(nth, 1));
    if (!n) return N.VALUE;
    const h = cutAt(s, flat(val(d)).map(String), n, num(ci, 0) === 1);
    if (!h) return num(end, 0) === 1 ? (after === n > 0 ? '' : s) : given(none) ? one(none) : N.NA;
    return after ? s.slice(h[0] + h[1]) : s.slice(0, h[0]);
  };
  F.TEXTBEFORE = around(false);
  F.TEXTAFTER = around(true);
  const splitBy = (s, d) => { const l = flat(val(d)).map(String).filter(Boolean); if (!l.length) throw N.VALUE; return s.split(new RegExp(l.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'))); };
  F.TEXTSPLIT = (t, cols, rows, skip) => {
    const keep = (l) => (given(skip) && num(skip) ? l.filter(Boolean) : l);
    const R = (given(rows) ? keep(splitBy(text(t), rows)) : [text(t)]).map((s) => (given(cols) ? keep(splitBy(s, cols)) : [s]));
    const w = Math.max(...R.map((r) => r.length));
    return R.map((r) => r.concat(Array.from({ length: w - r.length }, () => N.NA)));
  };

  // Statistics, over the numbers only.
  const sorted = (l) => l.slice().sort((a, b) => a - b);
  const spread = (l, less) => { if (l.length <= less) throw N.DIV0; const m = mean(l); return sum(l.map((v) => (v - m) ** 2)) / (l.length - less); };
  const inc = (l, p) => { if (!l.length || p < 0 || p > 1) throw N.NUM; const s = sorted(l), x = p * (s.length - 1), i = Math.floor(x); return i + 1 < s.length ? s[i] + (x - i) * (s[i + 1] - s[i]) : s[i]; };
  const exc = (l, p) => { const s = sorted(l), x = p * (s.length + 1) - 1, i = Math.floor(x); if (!l.length || i < 0 || x > s.length - 1) throw N.NUM; return i + 1 < s.length ? s[i] + (x - i) * (s[i + 1] - s[i]) : s[i]; };
  const nth = (l, k, big) => { const s = sorted(l), n = Math.ceil(k); if (n < 1 || n > s.length) throw N.NUM; return big ? s[s.length - n] : s[n - 1]; };
  // Text, blanks and TRUE/FALSE count as 0; an error is the answer. (The parser's writes in the ranges it's given.)
  F.SUMPRODUCT = (...a) => {
    const G = a.map(whole), H = G[0].length, W = G[0][0].length;
    if (G.some((g) => g.length !== H || g[0].length !== W)) throw N.VALUE;
    let t = 0;
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) { let p = 1; for (const g of G) { const v = g[i][j]; if (isE(v)) throw v; p *= typeof v === 'number' ? v : 0; } t += p; }
    return t;
  };
  F.FREQUENCY = (data, bins) => { // how many up to each limit, and how many above the last (the parser's sorts the limits as text)
    const l = nums(data), B = nums(bins), up = sorted(B), n = new Map();
    up.forEach((b, i) => { if (!n.has(b)) n.set(b, l.filter((v) => v <= b && (!i || v > up[i - 1])).length); });
    return B.map((b, i) => [B.indexOf(b) === i ? n.get(b) : 0]).concat([[up.length ? l.filter((v) => v > up[up.length - 1]).length : l.length]]);
  };
  F.MEDIAN = (...a) => inc(nums(...a), 0.5);
  F.LARGE = (r, k) => nth(nums(r), num(k), true);
  F.SMALL = (r, k) => nth(nums(r), num(k), false);
  F.STDEV = F['STDEV.S'] = (...a) => Math.sqrt(spread(nums(...a), 1));
  F.STDEVP = F['STDEV.P'] = (...a) => Math.sqrt(spread(nums(...a), 0));
  F.VAR = F['VAR.S'] = (...a) => spread(nums(...a), 1);
  F.VARP = F['VAR.P'] = (...a) => spread(nums(...a), 0);
  F.PERCENTILE = F['PERCENTILE.INC'] = (r, p) => inc(nums(r), num(p));
  F.QUARTILE = F['QUARTILE.INC'] = (r, q) => inc(nums(r), Math.trunc(num(q)) / 4);
  F['PERCENTILE.EXC'] = (r, p) => exc(nums(r), num(p));
  F['QUARTILE.EXC'] = (r, q) => exc(nums(r), Math.trunc(num(q)) / 4);
  const rank = (avg) => (x, r, up) => {
    const l = nums(r), v = num(x), n = l.filter((y) => y === v).length;
    if (!n) return N.NA;
    return l.filter((y) => (num(up, 0) ? y < v : y > v)).length + 1 + (avg ? (n - 1) / 2 : 0);
  };
  F.RANK = F['RANK.EQ'] = rank(false);
  F['RANK.AVG'] = rank(true);
  F.MODE = F['MODE.SNGL'] = (...a) => { const l = nums(...a), n = new Map(); let best; for (const v of l) n.set(v, (n.get(v) || 0) + 1); for (const [v, c] of n) if (c > 1 && (best === undefined || c > n.get(best))) best = v; return best === undefined ? N.NA : best; };

  // Yes or no: a blank is no, a number other than 0 is yes; other text is an error.
  const yes = (v) => {
    if (isE(v)) throw v;
    if (blank(v)) return false;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    return /^true$/i.test(v) ? true : /^false$/i.test(v) ? false : fail(N.VALUE);
  };
  F.IFS = (...p) => { for (let i = 0; i + 1 < p.length; i += 2) if (yes(one(p[i]))) return val(p[i + 1]); return N.NA; };
  const instead = (bad) => (a, b) => {
    const v = val(a);
    if (Array.isArray(v)) { const B = grid(b); return v.map((row, i) => row.map((x, j) => (bad(x) ? (B[B.length === 1 ? 0 : i] || [])[B[0].length === 1 ? 0 : j] : blank(x) ? 0 : x))); }
    return bad(v) ? val(b) : v;
  };
  F.IFERROR = instead(isE);
  F.IFNA = instead((v) => isE(v) && N.NA.equals(v));
  F.NOT = (a) => !yes(one(a));

  // Each throws its error rather than returning it: handed back as the cell's value.
  for (const [k, fn] of Object.entries(F)) F[k] = (...a) => { try { const v = fn(...a); return blank(v) ? 0 : v; } catch (e) { if (isE(e)) return e; throw e; } };

  // References worked out as the sheet is read: OFFSET moves one, INDIRECT reads one from text.
  const refOf = (a) => { const r = a && a.ref; if (!r) return null; return r.from ? { sheet: r.sheet, from: Object.assign({}, r.from), to: Object.assign({}, r.to) } : { sheet: r.sheet, from: { row: r.row, col: r.col }, to: { row: r.row, col: r.col } }; };
  const asRef = (r) => (r.from.row === r.to.row && r.from.col === r.to.col ? { ref: { sheet: r.sheet, row: r.from.row, col: r.from.col } } : { ref: r });
  const ctx = {};
  const numIn = (c) => (a, d) => { if (a === null || a === undefined) return d; const x = c.retrieveRef(a); if (isE(x)) throw x; return Math.trunc(num({ value: x, isArray: Array.isArray(x) })); };
  // INDEX gives the reference on its own tab (the parser's loses the tab, and reads the formula's).
  ctx.INDEX = (c, from, row, col, area) => {
    const n = numIn(c);
    try {
      let i = n(row, 0), j = n(col, col === undefined ? undefined : 0);
      const a = n(area, 1), of = from && from.refs ? from.refs[a - 1] : a === 1 ? from : null;
      if (isE(of)) return of;
      if (of === null || of === undefined) return N.REF;
      const r = refOf(of), G = r ? null : grid(of);
      const H = r ? r.to.row - r.from.row + 1 : G.length, W = r ? r.to.col - r.from.col + 1 : G[0].length;
      if (j === undefined) [i, j] = H === 1 && W > 1 ? [1, i] : [i, 1]; // one number: along a row, or down
      if (i < 0 || j < 0) return N.VALUE;
      if (i > H || j > W) return N.REF;
      if (!r) return i && j ? G[i - 1][j - 1] : (i ? [G[i - 1]] : G).map((x) => (j ? [x[j - 1]] : x));
      return asRef({ sheet: r.sheet, from: { row: r.from.row + (i ? i - 1 : 0), col: r.from.col + (j ? j - 1 : 0) }, to: { row: i ? r.from.row + i - 1 : r.to.row, col: j ? r.from.col + j - 1 : r.to.col } });
    } catch (e) { if (isE(e)) return e; throw e; }
  };
  ctx.OFFSET = (c, base, dr, dc, h, w) => {
    const r = refOf(base);
    if (!r) return N.VALUE;
    const n = numIn(c);
    try {
      const H = n(h, r.to.row - r.from.row + 1), W = n(w, r.to.col - r.from.col + 1);
      let row = r.from.row + n(dr, 0), col = r.from.col + n(dc, 0);
      if (!H || !W) return N.REF;
      if (H < 0) row += H + 1; if (W < 0) col += W + 1;
      if (row < 1 || col < 1) return N.REF;
      return asRef({ sheet: r.sheet, from: { row, col }, to: { row: row + Math.abs(H) - 1, col: col + Math.abs(W) - 1 } });
    } catch (e) { if (isE(e)) return e; throw e; }
  };
  ctx.INDIRECT = (c, t) => {
    const m = /^(?:'((?:[^']|'')+)'!|([^'!]+)!)?\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(text(t).trim());
    if (!m) return N.REF;
    const col = (s) => s.toUpperCase().split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
    const a = { row: Number(m[4]), col: col(m[3]) }, b = m[5] ? { row: Number(m[6]), col: col(m[5]) } : a;
    return asRef({ sheet: m[1] ? m[1].replace(/''/g, "'") : m[2] || (c.position && c.position.sheet), from: { row: Math.min(a.row, b.row), col: Math.min(a.col, b.col) }, to: { row: Math.max(a.row, b.row), col: Math.max(a.col, b.col) } });
  };
  // IF keeps a reference a reference (=SUM(IF(…, A1:A9))), and takes a column of conditions.
  ctx.IF = (c, test, a, b) => {
    const t = c.retrieveRef(test), big = Array.isArray(t) && (t.length > 1 || (Array.isArray(t[0]) && t[0].length > 1));
    const A = a === null || a === undefined ? 0 : a, B = b === undefined ? false : b === null ? 0 : b;
    try {
      if (!big) return yes(one({ value: t, isArray: Array.isArray(t) })) ? A : B;
      const at = (x, i, j) => { const v = c.retrieveRef(x); if (!Array.isArray(v)) return v; const row = v[v.length === 1 ? 0 : i] || []; return row[row.length === 1 ? 0 : j]; };
      return t.map((row, i) => row.map((v, j) => { try { return at(yes(v) ? A : B, i, j); } catch (e) { if (isE(e)) return e; throw e; } }));
    } catch (e) { if (isE(e)) return e; throw e; }
  };
  // SUMIF and AVERAGEIF: the range to add is as big as the one looked through, wherever it's said to end.
  for (const name of ['SUMIF', 'AVERAGEIF']) {
    const fn = F[name];
    delete F[name];
    ctx[name] = (c, range, crit, s) => {
      const get = (a) => { const v = c.retrieveRef(a); return { value: v, isArray: Array.isArray(v) }; };
      const a = refOf(range), b = refOf(s);
      if (a && b) { b.to = { row: b.from.row + a.to.row - a.from.row, col: b.from.col + a.to.col - a.from.col }; s = { ref: b }; }
      return fn(get(range), get(crit === null ? 0 : crit), s === undefined || s === null ? undefined : get(s));
    };
  }
  // SUBTOTAL and AGGREGATE: one of these by its number. A cell with one of the two in it is left out (a total over
  // subtotals counts nothing twice), and AGGREGATE leaves out errors too when its option says so.
  const count = (a) => a.value[0].filter((v) => typeof v === 'number').length, filled = (a) => a.value[0].filter((v) => !blank(v)).length;
  const BY = [null, F.AVERAGE, count, filled, F.MAX, F.MIN, F.PRODUCT, F.STDEV, F.STDEVP, F.SUM, F.VAR, F.VARP, F.MEDIAN, F.MODE, F.LARGE, F.SMALL, F.PERCENTILE, F.QUARTILE, F['PERCENTILE.EXC'], F['QUARTILE.EXC']];
  const cells = (c, args, nested, errors) => {
    const out = [];
    for (const a of args.flatMap((x) => (x && x.refs) || [x])) {
      const v = c.retrieveRef(a), r = nested && refOf(a), not = r ? c.subtotals(r.sheet).filter((t) => t.row >= r.from.row && t.row <= r.to.row && t.col >= r.from.col && t.col <= r.to.col) : [];
      const G = Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? x : [x])) : [[v]];
      const skip = new Set(not.map((t) => `${t.row - r.from.row},${t.col - r.from.col}`));
      G.forEach((row, i) => row.forEach((x, j) => { if (!(errors && isE(x)) && !(skip.size && skip.has(`${i},${j}`))) out.push(x); }));
    }
    return { value: [out], isArray: true };
  };
  ctx.SUBTOTAL = (c, which, ...refs) => {
    try { const n = numIn(c)(which, 0), k = n > 100 ? n - 100 : n; return k >= 1 && k <= 11 && refs.length ? BY[k](cells(c, refs, true, false)) : N.VALUE; } catch (e) { if (isE(e)) return e; throw e; }
  };
  ctx.AGGREGATE = (c, which, option, ...refs) => {
    try {
      const k = numIn(c)(which, 0), o = numIn(c)(option, 0), nth = k >= 14;
      if (k < 1 || k > 19 || o < 0 || o > 7 || refs.length < (nth ? 2 : 1)) return N.VALUE;
      const at = nth ? c.retrieveRef(refs[1]) : null;
      return BY[k](cells(c, nth ? refs.slice(0, 1) : refs, o < 4, [2, 3, 6, 7].includes(o)), ...(nth ? [{ value: at, isArray: Array.isArray(at) }] : []));
    } catch (e) { if (isE(e)) return e; throw e; }
  };
  // How the parser calls these: with values, not its own context; OFFSET with the reference itself.
  const ready = (p, subtotals) => {
    p.subtotals = subtotals;
    const ours = new Set(Object.keys(F));
    p.funsNeedContextAndNoDataRetrieve = p.funsNeedContextAndNoDataRetrieve.filter((n) => !ours.has(n)).concat('OFFSET', 'SUBTOTAL', 'AGGREGATE');
    p.funsNeedContext = p.funsNeedContext.filter((n) => !ours.has(n));
    return p;
  };
  // = <> < > <= >=, on single values.
  const compare = (x, op, y) => {
    if (isE(x)) return x;
    if (isE(y)) return y;
    const like = (a, b) => (blank(a) ? (typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0) : a);
    const a = like(x, y), b = like(y, x), d = cmp(a, b);
    return op === '=' ? d === 0 : op === '<>' ? d !== 0 : op === '<' ? d < 0 : op === '>' ? d > 0 : op === '<=' ? d <= 0 : d >= 0;
  };
  return { functions: F, context: ctx, ready, compare, number: (v) => { try { return num(v); } catch (e) { return e; } } };
};
