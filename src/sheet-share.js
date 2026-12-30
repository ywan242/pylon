'use strict';
// How a sheet is shared (share.js): its book as named values, and back.
const SH = require('./sheets');

// Each sheet's layout ("s0", "s1"…) and each cell ("c", sheet, cell).
function values(b) {
  const v = {};
  b.sheets.forEach((sh, i) => {
    v['s' + i] = { name: sh.name, colW: sh.colW || {}, freeze: sh.freeze || { r: 0, c: 0 }, merges: sh.merges || [] };
    for (const [k, c] of sh.cells) v[`c\t${sh.name}\t${k}`] = c;
  });
  return v;
}
// keys: only these changed, when they're all cells of sheets that are there: the rest of the book,
// something being typed this moment too, stays as it is.
function put(b, v, keys) {
  if (keys && keys.length && keys.every((k) => k.startsWith('c\t') && b.sheets.some((x) => x.name === k.split('\t')[1]))) {
    for (const k of keys) {
      const [, name, key] = k.split('\t'), sh = b.sheets.find((x) => x.name === name);
      if (v[k]) sh.cells.set(Number(key), SH.keepRich(sh.cells.get(Number(key)), v[k])); else sh.cells.delete(Number(key));
    }
    return;
  }
  const metas = Object.keys(v).filter((k) => /^s\d+$/.test(k)).sort((x, y) => x.slice(1) - y.slice(1)).map((k) => v[k]).filter((m) => m && m.name);
  if (!metas.length) return;
  const old = new Map(b.sheets.map((x) => [x.name, x]));
  b.sheets = metas.map((m) => Object.assign(SH.Book.newSheet(m.name), { xlId: old.has(m.name) ? old.get(m.name).xlId : undefined, colW: m.colW || {}, freeze: m.freeze || { r: 0, c: 0 }, merges: m.merges || [] }));
  for (const [k, c] of Object.entries(v)) {
    if (!k.startsWith('c\t') || !c) continue;
    const [, name, key] = k.split('\t');
    const sh = b.sheets.find((x) => x.name === name);
    if (sh) sh.cells.set(Number(key), SH.keepRich(old.has(name) ? old.get(name).cells.get(Number(key)) : null, c));
  }
}
// A value the way it reads back once its file has been saved and opened again: capital colors, no
// style that says nothing, whole widths. So the same cell is the same before and after.
const hex = (c) => String(c || '').toUpperCase();
function norm(k, v) {
  if (!v || typeof v !== 'object') return v;
  if (k.startsWith('c\t')) {
    const s = v.s || {}, o = {}, st = {};
    if (v.f) o.f = v.f; else { const x = typeof v.v === 'string' ? v.v.replace(/\r\n?/g, '\n') : v.v; if (x !== null && x !== undefined && x !== '') o.v = x; }
    for (const f of ['b', 'i', 'u', 'x', 'wrap']) if (s[f]) st[f] = true;
    if (s.color && hex(s.color) !== '#000000') st.color = hex(s.color);
    if (s.fill && hex(s.fill) !== '#FFFFFF') st.fill = hex(s.fill);
    if (['left', 'center', 'right'].includes(s.align)) st.align = s.align;
    if (s.z && s.z !== 'General') st.z = s.z;
    if (Object.keys(st).length) o.s = st;
    return Object.keys(o).length ? o : null;
  }
  const w = {};
  for (const c of Object.keys(v.colW || {}).sort((a, b) => a - b)) { const x = Math.round(Number(v.colW[c])); if (x && Math.abs((x - 5) / 7 - 9.14) > 0.45) w[c] = x; }
  return { name: v.name, colW: w, freeze: { r: (v.freeze || {}).r || 0, c: (v.freeze || {}).c || 0 }, merges: (v.merges || []).slice().sort() };
}
module.exports = { values, put, norm };
