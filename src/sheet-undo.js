'use strict';
// What takes a change to a sheet back, and puts it in again: only the cells it changed, with what was in
// them, never a copy of the sheet. A step works both ways: turn() puts in what it keeps and keeps what was there.

const STEPS = 100; // how many a book keeps
// And how many cells they may hold together. Rows put in at the top of a long sheet move every cell under
// them, so a few such steps weigh more than a hundred others.
const CELLS = 8e6;

// A sheet's cells, by number (row × columns + column). While a change runs, log keeps what each had before it.
class Cells extends Map {
  set(k, v) { if (this.log && !this.log.has(k)) this.log.set(k, this.get(k)); return super.set(k, v); }
  delete(k) { if (this.log && !this.log.has(k)) this.log.set(k, this.get(k)); return super.delete(k); }
}

const looks = (sh) => ({ sh, name: sh.name, colW: Object.assign({}, sh.colW), freeze: Object.assign({}, sh.freeze), merges: (sh.merges || []).slice() });

// Runs fn on the book and gives { step, r (its answer) }. One that fails leaves the book as it was.
function record(book, fn) {
  const step = { sheets: book.sheets.map(looks), cells: [], moves: [], size: 0 };
  const had = step.sheets.map(({ sh }) => {
    if (!(sh.cells instanceof Cells)) sh.cells = new Cells(sh.cells);
    sh.cells.log = new Map();
    return sh.cells;
  });
  book.step = step;
  let r, failed = null;
  try { r = fn(book); } catch (e) { failed = e; }
  book.step = null;
  step.sheets.forEach(({ sh }, i) => {
    const old = had[i], log = old.log, keys = [], were = [];
    old.log = null;
    const keep = (k, was) => { if (was !== sh.cells.get(k)) { keys.push(k); were.push(was); } };
    if (sh.cells === old) for (const [k, was] of log) keep(k, was);
    else { // all its cells moved
      for (const [k, v] of old) if (!log.has(k)) keep(k, v);
      for (const [k, was] of log) keep(k, was);
      for (const k of sh.cells.keys()) if (!old.has(k) && !log.has(k)) keep(k, undefined);
    }
    if (keys.length) step.cells.push({ sh, keys, were });
  });
  weigh(step, book);
  if (failed) { turn(book, step); throw failed; }
  return { step, r };
}
// (A tab taken out is held whole.)
function weigh(step, book) {
  const now = new Set(book.sheets);
  step.size = step.cells.reduce((n, x) => n + x.keys.length, 0) + step.sheets.reduce((n, x) => n + (now.has(x.sh) ? 0 : x.sh.cells.size), 0);
}

// Takes the step back; after that the same step puts it in again.
function turn(book, step) {
  const now = book.sheets.map(looks);
  step.moves = step.moves.reverse().map((m) => move(book, m));
  for (const { sh, keys, were } of step.cells) {
    keys.forEach((k, i) => {
      const was = sh.cells.get(k);
      if (were[i] === undefined) sh.cells.delete(k); else sh.cells.set(k, were[i]);
      were[i] = was;
    });
  }
  book.sheets = step.sheets.map((x) => Object.assign(x.sh, { name: x.name, colW: x.colW, freeze: x.freeze, merges: x.merges }));
  step.sheets = now;
  weigh(step, book);
}

// The workbook's own rows (columns) move with the cells: what Pylon doesn't show is there (borders, links,
// heights). m: { id, axis, at, n, kept }: n put in, or taken out when under 0. → what does the opposite
function move(book, m) {
  const back = { id: m.id, axis: m.axis, at: m.at, n: -m.n, kept: null };
  const ws = book.xl && book.xlTabs.get(m.id);
  if (!ws) return back;
  const rows = m.axis === 'r', n = Math.abs(m.n);
  try {
    for (const x of Object.values(ws._merges || {})) ws.unMergeCells(x.range); // put together again when saved
    if (m.n < 0) {
      back.kept = { cells: [], sizes: [] };
      for (let i = 0; i < n; i++) back.kept.sizes.push(rows ? (ws.findRow(m.at + 1 + i) || {}).height : (ws.getColumn(m.at + 1 + i) || {}).width);
      ws.eachRow({ includeEmpty: false }, (row, r) => { if (!rows || (r > m.at && r <= m.at + n)) row.eachCell({ includeEmpty: true }, (cell, c) => { if (rows || (c > m.at && c <= m.at + n)) back.kept.cells.push([r, c, cell.value, cell.style, cell._comment]); }); });
    }
    // ExcelJS leaves the notes where they were when rows move, and the last rows when they're taken out.
    const notes = [], end = ws._rows.length;
    if (rows) ws.eachRow({ includeEmpty: false }, (row, r) => { if (r > m.at) row.eachCell({ includeEmpty: true }, (cell, c) => { if (cell._comment) { if (m.n > 0 || r > m.at + n) notes.push([r + m.n, c, cell._comment]); cell._comment = undefined; } }); });
    const empty = m.n > 0 ? Array.from({ length: n }, () => []) : [];
    if (rows) ws.spliceRows(m.at + 1, m.n < 0 ? n : 0, ...empty); else ws.spliceColumns(m.at + 1, m.n < 0 ? n : 0, ...empty);
    if (rows && m.n < 0 && end > m.at) ws._rows.length = Math.max(m.at, end - n);
    if (rows && m.n > 0) for (let i = 1; i <= n; i++) ws.getRow(m.at + i).height = undefined;
    for (const [r, c, note] of notes) ws.getCell(r, c)._comment = note;
    if (m.n > 0 && m.kept) {
      for (const [r, c, value, style, note] of m.kept.cells) { const x = ws.getCell(r, c); x.value = value; x.style = style; x._comment = note; }
      m.kept.sizes.forEach((s, i) => { if (s) { if (rows) ws.getRow(m.at + 1 + i).height = s; else ws.getColumn(m.at + 1 + i).width = s; } });
    }
  } catch (e) { /* its styles stay put */ }
  return back;
}
// A change moves them, and its step knows how to move them back.
function shifted(book, m) { const back = move(book, m); if (book.step) book.step.moves.push(back); }

// A step onto a book's stack: the oldest go when there are too many, or they hold too much. The last one stays.
function push(stack, step) {
  stack.push(step);
  let held = stack.reduce((n, x) => n + x.size, 0);
  while (stack.length > 1 && (stack.length > STEPS || held > CELLS)) held -= stack.shift().size;
}

module.exports = { Cells, record, turn, shifted, push };
