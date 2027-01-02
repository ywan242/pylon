'use strict';
// Sheets, Pylon's fourth app: real spreadsheets (.xlsx, also .csv) that people and agents both
// edit. New ones live in ~/Pylon/Sheets; any other spreadsheet (a task's, one in Files) opens
// the same way, edited in place. One model per open file, here in the main process: the page and
// pyl sheet change it through the same operations, formulas are worked out here, and every change
// is saved at once and shown live wherever the file is open.
//
// Formulas: fast-formula-parser (MIT) parses and evaluates them; functions it lacks come from
// formula.js (MIT), and a few newer ones (XLOOKUP, XMATCH, FILTER, SEQUENCE…) are written here.
// A formula whose answer is a table spills into the cells right and below it, as in Excel.
// .xlsx is read and written with ExcelJS (MIT), keeping what Pylon doesn't edit (fonts, borders,
// column widths); a file with charts, pictures or pivot tables opens read-only, since saving it
// would lose them. .xls, .ods and .numbers open read-only too (SheetJS reads them): an editable
// .xlsx copy is one click.
const fs = require('fs');
const KEEP = require('./keep');
const UNDO = require('./sheet-undo');
const path = require('path');
const { EventEmitter } = require('events');

const SELF = '.pylon';
const COLS = 16384, ROWS = 1048576;
const K = (r, c) => r * COLS + c;
const rOf = (k) => Math.floor(k / COLS), cOf = (k) => k % COLS;
const READABLE = new Set(['xlsx', 'xlsm', 'csv', 'tsv', 'xls', 'xlsb', 'ods', 'numbers', 'txt']);
const YOU = 'You';

/* ---------- Addresses ---------- */
function colName(c) { let s = ''; c++; while (c) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }
function colIndex(s) { let n = 0; for (const ch of String(s).toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
const addr = (r, c) => colName(c) + (r + 1);
const quoteSheet = (n) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(n) && !/^[A-Za-z]{1,3}\d+$/.test(n) ? n : `'${String(n).replace(/'/g, "''")}'`);
// "B12", "$B$12" → {r, c}
function parseCell(s) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(String(s).trim());
  if (!m) return null;
  const r = Number(m[2]) - 1, c = colIndex(m[1]);
  return r >= 0 && r < ROWS && c >= 0 && c < COLS ? { r, c } : null;
}
// "A1:C9", "Sheet 2!B:B", "'Q1 Sales'!3:5", "C4" → {sheet, r1, c1, r2, c2} (sheet '' when not said).
function parseRange(s) {
  s = String(s || '').trim();
  let sheet = '';
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.*)$/.exec(s);
  if (m) { sheet = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2]; s = m[3]; }
  s = s.replace(/\$/g, '');
  let r1, c1, r2, c2, x;
  if ((x = /^([A-Za-z]{1,3})(\d+)(?::([A-Za-z]{1,3})(\d+))?$/.exec(s))) {
    r1 = Number(x[2]) - 1; c1 = colIndex(x[1]);
    r2 = x[3] ? Number(x[4]) - 1 : r1; c2 = x[3] ? colIndex(x[3]) : c1;
  } else if ((x = /^([A-Za-z]{1,3}):([A-Za-z]{1,3})$/.exec(s))) { r1 = 0; r2 = ROWS - 1; c1 = colIndex(x[1]); c2 = colIndex(x[2]); } else if ((x = /^(\d+):(\d+)$/.exec(s))) { c1 = 0; c2 = COLS - 1; r1 = Number(x[1]) - 1; r2 = Number(x[2]) - 1; } else return null;
  if ([r1, r2, c1, c2].some((n) => !(n >= 0))) return null;
  return { sheet, r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: Math.min(c1, c2), c2: Math.max(c1, c2) };
}
const rangeName = (g) => (g.r1 === g.r2 && g.c1 === g.c2 ? addr(g.r1, g.c1) : `${addr(g.r1, g.c1)}:${addr(g.r2, g.c2)}`);

/* ---------- Formulas: references moved and shifted ---------- */
// References in a formula, outside its "strings": [sheet!]A1, A1:B2, A:C, 3:5, with $ kept.
const REF_RE = /(?<![A-Za-z0-9_.$'"\]])((?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)(?![A-Za-z0-9_(!])/g;
function mapRefs(f, fn) {
  return String(f).split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : part.replace(REF_RE, (all, pre, ref) => {
    const sheet = pre ? pre.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'") : '';
    const out = fn(sheet, ref, pre || '');
    return out === undefined ? all : out;
  }))).join('');
}
// One end of a reference: {r, c, ar (row $), ac (col $)}, r or c null for a whole column or row.
function endOf(s) {
  const m = /^(\$?)([A-Za-z]{1,3})?(\$?)(\d+)?$/.exec(s);
  if (!m) return null;
  return { ac: !!m[1], c: m[2] ? colIndex(m[2]) : null, ar: !!m[3], r: m[4] ? Number(m[4]) - 1 : null };
}
const endStr = (e) => `${e.c !== null ? (e.ac ? '$' : '') + colName(e.c) : ''}${e.r !== null ? (e.ar ? '$' : '') + (e.r + 1) : ''}`;
function splitRef(ref) {
  const [a, b] = ref.split(':');
  if (b === undefined) return [endOf(a)];
  // "3:5" and "A:C": one end each.
  if (/^\$?\d+$/.test(a)) { const x = /^(\$?)(\d+)$/.exec(a), y = /^(\$?)(\d+)$/.exec(b); return [{ ar: !!x[1], r: Number(x[2]) - 1, c: null, ac: false }, { ar: !!y[1], r: Number(y[2]) - 1, c: null, ac: false }]; }
  return [endOf(a), endOf(b)];
}
// A formula copied from one cell to another dr rows, dc columns away (relative parts move).
function moveFormula(f, dr, dc) {
  if (!dr && !dc) return f;
  return mapRefs(f, (sheet, ref, pre) => {
    const ends = splitRef(ref);
    for (const e of ends) {
      if (e.r !== null && !e.ar) e.r += dr;
      if (e.c !== null && !e.ac) e.c += dc;
      if ((e.r !== null && (e.r < 0 || e.r >= ROWS)) || (e.c !== null && (e.c < 0 || e.c >= COLS))) return '#REF!';
    }
    return pre + ends.map(endStr).join(':');
  });
}
// A formula after rows/columns were put in or taken out of a sheet: axis 'r' or 'c'; n > 0 put n
// in before index at; n < 0 took -n out from at on. Only references to that sheet change.
function shiftFormula(f, own, target, axis, at, n) {
  return mapRefs(f, (sheet, ref, pre) => {
    if ((sheet || own).toLowerCase() !== target.toLowerCase()) return undefined;
    const ends = splitRef(ref);
    const k = axis === 'r' ? 'r' : 'c';
    if (ends.some((e) => e[k] === null)) return undefined; // a whole row/column the other way
    if (n > 0) { for (const e of ends) if (e[k] >= at) e[k] += n; return pre + ends.map(endStr).join(':'); }
    const lo = at, hi = at - n - 1;
    if (ends.length === 1) {
      const e = ends[0];
      if (e[k] >= lo && e[k] <= hi) return '#REF!';
      if (e[k] > hi) e[k] += n;
      return pre + endStr(e);
    }
    let [a, b] = ends;
    if (a[k] >= lo && b[k] <= hi) return '#REF!';
    if (a[k] > hi) a[k] += n; else if (a[k] >= lo) a[k] = lo;
    if (b[k] > hi) b[k] += n; else if (b[k] >= lo) b[k] = lo - 1;
    if (b[k] < a[k]) return '#REF!';
    return pre + endStr(a) + ':' + endStr(b);
  });
}
function renameInFormula(f, from, to) {
  return mapRefs(f, (sheet, ref, pre) => (pre && sheet.toLowerCase() === from.toLowerCase() ? `${quoteSheet(to)}!${ref}` : undefined));
}

