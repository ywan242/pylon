'use strict';
// The design system as data: Pylon's tokens (ui/system/tokens.json) with a workspace's own changes
// on top (<workspace>/Design/tokens.json, only the values it changed), made into one stylesheet,
// system.css, with the shared components (ui/system/components.css) after them. Pylon serves that
// one file to its shell, its pages, its apps and apps people make, so a change reaches all of them.
//
// A workspace's Design folder:
//   tokens.json   { light: {...}, dark: {...}, all: {...} }, only what differs from Pylon's
//   history.json  the changes applied, newest first, each with the values before, so it can be undone
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');

const SYS = path.join(__dirname, '..', 'ui', 'system');
const GROUPS = ['light', 'dark', 'all'];
// Text tokens and what they sit on, for the contrast check: text needs 4.5:1, so an edit can't make
// it unreadable. (Text that is only for disabled things is left out.)
const PAIRS = [['text', 'bg'], ['text', 'bg-soft'], ['text-dim', 'bg'], ['text-dim', 'bg-soft'], ['text-faint', 'bg'],
  ['text-faint', 'bg-soft'], ['accent-text', 'bg'], ['link', 'bg'], ['on-solid', 'solid'], ['bad', 'bg'], ['ok', 'bg']];
const MIN = 4.5;

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const defaults = () => readJson(path.join(SYS, 'tokens.json'), { light: {}, dark: {}, all: {} });
const dirOf = (ws) => path.join(ws, 'Design');

