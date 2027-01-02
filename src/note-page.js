'use strict';
// A note's page, and the pictures and files in it (note-files.js): what it's given to show them, putting one in, opening one.
const fs = require('fs');
const path = require('path');
const NF = require('./note-files');

const q = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
// The note as its page gets it. key: what its pictures are asked for with (serve-main.js).
function get(store, rel, ws, key) {
  const n = store.get(rel);
  return Object.assign(n, { ws, locked: store.lockOf ? store.lockOf(rel) : '', files: NF.shown(store, rel, n.text), key });
}
// A file put in by hand: dropped or pasted (a path, or its bytes), or picked. → what the page writes in the text
function put(store, rel, a) {
  const r = NF.put(store, rel, a.path ? { file: String(a.path) } : { bytes: Buffer.from(a.data || []), name: String(a.name || 'Picture') });
  const x = NF.held(store, rel, NF.line(r)).get(r.link) || { at: Date.now() };
  return { link: r.link, pic: r.pic, md: NF.line(r), file: { name: r.label, size: NF.sizeOf(r.size), v: Math.round(x.at), state: '' } };
}
// Several picked: those that couldn't be put in say why.
const putAll = (store, rel, list) => list.slice(0, 20).map((p) => { try { return put(store, rel, { path: p }); } catch (e) { return { error: e.message }; } });
// One of a note's by its link, for the file viewer: its file, or ''.
function fileIn(store, rel, link) { try { const x = NF.oneOf(store, rel, link); return (x && x.file) || ''; } catch (e) { return ''; } }
// A note's file by where it lies: its name without what was added to keep it apart (Costs-afbddb.csv: Costs.csv). Any other's as it is.
const bare = (p) => { const n = path.basename(p); return path.basename(path.dirname(p)) === NF.DIR ? n.replace(/-[0-9a-f]{6}(?=\.[^.]*$|$)/, '') : n; };
const nameIn = (store, rel, link) => { const x = NF.oneOf(store, rel, link), e = path.extname((x && x.file) || ''); return !x ? '' : x.name.toLowerCase().endsWith(e.toLowerCase()) ? x.name : x.name + e; };
const viewUrl = (rel, link, ws, task, name) => `browser://file/?${q({ note: rel, l: link, ws, task, name })}`;
// What the file viewer is told of it.
function info(store, rel, link, ws, key) {
  const p = fileIn(store, rel, link);
  if (!p) return null;
  const st = fs.statSync(p), name = nameIn(store, rel, link);
  return { name, size: st.size, at: st.mtimeMs, ext: path.extname(p).slice(1).toLowerCase(), path: p, raw: `browser://file/raw/${encodeURIComponent(name)}?${q({ note: rel, l: link, ws, k: key })}&v=${Math.round(st.mtimeMs)}` };
}
// A picture in the page, by its link (one just put in isn't in the saved text yet): only from Notes' own folder, and only
// as a picture.
async function pic(store, rel, link, viewable) {
  const x = NF.held(store, rel, NF.line({ pic: true, label: '', link })).get(link), p = x && x.file, no = () => new Response('Not found', { status: 404 });
  if (!p) return no();
  const kind = NF.picKind(NF.headOf(p)), f = kind === 'heic' || kind === 'tiff' ? await viewable(p) : p, type = NF.MIME[f === p ? kind : 'jpg'];
  if (!f || !type) return no();
  return new Response(await fs.promises.readFile(f), { headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'cache-control': 'private, max-age=86400' } });
}

module.exports = { get, put, putAll, fileIn, nameIn, bare, viewUrl, info, pic };