/* ---------- Values ---------- */
const EPOCH = Date.UTC(1899, 11, 30);
const serialOf = (y, m, d, hh, mm, ss) => (Date.UTC(y, m - 1, d, hh || 0, mm || 0, ss || 0) - EPOCH) / 864e5;
const realDay = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d; }; // not February 31
const dateOfSerial = (n) => new Date(EPOCH + Math.round(n * 864e5));
let SSF = null;
const ssf = () => SSF || (SSF = require('xlsx').SSF);
// What someone typed (or an agent sent) → {v, f, z}: a formula, a number (with the format its
// look implies: $, %, a date), TRUE/FALSE, or text. 'text forces text.
function parseInput(x) {
  if (x === null || x === undefined) return { v: null };
  if (typeof x === 'number') return Number.isFinite(x) ? { v: x } : { v: null };
  if (typeof x === 'boolean') return { v: x };
  const s = String(x);
  if (s.length > 1 && s[0] === '=') return { f: s.slice(1).trim() };
  if (s[0] === "'") return { v: s.slice(1) };
  const t = s.trim();
  if (t === '') return { v: null };
  if (/^(true|false)$/i.test(t)) return { v: /^true$/i.test(t) };
  // Numbers, not codes: no leading zeros ("007"), not too long to keep exactly.
  let m;
  if (/^\+\d{8,}$/.test(t)) return { v: s }; // a phone number: +14155550123
  if ((m = /^([-+]?)(\$|€|£)?\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(%)?$/.exec(t)) && !/^0\d/.test(m[3]) && m[3].replace(/\D/g, '').length <= 15) {
    let v = Number(m[3].replace(/,/g, '')) * (m[1] === '-' ? -1 : 1);
    const dec = (m[3].split('.')[1] || '').length;
    if (m[4]) { v /= 100; return { v, z: dec ? '0.' + '0'.repeat(dec) + '%' : '0%' }; }
    if (m[2]) return { v, z: `${m[2]}#,##0${dec ? '.00' : ''}` };
    if (m[3].includes(',')) return { v, z: dec ? '#,##0.00' : '#,##0' };
    return { v };
  }
  if (/^[-+]?\d+(\.\d+)?e[-+]?\d+$/i.test(t)) return { v: Number(t) };
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t)) && realDay(+m[1], +m[2], +m[3]) && !(+m[4] > 23) && !(+m[5] > 59) && !(+m[6] > 59)) {
    return { v: serialOf(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]), z: m[4] ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd' };
  }
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t)) && realDay(+m[3], +m[1], +m[2])) return { v: serialOf(+m[3], +m[1], +m[2]), z: 'm/d/yyyy' };
  return { v: s };
}
// Whether it's a number format of Excel's: a place for the value, or only the letters of a date.
const isFormat = (z) => { const t = String(z).replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''); return /[0#?@]|General/i.test(t) || (/[ymdhs]/i.test(t) && !/[a-z]/i.test(t.replace(/am\/pm|a\/p/gi, '').replace(/[ymdhs]/gi, ''))); };
const isErr = (v) => !!(v && typeof v === 'object' && v.e);
// A value as the sheet shows it: its number format, or Excel's General look.
function display(v, z) {
  if (v === null || v === undefined || v === '') return '';
  if (isErr(v)) return v.e;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') {
    if (z && z !== 'General' && z !== '@') { try { return ssf().format(z, v); } catch (e) { /* as General */ } }
    if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
    const a = Math.abs(v);
    if (a !== 0 && (a < 1e-9 || a >= 1e15)) return v.toExponential(5).replace(/\.?0+e/, 'e');
    return String(Number(v.toPrecision(11)));
  }
  return String(v);
}
// Plain for an agent: numbers in full, dates as dates.
function plain(v, z) {
  if (typeof v === 'number' && z && /[dmy]/i.test(z.replace(/"[^"]*"/g, '')) && !/^\[?[hms]/i.test(z)) {
    const d = dateOfSerial(v);
    const s = d.toISOString();
    return /[hs]/i.test(z.replace(/"[^"]*"/g, '')) ? s.slice(0, 16).replace('T', ' ') : s.slice(0, 10);
  }
  if (typeof v === 'number') return String(Number(v.toPrecision(15)));
  return display(v, null);
}

/* ---------- Functions it adds ---------- */
let ENGINE = null;
function engine() {
  if (ENGINE) return ENGINE;
  const FP = require('fast-formula-parser');
  const FJ = require('@formulajs/formulajs');
  const { FormulaError } = FP;
  const errOf = (x) => {
    if (x instanceof FormulaError) return x;
    if (x instanceof Error) { const m = /#[A-Z/0!?]+/.exec(x.message || String(x)); return new FormulaError(m ? m[0] : '#VALUE!'); }
    return null;
  };
  const val = (a) => (a && typeof a === 'object' && 'value' in a && ('isArray' in a || 'isRangeRef' in a) ? a.value : a);
  const flat = (x) => (Array.isArray(x) ? x.flat(Infinity) : [x]);
  const out = (x) => { const e = errOf(x); if (e) return e; if (x === undefined) return null; return x; };
  // Operators on ranges work item by item, as in today's Excel: B2:B9>200 is a column of TRUE/FALSE
  // (for FILTER), B2:B9*C2:C9 a column of products. The parser itself only takes the first item.
  const { Infix, Prefix } = require('fast-formula-parser/formulas/operators');
  // (The parser's own copies the whole list again for every item: 5,000 running totals took 10 s.)
  require('fast-formula-parser/formulas/helpers').FormulaHelpers.flattenDeep = (a) => a.flat(Infinity);
  const FNS = require('./sheet-fns')({ FormulaError, val, flat, parseInput });
  if (!Infix.pylon) {
    Infix.pylon = true;
    // A minus makes a number of each item: --(A1:A9="x") is a column of 1 and 0, to be counted.
    Prefix.unaryOp = (signs, v) => {
      if (!signs.includes('-')) return v ?? 0;
      const less = signs.filter((x) => x === '-').length % 2 ? -1 : 1;
      const each = (x) => { if (Array.isArray(x)) return x.map(each); const n = x instanceof FormulaError ? x : FNS.number(x); return n instanceof FormulaError ? n : n && n * less; };
      return each(v);
    };
    const first = (x, is) => (is && Array.isArray(x) ? (Array.isArray(x[0]) ? x[0][0] : x[0]) : x);
    Infix.compareOp = (a, op, b, isA, isB) => FNS.compare(first(a, isA), op, first(b, isB));
  }
  for (const op of ['compareOp', 'concatOp', 'mathOp']) {
    const one = Infix[op];
    Infix[op] = (a, infix, b, isA, isB) => {
      const big = (x) => Array.isArray(x) && (x.length > 1 || (Array.isArray(x[0]) && x[0].length > 1));
      if (!big(a) && !big(b)) return one(a, infix, b, isA, isB);
      const A = Array.isArray(a), B = Array.isArray(b);
      const rows = Math.max(A ? a.length : 1, B ? b.length : 1);
      const cols = Math.max(A ? a[0].length : 1, B ? b[0].length : 1);
      const at = (x, is, i, j) => (Array.isArray(x) ? (x[x.length === 1 ? 0 : i] || [])[x[0].length === 1 ? 0 : j] : x);
      return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (__, j) => {
        const x = at(a, isA, i, j), y = at(b, isB, i, j);
        if (x instanceof FormulaError) return x;
        if (y instanceof FormulaError) return y;
        try { return one(x, infix, y, false, false); } catch (e) { return FormulaError.VALUE; }
      }));
    };
  }
  const probe = new FP({ onCell: () => null, onRange: () => [[null]] });
  // A range of its own, for functions that write in the one they're given.
  const own = (v) => (Array.isArray(v) ? v.map(own) : v);
  const functions = {};
  for (const [name, fn] of Object.entries(FJ)) {
    if (typeof fn !== 'function' || !/^[A-Z][A-Z0-9]*$/.test(name)) continue;
    let missing = false;
    try { probe.parse(name + '()', { sheet: 'S', row: 1, col: 1 }); } catch (e) { missing = /not implemented/i.test(e.message); }
    if (!missing) continue;
    functions[name] = (...args) => { try { return out(fn(...args.map((a) => own(val(a))))); } catch (e) { return errOf(e) || FormulaError.VALUE; } };
  }
  // Dotted names (STDEV.S, PERCENTILE.INC…) to formula.js's own.
  for (const [dotted, own] of Object.entries({ 'STDEV.S': 'STDEVS', 'STDEV.P': 'STDEVP', 'VAR.S': 'VARS', 'VAR.P': 'VARP', 'MODE.SNGL': 'MODESNGL', 'PERCENTILE.INC': 'PERCENTILEINC', 'PERCENTILE.EXC': 'PERCENTILEEXC', 'QUARTILE.INC': 'QUARTILEINC', 'QUARTILE.EXC': 'QUARTILEEXC', 'RANK.EQ': 'RANKEQ', 'RANK.AVG': 'RANKAVG', 'CEILING.MATH': 'CEILINGMATH', 'FLOOR.MATH': 'FLOORMATH', 'NORM.DIST': 'NORMDIST', 'NORM.INV': 'NORMINV', 'NETWORKDAYS.INTL': 'NETWORKDAYSINTL', 'WORKDAY.INTL': 'WORKDAYINTL' })) {
    if (functions[own] && !functions[dotted]) functions[dotted] = functions[own];
  }
  const col = (x) => flat(val(x));
  const same = (a, b) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);
  // XMATCH/XLOOKUP's matching: exact (0), exact or next smaller (-1), next larger (1), wildcard (2).
  const xfind = (key, list, mode, dir) => {
    mode = Number(mode || 0); dir = Number(dir || 1);
    const idx = list.map((_, i) => i);
    if (dir < 0) idx.reverse();
    if (mode === 2 && typeof key === 'string') {
      const re = new RegExp('^' + key.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/~\*/g, '\u0001').replace(/~\?/g, '\u0002').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\u0001/g, '\\*').replace(/\u0002/g, '\\?') + '$', 'i');
      return idx.find((i) => re.test(String(list[i] ?? ''))) ?? -1;
    }
    const hit = idx.find((i) => same(list[i], key));
    if (hit !== undefined || mode === 0) return hit ?? -1;
    let best = -1;
    for (const i of idx) {
      const v = list[i];
      if (typeof v !== typeof key) continue;
      if (mode === -1 && v < key && (best < 0 || v > list[best])) best = i;
      if (mode === 1 && v > key && (best < 0 || v < list[best])) best = i;
    }
    return best;
  };
  functions.XMATCH = (key, arr, mode, dir) => { const i = xfind(val(key), col(arr), val(mode), val(dir)); return i < 0 ? FormulaError.NA : i + 1; };
  functions.XLOOKUP = (key, look, ret, notFound, mode, dir) => {
    const L = val(look), R = val(ret);
    const i = xfind(val(key), flat(L), val(mode), val(dir));
    if (i < 0) return notFound !== undefined && val(notFound) !== null ? val(notFound) : FormulaError.NA;
    if (!Array.isArray(R)) return R;
    // A row of results when looking down a column with a wider return range, and so on.
    const vertical = Array.isArray(L) && L.length > 1;
    if (vertical) return R[i] && R[i].length > 1 ? [R[i]] : R[i] ? R[i][0] : FormulaError.REF;
    return R.length > 1 ? R.map((row) => [row[i]]) : R[0][i];
  };
  functions.FILTER = (arr, inc, ifEmpty) => {
    const A = val(arr), I = flat(val(inc));
    if (!Array.isArray(A)) return I[0] ? A : FormulaError.CALC || new FormulaError('#CALC!');
    const rows = A.length > 1 || A[0].length === 1 ? A.filter((_, i) => truthy(I[i])) : [A[0].filter((_, i) => truthy(I[i]))];
    if (!rows.length || !rows[0].length) return ifEmpty !== undefined ? val(ifEmpty) : new FormulaError('#CALC!');
    return rows;
  };
  const truthy = (x) => !!x && !(x instanceof FormulaError);
  functions.SEQUENCE = (rows, cols, start, step) => {
    const R = Number(val(rows) || 1), C = Number(val(cols) || 1), s = Number(val(start) ?? 1), d = Number(val(step) ?? 1);
    if (R * C > 100000) return FormulaError.VALUE;
    return Array.from({ length: R }, (_, i) => Array.from({ length: C }, (__, j) => s + (i * C + j) * d));
  };
  functions.SORTBY = (arr, by, order) => {
    const A = val(arr), B = flat(val(by)), o = Number(val(order) || 1);
    if (!Array.isArray(A)) return A;
    return A.map((r, i) => [r, B[i]]).sort((x, y) => (x[1] < y[1] ? -o : x[1] > y[1] ? o : 0)).map((x) => x[0]);
  };
  functions.IFS = functions.IFS || ((...a) => { for (let i = 0; i + 1 < a.length; i += 2) if (truthy(val(a[i]))) return val(a[i + 1]); return FormulaError.NA; });
  functions.CONCAT = functions.CONCAT || ((...a) => a.map((x) => flat(val(x)).map((v) => (v === null ? '' : String(v))).join('')).join(''));
  const rows2 = (x) => (Array.isArray(x) ? x.map((r) => (Array.isArray(r) ? r : [r])) : [[x]]);
  const keyOf = (row) => JSON.stringify(row.map((v) => (typeof v === 'string' ? v.toLowerCase() : v)));
  functions.UNIQUE = (arr, byCol, once) => {
    let A = rows2(val(arr));
    const bc = truthy(val(byCol)), only = truthy(val(once));
    if (bc) A = A[0].map((_, j) => A.map((r) => r[j]));
    const count = new Map();
    for (const r of A) count.set(keyOf(r), (count.get(keyOf(r)) || 0) + 1);
    const seen = new Set();
    let out = A.filter((r) => { const k = keyOf(r); if (seen.has(k)) return false; seen.add(k); return !only || count.get(k) === 1; });
    if (!out.length) return new FormulaError('#CALC!');
    if (bc) out = out[0].map((_, i) => out.map((r) => r[i]));
    return out;
  };
  functions.SORT = (arr, idx, order, byCol) => {
    let A = rows2(val(arr));
    const bc = truthy(val(byCol)), i = Number(val(idx) || 1) - 1, o = Number(val(order) || 1) < 0 ? -1 : 1;
    if (bc) A = A[0].map((_, j) => A.map((r) => r[j]));
    const cmp = (x, y) => (x === y ? 0 : x === null || x === undefined ? 1 : y === null || y === undefined ? -1 : typeof x === 'number' && typeof y === 'number' ? x - y : typeof x === 'number' ? -1 : typeof y === 'number' ? 1 : String(x).localeCompare(String(y), undefined, { sensitivity: 'base', numeric: true }));
    let out = A.slice().sort((x, y) => o * cmp(x[i], y[i]));
    if (bc) out = out[0].map((_, j) => out.map((r) => r[j]));
    return out;
  };
  functions.TOCOL =(arr) => { const A = val(arr); return Array.isArray(A) ? A.flat().filter((v) => v !== null).map((v) => [v]) : A; };
  Object.assign(functions, FNS.functions);
  ENGINE = { FP, FormulaError, functions, FNS };
  return ENGINE;
}

