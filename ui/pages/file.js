'use strict';
// A file a task made, shown beside the task: tables for CSV and spreadsheets, Word documents as
// a page, PDFs in the built-in viewer, pictures, video, and text. Anything else: show it in Finder.
// Spreadsheets and pictures export to the usual formats.
const task = params.get('task'), fname = params.get('name');
// Or a file in Files (?f=its place in Files), opened at the part an answer cited (&loc=page 3).
const ff = params.get('f'), floc = params.get('loc') || '';
// Or any spreadsheet by its path (?sheet=): those open in the sheet editor, as do task's and Files'.
const fsheet = params.get('sheet');
// Or one in a note (?note=, l=its link there).
const fnote = params.get('note');
const fileAct = (act, as) => call('task-file', Object.assign(fnote ? { note: fnote, l: params.get('l'), ws: params.get('ws') } : fsheet ? { sheet: fsheet } : ff ? { f: ff } : { id: task, name: fname }, { act, as }));
const SHEET_EXT = ['xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'numbers', 'csv', 'tsv'];
let editor = null;
let canReload = true; // a sheet is live: nothing to reload
let info = null;

const PICS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg', 'heic', 'heif', 'tif', 'tiff'];
const MEDIA = ['mp4', 'webm', 'mov', 'm4v', 'mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac'];
const TEXT = ['txt', 'log', 'md', 'markdown', 'json', 'jsonl', 'ndjson', 'js', 'mjs', 'ts', 'py', 'rb', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'sh', 'zsh',
  'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'xml', 'css', 'sql', 'env', 'csv', 'tsv'];
const MAX_TEXT = 4 * 1024 * 1024;

const size = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B');
// A sheet opened by its path (?sheet=, as agents open them) has the bar it has in Sheets.
$('bar').outerHTML = pageBar(fsheet ? { app: 'sheets', back: true, title: '', kbd: false } : fnote ? { app: 'notes', title: '' } : { title: '' });
let inSheets = false; // whether it's one of Sheets' own
const view = $('view');
// One line about it: how many pages, lines or pixels, else its size; and when it changed.
const meta = (extra) => { $('pbMeta').textContent = info ? [extra || size(info.size), whenAt(info.at)].filter(Boolean).join(' · ') : ''; frame(); };
// Beside a task its bar is the panel's (docs/PANEL.md); beside Files' list, the one over it there.
function frame() {
  // Comment, and … with what takes it out of Pylon: Export as …, Show in Finder.
  $('comment').hidden = !info || !!fnote;
  Frame.set({ title: $('pbName').textContent, meta: $('pbMeta').textContent, actions: [
    ...(info && !fnote ? [{ id: 'comment', icon: 'comment', label: 'Comment', on: !!(CM && CM.mode) }] : []),
    { id: 'more', icon: 'more', title: 'More', menu: MORE() },
  ] });
}
const MORE = () => { if (fsheet && editor) return sheetMore(); const ex = exportsOf().filter((x) => !x.sep).map((x) => ({ id: 'x:' + x.id, label: `Export as ${x.label}` })); return [...(canReload ? [{ id: 'reload', label: 'Reload' }, { sep: true }] : []), ...ex, ...(ex.length ? [{ sep: true }] : []), ...PIN.items(), ...window.ui.finder({ id: 'reveal', label: 'Show in Finder' })]; };
function act(id) { if (id === 'comment') { if (CM) CM.toggle(); } else if (id === 'reload') render(); else if (id === 'reveal') fileAct(id); else if (id.startsWith('x:')) exportAs(id.slice(2)); else if (id === 'share') sharePop($('pbMore'), 'sheets', fsheet, $('pbName').textContent); else PIN.act(id); }
const sheetMore = () => [...(inSheets && info.ext === 'xlsx' ? [{ id: 'share', label: 'Share…' }, { sep: true }] : []), ...SHEET_EXPORT.map((x) => ({ id: 'x:' + x.id, label: `Export as ${x.label}` })), { sep: true }, ...PIN.items(), ...window.ui.finder({ id: 'reveal', label: 'Show in Finder' })];
// (One of Sheets' own, a file in Files or in a project, or one an agent showed.)
const PIN = pinsOf(() => (fnote ? null : fsheet ? (inSheets ? { kind: 'sheet', item: fsheet.split('/').pop() } : null) : ff ? { kind: 'doc', item: (params.get('pj') ? `pj:${params.get('pj')}/` : '') + ff } : { kind: 'shown', item: `${task}/${fname}` }), frame);
Frame.on(act);
// What it exports to: a spreadsheet as Excel, CSV, TSV or PDF; a picture as PNG, JPEG, HEIC, TIFF or PDF.
const PIC_EXPORT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'heif', 'tif', 'tiff'];
function exportsOf() {
  if (!info || !info.path) return [];
  if (editor) return SHEET_EXPORT;
  // Its own format left out (a .jpeg isn't offered as JPEG).
  const same = { jpeg: 'jpg', heif: 'heic', tif: 'tiff' }[info.ext] || info.ext;
  if (PIC_EXPORT.includes(info.ext)) return [{ id: 'png', label: 'PNG', hint: '.png' }, { id: 'jpg', label: 'JPEG', hint: '.jpg' }, { id: 'heic', label: 'HEIC', hint: '.heic' }, { id: 'tiff', label: 'TIFF', hint: '.tiff' }, { id: 'pdf', label: 'PDF', hint: '.pdf' }].filter((x) => x.id !== same);
  return [];
}
async function exportAs(as) {
  if (editor) { exportSheet(info.path, editor.sheet, as); return; }
  const r = await fileAct('export', as);
  if (r && r.saved) toast('Exported');
}
function empty(text) {
  view.innerHTML = `<div class="ui-empty"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/></svg><p>${esc(text)}</p>${window.ui.server ? '' : '<button class="ui-button" data-reveal>Show in Finder</button>'}</div>`;
}
function loadScript(src) {
  return new Promise((ok, bad) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => bad(new Error('Couldn’t load ' + src)); document.head.appendChild(s); });
}

