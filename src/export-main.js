'use strict';
const { loadHtml } = require('./draw-page');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { dialog, app, shell } = require('electron');
const DX = require('./design-export');
const SH = require('./sheets');
const NF = require('./note-files');
const THEIRS = require('./theirs');
const { shotFile } = require('./shots');
const { toWord } = require('./convert');
const PLACE = require('./maker-place');
// Handed in (main.js, give):
//   ground: safeName withCsp file
let safeName, withCsp, file;
function take(o) {
  ({ safeName = safeName, withCsp = withCsp, file = file } = o);
}

// A note as a page of its own, for exports and screenshots.
const NOTE_CSS = `body{margin:0;background:#fff;color:#16171A;font:15px/1.65 -apple-system,"Inter",system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:48px 32px}h1{font-size:30px;line-height:1.2;margin:0 0 18px}h2{font-size:20px;margin:28px 0 8px}h3{font-size:17px;margin:22px 0 6px}
p{margin:0 0 12px}ul,ol{margin:0 0 12px;padding-left:24px}li{margin:2px 0}table{border-collapse:collapse;width:100%;margin:0 0 14px;font-size:14px}
th,td{border-bottom:1px solid #EDEDEA;padding:7px 10px;text-align:left}[align=right]{text-align:right}[align=center]{text-align:center}th{background:#FAFAF8;font-weight:600}code{font:13px ui-monospace,Menlo,monospace;background:#F3F3F0;padding:1px 4px;border-radius:4px}
pre{background:#F7F7F5;padding:12px 14px;border-radius:8px;overflow:auto}pre code{background:none;padding:0}blockquote{margin:0 0 12px;padding-left:14px;border-left:3px solid #E2E2DE;color:#5D6067}
a{color:#B4441E}img{max-width:100%;border-radius:6px}.gone{color:#8A8D93}input[type=checkbox]{margin-right:8px}li:has(> input[type=checkbox]){list-style:none;margin-left:-20px}`;
function noteHtml(rel, store, mark) {
  const S = store || notes, n = S.get(rel);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${n.title.replace(/</g, '&lt;')}</title><style>${NOTE_CSS}</style></head><body><main>${NF.toHtml(n.text, S.held(rel), mark)}</main></body></html>`;
}
async function renderNote(rel, fn, store) {
  const { BrowserWindow } = require('electron');
  const w = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { javascript: false, sandbox: true, partition: 'pyl-notes-render' } });
  try {
    await loadHtml(w, noteHtml(rel, store));
    return await fn(w);
  } finally { w.destroy(); }
}
// Export: PDF, Word, Markdown, a web page.
async function exportNote(rel, as, out, store) {
  if (as === 'md') { const S = store || notes; fs.writeFileSync(out, S.read(rel)); NF.beside(S.held(rel), path.dirname(out)); return out; }
  if (as === 'html') { fs.writeFileSync(out, noteHtml(rel, store)); return out; }
  if (as === 'pdf') { const buf = await renderNote(rel, (w) => w.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } }), store); fs.writeFileSync(out, buf); return out; }
  if (as === 'docx') {
    const dir = PLACE.folder('pyl-note-'), tmp = path.join(dir, 'note.html');
    try {
      const pics = require('./note-word').pictures();
      fs.writeFileSync(tmp, noteHtml(rel, store, pics.mark));
      const made = path.join(dir, 'note.docx'); // (then put in its place: a link put there meanwhile is followed by the programs that make it)
      await toWord(tmp, made); await pics.into(made); fs.copyFileSync(made, out);
    } finally { PLACE.gone(dir); }
    return out;
  }
  throw new Error('Export as pdf, docx, md or html.');
}
async function saveTo(name, ext, write) {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), `${name}.${ext}`) });
  if (r.canceled || !r.filePath) return null;
  await write(r.filePath);
  shell.showItemInFolder(r.filePath);
  return { saved: r.filePath };
}
const runFile = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { timeout: 60000 }, (e, out, err) => (e ? rej(new Error(String(err || e.message).trim())) : res(out))));
// A sheet as a page to print: its cells as they show, bold and aligned as set, landscape when wide.
async function pagePdf(html, out, wide) {
  const { BrowserWindow } = require('electron');
  const w = new BrowserWindow({ show: false, width: 1100, height: 800, webPreferences: { javascript: false, sandbox: true, partition: 'pyl-notes-render' } });
  try {
    await loadHtml(w, html);
    fs.writeFileSync(out, await w.webContents.printToPDF({ printBackground: true, landscape: wide, pageSize: 'A4', margins: { marginType: 'default' } }));
  } finally { w.destroy(); }
}
// A design out: one file (a PDF, or one artboard) to save, or a folder with a file for each.
async function designOut(store, item, a) {
  const as = DX.formatOf(a.as);
  if (!as) return null;
  const m = store.meta(item), b = a.board ? store.boardOf(item, String(a.board)) : null;
  const n = b ? 1 : m.boards.length;
  if (!n) return { error: `${m.title} has no artboards yet.` };
  const name = safeName(b && m.boards.length > 1 ? `${m.title} · ${b.title}` : m.title, 'Design'), o = { as, board: b ? b.id : '', csp: withCsp };
  if (as === 'pdf' || n === 1) return saveTo(name, DX.FORMATS[as].ext, (out) => DX.exportDesign(store, item, Object.assign(o, { out })));
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), `${name} (${DX.FORMATS[as].label})`), buttonLabel: 'Export',
    message: `A folder with each artboard as its own ${DX.FORMATS[as].label} file`, properties: ['createDirectory'] });
  if (r.canceled || !r.filePath) return null;
  const files = await DX.exportDesign(store, item, Object.assign(o, { out: r.filePath }));
  shell.showItemInFolder(files[0] || r.filePath);
  return { saved: r.filePath, files };
}
function sheetOut(book, title, sheet, as) {
  if (!['xlsx', 'csv', 'tsv', 'pdf'].includes(as)) throw new Error('Export as Excel, CSV, TSV or PDF.');
  const sh = book.sheets.find((x) => x.name === sheet) || book.sheets[0], base = safeName(title, 'Sheet');
  const name = as === 'xlsx' || book.sheets.length < 2 ? base : `${base} - ${safeName(sh.name, 'Sheet')}`;
  return saveTo(name, as, (out) => (as === 'pdf' ? pagePdf(SH.toHtml(book, sh, book.sheets.length < 2 ? base : `${base} · ${sh.name}`), out, book.extent(sh).c2 > 6) : SH.exportBook(book, out, as, sh.name)));
}
// Someone else's: read in a process of its own.
async function theirSheetOut(c, sheet, as) {
  if (!['xlsx', 'csv', 'tsv', 'pdf'].includes(as)) throw new Error('Export as Excel, CSV, TSV or PDF.');
  const base = safeName(c.title, 'Sheet');
  if (as === 'xlsx' && c.ext === '.xlsx') return saveTo(base, as, (out) => fs.writeFileSync(out, c.file)); // (as it came)
  const r = await THEIRS.sheet(c, { op: as, sheet, title: base });
  return saveTo(as === 'xlsx' || !r.many ? base : `${base} - ${safeName(r.sheet, 'Sheet')}`, as, (out) => (as === 'pdf' ? pagePdf(r.data, out, r.wide) : fs.writeFileSync(out, r.data)));
}
function noteOut(title, rel, as, store) {
  if (!['pdf', 'docx', 'md', 'html'].includes(as)) throw new Error('Export as PDF, Word, Markdown or a web page.');
  return saveTo(safeName(title, 'Note'), as, (out) => exportNote(rel, as, out, store));
}
async function shotNote(rel, store) {
  const img = await renderNote(rel, async (w) => { await new Promise((r) => setTimeout(r, 150)); return w.webContents.capturePage(); }, store);
  const f = shotFile(file('screenshots'), `note-${Date.now()}.png`);
  fs.writeFileSync(f, img.toPNG());
  return f;
}

module.exports = { take,
  exportNote, saveTo, runFile, designOut, sheetOut, theirSheetOut, noteOut, shotNote };
