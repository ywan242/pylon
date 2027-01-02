'use strict';
// Exporting a design (Designs app): each artboard as a picture (PNG, JPEG, WebP), as SVG, or as its
// HTML; or the whole design as one PDF with a page per artboard, each page the artboard's size.
// Artboards are drawn the way Designs shows them: no scripts, nothing from the network.
const fs = require('fs');
const path = require('path');
const { loadHtml } = require('./draw-page');

const FORMATS = {
  png: { label: 'PNG', ext: 'png' },
  jpg: { label: 'JPEG', ext: 'jpg' },
  webp: { label: 'WebP', ext: 'webp' },
  pdf: { label: 'PDF', ext: 'pdf' },
  svg: { label: 'SVG', ext: 'svg' },
  html: { label: 'HTML', ext: 'html' },
};
const formatOf = (as) => {
  const k = String(as || '').toLowerCase().replace(/^\./, '').replace(/^jpeg$/, 'jpg');
  return FORMATS[k] ? k : '';
};
const fileName = (s, fallback) => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback;
// Chromium draws at most this many pixels tall at a time (its limit is 16384).
const MAX_PX = 16000;
// The tallest picture made, in pixels (JPEG's own limit is 65535).
const TALLEST = 60000;
// And the most of them in one: it's put together in memory, four bytes each.
const MOST_PX = 250e6;

// An artboard loaded in a hidden window at its own width: { w (the window), b, full (its height) }.
async function load(html, b, csp) {
  const { BrowserWindow } = require('electron');
  // 800 tall to start with, as the Designs canvas draws it, then as tall as its content.
  const vh = Math.min(b.h || 800, MAX_PX / 2); // (a taller window is never drawn; what's below comes in strips)
  // One so wide that a Retina screen's double is past Chromium's limit would never be drawn: a small window acts as wide, at one to one.
  const wide = b.w * 2 > MAX_PX;
  const w = new BrowserWindow({ show: false, width: wide ? 1200 : b.w, height: vh, useContentSize: true, enableLargerThanScreen: true,
    webPreferences: { sandbox: true, partition: 'pyl-design-render' } });
  try {
    await loadHtml(w, csp(html));
    // On a server a window that isn't shown never draws, and its picture never comes. Nobody sees the screen there.
    if (process.platform === 'linux') w.showInactive();
    if (wide) { w.webContents.debugger.attach('1.3'); await w.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: b.w, height: vh, deviceScaleFactor: 1, mobile: false }); }
  } catch (e) { w.destroy(); throw e; }
  await w.webContents.insertCSS('::-webkit-scrollbar { display: none; } html, body { scroll-behavior: auto !important; }');
  // Fonts and pictures (data: URLs) settle before anything is drawn.
  await w.webContents.executeJavaScript('document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))).then(() => 1)').catch(() => 0);
  const full = b.h || Math.max(100, await w.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)').catch(() => vh));
  return { w, full };
}

// The whole artboard as one picture, at scale (2: sharp on a Retina screen). Chromium draws at most
// 16384 pixels at a time, so a taller one is drawn in strips and joined. WebP can't be taller than
// 16383 pixels at all, so a tall one is drawn at a smaller scale; JPEG stops at 65535.
async function picture(wc, b, full, kind, scale) {
  // clip.scale multiplies the screen's own (2 on Retina): scale is in CSS pixels, so divide by it.
  const dpr = (await wc.executeJavaScript('devicePixelRatio').catch(() => 1)) || 1;
  const s = Math.max(0.25, Math.min(scale || 2, (kind === 'webp' ? MAX_PX : TALLEST) / full, MAX_PX / b.w, Math.sqrt(MOST_PX / (b.w * full))));
  const dbg = wc.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  const shot = async (y, h, format) => Buffer.from((await dbg.sendCommand('Page.captureScreenshot', {
    format, quality: format === 'png' ? undefined : 92, captureBeyondViewport: true,
    fromSurface: true, clip: { x: 0, y, width: b.w, height: h, scale: s / dpr },
  })).data, 'base64');
  try {
    if (full * s <= MAX_PX) return await shot(0, full, kind === 'jpg' ? 'jpeg' : kind);
    const { nativeImage } = require('electron');
    const step = Math.floor(MAX_PX / s);
    const parts = [];
    for (let y = 0; y < full; y += step) parts.push(nativeImage.createFromBuffer(await shot(y, Math.min(step, full - y), 'png')));
    const width = Math.min(...parts.map((p) => p.getSize().width));
    // Raw pixels, row after row: strips of one width join by putting one after the other.
    const rows = parts.map((p) => { const { width: pw, height } = p.getSize(); const bm = p.toBitmap(); if (pw === width) return bm; const out = Buffer.alloc(width * 4 * height); for (let r = 0; r < height; r++) bm.copy(out, r * width * 4, r * pw * 4, r * pw * 4 + width * 4); return out; });
    const height = parts.reduce((n, p) => n + p.getSize().height, 0);
    const img = nativeImage.createFromBitmap(Buffer.concat(rows), { width, height });
    return kind === 'png' ? img.toPNG() : img.toJPEG(92);
  } finally { try { dbg.detach(); } catch (e) { /* gone */ } }
}