// JSON laid out to read, each value as it's written in the file (parsed and written again, a long
// number loses its last digits).
function layJson(s) {
  JSON.parse(s); // only when it is JSON
  const out = [];
  let d = 0, last = '';
  const nl = () => '\n' + '  '.repeat(d);
  for (const [t] of s.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g)) {
    const opened = last === '{' || last === '[';
    if (t === '}' || t === ']') { d--; if (!opened) out.push(nl()); } else if (opened) out.push(nl());
    out.push(t === ',' ? ',' + nl() : t === ':' ? ': ' : t);
    if (t === '{' || t === '[') d++;
    last = t;
  }
  return out.join('');
}
async function render() {
  info = await call('file-info');
  if (!info) { $('pbName').textContent = fname || 'File'; empty('This file isn’t there any more.'); frame(); return; }
  document.title = info.name;
  $('pbName').textContent = fsheet ? info.name.replace(/\.[^.]+$/, '') : info.name;
  meta();
  const ext = info.ext;
  if (!info.size && !SHEET_EXT.includes(ext)) { empty('This file is empty.'); return; }
  try {
    if (SHEET_EXT.includes(ext) && info.path) {
      // Edited here, live: the same editor as Sheets.
      document.body.classList.add('sheetmode');
      canReload = false;
      const host = document.createElement('div');
      host.className = 'sehost';
      view.replaceChildren(host);
      const m = /^sheet (.+?)(?:, part \d+)?$/.exec(floc);
      editor = mountSheet(host, { file: info.path, sheet: m ? m[1] : '', onInfo: (v) => { if (!fsheet) { meta(v.sheets.length > 1 ? `${v.sheets.length} sheets` : ''); return; } inSheets = !!v.here; $('pbMeta').textContent = byAt(v.by, v.at || info.at); PIN.look(); frame(); },
        onSaved: () => { if (fsheet) { $('pbMeta').textContent = 'Saved'; frame(); } },
        onCopy: (f) => call('sheets-show', { file: f }).catch(() => {}) });
      return;
    }
    if (PICS.includes(ext)) {
      view.innerHTML = `<div class="pic" id="pic"><img src="${esc(info.raw)}" alt="${esc(info.name)}"></div>`;
      const img = view.querySelector('img');
      img.onload = () => meta(`${img.naturalWidth} × ${img.naturalHeight}`);
      img.onerror = () => empty('Can’t show this picture.');
      // In Files: what was read from it, under it.
      if (ff) {
        const parts = (await call('files-parts', ff)) || [];
        if (parts.length) {
          const doc = document.createElement('article');
          doc.className = 'doc parts seen';
          // The agent's "About: …" and "Text: …", as a line about it and the text in it.
          const all = parts.map((p) => p.text).join('\n');
          const m = /^About:\s*([\s\S]*?)\n\s*Text:\s*\n?([\s\S]*)$/.exec(all);
          doc.innerHTML = m
            ? `<div class="ploc">About</div><p class="about">${esc(m[1].trim())}</p>${m[2].trim() ? `<div class="ploc">Text</div><div class="ptext">${esc(m[2].trim())}</div>` : ''}`
            : `<div class="ploc">Text</div><div class="ptext">${esc(all)}</div>`;
          view.append(doc);
          view.querySelector('.pic').classList.add('read');
        }
      }
    } else if (MEDIA.includes(ext)) {
      const tag = /^(mp3|wav|m4a|ogg|aac|flac)$/.test(ext) ? 'audio' : 'video';
      view.innerHTML = `<div class="pic"><${tag} src="${esc(info.raw)}" controls></${tag}></div>`;
      const m = view.querySelector(tag);
      m.onerror = () => { if (!m.readyState) empty('This file can’t be played.'); };
    } else if (ext === 'pdf') {
      // Pylon's own viewer (PDF.js), at the page an answer cited.
      const pg = /^page (\d+)$/.exec(floc);
      const host = document.createElement('div');
      view.replaceChildren(host);
      document.body.classList.add('pdfmode');
      await mountPdf(host, info.raw, { page: pg ? Number(pg[1]) : 0, onInfo: (v) => meta([v.pages === 1 ? '1 page' : `${v.pages} pages`, pg ? `page ${pg[1]}` : ''].filter(Boolean).join(' · ')) });
    } else if (ff && (floc || (!['docx', 'html', 'htm'].concat(TEXT).includes(ext) && ((await call('files-parts', ff)) || []).length))) {
      // Read as Files read it, part by part, with the part an answer cited marked and in view.
      await showParts();
    } else if (ext === 'html' || ext === 'htm') {
      // Shown, but run nothing: no scripts, no forms.
      const text = await (await fetch(info.raw)).text();
      const f = document.createElement('iframe');
      f.className = 'frame'; f.setAttribute('sandbox', ''); f.title = info.name; f.srcdoc = text;
      view.replaceChildren(f);
    } else if (ext === 'docx') {
      if (!window.mammoth) await loadScript('mammoth.js');
      const buf = await (await fetch(info.raw)).arrayBuffer();
      const out = await mammoth.convertToHtml({ arrayBuffer: buf });
      const doc = document.createElement('article');
      doc.className = 'doc';
      doc.innerHTML = out.value || '<p class="none">This document has no text.</p>';
      for (const a of doc.querySelectorAll('a[href]')) a.dataset.link = '';
      view.replaceChildren(doc);
    } else if (TEXT.includes(ext) || info.size < 512 * 1024) {
      const r = await fetch(info.raw);
      const buf = await r.arrayBuffer();
      const bytes = new Uint8Array(buf, 0, Math.min(buf.byteLength, MAX_TEXT));
      // Not text after all (zeros in the first few KB).
      if (!TEXT.includes(ext) && !(bytes[0] === 0xff && bytes[1] === 0xfe) && !(bytes[0] === 0xfe && bytes[1] === 0xff) && bytes.slice(0, 8192).includes(0)) { empty(`No preview for ${ext ? '.' + ext + ' files' : 'this file'}.`); return; }
      // UTF-16 says so in its first two bytes.
      let text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8').decode(bytes);
      if (ext === 'json') { try { text = layJson(text); } catch (e) { /* as it is */ } }
      const pre = document.createElement('pre');
      pre.className = 'text';
      const all = text + (buf.byteLength > MAX_TEXT ? '\n\n… (first 4 MB only)' : ''), each = all.split('\n');
      // Each line an element of its own, so a comment is on that line (not in a very long file).
      if (each.length <= 20000) pre.append(...each.map((x, i) => { const s = document.createElement('span'); s.className = 'ln'; s.textContent = x + (i < each.length - 1 ? '\n' : ''); return s; }));
      else pre.textContent = all;
      view.replaceChildren(pre);
      const cut = buf.byteLength > MAX_TEXT, lines = text.replace(/\n$/, '').split('\n').length;
      meta(`${cut ? 'first ' : ''}${lines.toLocaleString()} line${lines === 1 ? '' : 's'}`);
    } else empty(`No preview for ${ext ? '.' + ext + ' files' : 'this file'}.`);
  } catch (e) {
    console.error(e);
    empty(['docx', 'pdf'].includes(ext) ? `This file is damaged, or isn’t really a ${ext === 'pdf' ? 'PDF' : 'Word document'}.` : `Couldn’t show this file: ${e.message || e}`);
  }
}

