'use strict';
// What a conversation shows, to look at on a phone (phone/app.js): a design an artboard at a time, a PDF a
// page at a time, as pictures drawn here; a note and text set for reading; a sheet as it shows. View only.
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const path = require('path');
const { exportDesign } = require('./design-export');
const { Book, load } = require('./sheets');
const KN = require('./kinds');
const { esc } = require('../ui/pages/md.js');
const NF = require('./note-files');

const WIDE = 1800, DOTS = 16e6; // a picture's width, and all of it: a phone draws no larger one whole
const ROWS = 400, COLS = 40, CELL = 300, TEXT = 300000, KEEP_PDF = 90000;
const TYPE = { pdf: 'PDF', csv: 'CSV', tsv: 'TSV', txt: 'Text', md: 'Text', docx: 'Word', doc: 'Word', xlsx: 'Excel', xls: 'Excel', pptx: 'PowerPoint', ppt: 'PowerPoint', zip: 'Zip', html: 'Web page', mp4: 'Video', mov: 'Video', mp3: 'Audio', m4a: 'Audio', wav: 'Audio' };
const PLAIN = new Set(['txt', 'log', 'json', 'js', 'ts', 'py', 'css', 'xml', 'yml', 'yaml', 'sh', 'sql', 'svg', 'toml', 'ini']);
const extOf = (f) => path.extname(f).slice(1).toLowerCase();

/* ---------- Words ---------- */
let MARK = null;
const web = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
// has: what a note holds (note-files.js); full: its pictures in it, else the phone asks for each as it comes in view.
let PL = null;
function reading(text, has, full) {
  if (!MARK) {
    const { Marked } = require('marked');
    // Only what Markdown says: HTML written in it shows as the words it is, and a link goes to the web or nowhere.
    MARK = new Marked({ gfm: true, renderer: {
      html: (t) => esc(t), image: (href, title, t) => PL.of(href) || esc(t || ''), paragraph: (t) => PL.paragraph(t), checkbox: (on) => `<i class="tk${on ? ' on' : ''}"></i>`,
      link: (href, title, t) => PL.of(href) || (web(href) ? `<a href="${esc(href)}" data-href="${esc(href)}">${t}</a>` : t),
      table: (head, body) => `<div class="mdtable"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>`,
    } });
  }
  PL = NF.places(has, (x, to, alone) => NF.row(x, to, alone, (y) => (full ? NF.dataUrl(y) : '')));
  return PL.done(MARK.parse(String(text).replace(/\u0001/g, '').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '').slice(0, TEXT)));
}

/* ---------- Pictures ---------- */
const jpeg = (b) => 'data:image/jpeg;base64,' + b.toString('base64');
const drawn = new Map(); // the last few artboards: gone to and back again
async function artboard(store, item, b, csp) {
  const key = `${store.dir}|${item}|${b.id}|${store.meta(item).at}`;
  if (drawn.has(key)) return drawn.get(key);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-phone-'));
  try {
    const scale = Math.min(2, WIDE / b.w, b.h ? Math.sqrt(DOTS / (b.w * b.h)) : 2);
    const [f] = await exportDesign(store, item, { as: 'jpg', board: b.id, out: path.join(dir, 'a.jpg'), scale, csp });
    const { nativeImage } = require('electron');
    const img = nativeImage.createFromPath(f), { width, height } = img.getSize(), k = Math.sqrt(DOTS / (width * height));
    const src = jpeg(k < 1 ? img.resize({ width: Math.round(width * k), quality: 'best' }).toJPEG(82) : fs.readFileSync(f));
    drawn.set(key, src);
    if (drawn.size > 12) drawn.delete(drawn.keys().next().value);
    return src;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// PDF.js in a window nobody sees, kept for a while: the next page comes at once.
let pdf = null;
function pdfDone() { const p = pdf; pdf = null; if (p) { clearTimeout(p.timer); p.o.unlend(p.url); if (!p.w.isDestroyed()) p.w.destroy(); } }
// One at a time: two phones can ask for two.
let turn = Promise.resolve();
function pdfPage(o, file, key, n) { const p = turn.then(() => pdfDraw(o, fs.readFileSync(file), key, n)); turn = p.catch(() => {}); return p; }
async function pdfDraw(o, data, key, n) {
  if (pdf && pdf.key !== key) pdfDone();
  if (!pdf) {
    const { BrowserWindow } = require('electron');
    const w = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { sandbox: true, partition: o.partition } }), url = o.lend(data);
    const p = pdf = { o, key, w, url, pages: w.loadURL('browser://file/pdfpic.html').then(() => w.webContents.executeJavaScript(`openPdf(${JSON.stringify(url)})`)) };
    p.pages.catch(() => { if (pdf === p) pdfDone(); });
  }
  const p = pdf, pages = await p.pages;
  clearTimeout(p.timer); p.timer = setTimeout(() => { if (pdf === p) pdfDone(); }, KEEP_PDF);
  const at = Math.min(Math.max(0, n), pages - 1);
  return { src: await p.w.webContents.executeJavaScript(`pagePic(${at + 1}, ${WIDE}, ${DOTS})`), part: at, parts: pages };
}