// The artboard as vector SVG: its boxes (backgrounds, borders, rounded corners, shadows), text as
// text, pictures and inline SVG, traced from the page as the browser laid it out. Close to what
// you see; what SVG can't say (filters, blend modes, pseudo-elements) is left out.
const TRACE = `(() => {
  const W = __W__, H = __H__;
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const n = (v) => Math.round(v * 100) / 100;
  const px = (v) => parseFloat(v) || 0;
  const clear = (c) => !c || c === 'transparent' || /rgba\\([^)]*,\\s*0\\)$/.test(c);
  const defs = []; let ids = 0;
  const ctx = document.createElement('canvas').getContext('2d');
  const corners = (cs, w, h) => {
    const r = ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'].map((k) => px(cs.getPropertyValue(k)));
    const f = Math.min(1, w / ((r[0] + r[1]) || 1), w / ((r[3] + r[2]) || 1), h / ((r[0] + r[3]) || 1), h / ((r[1] + r[2]) || 1));
    return r.map((x) => x * f);
  };
  const shape = (x, y, w, h, r) => {
    if (!r.some((v) => v > 0)) return 'M' + n(x) + ' ' + n(y) + 'h' + n(w) + 'v' + n(h) + 'h' + n(-w) + 'Z';
    const [a, b, c, d] = r;
    return 'M' + n(x + a) + ' ' + n(y) + 'H' + n(x + w - b) + (b ? 'A' + n(b) + ' ' + n(b) + ' 0 0 1 ' + n(x + w) + ' ' + n(y + b) : '') +
      'V' + n(y + h - c) + (c ? 'A' + n(c) + ' ' + n(c) + ' 0 0 1 ' + n(x + w - c) + ' ' + n(y + h) : '') +
      'H' + n(x + d) + (d ? 'A' + n(d) + ' ' + n(d) + ' 0 0 1 ' + n(x) + ' ' + n(y + h - d) : '') +
      'V' + n(y + a) + (a ? 'A' + n(a) + ' ' + n(a) + ' 0 0 1 ' + n(x + a) + ' ' + n(y) : '') + 'Z';
  };
  // A CSS linear-gradient(...) as an SVG gradient, or '' if it isn't one this can say.
  const gradient = (bg, x, y, w, h) => {
    const m = /^linear-gradient\\((.*)\\)$/.exec(bg.trim());
    if (!m) return '';
    const parts = m[1].split(/,(?![^(]*\\))/).map((s) => s.trim());
    let ang = 180;
    if (/^-?[\\d.]+deg$/.test(parts[0])) ang = parseFloat(parts.shift());
    else if (/^to /.test(parts[0])) { const t = parts.shift(); ang = { 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270, 'to top right': 45, 'to bottom right': 135, 'to bottom left': 225, 'to top left': 315 }[t] ?? 180; }
    const stops = parts.map((p, i) => { const mm = /^(.*?)(?:\\s+(-?[\\d.]+)%)?$/.exec(p); return { c: mm[1], o: mm[2] !== undefined ? +mm[2] / 100 : i / Math.max(1, parts.length - 1) }; });
    const a = (ang - 90) * Math.PI / 180, dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
    const id = 'g' + (++ids);
    defs.push('<linearGradient id="' + id + '" x1="' + n(0.5 - dx) + '" y1="' + n(0.5 - dy) + '" x2="' + n(0.5 + dx) + '" y2="' + n(0.5 + dy) + '">' +
      stops.map((s) => '<stop offset="' + n(s.o) + '" stop-color="' + esc(s.c) + '"/>').join('') + '</linearGradient>');
    return 'url(#' + id + ')';
  };
  const shadow = (cs) => {
    const v = cs.boxShadow;
    if (!v || v === 'none' || /inset/.test(v)) return '';
    const first = v.split(/,(?![^(]*\\))/)[0].trim();
    const col = (first.match(/rgba?\\([^)]*\\)|#[0-9a-f]{3,8}/i) || ['rgba(0,0,0,0.2)'])[0];
    const nums = first.replace(col, '').trim().split(/\\s+/).map(px);
    const id = 'f' + (++ids);
    defs.push('<filter id="' + id + '" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="' + n(nums[0] || 0) + '" dy="' + n(nums[1] || 0) + '" stdDeviation="' + n((nums[2] || 0) / 2) + '" flood-color="' + esc(col) + '"/></filter>');
    return ' filter="url(#' + id + ')"';
  };
  // The text of a text node, a line at a time, at the places the browser put it.
  const textRuns = (node, cs) => {
    const out = [], s = node.data, r = document.createRange();
    let line = null;
    for (let i = 0; i < s.length; i++) {
      r.setStart(node, i); r.setEnd(node, i + 1);
      const rc = r.getClientRects()[0], sp = /\\s/.test(s[i]);
      if (!rc) continue;
      // A line starts at its first letter; spaces only go between letters on one line.
      if (!line || Math.abs(rc.top - line.top) > 1) {
        if (sp || !rc.width) continue;
        line = { top: rc.top, h: rc.height, x: rc.left, t: '' }; out.push(line);
      }
      line.t += s[i];
    }
    const tt = cs.textTransform;
    return out.map((l) => ({ ...l, t: (tt === 'uppercase' ? l.t.toUpperCase() : tt === 'lowercase' ? l.t.toLowerCase() : l.t).replace(/\\s+/g, ' ') })).filter((l) => l.t.trim());
  };
  const text = (node, cs) => {
    if (clear(cs.color)) return '';
    ctx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    const m = ctx.measureText('Hg'), asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
    const font = ' font-family="' + esc(cs.fontFamily) + '" font-size="' + n(px(cs.fontSize)) + '" font-weight="' + esc(cs.fontWeight) + '"' +
      (cs.fontStyle !== 'normal' ? ' font-style="' + esc(cs.fontStyle) + '"' : '') + (px(cs.letterSpacing) ? ' letter-spacing="' + n(px(cs.letterSpacing)) + '"' : '') +
      (/underline|line-through/.test(cs.textDecorationLine) ? ' text-decoration="' + esc(cs.textDecorationLine) + '"' : '') + ' fill="' + esc(cs.color) + '"';
    return textRuns(node, cs).map((l) => {
      const base = l.top + (l.h - (asc + desc)) / 2 + asc;
      return '<text x="' + n(l.x) + '" y="' + n(base) + '"' + font + ' xml:space="preserve">' + esc(l.t.replace(/ +$/, '')) + '</text>';
    }).join('');
  };
  const walk = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' && !el.children.length) return '';
    const op = parseFloat(cs.opacity);
    if (op === 0) return '';
    const b = el.getBoundingClientRect(), x = b.left, y = b.top, w = b.width, h = b.height;
    const r = corners(cs, w, h);
    let out = '';
    if (w > 0 && h > 0 && cs.visibility !== 'hidden') {
      const d = shape(x, y, w, h, r);
      const sh = shadow(cs);
      if (!clear(cs.backgroundColor)) out += '<path d="' + d + '" fill="' + esc(cs.backgroundColor) + '"' + sh + '/>';
      else if (sh && cs.backgroundImage === 'none') out += '<path d="' + d + '" fill="#fff" fill-opacity="0.001"' + sh + '/>';
      const bi = cs.backgroundImage;
      if (bi && bi !== 'none') for (const layer of bi.split(/,(?=\\s*(?:linear|radial|url))/).reverse()) {
        const g = gradient(layer, x, y, w, h);
        if (g) out += '<path d="' + d + '" fill="' + g + '"/>';
        const u = /url\\("?(data:[^")]+)"?\\)/.exec(layer);
        if (u) {
          const cid = 'c' + (++ids);
          defs.push('<clipPath id="' + cid + '"><path d="' + d + '"/></clipPath>');
          const fit = cs.backgroundSize === 'contain' ? 'xMidYMid meet' : cs.backgroundSize === 'cover' ? 'xMidYMid slice' : 'none';
          out += '<image href="' + esc(u[1]) + '" x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" preserveAspectRatio="' + fit + '" clip-path="url(#' + cid + ')"/>';
        }
      }
      const bw = ['Top', 'Right', 'Bottom', 'Left'].map((s) => px(cs['border' + s + 'Width']));
      const bc = ['Top', 'Right', 'Bottom', 'Left'].map((s) => cs['border' + s + 'Color']);
      const bs = ['Top', 'Right', 'Bottom', 'Left'].map((s) => cs['border' + s + 'Style']);
      const on = (i) => bw[i] > 0 && bs[i] !== 'none' && bs[i] !== 'hidden' && !clear(bc[i]);
      if ([0, 1, 2, 3].every(on) && bw.every((v) => v === bw[0]) && bc.every((c) => c === bc[0])) {
        const k = bw[0] / 2;
        out += '<path d="' + shape(x + k, y + k, w - bw[0], h - bw[0], r.map((v) => Math.max(0, v - k))) + '" fill="none" stroke="' + esc(bc[0]) + '" stroke-width="' + n(bw[0]) + '"' + (bs[0] === 'dashed' ? ' stroke-dasharray="' + n(bw[0] * 3) + ' ' + n(bw[0] * 2) + '"' : bs[0] === 'dotted' ? ' stroke-dasharray="' + n(bw[0]) + '"' : '') + '/>';
      } else {
        if (on(0)) out += '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(bw[0]) + '" fill="' + esc(bc[0]) + '"/>';
        if (on(1)) out += '<rect x="' + n(x + w - bw[1]) + '" y="' + n(y) + '" width="' + n(bw[1]) + '" height="' + n(h) + '" fill="' + esc(bc[1]) + '"/>';
        if (on(2)) out += '<rect x="' + n(x) + '" y="' + n(y + h - bw[2]) + '" width="' + n(w) + '" height="' + n(bw[2]) + '" fill="' + esc(bc[2]) + '"/>';
        if (on(3)) out += '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(bw[3]) + '" height="' + n(h) + '" fill="' + esc(bc[3]) + '"/>';
      }
    }
    const tag = el.tagName.toLowerCase();
    if (tag === 'img' && el.currentSrc && w && h) {
      const fit = cs.objectFit === 'cover' ? 'xMidYMid slice' : cs.objectFit === 'contain' || cs.objectFit === 'scale-down' ? 'xMidYMid meet' : 'none';
      const cid = 'c' + (++ids);
      defs.push('<clipPath id="' + cid + '"><path d="' + shape(x, y, w, h, r) + '"/></clipPath>');
      out += '<image href="' + esc(el.currentSrc) + '" x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" preserveAspectRatio="' + fit + '" clip-path="url(#' + cid + ')"/>';
    } else if (tag === 'svg') {
      const c = el.cloneNode(true);
      c.setAttribute('x', n(x)); c.setAttribute('y', n(y)); c.setAttribute('width', n(w)); c.setAttribute('height', n(h));
      if (!c.getAttribute('color') && !clear(cs.color)) c.setAttribute('color', cs.color);
      out += new XMLSerializer().serializeToString(c);
    } else if (!['script', 'style', 'head', 'title', 'meta', 'link', 'noscript', 'template'].includes(tag)) {
      let inner = '';
      for (const ch of el.childNodes) {
        if (ch.nodeType === 3) inner += text(ch, cs);
        else if (ch.nodeType === 1) inner += walk(ch);
      }
      if (inner && cs.overflow !== 'visible' && w > 0 && h > 0) {
        const cid = 'c' + (++ids);
        defs.push('<clipPath id="' + cid + '"><path d="' + shape(x, y, w, h, r) + '"/></clipPath>');
        inner = '<g clip-path="url(#' + cid + ')">' + inner + '</g>';
      }
      out += inner;
    }
    return out && op < 1 ? '<g opacity="' + n(op) + '">' + out + '</g>' : out;
  };
  window.scrollTo(0, 0);
  const page = getComputedStyle(document.documentElement).backgroundColor, body = getComputedStyle(document.body).backgroundColor;
  const ground = !clear(page) ? page : !clear(body) ? body : '#ffffff';
  const content = walk(document.documentElement);
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' +
    (defs.length ? '<defs>' + defs.join('') + '</defs>' : '') + '<rect width="100%" height="100%" fill="' + esc(ground) + '"/>' + content + '</svg>';
})()`;