// ---- Colors, for the contrast check
function rgb(v) {
  const s = String(v).trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (m) { const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1); }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(s);
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  return null;
}
const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const over = (fg, bg) => fg[3] >= 1 ? fg : [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
function contrast(fg, bg, base) {
  const b = rgb(bg), f = rgb(fg);
  if (!b || !f) return null;
  const B = over(b, rgb(base) || [255, 255, 255, 1]), F = over(f, B);
  const [hi, lo] = [lum(F), lum(B)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ---- Reading and merging
function mine(ws) {
  const m = readJson(path.join(dirOf(ws), 'tokens.json'), {});
  const out = {};
  for (const g of GROUPS) if (m && m[g] && typeof m[g] === 'object') out[g] = Object.assign({}, m[g]);
  return out;
}
function merged(ws) {
  const d = defaults(), m = ws ? mine(ws) : {};
  const out = {};
  for (const g of GROUPS) out[g] = Object.assign({}, d[g], m[g] || {});
  return out;
}

// What's wrong with a set of tokens, as sentences: unknown names, values that could break the
// stylesheet, and text that would be too hard to read.
function check(t) {
  const d = defaults(), bad = [];
  for (const g of GROUPS) {
    for (const [k, v] of Object.entries((t && t[g]) || {})) {
      if (!(k in d[g])) { bad.push(`“${k}” isn't one of Pylon's ${g === 'all' ? '' : g + ' '}tokens.`); continue; }
      if (typeof v !== 'string' || !v.trim() || v.length > 300 || /[;{}<>]|\/\*|url\s*\(|@import|expression/i.test(v)) bad.push(`“${k}” has a value Pylon can't use: ${JSON.stringify(v)}.`);
    }
  }
  if (bad.length) return bad;
  const all = { light: Object.assign({}, d.light, (t && t.light) || {}), dark: Object.assign({}, d.dark, (t && t.dark) || {}) };
  for (const scheme of ['light', 'dark']) {
    const s = all[scheme];
    for (const [fg, bg] of PAIRS) {
      const r = contrast(s[fg], s[bg], s.bg);
      if (r !== null && r < MIN) bad.push(`In ${scheme}, “${fg}” on “${bg}” is ${r.toFixed(1)}:1; text needs ${MIN}:1.`);
    }
  }
  return bad;
}

// ---- The stylesheet
const decl = (o, only) => Object.entries(o).filter(([k, v]) => !only || only(k, v)).map(([k, v]) => `  --${k}: ${v};`).join('\n');
let compCache = null;
function components() {
  const f = path.join(SYS, 'components.css');
  const at = fs.statSync(f).mtimeMs;
  if (!compCache || compCache.at !== at) compCache = { at, text: fs.readFileSync(f, 'utf8') };
  return compCache.text;
}
function css(ws) {
  const t = merged(ws);
  // A workspace's changes that fail the check are left out, so a bad edit never breaks the look.
  if (ws && check(mine(ws)).length) Object.assign(t, merged(null));
  const usesFs = (k, v) => /var\(--fs\)/.test(v);
  return `/* Pylon's system.css: tokens (Pylon's, with this workspace's changes), then the shared components. */
:root {
${decl(t.all)}
${decl(t.light)}
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root {
${decl(t.dark)}
    color-scheme: dark;
  }
}
/* Sizes that follow Settings › Text size, which is set on the body. */
body {
${decl(t.all, usesFs)}
}
body.small { --fs: calc(${t.all.fs} - 1px); } body.large { --fs: calc(${t.all.fs} + 1.5px); }
${components()}`;
}

// ---- Changing it
function save(ws, t) {
  fs.mkdirSync(dirOf(ws), { recursive: true });
  const clean = {};
  for (const g of GROUPS) if (t[g] && Object.keys(t[g]).length) clean[g] = t[g];
  fs.writeFileSync(path.join(dirOf(ws), 'tokens.json'), JSON.stringify(clean, null, 2) + '\n');
}
const history = (ws) => readJson(path.join(dirOf(ws), 'history.json'), []);
function addHistory(ws, item) {
  const h = [item].concat(history(ws)).slice(0, 100);
  fs.mkdirSync(dirOf(ws), { recursive: true });
  fs.writeFileSync(path.join(dirOf(ws), 'history.json'), JSON.stringify(h, null, 2) + '\n');
}

// changes: { light: {k: v}, dark: {...}, all: {...} }; a value of null goes back to Pylon's.
// Applies them all or none, and keeps the values before in the history.
function apply(ws, changes, title) {
  const d = defaults(), cur = mine(ws), next = JSON.parse(JSON.stringify(cur)), before = {};
  let n = 0;
  for (const g of GROUPS) {
    for (const [k, v] of Object.entries((changes && changes[g]) || {})) {
      if (!(k in d[g])) throw new Error(`“${k}” isn't one of Pylon's ${g === 'all' ? '' : g + ' '}tokens.`);
      (before[g] = before[g] || {})[k] = cur[g] && k in cur[g] ? cur[g][k] : null;
      next[g] = next[g] || {};
      if (v === null || v === d[g][k]) delete next[g][k]; else next[g][k] = String(v);
      n++;
    }
  }
  if (!n) throw new Error('Nothing to change.');
  const bad = check(next);
  if (bad.length) throw new Error(bad.join(' '));
  save(ws, next);
  addHistory(ws, { id: Date.now().toString(36), at: Date.now(), title: String(title || 'A change').slice(0, 80), changes, before });
  return { changed: n, tokens: next };
}
// Undo one change from the history: its values go back to what they were before it.
function undo(ws, id) {
  const h = history(ws).find((x) => x.id === id);
  if (!h) throw new Error('No such change.');
  return apply(ws, h.before, `Undo “${h.title}”`);
}
function reset(ws) {
  const cur = mine(ws), back = {};
  for (const g of GROUPS) for (const k of Object.keys(cur[g] || {})) (back[g] = back[g] || {})[k] = null;
  if (!Object.keys(back).length) return { changed: 0 };
  return apply(ws, back, 'Back to Pylon’s look');
}

// What a person or agent sees: every token, Pylon's value, this workspace's, and what it's for.
function show(ws) {
  const d = defaults(), m = mine(ws);
  const rows = [];
  for (const g of GROUPS) for (const [k, v] of Object.entries(d[g])) rows.push({ group: g, token: k, value: (m[g] && m[g][k]) || v, pylon: v, changed: !!(m[g] && k in m[g]) });
  return { tokens: rows, mine: m, history: history(ws), problems: check(m), proposal: proposal(ws) };
}

// Calls fn when a workspace's Design folder changes (an agent or a person editing tokens.json).
function watch(ws, fn) {
  const dir = dirOf(ws);
  let w = null, t = null;
  const fire = () => { clearTimeout(t); t = setTimeout(fn, 120); };
  try { fs.mkdirSync(dir, { recursive: true }); w = KEEP.watch(dir, {}, (ev, name) => { if (!name || /^(tokens|proposal)\.json$/.test(name)) fire(); }); } catch (e) { /* no folder to watch */ }
  // Pylon's own files too, while developing Pylon.
  let w2 = null;
  try { w2 = KEEP.watch(SYS, {}, () => fire()); } catch (e) { /* packaged */ }
  return () => { clearTimeout(t); if (w) w.close(); if (w2) w2.close(); };
}

// A proposal: a change an agent suggests (pyl look try), shown on the Design page with a preview,
// for the person to apply or discard. One at a time.
const propFile = (ws) => path.join(dirOf(ws), 'proposal.json');
function propose(ws, changes, title) {
  const d = defaults(), cur = mine(ws), next = JSON.parse(JSON.stringify(cur));
  let n = 0;
  for (const g of GROUPS) for (const [k, v] of Object.entries((changes && changes[g]) || {})) {
    if (!(k in d[g])) throw new Error(`“${k}” isn't one of Pylon's ${g === 'all' ? '' : g + ' '}tokens.`);
    next[g] = next[g] || {}; next[g][k] = String(v); n++;
  }
  if (!n) throw new Error('Nothing to change.');
  const problems = check(next);
  const p = { at: Date.now(), title: String(title || 'A change').slice(0, 80), changes, problems };
  fs.mkdirSync(dirOf(ws), { recursive: true });
  fs.writeFileSync(propFile(ws), JSON.stringify(p, null, 2) + '\n');
  return p;
}
const proposal = (ws) => readJson(propFile(ws), null);
function dropProposal(ws) { try { fs.unlinkSync(propFile(ws)); } catch (e) { /* none */ } }
function applyProposal(ws) {
  const p = proposal(ws);
  if (!p) throw new Error('No change waiting.');
  const r = apply(ws, p.changes, p.title);
  dropProposal(ws);
  return r;
}

module.exports = { propose, proposal, dropProposal, applyProposal, css, merged, mine, defaults, check, apply, undo, reset, show, history, watch, contrast, GROUPS };