/* ---------- A workbook ---------- */
class Book {
  constructor(file, o) {
    this.file = file;
    this.ext = path.extname(file).slice(1).toLowerCase();
    this.sheets = [];
    this.xl = null; // the ExcelJS workbook, for .xlsx: what Pylon doesn't edit is kept in it
    this.xlTabs = new Map(); // xlId → its tab there. Our own numbers: ExcelJS gives a removed tab's to the next one
    this.readOnly = ''; // why it can't be changed here
    this.undoStack = []; this.redoStack = [];
    this.by = (o && o.by) || '';
    this.at = 0;
    this.savedAt = 0;
    this.notes = '';
    this.version = 0;
  }
  sheet(name) {
    if (name === undefined || name === null || name === '') return this.sheets[0];
    const n = String(name).toLowerCase();
    return this.sheets.find((s) => s.name.toLowerCase() === n) || (/^\d+$/.test(String(name)) ? this.sheets[Number(name) - 1] : null) || null;
  }
  sheetOr(name) { const s = this.sheet(name); if (!s) throw Object.assign(new Error(`No sheet “${name}”. Its sheets: ${this.sheets.map((x) => x.name).join(', ')}.`), { code: 64 }); return s; }
  static newSheet(name) { return { name, cells: new UNDO.Cells(), colW: {}, freeze: { r: 0, c: 0 }, merges: [], val: new Map(), spill: new Map(), spillOf: new Map() }; }
  // The used part of a sheet: {r2, c2} past the last value, -1 when empty.
  extent(sh) {
    let r2 = -1, c2 = -1;
    for (const [k, cell] of sh.cells) { if (cell.v === null && !cell.f && cell.v !== 0 && cell.v !== false) continue; const r = rOf(k), c = cOf(k); if (r > r2) r2 = r; if (c > c2) c2 = c; }
    for (const k of sh.spillOf.keys()) { const r = rOf(k), c = cOf(k); if (r > r2) r2 = r; if (c > c2) c2 = c; }
    return { r2, c2 };
  }
  // A cell's worked-out value.
  value(sh, r, c) {
    const k = K(r, c), cell = sh.cells.get(k);
    if (cell && cell.f) return sh.val.has(k) ? sh.val.get(k) : null;
    if (cell && cell.v !== undefined && cell.v !== null) return cell.v;
    if (sh.spillOf.has(k)) return sh.spill.get(sh.spillOf.get(k)).data[r - rOf(sh.spillOf.get(k))][c - cOf(sh.spillOf.get(k))];
    return null;
  }
  // What it shows: in its format, a number with none at full precision.
  shows(sh, r, c) { const v = this.value(sh, r, c), st = this.styleAt(sh, r, c); return typeof v === 'number' && !(st && st.z) ? String(Number(v.toPrecision(15))) : display(v, st && st.z); }
  styleAt(sh, r, c) { const cell = sh.cells.get(K(r, c)); return (cell && cell.s) || null; }