async function svgOf(w, b, full) {
  // As tall as the whole artboard, so everything is laid out where the trace reads it.
  w.setContentSize(b.w, Math.min(full, MAX_PX));
  await new Promise((r) => setTimeout(r, 60));
  return w.webContents.executeJavaScript(TRACE.replace('__W__', String(b.w)).replace('__H__', String(full)));
}

// Printing leaves out backgrounds and shadows unless the page says to keep them as they show.
const KEEP = '<style>*,*::before,*::after{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}</style>';
const keepColors = (html) => (/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => h + KEEP) : KEEP + html);

const PAGE_MAX = 19200; // CSS px: 200 in
// Every artboard as one PDF: a page per artboard, each page that artboard's size, text kept as text.
async function pdfOf(store, item, boards, csp) {
  const { BrowserWindow } = require('electron');
  const sizes = [];
  for (const b of boards) { const { w, full } = await load(store.shown(item, b.id), b, csp); sizes.push(full); w.destroy(); }
  const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  // A PDF's page is 200 inches tall at most: a taller artboard goes on over the next page.
  const pages = boards.flatMap((b, i) => Array.from({ length: Math.ceil(sizes[i] / PAGE_MAX) || 1 }, (_, n) => ({ b, full: sizes[i], y: n * PAGE_MAX, h: Math.min(PAGE_MAX, sizes[i] - n * PAGE_MAX) })));
  const html = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    pages.map((p, i) => `@page p${i}{size:${p.b.w}px ${p.h}px;margin:0}.p${i}{page:p${i};width:${p.b.w}px;height:${p.h}px}`).join('') +
    '.pg{display:block;overflow:hidden;break-after:page}.pg:last-child{break-after:auto}iframe{display:block;border:0;width:100%}</style></head><body>' +
    pages.map((p, i) => `<div class="pg p${i}"><iframe sandbox="" style="height:${p.full}px;margin-top:${-p.y}px" srcdoc="${attr(keepColors(store.shown(item, p.b.id)))}"></iframe></div>`).join('') + '</body></html>';
  const w = new BrowserWindow({ show: false, width: Math.max(...boards.map((b) => b.w)), height: 900, webPreferences: { sandbox: true, partition: 'pyl-design-render' } });
  try {
    await loadHtml(w, csp(html));
    await new Promise((r) => setTimeout(r, 300));
    return await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
  } finally { w.destroy(); }
}

