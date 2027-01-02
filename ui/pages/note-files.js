// Pictures and files in a note's page (note.js): a picture shows in the text, a file is a row that opens; what isn't
// there says so in its place. Each is one piece of the text: its Markdown (data-md) is written back as it was.
// Put in by pasting, by dropping (a line shows where) or with the paperclip.
const SVG = (d) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const FILE = SVG('<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/>'), PIC = SVG('<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 11l3-3 3 3 2-2 2.5 2.5"/>');
const SAY = { gone: 'Not found', coming: 'On its way', big: 'Too big to share' };

import { marked } from './marked.js';

export function noteFiles({ doc, td, rel, note, edited }) {
  const scroll = doc.parentNode;
  const of = (l) => ((note() && note().files) || {})[l] || null;
  const srcOf = (l, x) => `in?f=${encodeURIComponent(rel)}&l=${encodeURIComponent(l)}&ws=${encodeURIComponent(note().ws)}&k=${note().key}&v=${x.v}`;
  const at = (l, x, md) => `data-l="${esc(l)}" data-k="${esc(x.state + x.v)}" data-md="${esc(md)}"`;
  // One on a line of its own.
  function block(l, x, pic, md) {
    if (pic && !SAY[x.state]) return `<p class="pic" contenteditable="false" ${at(l, x, md)} data-label="${esc(`Picture “${x.name}”`)}"><img src="${esc(srcOf(l, x))}" alt="${esc(x.name)}" draggable="false"></p>`;
    const gone = SAY[x.state];
    return `<p class="fl${gone ? ' gone' : ''}" contenteditable="false" ${at(l, x, md)} data-label="${esc(`${pic ? 'Picture' : 'File'} “${x.name}”`)}">${pic ? PIC : FILE}<span class="n">${esc(x.name)}</span><span class="s">${gone || (x.state === 'kept' ? `${x.size}, not shared` : x.size)}</span></p>`;
  }
  // A paragraph of nothing but those, as a block each.
  function apart(tokens) {
    const out = [];
    // (A picture's words are its Markdown here, for the renderer below: as it's written, whatever is in it.)
    marked.walkTokens(tokens, (k) => { if (k.type === 'image' && of(k.href)) k.text = k.raw; });
    for (const t of tokens) {
      const its = t.type === 'paragraph' ? t.tokens.filter((k) => !(k.type === 'br' || (k.type === 'text' && !k.raw.trim()))) : [];
      if (!its.length || !its.every((k) => (k.type === 'image' || k.type === 'link') && of(k.href))) { out.push(t); continue; }
      let from = 0;
      its.forEach((k, i) => {
        const start = t.raw.indexOf(k.raw, from), end = start + k.raw.length, next = its[i + 1] ? t.raw.indexOf(its[i + 1].raw, end) : t.raw.length;
        out.push({ type: 'noteFile', raw: (i ? '' : t.raw.slice(0, start)) + k.raw, gap: t.raw.slice(end, next), html: block(k.href, of(k.href), k.type === 'image', k.raw) });
        from = end;
      });
    }
    out.links = tokens.links;
    return out;
  }
  // A picture among words.
  const renderer = new marked.Renderer();
  const plain = renderer.image;
  renderer.image = function (href, title, md) {
    const x = of(href);
    if (!x) return plain.call(this, href, title, md);
    return SAY[x.state] ? `<span class="flin gone" contenteditable="false" ${at(href, x, md)}>${PIC}<span class="n">${esc(x.name)}</span></span>` : `<img src="${esc(srcOf(href, x))}" alt="${esc(x.name)}" ${at(href, x, md)}>`;
  };
  td.addRule('noteFile', { filter: (n) => n.nodeType === 1 && n.hasAttribute('data-md'), replacement: (c, n) => (n.nodeName === 'P' ? `\n\n${n.getAttribute('data-md')}\n\n` : n.getAttribute('data-md')) });
  const stateOf = (n) => [n, ...n.querySelectorAll('[data-k]')].map((x) => x.getAttribute('data-k') || '').join('');

  function open(l) {
    const x = of(l);
    if (!x) return false;
    if (!SAY[x.state]) call('note-file-open', { rel, ws: note().ws, l }).catch(() => {});
    return true;
  }
  doc.addEventListener('click', (e) => { const x = e.target.closest('[data-l]'); if (x && !e.defaultPrevented) open(x.dataset.l); });

  /* Put in */
  const top = (n) => { while (n && n.parentNode !== doc) n = n.parentNode; return n; };
  const blank = (n) => !!n && n.nodeName === 'P' && !n.hasAttribute('data-md') && !n.textContent.trim() && !n.querySelector('img, input');
  const caret = (n) => { const r = document.createRange(); r.setStart(n, 0); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); };
  const empty = () => { const p = document.createElement('p'); p.innerHTML = '<br>'; return p; };
  // after: the block it goes under; null: at the top. Typing goes on under it.
  function insert(list, after) {
    const got = list.filter((x) => x && x.md);
    for (const x of list) if (x && x.error) toast(x.error);
    if (!got.length) return;
    const under = after && after.parentNode === doc ? after : null, next = under ? under.nextElementSibling : doc.firstElementChild;
    for (const x of got) note().files[x.link] = x.file;
    const html = got.map((x) => block(x.link, x.file, x.pic, x.md)).join('') + (next && !next.hasAttribute('data-md') ? '' : '<p><br></p>');
    // (As if it was typed, so that Undo takes it out again.)
    const r = document.createRange(), s = getSelection(), had = new Set(doc.children);
    // (Beside another one there's no place to type: on an empty line made there.)
    let on = blank(under) ? under : null;
    if (!on && (under || next || doc).hasAttribute('data-md')) { on = empty(); if (under) under.after(on); else doc.prepend(on); had.add(on); }
    if (on) r.selectNodeContents(on); else if (under) r.setStartAfter(under); else r.setStart(doc, 0);
    doc.focus({ preventScroll: true });
    s.removeAllRanges(); s.addRange(r);
    document.execCommand('insertHTML', false, html);
    const last = [...doc.children].filter((n) => !had.has(n) && n.hasAttribute('data-md')).pop();
    if (!last) return;
    if (last.nextElementSibling) caret(last.nextElementSibling);
    edited();
    last.scrollIntoView({ block: 'nearest' });
  }
  async function add(files, after) {
    const out = [];
    for (const f of [...files].slice(0, 20)) {
      const where = api.pathOf ? api.pathOf(f) : '';
      if (!where && f.size > 200 * 1024 * 1024) { toast(`${f.name} is too big to paste.`); continue; }
      try { out.push(await call('note-put', Object.assign({ rel, ws: note().ws }, where ? { path: where } : { name: f.name === 'image.png' ? 'Picture.png' : f.name, data: new Uint8Array(await f.arrayBuffer()) }))); } catch (e) { /* call() said why */ }
    }
    insert(out, after);
  }
  const here = () => { const s = getSelection(), n = s.rangeCount && doc.contains(s.focusNode) && s.focusNode !== doc ? top(s.focusNode) : null; return n || doc.lastElementChild; };
  async function pick() {
    const after = here();
    insert(await call('note-pick', { rel, ws: note().ws }).catch(() => []) || [], after);
  }
  const may = () => note() && !note().locked;
  doc.addEventListener('paste', (e) => {
    const d = e.clipboardData, l = d ? [...d.files] : [];
    // (Words copied from Word or Excel come with a picture of them: the words are meant.)
    if (!l.length || !may() || (d.getData('text/plain').trim() && !(api.pathOf && l.some((f) => api.pathOf(f))))) return;
    e.preventDefault();
    add(l, here());
  });

  // Dropped: between two blocks, where the line shows.
  let line = null, spot = null;
  const off = () => { if (line) line.remove(); line = null; };
  const has = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  function show(y) {
    const l = [...doc.children];
    spot = null;
    for (const n of l) { const r = n.getBoundingClientRect(); if (y > r.top + r.height / 2) spot = n; else break; }
    const box = scroll.getBoundingClientRect(), d = doc.getBoundingClientRect(), cs = getComputedStyle(doc), next = spot ? spot.nextElementSibling : l[0];
    const a = spot ? spot.getBoundingClientRect().bottom : null, b = next ? next.getBoundingClientRect().top : null, mid = a === null ? (b === null ? d.top + 20 : b - 6) : b === null ? a + 6 : (a + b) / 2;
    if (!line) { line = document.createElement('div'); line.className = 'dropat'; scroll.append(line); }
    Object.assign(line.style, { top: `${mid - box.top + scroll.scrollTop - 1}px`, left: `${d.left - box.left + scroll.scrollLeft + parseFloat(cs.paddingLeft)}px`, width: `${doc.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px` });
  }
  addEventListener('dragover', (e) => { if (!has(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = may() ? 'copy' : 'none'; if (may()) show(e.clientY); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) off(); });
  addEventListener('drop', (e) => { if (!has(e)) return; e.preventDefault(); if (may()) show(e.clientY); off(); if (may()) add(e.dataTransfer.files, spot); });

  // Backspace after one, or Delete before it: it goes from the text (its file stays beside the note).
  doc.addEventListener('keydown', (e) => {
    if ((e.key !== 'Backspace' && e.key !== 'Delete') || e.metaKey || e.ctrlKey || e.altKey) return;
    const s = getSelection();
    if (!s.rangeCount || !s.isCollapsed) return;
    const b = top(s.anchorNode), back = e.key === 'Backspace';
    if (!b) return;
    const r = document.createRange();
    r.selectNodeContents(b);
    if (back) r.setEnd(s.anchorNode, s.anchorOffset); else r.setStart(s.anchorNode, s.anchorOffset);
    const x = back ? b.previousElementSibling : b.nextElementSibling;
    if (r.toString().replace(/\n/g, '') || !x || !x.hasAttribute('data-md')) return;
    e.preventDefault();
    const at = s.getRangeAt(0).cloneRange();
    take(x);
    if (at.startContainer.isConnected) { s.removeAllRanges(); s.addRange(at); }
  });
  // As the browser takes it out, so that Undo brings it back. Taken alone, the browser joins what's before and after it:
  // so it's taken as the end of a line in front of it, one that's there only for that.
  let taken = null;
  function take(x) {
    const t = document.createElement('p'), q = document.createRange(), s = getSelection();
    t.textContent = '.';
    x.before(t);
    x.contentEditable = 'true';
    doc.classList.add('taking');
    q.setStart(t.firstChild, 1); q.setEnd(x, x.childNodes.length);
    s.removeAllRanges(); s.addRange(q);
    document.execCommand('delete');
    x.contentEditable = 'false';
    doc.classList.remove('taking');
    t.remove();
    if (x.isConnected) x.remove();
    taken = x;
    edited();
  }
  // (Brought back, the cursor would be in that line.)
  doc.addEventListener('input', (e) => {
    const s = getSelection(), n = taken && taken.isConnected && (taken.nextElementSibling || taken.previousElementSibling);
    if (e.inputType === 'historyUndo' && n && !n.hasAttribute('data-md') && !(s.rangeCount && s.anchorNode !== doc && doc.contains(s.anchorNode))) caret(n);
  });
  // Under the last one there's always a line to type on.
  doc.addEventListener('mousedown', (e) => {
    const l = doc.lastElementChild;
    if (e.target !== doc || !may() || !l || !l.hasAttribute('data-md') || e.clientY < l.getBoundingClientRect().bottom) return;
    e.preventDefault();
    l.after(empty());
    doc.focus();
    caret(doc.lastElementChild);
  });
  return { apart, renderer, stateOf, open, pick };
}