  /* Formulas: worked out again, all of them (about 10 µs each). */
  recalc() {
    const { FP, FormulaError, functions, FNS } = engine();
    const book = this;
    const wrap = (v) => (isErr(v) ? new FormulaError(v.e) : v);
    // The parser can't be used again while it's working, and a formula can need another's
    // answer mid-way: one parser for each depth of that.
    if (!this.parsers) this.parsers = [];
    this.parserAt = (d) => this.parsers[d] || (this.parsers[d] = this.makeParser());
    this.parser = true;
    this.depth = 0;
    if (!this.makeParser) this.makeParser = () => FNS.ready(new FP({
        functions, functionsNeedContext: FNS.context,
        onCell: ({ sheet, row, col }) => {
          const sh = book.sheet(sheet);
          if (!sh) return FormulaError.REF;
          return wrap(book.evalAt(sh, row - 1, col - 1));
        },
        onRange: (ref) => {
          const sh = book.sheet(ref.sheet);
          if (!sh) return [[FormulaError.REF]];
          const ex = book.extentCache.get(sh) || book.extent(sh);
          const r2 = Math.min(ref.to.row - 1, Math.max(ex.r2, ref.from.row - 1)), c2 = Math.min(ref.to.col - 1, Math.max(ex.c2, ref.from.col - 1));
          // A row read before is known, once all in it is worked out; so is a whole range, of the last few.
          // They're shared: a function that writes in what it's given gets a copy (own, in engine()).
          const c1 = ref.from.col - 1, id = `${c1}:${c2}`, out = [], all = `${sh.name}!${ref.from.row}:${r2}:${id}`;
          if (book.rangesRead.has(all)) return book.rangesRead.get(all);
          let of = book.rowsRead.get(sh);
          if (!of) book.rowsRead.set(sh, of = new Map());
          let known = of.get(id);
          if (!known) of.set(id, known = new Map());
          let sure = true;
          for (let r = ref.from.row - 1; r <= r2; r++) {
            let row = known.get(r);
            if (!row) {
              row = [];
              let whole = true;
              for (let c = c1; c <= c2; c++) { row.push(wrap(book.evalAt(sh, r, c))); if (!book.worked(sh, K(r, c))) whole = false; }
              if (whole) known.set(r, row); else sure = false;
            }
            out.push(row);
          }
          if (sure) { book.rangesRead.set(all, out); if (book.rangesRead.size > 16) book.rangesRead.delete(book.rangesRead.keys().next().value); }
          return out;
        },
      }), (name) => book.subtotals(book.sheet(name)));
    this.extentCache = new Map(); this.subs = new Map();
    // Spills are found again: a pass works them out, the next one sees them, until they settle.
    for (const sh of this.sheets) { sh.spill = new Map(); sh.spillOf = new Map(); }
    for (let pass = 0; pass < 4; pass++) {
      const before = this.sheets.map((sh) => [...sh.spill.keys()].map((k) => `${k}:${sh.spill.get(k).rows}x${sh.spill.get(k).cols}`).join(',')).join('|');
      for (const sh of this.sheets) { sh.val = new Map(); sh.done = new Set(); this.extentCache.set(sh, this.extent(sh)); }
      this.stack = new Set();
      this.rowsRead = new Map(); this.rangesRead = new Map();
      for (const sh of this.sheets) for (const [k, cell] of sh.cells) if (cell.f) this.evalAt(sh, rOf(k), cOf(k));
      const after = this.sheets.map((sh) => [...sh.spill.keys()].map((k) => `${k}:${sh.spill.get(k).rows}x${sh.spill.get(k).cols}`).join(',')).join('|');
      if (before === after) break;
      for (const sh of this.sheets) this.extentCache.set(sh, this.extent(sh));
    }
    for (const sh of this.sheets) delete sh.done;
    this.stack = this.rowsRead = this.rangesRead = null;
  }
  // The cells of a sheet with a SUBTOTAL or AGGREGATE in them: another one leaves them out.
  subtotals(sh) {
    if (!sh) return [];
    if (!this.subs.has(sh)) this.subs.set(sh, [...sh.cells].filter(([, c]) => c.f && /\b(SUBTOTAL|AGGREGATE)\s*\(/i.test(c.f)).map(([k]) => ({ row: rOf(k) + 1, col: cOf(k) + 1 })));
    return this.subs.get(sh);
  }
  // Whether a cell's value is final in this pass (not one that is still being worked out).
  worked(sh, k) {
    const cell = sh.cells.get(k), at = cell && cell.f ? k : cell && cell.v !== null && cell.v !== undefined ? undefined : sh.spillOf.get(k);
    return at === undefined || (sh.done || sh.val).has(at);
  }
  evalAt(sh, r, c) {
    const k = K(r, c), cell = sh.cells.get(k);
    if (!cell || !cell.f) {
      if (cell && cell.v !== null && cell.v !== undefined) return cell.v;
      const a = sh.spillOf.get(k);
      if (a !== undefined) {
        if (sh.done && !sh.done.has(a)) this.evalAt(sh, rOf(a), cOf(a));
        const sp = sh.spill.get(a);
        return sp && sh.spillOf.get(k) === a ? sp.data[r - rOf(a)][c - cOf(a)] : null;
      }
      return null;
    }
    if (sh.done ? sh.done.has(k) : sh.val.has(k)) return sh.val.get(k);
    const id = sh.name + '!' + k;
    if (this.stack.has(id)) return { e: '#CYCLE!' };
    if (this.depth > 400) return { e: '#CYCLE!' };
    this.stack.add(id);
    let v;
    this.depth++;
    try { v = this.parserAt(this.depth).parse(cell.f, { sheet: sh.name, row: r + 1, col: c + 1 }, true); } catch (e) { v = e; }
    this.depth--;
    this.stack.delete(id);
    v = this.norm(v);
    // A table: spilled right and down, unless something is in the way.
    if (Array.isArray(v)) {
      const rows = v.length, cols = Math.max(...v.map((x) => x.length));
      const data = v.map((row) => Array.from({ length: cols }, (_, j) => this.norm(row[j])));
      const old = sh.spill.get(k);
      if (old) this.unspill(sh, k);
      let blocked = false;
      for (let i = 0; i < rows && !blocked; i++) for (let j = 0; j < cols; j++) {
        if (!i && !j) continue;
        const t = K(r + i, c + j), other = sh.cells.get(t), owner = sh.spillOf.get(t);
        if ((other && (other.f || (other.v !== null && other.v !== undefined))) || (owner !== undefined && owner !== k)) { blocked = true; break; }
      }
      if (blocked || r + rows > ROWS || c + cols > COLS) v = { e: '#SPILL!' };
      else {
        sh.spill.set(k, { rows, cols, data });
        for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) if (i || j) sh.spillOf.set(K(r + i, c + j), k);
        v = data[0][0];
      }
    } else if (sh.spill.has(k)) this.unspill(sh, k);
    sh.val.set(k, v);
    if (sh.done) sh.done.add(k);
    return v;
  }
  unspill(sh, k) {
    const sp = sh.spill.get(k);
    if (!sp) return;
    for (let i = 0; i < sp.rows; i++) for (let j = 0; j < sp.cols; j++) { const t = K(rOf(k) + i, cOf(k) + j); if (sh.spillOf.get(t) === k) sh.spillOf.delete(t); }
    sh.spill.delete(k);
  }
  norm(v) {
    const { FormulaError } = engine();
    if (v instanceof FormulaError) {
      if (v.details && v.details instanceof FormulaError && /not implemented/i.test(v.details.message || '')) return { e: '#NAME?' };
      if ((v.error || v._error) === '#ERROR!') return { e: /not implemented/i.test(String(v.message)) ? '#NAME?' : '#ERROR!' };
      return { e: v.error || String(v._error || '#VALUE!') };
    }
    if (v && v._error) return { e: v._error };
    if (v instanceof Error) { const m = /#[A-Z/0!?]+/.exec(v.message || ''); return { e: m ? m[0] : '#ERROR!' }; }
    if (Array.isArray(v)) {
      const rows = v.map((x) => (Array.isArray(x) ? x : [x]));
      if (rows.length === 1 && rows[0].length === 1) return this.norm(rows[0][0]);
      return rows;
    }
    if (v === undefined || v === null) return 0;
    if (typeof v === 'number' && !Number.isFinite(v)) return { e: '#NUM!' };
    return v;
  }
  // A formula worked out once, written nowhere: its answer (a table stays a table).
  calc(sheetName, f) {
    const sh = this.sheetOr(sheetName);
    if (!this.parser) this.recalc();
    this.extentCache = new Map(this.sheets.map((s) => [s, this.extent(s)]));
    this.stack = new Set();
    this.rowsRead = new Map(); this.rangesRead = new Map();
    let v;
    this.depth = 1;
    try { v = this.parserAt(1).parse(String(f).replace(/^=/, ''), { sheet: sh.name, row: 1, col: 1 }, true); } catch (e) { v = e; }
    this.depth = 0;
    this.stack = this.rowsRead = this.rangesRead = null;
    return this.norm(v);
  }
}

/* ---------- Reading and writing files ---------- */
function parseDelimited(text, sep) {
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch;
    } else if (ch === '"' && f === '') q = true;
    else if (ch === sep) { row.push(f); f = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += ch;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
const sepOf = (text, ext) => (ext === 'tsv' ? '\t' : ((text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ','));
const argbOf = (c) => (c && typeof c.argb === 'string' && c.argb.length >= 6 ? '#' + c.argb.slice(-6).toUpperCase() : '');

// A text file's words: UTF-8, UTF-16 with its mark, else as Windows and older Excel write it (José).
function textOf(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf); } catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
// What a cell of the file holds, as a cell here has it: its text without its looks, a date as its number.
// What the file has of a cell besides its words (a link, some of them in bold): it goes where the cell goes
// (sorted, pasted, taken back). A symbol, so nothing that reads or sends a cell sees it.
const RICH = Symbol('rich');
// The same words put in a cell again (typed, or from another Pylon): it keeps what it had of these.
const keepRich = (old, cell) => (old && old[RICH] && !cell.f && cell.v === old.v ? Object.assign({}, cell, { [RICH]: old[RICH] }) : cell);
function plainValue(cell) {
  let v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if (cell.formula || v.formula || v.sharedFormula) v = null; else if (v.richText) v = v.richText.map((x) => x.text).join(''); else if ('text' in v) v = v.text && typeof v.text === 'object' && v.text.richText ? v.text.richText.map((x) => x.text).join('') : v.text; else if (v.error) v = v.error; else v = null;
  }
  if (v instanceof Date) v = (v.getTime() - EPOCH) / 864e5;
  return v === undefined ? null : v;
}
async function load(book) {
  const ext = book.ext;
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    let text = textOf(fs.readFileSync(book.file));
    book.csv = { sep: '', bom: text.charCodeAt(0) === 0xfeff, eol: /\r\n/.test(text) ? '\r\n' : '\n' };
    if (book.csv.bom) text = text.slice(1);
    book.csv.sep = sepOf(text, ext);
    const sh = Book.newSheet(path.basename(book.file, path.extname(book.file)).replace(/[\\/?*:[\]]+/g, ' ').trim().slice(0, 31) || 'Sheet1');
    const rows = parseDelimited(text, book.csv.sep);
    rows.forEach((row, r) => row.forEach((s, c) => {
      if (s === '') return;
      const p = /^[='@]/.test(s) ? { v: s } : parseInput(s);
      const cell = p.z ? { v: p.v, s: { z: p.z } } : { v: p.v };
      // As it's written in the file (2.10, 12E5): saved like that again unless the cell changes.
      if (cell.v !== s) cell.raw = s;
      sh.cells.set(K(r, c), cell);
    }));
    book.sheets = [sh];
    if (ext === 'txt') book.readOnly = 'A text file opens as a table to read. Make an editable copy to change it.';
    return;
  }
  if (ext === 'xlsx' || ext === 'xlsm') {
    // What ExcelJS can't keep: charts, pictures, pivot tables. Such a file is read-only here.
    try {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(fs.readFileSync(book.file));
      const names = Object.keys(zip.files);
      const has = (re) => names.some((n) => re.test(n));
      const lost = [has(/^xl\/charts\//) && 'charts', has(/^xl\/media\//) && 'pictures', has(/^xl\/pivotTables\//) && 'pivot tables'].filter(Boolean);
      if (lost.length) book.readOnly = `This file has ${lost.join(' and ')}, which Pylon can’t keep when saving, so it opens read-only. Make an editable copy to change it (the copy leaves them out).`;
    } catch (e) { /* read on */ }
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(book.file);
    book.xl = wb;
    book.sheets = wb.worksheets.map((ws) => {
      const sh = Book.newSheet(ws.name);
      sh.xlId = newId(book, ws);
      ws.eachRow({ includeEmpty: false }, (row, rn) => (row._cells || []).forEach((cell) => { // (those the file has: it can have one at each end of a row and none between)
        const r = rn - 1, c = cell.col - 1;
        const out = {};
        // Under a merged cell there's nothing of its own (the file says its first cell's value again).
        if (cell.isMerged && cell.master !== cell) return;
        const v = cell.value;
        if (v && typeof v === 'object' && (cell.formula || v.formula)) out.f = cell.formula || v.formula;
        else { out.v = plainValue(cell); if (v && (v.hyperlink || v.richText)) out[RICH] = v; }
        const s = {};
        const font = cell.font || {};
        if (font.bold) s.b = true;
        if (font.italic) s.i = true;
        if (font.underline) s.u = true;
        if (font.strike) s.x = true;
        const fc = argbOf(font.color); if (fc && fc !== '#000000') s.color = fc;
        const fill = cell.fill;
        if (fill && fill.type === 'pattern' && fill.pattern === 'solid') { const bg = argbOf(fill.fgColor); if (bg && bg !== '#FFFFFF') s.fill = bg; }
        const al = cell.alignment || {};
        if (['left', 'center', 'right'].includes(al.horizontal)) s.align = al.horizontal;
        if (al.wrapText) s.wrap = true;
        if (cell.numFmt && cell.numFmt !== 'General') s.z = cell.numFmt;
        if (Object.keys(s).length) out.s = s;
        if (out.f || (out.v !== null && out.v !== undefined) || out.s) sh.cells.set(K(r, c), out);
      }));
      (ws.columns || []).forEach((col, i) => { if (col && col.width && Math.abs(col.width - 9.14) > 0.3) sh.colW[i] = Math.round(col.width * 7 + 5); });
      const view = (ws.views || [])[0];
      if (view && view.state === 'frozen') sh.freeze = { r: view.ySplit || 0, c: view.xSplit || 0 };
      sh.merges = Object.keys((ws._merges) || {}).length ? Object.values(ws._merges).map((m) => m.range || String(m)) : [];
      return sh;
    });
    if (!book.sheets.length) book.sheets = [Book.newSheet('Sheet1')];
    return;
  }
  // .xls, .xlsb, .ods, .numbers: read with SheetJS, read-only.
  const XLSX = require('xlsx');
  const wb = XLSX.read(fs.readFileSync(book.file), { type: 'buffer', cellFormula: true, cellNF: true, cellDates: false });
  book.sheets = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name], sh = Book.newSheet(name);
    for (const a of Object.keys(ws)) {
      if (a[0] === '!') continue;
      const p = parseCell(a), x = ws[a];
      if (!p) continue;
      const out = x.f ? { f: x.f } : { v: x.t === 'e' ? x.w : x.v === undefined ? null : x.v };
      if (x.z && x.z !== 'General') out.s = { z: String(x.z) };
      sh.cells.set(K(p.r, p.c), out);
    }
    return sh;
  });
  book.readOnly = `.${ext} files open read-only. Make an editable copy (.xlsx) to change it.`;
}

