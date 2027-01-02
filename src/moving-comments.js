'use strict';
// A workspace's comments on their way to another Pylon, and back (docs/MOVING.md): what was sent, what's written and not sent
// yet, and its pictures. One at a time, compared as files are (src/moving-files.js), so what's said on both sides comes together.
// No Electron here. B: a workspace's apps.
//
// What a comment is on may stand under another name there (“Cart (from Mac)”). as: { <their path>: <ours> }, kept for each
// Pylon (names). On its way a comment has the name its giver's side had first, and yours says that's the taker's own.
const fs = require('fs');
const path = require('path');
const F = require('./moving-files');
const { OPEN } = require('./comments');

const IN = { design: 'Designs', dash: 'Dashboards', video: 'Videos', app: 'Apps', note: 'Notes', sheet: 'Sheets', file: 'Files' };
const split = (key) => { const i = key.indexOf(':'); return [key.slice(0, i), key.slice(i + 1)]; };
// A page's key ↔ what it's on, by its path in the workspace; '' for a list, or what a conversation made.
function pathOf(B, key) {
  const [k, item] = split(key);
  if (!IN[k] || !item || (k === 'file' && /^t[0-9a-f]{8}\//.test(item))) return '';
  if (k !== 'sheet') return `${IN[k]}/${item}`;
  const rel = path.isAbsolute(item) ? path.relative(B.dir, item) : item; // (a sheet's is its whole path here)
  return rel.startsWith('..') ? '' : rel;
}
const keyAt = (B, key, p) => { const [k] = split(key); return `${k}:${k === 'sheet' ? path.join(B.dir, p) : p.slice(IN[k].length + 1)}`; };
// → { key: as it's said on the way, yours }
function away(B, key, as) {
  const p = pathOf(B, key), theirs = p && Object.keys(as).find((x) => as[x] === p), k = split(key)[0];
  if (!p) return { key, yours: false };
  return { key: `${k}:${k === 'sheet' ? theirs || p : (theirs || p).slice(IN[k].length + 1)}`, yours: !!theirs };
}
function here(B, x, as) { const p = pathOf(B, x.key); return p ? keyAt(B, x.key, (!x.yours && as[p]) || p) : x.key; }

// Only here: what an app's files were before a comment (Undo), and what's noted while an agent is at it.
const LOCAL = ['root', 'kept', 'big', 'had', 'began'];
const undoHere = (b) => !!(b.edits && b.edits.files);
function plain(b) { const x = Object.assign({}, b); for (const k of LOCAL) delete x[k]; if (undoHere(b)) delete x.edits; return x; }
const isPic = (s) => /^[0-9a-f]{16}$/.test(String(s));

// → { files: as a folder's list, text: { <name>: what's in it }, pics: { <name>: its file }, yours: [names], pages: [{ key, yours, last, to }] }
async function list(B, as) {
  const C = B.comments, out = { files: {}, text: {}, pics: {}, yours: [], pages: [] };
  const one = (n, k, key, v) => { const w = away(B, key, as), s = JSON.stringify({ k, key: w.key, v }); out.text[n] = s; out.files[n] = { s: Buffer.byteLength(s), h: F.hashOf(s), m: 0 }; if (w.yours) out.yours.push(n); };
  for (const b of C.list) one(`sent ${b.id}.json`, 'sent', b.key, Object.assign(plain(b), { key: undefined }));
  for (const [key, l] of Object.entries(C.drafts)) for (const x of l) {
    one(`draft ${x.id}.json`, 'draft', key, x);
    if (!isPic(x.pic)) continue;
    const p = path.join(C.picDir, `${x.pic}.png`);
    try { out.files[`pic ${x.pic}.png`] = Object.assign(await F.sumFile(p), { m: 0 }); out.pics[`pic ${x.pic}.png`] = p; } catch (e) { /* without one */ }
  }
  for (const key of new Set([...Object.keys(C.last), ...Object.keys(C.to)])) out.pages.push(Object.assign(away(B, key, as), { last: C.last[key] || 0, to: C.to[key] || null }));
  return out;
}

// The names of theirs that stand under another here, after the steps of what the workspace holds.
function names(as, steps, top) {
  const o = Object.assign({}, as);
  for (const s of steps) {
    if (s.at) o[s.repo] = s.at; else if (s.do === 'beside') o[s.p] = s.to;
    else if (s.do === 'put' && o[top(s.p)]) delete o[top(s.p)]; // (ours and theirs are one again)
  }
  return o;
}

// steps: as F.plan made them. read(name) → what came; pic(name) → its file. Nothing that was sent is taken out. One an agent
// is still at comes once it's over: here nobody would end it. Done again, it ends the same. → the drafts that are there twice, in words
function put(B, steps, came, as, read, pic) {
  const C = B.comments, both = [], keys = new Set(), yours = new Set(came.yours || []);
  const draftAt = (id) => { for (const [key, l] of Object.entries(C.drafts)) { const x = l.find((y) => y.id === id); if (x) return { key, x }; } return null; };
  const out = (key, id) => { const l = C.draftsOf(key).filter((x) => x.id !== id); if (l.length) C.drafts[key] = l; else delete C.drafts[key]; keys.add(key); };
  const again = (v) => (x) => x.text === v.text && x.board === v.board && JSON.stringify(x.anchor) === JSON.stringify(v.anchor);
  // One that's here already under another number (it was changed on both sides) takes theirs: so it's one and the same in both.
  for (const s of steps) {
    if (s.do === 'gone' || !/^draft [0-9a-f]+\.json$/.test(s.p)) continue;
    const w = JSON.parse(read(s.p)), x = w.v && !draftAt(w.v.id) && C.draftsOf(here(B, { key: String(w.key), yours: yours.has(s.p) }, as)).find(again(w.v));
    if (x) x.id = w.v.id;
  }
  for (const s of steps) {
    const m = /^(sent|draft|pic) ([0-9a-f]+)\.(json|png)$/.exec(s.p);
    if (!m) continue;
    if (m[1] === 'pic') {
      const to = path.join(C.picDir, `${m[2]}.png`);
      if (s.do !== 'gone' && isPic(m[2]) && !fs.existsSync(to)) { fs.mkdirSync(C.picDir, { recursive: true }); fs.copyFileSync(pic(s.p), to); }
      continue;
    }
    if (s.do === 'gone') { const d = m[1] === 'draft' && draftAt(m[2]); if (d) out(d.key, m[2]); continue; } // (sent there, or emptied)
    const w = JSON.parse(read(s.p)), v = w.v, key = here(B, { key: String(w.key), yours: yours.has(s.p) }, as);
    if (!v || v.id !== m[2]) continue;
    if (m[1] === 'sent') {
      const had = C.get(v.id);
      if (OPEN.has(v.state) || (had && OPEN.has(had.state)) || !Array.isArray(v.items)) continue;
      const x = Object.assign({}, v, { key });
      if (had) {
        for (const k of LOCAL) if (had[k] !== undefined) x[k] = had[k];
        if (undoHere(had)) x.edits = had.edits;
        // Seen, or put back, on either side: so it is.
        x.items = x.items.map((y) => ((had.items.find((z) => z.n === y.n) || {}).seen ? Object.assign({}, y, { seen: true }) : y));
        if (had.seen) x.seen = true;
        if (had.undone) x.undone = had.undone;
        C.list[C.list.indexOf(had)] = x;
      } else C.list.push(x);
      keys.add(key);
      continue;
    }
    const d = draftAt(v.id), l = C.draftsOf(key);
    if (s.do === 'put' && d && d.key === key) { C.drafts[key] = l.map((x) => (x.id === v.id ? v : x)); keys.add(key); continue; }
    if (l.some(again(v))) { keys.add(key); continue; }
    const id = s.do === 'beside' && d ? F.hashOf(read(s.p)).slice(0, 10) : v.id; // (its number from what it says: done again, it's the same one)
    if (draftAt(id)) continue;
    const n = l.some((x) => x.n === v.n) || s.do === 'beside' ? Math.max(C.last[key] || 0, ...l.map((x) => x.n)) + 1 : v.n;
    C.drafts[key] = l.concat([Object.assign({}, v, { id, n })]).sort((a, b) => a.n - b.n);
    keys.add(key);
    if (s.do === 'beside') both.push(`“${v.text.trim().slice(0, 60)}”`);
  }
  for (const p of came.pages || []) {
    const key = here(B, p, as);
    if (p.last > (C.last[key] || 0)) { C.last[key] = p.last; keys.add(key); }
    if (p.to && !C.to[key]) { C.to[key] = p.to; keys.add(key); }
  }
  C.list.sort((a, b) => a.at - b.at);
  for (const key of keys) C.save(key);
  return both;
}
const open = (B) => B.comments.list.filter((b) => OPEN.has(b.state)).length; // (an agent is still at them)
// What of them stays, in words.
function stays(B) {
  const l = B.comments.list, n = open(B), undo = l.some((b) => undoHere(b) && !b.undone);
  return [n ? `${n === 1 ? 'A comment an agent is' : `${n} comments agents are`} still at work on` : '', undo ? 'Undo of what a comment changed in an app' : ''].filter(Boolean);
}

module.exports = { list, names, open, put, stays };