// Export a design. o: { as, board (an artboard's id or title; none: all), out (a file for one
// output, a folder for several), scale (pictures; 2 by default), csp (puts the artboard CSP in a
// page) }. Returns the files written.
async function exportDesign(store, item, o) {
  const as = formatOf(o.as);
  if (!as) throw new Error('Export as png, jpg, webp, pdf, svg or html.');
  const m = store.meta(item);
  const boards = o.board ? [store.boardOf(item, o.board)].filter(Boolean) : m.boards;
  if (!boards.length) throw new Error(o.board ? `No artboard “${o.board}” in ${m.title}.` : `${m.title} has no artboards yet.`);
  const ext = FORMATS[as].ext;
  // One file (a PDF, or one artboard) goes to out; several go into out as a folder, one per artboard.
  const single = as === 'pdf' || boards.length === 1;
  const target = (b) => (single ? (path.extname(o.out).toLowerCase() === '.' + ext ? o.out : `${o.out}.${ext}`) : path.join(o.out, `${fileName(b.title, b.id)}.${ext}`));
  if (!single) fs.mkdirSync(o.out, { recursive: true });
  const files = [];
  if (as === 'pdf') {
    const f = target(boards[0]);
    fs.writeFileSync(f, await pdfOf(store, item, boards, o.csp));
    return [f];
  }
  const names = new Map();
  for (const b of boards) {
    let f = target(b);
    // Two artboards with the same title don't overwrite each other.
    if (!single) { const k = f.toLowerCase(); names.set(k, (names.get(k) || 0) + 1); if (names.get(k) > 1) f = f.replace(/(\.[a-z]+)$/, ` ${names.get(k)}$1`); }
    // (Someone else's opens in a browser as shut in as it is here: nothing in it runs, asks the web or leads elsewhere by itself.)
    if (as === 'html') { const h = store.shown(item, b.id); fs.writeFileSync(f, store.theirs ? o.csp(h.replace(/http-equiv/gi, 'data-was')) : h); files.push(f); continue; }
    const { w, full } = await load(store.shown(item, b.id), b, o.csp);
    try {
      if (as === 'svg') fs.writeFileSync(f, '<?xml version="1.0" encoding="UTF-8"?>\n' + await svgOf(w, b, full));
      else fs.writeFileSync(f, await picture(w.webContents, b, full, as, o.scale));
    } finally { w.destroy(); }
    files.push(f);
  }
  return files;
}

module.exports = { exportDesign, FORMATS, formatOf };