document.addEventListener('click', (e) => {
  const el = (s) => e.target.closest(s);
  let b;
  if ((b = el('#pbMore'))) { PIN.look().then(() => popMenu(b, MORE(), act)); return; }
  if (el('#pbBack')) { call('open-list', 'sheets'); return; }
  if (el('[data-reveal]')) { fileAct('reveal'); return; }
  if ((b = el('[data-link]'))) { e.preventDefault(); call('open', { url: b.getAttribute('href') }).catch(() => {}); return; }
  const img = el('#pic img');
  if (img) $('pic').classList.toggle('full');
});
// Files: the text Files read from it, one part (page, slide, sheet…) after another.
async function showParts() {
  const parts = (await call('files-parts', ff)) || [];
  if (!parts.length) { empty(`No text found in ${info.name}.`); return; }
  const doc = document.createElement('article');
  doc.className = 'doc parts';
  doc.innerHTML = parts.map((p) => `<section class="part${p.loc === floc ? ' cited' : ''}">${p.loc ? `<div class="ploc">${esc(p.loc)}</div>` : ''}<div class="ptext">${esc(p.text)}</div></section>`).join('');
  view.replaceChildren(doc);
  meta(parts.length > 1 ? `${parts.length} parts${floc ? ' · ' + floc : ''}` : '');
  const c = doc.querySelector('.cited');
  if (c) requestAnimationFrame(() => c.scrollIntoView({ block: 'start' }));
}
render();