// A sheet's cells as text, row by row, as they show (a number with no format at full precision).
function textRows(book, sh) {
  const ex = book.extent(sh), rows = [];
  for (let r = 0; r <= ex.r2; r++) {
    const row = [];
    for (let c = 0; c <= ex.c2; c++) row.push(book.shows(sh, r, c));
    rows.push(row);
  }
  return rows;
}
// A sheet as a page, to print.
function toHtml(book, sh, title) {
  const { esc } = require('../ui/pages/md.js');
  const td = (r, c, s) => {
    const st = book.styleAt(sh, r, c) || {}, v = book.value(sh, r, c);
    const css = [st.b && 'font-weight:600', st.i && 'font-style:italic', st.color && `color:${st.color}`, st.fill && `background:${st.fill}`,
      `text-align:${st.align || (typeof v === 'number' ? 'right' : 'left')}`].filter(Boolean).join(';');
    return `<td style="${esc(css)}">${esc(s)}</td>`;
  };
  return `<!doctype html><meta charset="utf-8"><style>
    body{font:9.5pt -apple-system,system-ui,sans-serif;color:#111;margin:0}h1{font-size:12pt;margin:0 0 8pt}
    table{border-collapse:collapse}td{border:0.5pt solid #ccc;padding:2pt 5pt;white-space:nowrap;vertical-align:top}
    </style><h1>${esc(title || sh.name)}</h1><table>${textRows(book, sh).map((row, r) => `<tr>${row.map((x, c) => td(r, c, x)).join('')}</tr>`).join('')}</table>`;
}
function delimited(book, sh, sep) {
  // A cell read from the file and not changed goes back as it was written.
  const rows = textRows(book, sh);
  if (book.csv) for (const [k, cell] of sh.cells) if (cell.raw !== undefined && !cell.f && rows[rOf(k)] && cOf(k) < rows[rOf(k)].length) rows[rOf(k)][cOf(k)] = cell.raw;
  const lines = rows.map((row) => row.map((s) => (/["\n\r]/.test(s) || s.includes(sep) ? '"' + s.replace(/"/g, '""') + '"' : s)).join(sep));
  return lines.join('\n') + (lines.length ? '\n' : '');
}
const newId = (book, ws) => { const id = (book.xlLast = (book.xlLast || 0) + 1); book.xlTabs.set(id, ws); return id; };
async function save(book) {
  const tmp = book.file + '.pyl-saving';
  if (book.ext === 'csv' || book.ext === 'tsv') {
    const c = book.csv || {};
    let text = delimited(book, book.sheets[0], c.sep || (book.ext === 'tsv' ? '\t' : ','));
    if (c.eol === '\r\n') text = text.replace(/\r?\n/g, '\r\n');
    fs.writeFileSync(tmp, (c.bom ? '\ufeff' : '') + text);
    fs.renameSync(tmp, book.file);
    return;
  }
  const ExcelJS = require('exceljs');
  const wb = book.xl || (book.xl = new ExcelJS.Workbook());
  // Tabs in the workbook as in the book, by the id each was given: the ones gone first, then those with another
  // name out of each other's way (two may swap theirs), then every name, and the new ones.
  const at = (sh) => book.xlTabs.get(sh.xlId), stays = new Set(book.sheets.map(at));
  for (const ws of wb.worksheets) if (!stays.has(ws)) wb.removeWorksheet(ws.id);
  for (const [id, ws] of book.xlTabs) if (!stays.has(ws)) book.xlTabs.delete(id);
  for (const sh of book.sheets) { const ws = at(sh); if (ws && ws.name !== sh.name) ws.name = `pyl-renaming ${ws.id}`; }
  for (const sh of book.sheets) {
    const ws = at(sh);
    if (ws) ws.name = sh.name; else sh.xlId = newId(book, wb.addWorksheet(sh.name));
  }
  book.sheets.forEach((sh, i) => { at(sh).orderNo = i; });
  for (const sh of book.sheets) {
    const ws = at(sh);
    // Merged cells are taken apart while the cells are written, and put together again after: one
    // under a merge would write over its first. One that holds something of its own now stays apart.
    for (const m of Object.values(ws._merges || {})) ws.unMergeCells(m.range);
    const merges = (sh.merges || []).filter((m) => { const g = parseRange(m); if (!g) return false; for (const [k, cell] of sh.cells) { const r0 = rOf(k), c0 = cOf(k); if ((r0 !== g.r1 || c0 !== g.c1) && r0 >= g.r1 && r0 <= g.r2 && c0 >= g.c1 && c0 <= g.c2 && (cell.f || (cell.v !== null && cell.v !== undefined))) return false; } return true; });
    // Cells Pylon no longer has: emptied (their borders stay).
    ws.eachRow({ includeEmpty: false }, (row, rn) => row.eachCell({ includeEmpty: false }, (cell, cn) => {
      if (!sh.cells.has(K(rn - 1, cn - 1))) { cell.value = null; }
    }));
    const rich = new Set();
    for (const cell of sh.cells.values()) if (cell[RICH]) rich.add(JSON.stringify(cell[RICH]));
    for (const [k, cell] of sh.cells) {
      const x = ws.getCell(rOf(k) + 1, cOf(k) + 1);
      if (cell.f) {
        const v = sh.val.get(k);
        const was = x.value && x.value.shareType === 'array' && x.value.formula === cell.f ? { shareType: 'array', ref: x.value.ref } : {};
        x.value = Object.assign(was, { formula: cell.f, result: isErr(v) ? { error: v.e } : v === null || v === undefined ? undefined : v });
      } else {
        // One not changed keeps what else the file has of it, unless that went with its cell elsewhere.
        const want = cell.v === undefined ? null : cell.v, own = cell[RICH], had = x.value && (x.value.hyperlink || x.value.richText) ? JSON.stringify(x.value) : '';
        if (own && plainValue({ value: own }) === want) { if (JSON.stringify(own) !== had) x.value = own; } else if (x.formula || plainValue(x) !== want || rich.has(had)) x.value = want;
      }
      const s = cell.s || {};
      const font = Object.assign({}, x.font || {});
      const want = { bold: !!s.b, italic: !!s.i, underline: !!s.u, strike: !!s.x };
      let fontChanged = false;
      for (const [key, on] of Object.entries(want)) if (!!font[key] !== on) { if (on) font[key] = true; else delete font[key]; fontChanged = true; }
      const fc = s.color ? 'FF' + s.color.slice(1) : '';
      if ((argbOf(font.color) || '') !== (s.color || '') && !(fc === '' && (!font.color || argbOf(font.color) === '#000000'))) { if (fc) font.color = { argb: fc }; else delete font.color; fontChanged = true; }
      if (fontChanged) x.font = font;
      const bg = x.fill && x.fill.type === 'pattern' && x.fill.pattern === 'solid' ? argbOf(x.fill.fgColor) : '';
      if ((bg || '') !== (s.fill || '')) x.fill = s.fill ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + s.fill.slice(1) } } : { type: 'pattern', pattern: 'none' };
      const al = Object.assign({}, x.alignment || {});
      if ((al.horizontal || '') !== (s.align || '') || !!al.wrapText !== !!s.wrap) {
        if (s.align) al.horizontal = s.align; else delete al.horizontal;
        if (s.wrap) al.wrapText = true; else delete al.wrapText;
        x.alignment = al;
      }
      if ((x.numFmt || '') !== (s.z || '') && !(!s.z && x.numFmt === 'General')) x.numFmt = s.z || 'General';
    }
    for (const [c, w] of Object.entries(sh.colW)) ws.getColumn(Number(c) + 1).width = Math.max(1, (w - 5) / 7);
    for (const m of merges) { try { ws.mergeCellsWithoutStyle(m); } catch (e) { /* over another: left apart */ } }
    ws.views = sh.freeze.r || sh.freeze.c ? [{ state: 'frozen', xSplit: sh.freeze.c, ySplit: sh.freeze.r }] : [];
  }
  await wb.xlsx.writeFile(tmp);
  fs.renameSync(tmp, book.file);
}

// Export: the whole book as .xlsx, or one sheet as .csv or .tsv. An .xlsx book is copied as it is
// (saved first), keeping all it has; any other is written afresh, its cells, formulas and styles.
async function exportBook(book, out, as, sheetName) {
  const sh = book.sheets.find((x) => x.name === sheetName) || book.sheets[0];
  if (as === 'csv' || as === 'tsv') { fs.writeFileSync(out, delimited(book, sh, as === 'tsv' ? '\t' : ',')); return out; }
  if (as !== 'xlsx') throw new Error('Export as xlsx, csv or tsv.');
  if (book.ext === 'xlsx') { fs.copyFileSync(book.file, out); return out; }
  const copy = Object.assign(Object.create(Object.getPrototypeOf(book)), book, { file: out, ext: 'xlsx', xl: null, xlTabs: new Map(),
    sheets: book.sheets.map((x) => Object.assign({}, x, { xlId: undefined })) });
  await save(copy);
  return out;
}

/* ---------- Sheets: the app ---------- */
class Sheets extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    fs.mkdirSync(path.join(dir, SELF), { recursive: true });
    this.metaFile = path.join(dir, SELF, 'sheets.json');
    this.meta = KEEP.readJson(this.metaFile, {}, KEEP.isMap);
    if (!this.meta.books) this.meta.books = {}; // abs path → {by, at, opened}
    this.open = new Map(); // abs path → Book (or a promise of one)
    this.making = new Set(); // paths of sheets being made
    setInterval(() => this.tidy(), 60000).unref();
  }
  saveMeta() { try { KEEP.writeJson(this.metaFile, this.meta); } catch (e) { /* later */ } }
  // A sheet in ~/Pylon/Sheets by its name (with or without .xlsx), or a spreadsheet anywhere by its path.
  resolve(q, base) {
    q = String(q || '').trim().replace(/^~(?=$|\/)/, require('os').homedir());
    if (!q) return '';
    if (path.isAbsolute(q) || q.startsWith('./') || q.startsWith('../') || (base && fs.existsSync(path.resolve(base, q)) && /\.[a-z]{3,7}$/i.test(q))) {
      const p = path.resolve(base || this.dir, q);
      return fs.existsSync(p) && fs.statSync(p).isFile() ? p : '';
    }
    const name = q.replace(/\.(xlsx|csv|tsv)$/i, '');
    for (const ext of ['xlsx', 'csv', 'tsv']) { const p = path.join(this.dir, `${name}.${ext}`); if (fs.existsSync(p)) return p; }
    const lower = name.toLowerCase();
    const hit = this.list().find((b) => b.name.toLowerCase() === lower) || this.list().filter((b) => b.name.toLowerCase().includes(lower));
    if (hit && !Array.isArray(hit)) return hit.file;
    return Array.isArray(hit) && hit.length === 1 ? hit[0].file : '';
  }
  // Sheets in ~/Pylon/Sheets, and others opened lately (a task's, one in Files), newest first.
  list() {
    const out = [];
    let names = [];
    try { names = fs.readdirSync(this.dir, { withFileTypes: true }); } catch (e) { /* none */ }
    for (const n of names) {
      if (!n.isFile() || n.name.startsWith('.') || n.name.startsWith('~$') || !/\.(xlsx|csv|tsv)$/i.test(n.name)) continue;
      const p = path.join(this.dir, n.name);
      let st; try { st = fs.statSync(p); } catch (e) { continue; }
      const m = this.meta.books[p] || {};
      out.push({ file: p, name: n.name.replace(/\.[^.]+$/, ''), ext: path.extname(n.name).slice(1).toLowerCase(), at: st.mtimeMs, size: st.size, by: m.at && m.at >= st.mtimeMs - 3000 ? m.by || YOU : m.by ? 'Outside Pylon' : '', here: true });
    }
    for (const [p, m] of Object.entries(this.meta.books)) {
      if (path.dirname(p) === this.dir || !m.opened || !fs.existsSync(p)) continue;
      const st = fs.statSync(p);
      out.push({ file: p, name: path.basename(p).replace(/\.[^.]+$/, ''), ext: path.extname(p).slice(1).toLowerCase(), at: st.mtimeMs, size: st.size, by: m.by || '', here: false });
    }
    return out.sort((a, b) => b.at - a.at);
  }
  known(p) { return path.dirname(p) === this.dir || !!this.meta.books[p]; }
  remember(p, o) {
    o = Object.assign({}, o || {});
    // The last agent that changed it stays when you type: comments on it go to that agent.
    if (o.by && o.by !== YOU && o.by !== 'Outside Pylon') o.lastAgent = o.by;
    this.meta.books[p] = Object.assign(this.meta.books[p] || {}, o); this.saveMeta();
  }
  // A new sheet in ~/Pylon/Sheets: empty, or from rows (a 2-D array), or a copy of a file.
  async create(name, o) {
    o = o || {};
    name = String(name || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Untitled sheet';
    name = name.replace(/\.(xlsx|csv|tsv)$/i, '');
    const dir = o.dir || this.dir;
    fs.mkdirSync(dir, { recursive: true });
    let p = path.join(dir, `${name}.xlsx`);
    for (let n = 2; fs.existsSync(p) || this.making.has(p); n++) p = path.join(dir, `${name} ${n}.xlsx`);
    this.making.add(p); // (two made at once with one name are two sheets)
    try { return await this.make(p, o); } finally { this.making.delete(p); }
  }
  async make(p, o) {
    const book = new Book(p, { by: o.by });
    if (o.from) {
      const src = new Book(o.from);
      await load(src);
      book.sheets = src.sheets.map((s) => Object.assign(Book.newSheet(s.name), { cells: new UNDO.Cells(s.cells), colW: Object.assign({}, s.colW), freeze: Object.assign({}, s.freeze) }));
    } else book.sheets = [Book.newSheet(o.sheet || 'Sheet1')];
    if (o.rows) setRows(book, book.sheets[0], 0, 0, o.rows);
    book.recalc();
    await save(book);
    book.savedAt = fs.statSync(p).mtimeMs;
    this.open.set(p, book);
    this.remember(p, { by: o.by || YOU, at: Date.now(), opened: Date.now() });
    this.emit('list');
    return book;
  }
  async get(p) {
    p = path.resolve(p);
    let b = this.open.get(p);
    if (b) return b instanceof Promise ? b : this.fresh(b);
    if (!fs.existsSync(p)) throw Object.assign(new Error('That spreadsheet isn’t there any more.'), { code: 64 });
    const ext = path.extname(p).slice(1).toLowerCase();
    if (!READABLE.has(ext)) throw Object.assign(new Error(`A .${ext} file isn’t a spreadsheet.`), { code: 64 });
    const pr = (async () => {
      const book = new Book(p);
      await load(book);
      book.recalc();
      book.savedAt = fs.statSync(p).mtimeMs;
      book.last = Date.now();
      return book;
    })();
    this.open.set(p, pr);
    try { b = await pr; } catch (e) { this.open.delete(p); throw e; }
    this.open.set(p, b);
    if (!this.meta.books[p] || !this.meta.books[p].opened) this.remember(p, { opened: Date.now() });
    return b;
  }
  // Changed on disk by something else (Excel, a script): read again, unless it's ours.
  async fresh(b) {
    b.last = Date.now();
    let st;
    try { st = fs.statSync(b.file); } catch (e) { return b; }
    // Read once for all who wait for it: a second reading would undo what the first one changed since.
    if (Math.abs(st.mtimeMs - b.savedAt) > 1 && !b.saving && !b.pending) {
      if (!b.reading) b.reading = this.reread(b, st).finally(() => { b.reading = null; });
      await b.reading;
    }
    return b;
  }
  async reread(b, st) {
    const nb = new Book(b.file);
    try { await load(nb); } catch (e) { return; }
    if (b.pending || b.saving) return; // (changed here meanwhile: that stays)
    Object.assign(b, { sheets: nb.sheets, xl: nb.xl, xlTabs: nb.xlTabs, xlLast: nb.xlLast, csv: nb.csv, readOnly: nb.readOnly, savedAt: st.mtimeMs, undoStack: [], redoStack: [], by: 'Outside Pylon', at: st.mtimeMs });
    b.recalc();
    b.version++;
    this.emit('change', { file: b.file, by: 'Outside Pylon', full: true });
  }
  tidy() {
    for (const [p, b] of this.open) if (!(b instanceof Promise) && !b.pending && !b.saving && Date.now() - (b.last || 0) > 10 * 60000 && !(b.watchers > 0)) this.open.delete(p);
  }

  /* Changes: one operation, saved at once, undoable, shown wherever it's open. */
  // o.shared: a change from someone it's shared with, which goes in even when it's locked here.
  async change(p, by, label, fn, o) {
    const b = await this.get(p);
    if (b.readOnly) throw Object.assign(new Error(b.readOnly), { code: 65 });
    const lock = this.lockOf ? this.lockOf(b.file) : '';
    if (lock && !(o && o.shared)) throw Object.assign(new Error(lock), { code: 65 });
    const before = new Map(b.sheets.map((sh) => [sh, sh.val])); // (recalc makes new ones)
    const { step, r } = UNDO.record(b, fn);
    b.recalc();
    UNDO.push(b.undoStack, Object.assign(step, { label, by }));
    b.redoStack = [];
    const changed = this.after(b, by, before, r && r.full);
    return Object.assign({ book: b, changed }, r || {});
  }
  after(b, by, before, full) {
    b.by = by; b.at = Date.now(); b.version++;
    // The cells whose shown value changed: so a page can update only those, and flash them.
    const changed = {};
    for (const sh of b.sheets) {
      const old = before && before.get(sh);
      const keys = [];
      if (old) {
        for (const [k, v] of sh.val) { const o = old.get(k); if (o !== v && JSON.stringify(o) !== JSON.stringify(v)) keys.push(k); }
        for (const k of old.keys()) if (!sh.val.has(k)) keys.push(k);
      }
      changed[sh.name] = keys;
    }
    this.queueSave(b, by);
    this.emit('change', { file: b.file, by, full: !!full, formulas: changed });
    return changed;
  }
  queueSave(b, by, ms) {
    b.pending = true;
    clearTimeout(b.saveTimer);
    b.saveTimer = setTimeout(() => this.saveNow(b, by).catch(() => {}), ms || 250);
  }
  // One save at a time: a change made while a big sheet is being written is saved right after it.
  async saveNow(b, by) {
    while (b.saving) await b.saving;
    if (!b.pending) return;
    clearTimeout(b.saveTimer);
    b.pending = false;
    const run = (async () => {
      try { await save(b); b.savedAt = fs.statSync(b.file).mtimeMs; b.saveError = ''; return null; } catch (e) { return e; }
    })();
    b.saving = run;
    const err = await run;
    b.saving = null;
    if (err) {
      // Kept, and tried again: what's shown is never thrown away because the disk was full.
      if (b.saveError !== err.message) this.emit('change', { file: b.file, by, error: err.message });
      b.saveError = err.message;
      if (!b.pending) this.queueSave(b, by, 15000);
      throw err;
    }
    if (by) this.remember(b.file, { by, at: Date.now() });
    this.emit('list');
  }
  // Saved now, as whoever changed it last. Fails when it can't be: it's kept, and tried again.
  async flush(p) { const b = this.open.get(path.resolve(p)); if (b && !(b instanceof Promise)) { await this.saveNow(b, b.by); if (b.saving) await b.saving; } }
  // Before Pylon quits: whatever isn't on disk yet.
  unsaved() { return [...this.open.values()].filter((b) => !(b instanceof Promise) && (b.pending || b.saving)); }
  saveAll() { return Promise.all(this.unsaved().map((b) => this.flush(b.file).catch((e) => console.error('Saving', path.basename(b.file) + ':', e.message)))); }
  async undo(p, by, redo) {
    const b = await this.get(p);
    const from = redo ? b.redoStack : b.undoStack, to = redo ? b.undoStack : b.redoStack;
    const u = from.pop();
    if (!u) return null;
    UNDO.turn(b, u);
    UNDO.push(to, u);
    b.recalc();
    this.after(b, by, null, true);
    return u.label;
  }
}

// A tab's name, as Excel takes it: checked here, or the file couldn't be saved. → the name
function tabName(book, name, own) {
  const n = String(name || '').trim();
  const no = (why) => { throw Object.assign(new Error(why), { code: 64 }); };
  if (!n) no('Give the tab a name.');
  if (n.length > 31) no('A tab’s name is at most 31 characters.');
  if (/[\\/?*:[\]]/.test(n) || /^'|'$/.test(n)) no('A tab’s name can’t have any of these: / \\ ? * : [ ]');
  if (/^history$/i.test(n)) no('Excel keeps the name “History” for itself. Pick another.');
  const twin = book.sheets.find((x) => x.name.toLowerCase() === n.toLowerCase());
  if (twin && twin !== own) no(`There’s already a tab “${twin.name}”.`);
  if (!own && (book.ext === 'csv' || book.ext === 'tsv')) no(`A .${book.ext} file holds one tab. Export it as Excel to add more.`);
  return n;
}

/* ---------- Operations (on a Book; Sheets.change runs them) ---------- */
// rows: a 2-D array of inputs (strings, numbers, booleans, null) put in from (r0, c0).
function setRows(book, sh, r0, c0, rows) {
  let n = 0;
  rows.forEach((row, i) => (Array.isArray(row) ? row : [row]).forEach((x, j) => { if (x === undefined) return; setCell(sh, r0 + i, c0 + j, x); n++; }));
  return n;
}
function setCell(sh, r, c, x) {
  const k = K(r, c), old = sh.cells.get(k) || {};
  const p = parseInput(x);
  const s = old.s ? Object.assign({}, old.s) : {};
  // The format its look implies, unless it already has one ($, %, a date).
  if (p.z && !s.z) s.z = p.z;
  const cell = keepRich(old, p.f ? { f: p.f } : { v: p.v });
  if (Object.keys(s).length) cell.s = s;
  if (!cell.f && (cell.v === null || cell.v === undefined) && !cell.s) sh.cells.delete(k); else sh.cells.set(k, cell);
}
function rangeIn(book, g) {
  const sh = book.sheetOr(g.sheet || undefined);
  const ex = book.extent(sh);
  return { sh, r1: g.r1, c1: g.c1, r2: g.r2 === ROWS - 1 ? Math.max(g.r1, ex.r2) : g.r2, c2: g.c2 === COLS - 1 ? Math.max(g.c1, ex.c2) : g.c2 };
}
function clearRange(book, g, what) {
  const { sh, r1, r2, c1, c2 } = rangeIn(book, g);
  let n = 0;
  for (const [k, cell] of [...sh.cells]) {
    const r = rOf(k), c = cOf(k);
    if (r < r1 || r > r2 || c < c1 || c > c2) continue;
    if (what === 'formats') { if (cell.s) { const x = Object.assign({}, cell); delete x.s; if (x.f || (x.v !== null && x.v !== undefined)) sh.cells.set(k, x); else sh.cells.delete(k); n++; } } else if (what === 'values') { if (cell.s) sh.cells.set(k, { v: null, s: cell.s }); else sh.cells.delete(k); n++; } else { sh.cells.delete(k); n++; }
  }
  return n;
}
// Style changes for a range: {b, i, u, x, color, fill, align, wrap, z}; a key set to null/'' takes it off.
function formatRange(book, g, delta) {
  const { sh, r1, r2, c1, c2 } = rangeIn(book, g);
  if ((r2 - r1 + 1) * (c2 - c1 + 1) > 2e6) throw Object.assign(new Error('That range is too big to format at once.'), { code: 64 });
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
    const k = K(r, c), old = sh.cells.get(k) || { v: null };
    const s = Object.assign({}, old.s || {});
    for (const [key, v] of Object.entries(delta)) { if (v === null || v === '' || v === false) delete s[key]; else s[key] = v; }
    const cell = Object.assign({}, old);
    if (Object.keys(s).length) cell.s = s; else delete cell.s;
    if (!cell.f && (cell.v === null || cell.v === undefined) && !cell.s) sh.cells.delete(k); else sh.cells.set(k, cell);
  }
}
// Rows/columns put in (n > 0) before `at`, or taken out (n < 0) from `at`: cells move, and every
// formula in the book that points past them is shifted.
function shift(book, sh, axis, at, n) {
  const moved = new UNDO.Cells();
  for (const [k, cell] of sh.cells) {
    let r = rOf(k), c = cOf(k);
    const i = axis === 'r' ? r : c;
    if (n < 0 && i >= at && i < at - n) continue;
    if (i >= at) { if (axis === 'r') r += n; else c += n; }
    if (r < 0 || c < 0 || r >= ROWS || c >= COLS) continue;
    moved.set(K(r, c), cell);
  }
  // New rows (columns) look like the one before them, as in Excel: its formats, not its values.
  if (n > 0 && at > 0) {
    for (const [k, cell] of [...moved]) {
      if (!cell.s) continue;
      const r = rOf(k), c = cOf(k);
      if ((axis === 'r' ? r : c) !== at - 1) continue;
      for (let i = 0; i < n; i++) moved.set(axis === 'r' ? K(at + i, c) : K(r, at + i), { v: null, s: Object.assign({}, cell.s) });
    }
  }
  sh.cells = moved;
  for (const other of book.sheets) {
    for (const [k, cell] of other.cells) if (cell.f) { const f = shiftFormula(cell.f, other.name, sh.name, axis, at, n); if (f !== cell.f) other.cells.set(k, Object.assign({}, cell, { f })); }
  }
  if (axis === 'c') {
    const w = {};
    for (const [c, px] of Object.entries(sh.colW)) { const i = Number(c); if (n < 0 && i >= at && i < at - n) continue; w[i >= at ? i + n : i] = px; }
    sh.colW = w;
  }
  if (axis === 'r' && sh.freeze.r > at) sh.freeze.r = Math.max(at, sh.freeze.r + n);
  if (axis === 'c' && sh.freeze.c > at) sh.freeze.c = Math.max(at, sh.freeze.c + n);
  sh.merges = (sh.merges || []).map((m) => {
    const f = shiftFormula(m, sh.name, sh.name, axis, at, n);
    const g = /#REF!/.test(f) ? null : parseRange(f);
    return g && (g.r1 !== g.r2 || g.c1 !== g.c2) ? f : '';
  }).filter(Boolean);
  UNDO.shifted(book, { id: sh.xlId, axis, at, n });
}
// Rows of a range sorted by columns: keys [{c, desc}]; header keeps the first row in place.
function sortRange(book, g, keys, header) {
  const { sh, r1, r2, c1, c2 } = rangeIn(book, g);
  const top = header ? r1 + 1 : r1;
  if (r2 <= top) return 0;
  const rows = [];
  for (let r = top; r <= r2; r++) {
    const cells = [];
    for (let c = c1; c <= c2; c++) cells.push(sh.cells.get(K(r, c)));
    rows.push({ r, cells, keys: keys.map((kk) => book.value(sh, r, kk.c)) });
  }
  const cmp = (a, b) => {
    for (let i = 0; i < keys.length; i++) {
      const x = a.keys[i], y = b.keys[i];
      const ex = x === null || x === '' || x === undefined, ey = y === null || y === '' || y === undefined;
      if (ex || ey) { if (ex && ey) continue; return ex ? 1 : -1; } // blanks last, either way
      let d;
      if (typeof x === 'number' && typeof y === 'number') d = x - y;
      else if (typeof x === 'number') d = -1;
      else if (typeof y === 'number') d = 1;
      else d = String(display(x)).localeCompare(String(display(y)), undefined, { numeric: true, sensitivity: 'base' });
      if (d) return keys[i].desc ? -d : d;
    }
    return a.r - b.r;
  };
  rows.sort(cmp);
  rows.forEach((row, i) => {
    const r = top + i;
    row.cells.forEach((cell, j) => {
      const k = K(r, c1 + j);
      if (!cell) { sh.cells.delete(k); return; }
      sh.cells.set(k, cell.f ? Object.assign({}, cell, { f: moveFormula(cell.f, r - row.r, 0) }) : cell);
    });
  });
  return rows.length;
}
// From a source range into a bigger target (down or right): formulas move, and a run of numbers
// (1, 2, 3 or dates a week apart) continues.
function fillRange(book, src, dst) {
  const a = rangeIn(book, src), sh = a.sh;
  const b = rangeIn(book, Object.assign({}, dst, { sheet: dst.sheet || src.sheet }));
  const h = a.r2 - a.r1 + 1, w = a.c2 - a.c1 + 1;
  const down = b.c1 === a.c1 && b.c2 === a.c2;
  const lines = down ? w : h, len = down ? h : w;
  let n = 0;
  for (let line = 0; line < lines; line++) {
    const cellAt = (i) => (down ? sh.cells.get(K(a.r1 + i, a.c1 + line)) : sh.cells.get(K(a.r1 + line, a.c1 + i)));
    const seed = Array.from({ length: len }, (_, i) => cellAt(i));
    const nums = seed.every((x) => x && !x.f && typeof x.v === 'number');
    const step = nums && len > 1 ? (seed[len - 1].v - seed[0].v) / (len - 1) : nums && len === 1 ? 0 : 0;
    const from = down ? b.r1 : b.c1, to = down ? b.r2 : b.c2;
    for (let p = from; p <= to; p++) {
      const off = p - (down ? a.r1 : a.c1);
      if (off >= 0 && off < len) continue;
      const i = ((off % len) + len) % len;
      const base = seed[i];
      const r = down ? p : a.r1 + line, c = down ? a.c1 + line : p;
      const k = K(r, c);
      if (!base) { sh.cells.delete(k); continue; }
      if (base.f) sh.cells.set(k, Object.assign({}, base, { f: moveFormula(base.f, down ? p - (a.r1 + i) : 0, down ? 0 : p - (a.c1 + i)) }));
      else if (nums && len > 1) { const x = Object.assign({}, base, { v: seed[0].v + step * off }); delete x.raw; sh.cells.set(k, x); }
      else sh.cells.set(k, Object.assign({}, base));
      n++;
    }
  }
  return n;
}
// Cells copied (with their formulas and looks) to a place: formulas move with them.
function pasteCells(book, sh, r0, c0, clip) {
  // clip: {r, c (where it was copied from), cells: [[{v, f, s}|null]]}
  clip.cells.forEach((row, i) => row.forEach((cell, j) => {
    const k = K(r0 + i, c0 + j);
    if (!cell) { sh.cells.delete(k); return; }
    const x = Object.assign({}, cell);
    if (x.f) x.f = moveFormula(x.f, r0 + i - (clip.r + i), c0 + j - (clip.c + j));
    if (!x.s) delete x.s;
    sh.cells.set(k, x);
  }));
}