/* ---------- A sheet ---------- */
const DAY = /[dmyhs]/i;
function table(book, tab, want) {
  const sh = book.sheets[tab] || book.sheets[0];
  if (!sh) return { tabs: [], tab: 0, rows: [], right: [], bold: [], of: 0 };
  const ex = book.extent(sh), rows = [], bold = [], nums = [], said = [], n = Math.min(ex.r2 + 1, Math.max(ROWS, want | 0)), cols = Math.min(ex.c2 + 1, COLS);
  for (let r = 0; r < n; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const v = book.value(sh, r, c), st = book.styleAt(sh, r, c) || {}, s = book.shows(sh, r, c);
      row.push(s.length > CELL ? s.slice(0, CELL) + '…' : s);
      if (r && s) { said[c] = (said[c] || 0) + 1; if (typeof v === 'number' && !(st.z && DAY.test(st.z.replace(/"[^"]*"|\[[^\]]*\]/g, '')))) nums[c] = (nums[c] || 0) + 1; }
    }
    const full = row.map((x, c) => (x ? c : -1)).filter((c) => c >= 0);
    if (r && full.length && full.every((c) => (book.styleAt(sh, r, c) || {}).b)) bold.push(r);
    rows.push(row);
  }
  const right = [];
  for (let c = 0; c < cols; c++) if (nums[c] && nums[c] >= said[c] / 2) right.push(c);
  // The first row names the columns when it's all words.
  const head = rows.length > 1 && rows[0].some(Boolean) && rows[0].every((s, c) => typeof book.value(sh, 0, c) !== 'number');
  return { tabs: book.sheets.map((s) => s.name), tab: book.sheets.indexOf(sh), rows, right, bold, head, of: ex.r2 + 1, wide: ex.c2 + 1 };
}
async function sheetFile(file) { const b = new Book(file); await load(b); b.recalc(); return b; }

// x: { kind: 'design', store, item, board } | { kind: 'note', store, item } | { kind: 'sheet', store, item } | { kind: 'file', file, root, name }
// part: the artboard, page or tab; want: rows. o: { csp(html), partition, copy(x, fn) → fn with a copy of the file, checked, lend(data) → an address for a PDF, unlend(address), picture(file) → a data URL }
// An artboard that moves: its page goes too, and the phone plays it over the picture.
const MOVES = /@(-webkit-)?keyframes\b|<animate|data:image\/gif/i, PLAYED = 4e6;
const playing = (html) => (html.length <= PLAYED && MOVES.test(html) ? html : '');
// A dashboard's tile, as words and a table: what it shows now.
function tile(t, d) {
  const x = (d && d.data) || {}, cell = (v) => esc(v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)), grid = (head, rows) => `<div class="mdtable"><table>${head.length ? `<thead><tr>${head.map((c) => `<th>${cell(c)}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  let h = '<p>No data yet.</p>';
  if (x.value !== undefined) h = `<p>${cell(x.value)}${x.unit ? ' ' + cell(x.unit) : ''}${x.delta ? `, ${cell(x.delta)}` : ''}${x.note ? `, ${cell(x.note)}` : ''}</p>`;
  else if (Array.isArray(x.rows)) h = grid(x.columns || [], x.rows);
  else if (Array.isArray(x.series)) h = grid([''].concat(x.series.map((s) => s.name)), x.labels.map((l, i) => [l].concat(x.series.map((s) => s.values[i]))).slice(-14).reverse());
  return `<h3>${esc(t.title)}</h3>${h}`;
}
const onDay = (s) => new Date(+s.slice(0, 4), s.slice(5, 7) - 1, +s.slice(8, 10)).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const whenOf = (e) => (e.allDay ? `${onDay(e.start)}${e.end && e.end.slice(0, 10) > e.start.slice(0, 10) ? ` to ${onDay(e.end)}` : ''}` : `${onDay(e.start)}, ${e.start.slice(11, 16)}${e.end ? `–${e.end.slice(11, 16)}` : ''}`);
function dayOf(S, day) {
  const from = new Date(+day.slice(0, 4), day.slice(5, 7) - 1, +day.slice(8, 10)), to = new Date(from); to.setDate(to.getDate() + 1);
  const l = S.occurrences(from, to);
  return `<h3>${esc(onDay(day))}</h3>${l.map((x) => `<p>${x.entry.allDay ? '' : `${String(x.start.getHours()).padStart(2, '0')}:${String(x.start.getMinutes()).padStart(2, '0')} `}${esc(x.entry.title)}</p>`).join('') || '<p>Nothing that day.</p>'}`;
}
async function view(x, part, want, o) {
  part = Math.max(0, part | 0);
  if (x.kind === 'design') {
    const m = x.store.meta(x.item), n = m.boards.length;
    if (!n) throw new Error('It has no artboards yet.');
    const at = x.board ? Math.max(0, m.boards.findIndex((b) => b.id === x.board)) : Math.min(part, n - 1), b = m.boards[at];
    return { v: 'pic', name: m.title, type: 'Design', part: at, parts: n, label: b.title, w: b.w, src: await artboard(x.store, x.item, b, o.csp), live: playing(x.store.shown(x.item, b.id)) };
  }
  if (x.kind === 'note') { const n = x.store.get(x.item); return { v: 'text', name: n.title, type: 'Note', html: reading(n.text, x.store.held && x.store.held(x.item)) }; }
  if (x.kind === 'data') return { v: 'pic', name: x.name, type: 'Picture', label: '', part: 0, parts: 1, src: x.src };
  if (x.kind === 'sheet') return Object.assign({ v: 'sheet', name: x.name, type: 'Sheet' }, x.store.table ? await x.store.table(part, want) : table(await x.store.get(path.join(x.store.dir, x.item)), part, want));
  // (A film doesn't go to a phone: a picture of it, and how long it is.)
  if (x.kind === 'video') { const m = x.store.meta(x.item), src = await o.cover(x.ws, x.item); if (!src) throw new Error(m.length ? 'It can’t be shown just now. Try again in a moment.' : 'There’s nothing in it yet.'); return { v: 'pic', name: m.title, type: 'Video', part: 0, parts: 1, label: `${KN.sub(KN.kindOf('video'), x.store, x.item)}. It plays on ${x.mac}.`, src }; }
  if (x.kind === 'dashboard') { const m = x.store.meta(x.item); return { v: 'text', name: m.title, type: 'Dashboard', html: m.tiles.map((t) => tile(t, x.store.data(x.item, t.id))).join('') || '<p>No tiles yet.</p>' }; }
  if (x.kind === 'event') { const e = x.store.get(x.item); return { v: 'text', name: e ? e.title : 'Calendar', type: 'Calendar', html: e ? `<p>${esc(whenOf(e))}</p>${e.notes ? reading(e.notes) : ''}` : dayOf(x.store, x.item) }; }
  if (x.kind === 'app') return Object.assign({ v: 'pic', name: x.name, type: 'App', label: '' }, await o.app(x.ws, x.item, part));
  const ext = extOf(x.file), file = { name: x.name, type: TYPE[ext] || ext.toUpperCase() || 'File' };
  return o.copy(x, async (f) => {
    const size = fs.statSync(f).size, head = Object.assign(file, { size });
    try {
      if (ext === 'pdf') return Object.assign({ v: 'pic', label: '' }, head, await pdfPage(o, f, `${x.file}|${crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')}`, part));
      if (/^(png|jpe?g|gif|webp|heic|heif|tiff?|bmp)$/.test(ext)) { const src = await o.picture(f); if (src) return Object.assign({ v: 'pic', label: '', part: 0, parts: 1, src }, head, { type: 'Picture' }); }
      if (ext === 'md') return Object.assign({ v: 'text', html: reading(fs.readFileSync(f, 'utf8')) }, head);
      if (PLAIN.has(ext) && size < 5e6) { const t = fs.readFileSync(f, 'utf8'); return Object.assign({ v: 'text', plain: t.slice(0, TEXT), cut: t.length > TEXT }, head); }
      if (['csv', 'tsv', 'xlsx', 'xlsm', 'xls'].includes(ext) && size < 10e6) return Object.assign({ v: 'sheet' }, head, table(await sheetFile(f), part, want));
    } catch (e) { console.error('A file for a phone:', e.message); }
    return Object.assign({ v: 'file' }, head); // the phone opens it itself, also one that can't be drawn here
  });
}
module.exports = { view, playing, reading, table, pdfDone };