// Comment: on a cell of a sheet; else a line of the page's text, a picture, or the page of a PDF.
function filePart(el, x, y) {
  if (editor) return editor.partAt ? editor.partAt(x, y) : null;
  const web = document.querySelector('iframe.frame'); // a web page: all of it (what's in it is closed to this page)
  if (web && el.closest('.view')) return web;
  const pre = el.closest('pre.text');
  if (pre && pre.querySelector('.ln')) { // the line at that height, wherever along it the pointer is
    const l = pre.children;
    let a = 0, b = l.length - 1;
    while (a < b) { const m = (a + b) >> 1; if (l[m].getBoundingClientRect().bottom < y) a = m + 1; else b = m; }
    l[a].dataset.label = `Line ${a + 1}${l[a].textContent.trim() ? `, “${l[a].textContent.trim().slice(0, 60)}”` : ''}`;
    return l[a];
  }
  const pg = el.closest('.pdfViewer .page');
  if (!pg) return el.closest('.view') && !el.matches('.view, .doc') ? el : null;
  const line = el.closest('.textLayer span[role=presentation], .textLayer > span'), at = line || pg;
  at.dataset.label = `Page ${pg.dataset.pageNumber}${line ? `, “${line.textContent.trim().slice(0, 60)}”` : ''}`;
  return at;
}
// (One in a note: what's said about it goes on the note.)
var CM = typeof pylonPageComments === 'function' && !fnote ? pylonPageComments({ key: () => (fsheet ? 'sheet:' + fsheet : 'file:' + (ff || `${task}/${fname}`)), part: filePart, typed: () => !!editor, onMode: (on) => { document.body.classList.toggle('commenting', on); frame(); },
  area: () => { const h = document.querySelector('.pdfbar') || document.querySelector('.pgbar'), top = h ? Math.max(0, h.getBoundingClientRect().bottom) : 0; return { left: 0, top, width: document.documentElement.clientWidth, height: innerHeight - top }; } }) : null;

// The cells selected in a sheet, for an agent that asks (pyl screen).
window.pylonSelected = () => (editor && editor.selected ? editor.selected() : null);