// Cells cut and put elsewhere on the same sheet: they're moved, not copied, so what they point at
// stays, and whatever pointed at them (in any formula) follows.
function moveCells(book, sh, r0, c0, clip) {
  const h = clip.cells.length, w = Math.max(0, ...clip.cells.map((r) => r.length));
  const dr = r0 - clip.r, dc = c0 - clip.c;
  const follow = (f, own) => mapRefs(f, (sheet, ref, pre) => {
    if ((sheet || own).toLowerCase() !== sh.name.toLowerCase()) return undefined;
    const ends = splitRef(ref);
    if (ends.some((e) => e.r === null || e.c === null || e.r < clip.r || e.r >= clip.r + h || e.c < clip.c || e.c >= clip.c + w)) return undefined;
    for (const e of ends) { e.r += dr; e.c += dc; }
    return pre + ends.map(endStr).join(':');
  });
  pasteCells(book, sh, r0, c0, { r: r0, c: c0, cells: clip.cells });
  for (const other of book.sheets) for (const [k, cell] of other.cells) if (cell.f) { const f = follow(cell.f, other.name); if (f !== cell.f) other.cells.set(k, Object.assign({}, cell, { f })); }
}

/* ---------- Reading for an agent ---------- */
// What's in a book: its sheets, the used range of each, what each column holds, and errors.
function describe(book) {
  const out = [];
  for (const sh of book.sheets) {
    const ex = book.extent(sh);
    if (ex.r2 < 0) { out.push(`${sh.name}: empty`); continue; }
    let formulas = 0;
    const errs = [];
    for (const [k, cell] of sh.cells) {
      if (!cell.f) continue;
      formulas++;
      const v = sh.val.get(k);
      if (isErr(v) && errs.length < 8) errs.push(`${addr(rOf(k), cOf(k))} ${v.e} (=${cell.f})`);
    }
    const head = [];
    for (let c = 0; c <= ex.c2; c++) head.push(book.value(sh, 0, c));
    const headed = head.filter((v) => typeof v === 'string' && v.trim()).length >= Math.max(1, Math.ceil(head.filter((v) => v !== null && v !== '').length * 0.6));
    out.push(`${sh.name}: A1:${addr(ex.r2, ex.c2)} (${ex.r2 + 1} rows × ${ex.c2 + 1} columns${formulas ? `, ${formulas} formula${formulas === 1 ? '' : 's'}` : ''}${sh.freeze.r ? `, top ${sh.freeze.r} row${sh.freeze.r === 1 ? '' : 's'} frozen` : ''})`);
    const start = headed ? 1 : 0;
    for (let c = 0; c <= Math.min(ex.c2, 40); c++) {
      const kinds = new Set(); let n = 0, f = 0;
      const samples = [];
      for (let r = start; r <= ex.r2; r++) {
        const v = book.value(sh, r, c), cell = sh.cells.get(K(r, c));
        if (v === null || v === '') continue;
        n++;
        if (cell && cell.f) f++;
        const z = cell && cell.s && cell.s.z;
        kinds.add(isErr(v) ? 'error' : typeof v === 'number' ? (z && /[dmy]/i.test(z.replace(/"[^"]*"/g, '')) ? 'date' : z && z.includes('%') ? 'percent' : z && /[$€£]/.test(z) ? 'money' : 'number') : typeof v === 'boolean' ? 'true/false' : 'text');
        if (samples.length < 3) samples.push(plain(v, z));
      }
      if (!n && !(headed && head[c])) continue;
      out.push(`  ${colName(c)}${headed && head[c] !== null ? ` “${display(head[c])}”` : ''}: ${n} value${n === 1 ? '' : 's'}${kinds.size ? ' (' + [...kinds].join(', ') + ')' : ''}${f ? `, ${f} formula${f === 1 ? '' : 's'}` : ''}${samples.length ? ' — e.g. ' + samples.map((s) => JSON.stringify(s)).join(', ') : ''}`);
    }
    if (ex.c2 > 40) out.push(`  … and ${ex.c2 - 40} more columns`);
    if (errs.length) out.push(`  Errors: ${errs.join('; ')}`);
  }
  return out.join('\n');
}
// A range as a table: tab-separated, row numbers first, column letters on top. formulas: show
// "=formula → value" where a cell has one.
function readRange(book, g, o) {
  o = o || {};
  const { sh, r1, c1 } = rangeIn(book, g);
  let { r2, c2 } = rangeIn(book, g);
  const ex = book.extent(sh);
  r2 = Math.min(r2, Math.max(ex.r2, r1)); c2 = Math.min(c2, Math.max(ex.c2, c1));
  const max = o.max || 400;
  const cut = r2 - r1 + 1 > max ? r1 + max - 1 : r2;
  const lines = [];
  const cellText = (r, c) => {
    const cell = sh.cells.get(K(r, c)), v = book.value(sh, r, c), z = cell && cell.s && cell.s.z;
    let s = o.shown ? display(v, z) : plain(v, z);
    if (o.formulas && cell && cell.f) s = `=${cell.f} → ${s}`;
    else if (o.formulas && !cell && sh.spillOf.has(K(r, c))) s = `${s} (spilled from ${addr(rOf(sh.spillOf.get(K(r, c))), cOf(sh.spillOf.get(K(r, c))))})`;
    return s.replace(/\t/g, ' ').replace(/\r?\n/g, ' ⏎ ');
  };
  if (o.csv) {
    for (let r = r1; r <= cut; r++) { const row = []; for (let c = c1; c <= c2; c++) { let s = cellText(r, c); if (/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"'; row.push(s); } lines.push(row.join(',')); }
  } else if (o.json) {
    const rows = [];
    for (let r = r1; r <= cut; r++) { const row = []; for (let c = c1; c <= c2; c++) { const v = book.value(sh, r, c), cell = sh.cells.get(K(r, c)); row.push(isErr(v) ? v.e : typeof v === 'number' && cell && cell.s && cell.s.z && /[dmy]/i.test(cell.s.z.replace(/"[^"]*"/g, '')) ? plain(v, cell.s.z) : v); } rows.push(row); }
    return JSON.stringify(rows);
  } else {
    const cols = []; for (let c = c1; c <= c2; c++) cols.push(colName(c));
    lines.push(['', ...cols].join('\t'));
    for (let r = r1; r <= cut; r++) { const row = [String(r + 1)]; for (let c = c1; c <= c2; c++) row.push(cellText(r, c)); lines.push(row.join('\t')); }
  }
  if (cut < r2) lines.push(`… ${r2 - cut} more rows: read ${quoteSheet(sh.name)}!${addr(cut + 1, c1)}:${addr(r2, c2)}`);
  return lines.join('\n');
}
function findIn(book, text, o) {
  const q = String(text).toLowerCase();
  const out = [];
  for (const sh of book.sheets) {
    const keys = new Set([...sh.cells.keys(), ...sh.spillOf.keys()]);
    for (const k of [...keys].sort((a, b) => a - b)) {
      const r = rOf(k), c = cOf(k), cell = sh.cells.get(k);
      const v = book.value(sh, r, c), shown = display(v, cell && cell.s && cell.s.z);
      if (shown.toLowerCase().includes(q) || (cell && cell.f && cell.f.toLowerCase().includes(q))) {
        out.push({ sheet: sh.name, cell: addr(r, c), value: shown, f: cell && cell.f ? cell.f : '' });
        if (out.length >= ((o && o.limit) || 50)) return out;
      }
    }
  }
  return out;
}
// A sheet for the page: every cell's input, value as shown, and look.
function snapshot(book, sh) {
  const cells = [];
  const keys = new Set([...sh.cells.keys(), ...sh.spillOf.keys()]);
  for (const k of keys) cells.push(cellView(book, sh, k));
  return { name: sh.name, cells, colW: sh.colW, freeze: sh.freeze };
}
function cellView(book, sh, k) {
  const cell = sh.cells.get(k) || {}, r = rOf(k), c = cOf(k);
  const v = book.value(sh, r, c), s = cell.s || null;
  const o = { k, t: display(v, s && s.z) };
  if (cell.f) o.f = cell.f;
  else if (cell.v !== null && cell.v !== undefined) o.in = editText(cell.v, s && s.z);
  if (cell[RICH]) o.rich = cell[RICH]; // (for a copy of it, pasted)
  if (typeof v === 'number') { o.n = 1; o.v = v; }
  if (isErr(v)) o.e = 1;
  if (typeof v === 'boolean') o.bool = 1;
  if (s) o.s = s;
  if (sh.spillOf.has(k)) o.sp = sh.spillOf.get(k);
  if (sh.spill.has(k)) { const sp = sh.spill.get(k); o.spill = [sp.rows, sp.cols]; }
  return o;
}
// What the edit box shows for a value: dates as dates, percents as percents, else plain.
function editText(v, z) {
  if (typeof v === 'number' && z) {
    const zz = z.replace(/"[^"]*"/g, '');
    if (/[dmy]/i.test(zz) && !/^\[?[hms]/i.test(zz)) return plain(v, z);
    if (zz.includes('%')) return String(Number((v * 100).toPrecision(12))) + '%';
  }
  if (typeof v === 'number') return String(Number(v.toPrecision(15)));
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

module.exports = { Sheets, Book, tabName, load, save, exportBook, textRows, toHtml, K, rOf, cOf, COLS, ROWS, colName, colIndex, addr, parseCell, parseRange, rangeName, quoteSheet,
  moveFormula, shiftFormula, renameInFormula, parseInput, display, plain, isErr, setRows, setCell, RICH, keepRich, clearRange, formatRange, shift, sortRange, fillRange, pasteCells, moveCells,
  describe, readRange, findIn, snapshot, cellView, rangeIn, parseDelimited, isFormat, sepOf, textOf, READABLE };
