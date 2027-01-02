// A note in its own tab: the Markdown file shown as a page you write in. It saves as you type, shows
// an agent's edits as they land, and exports.
import { marked } from './marked.js';
import TurndownService from './turndown.js';
import { gfm } from './turndown-gfm.js';
import { noteFiles } from './note-files.js';

const REL = params.get('f') || '';
$('bar').outerHTML = pageBar({ back: true, extra: `<button class="ui-button ui-icon-button quiet" id="clip" title="Add a picture or file" aria-label="Add a picture or file" hidden>${PB_ICON.clip}</button>` });
$('pbMeta').insertAdjacentHTML('afterend', '<span class="nwho" id="who" hidden></span>');
const doc = $('doc');
const S = { note: null, text: '', dirty: false, savedAt: 0, typedAt: 0, saving: null, first: true };

const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced', emDelimiter: '*', hr: '---' });
td.use(gfm);
const FILES = noteFiles({ doc, td, rel: REL, note: () => S.note, edited });
// A checklist item: "- [x] " (turndown's own leaves a stray space).
td.addRule('taskItem', { filter: (n) => n.nodeName === 'INPUT' && n.type === 'checkbox', replacement: (c, n) => (n.hasAttribute('checked') ? '[x]' : '[ ]') });
// List items as people write them: "- item", "1. item" (turndown's own pads them: "-   item").
td.addRule('listItem', {
  filter: 'li',
  replacement: (content, node) => {
    const parent = node.parentNode;
    let prefix = '- ';
    if (parent.nodeName === 'OL') { const start = Number(parent.getAttribute('start')) || 1; prefix = start + Array.prototype.indexOf.call(parent.children, node) + '. '; }
    content = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n/gm, '\n' + ' '.repeat(prefix.length)).replace(/^(\[[ x]\])\s+/, '$1 ');
    return prefix + content + (node.nextSibling && !/\n$/.test(content) ? '\n' : '');
  },
});
// A table's cell: a | in it stays part of it.
td.addRule('cell', { filter: ['th', 'td'], replacement: (c, n) => `${n.parentNode.firstElementChild === n ? '| ' : ' '}${c.replace(/\s*\n\s*/g, ' ').replace(/\\?\|/g, '\\|').trim()} |` });
// A wiki link stays one: [[Page]].
const blockMd = (html) => { const t = td.turndown(html).replace(/\\\[\\\[([^\]\n]+?)\\\]\\\]/g, '[[$1]]'); return /<pre/i.test(html) ? t : t.replace(/\n{3,}/g, '\n\n'); };
// Each block as it's written in the file: a block you don't touch is saved exactly as it was
// (its own list marks, comments, footnotes, spacing), only the ones you change are written anew.
const SRC = new WeakMap(); // a block on the page → { i, raw, html, gap: what's between it and the next }
let lead = ''; // before the first block: front matter (--- … ---), comments
const isBlock = (n) => n.nodeType === 1 && /^(P|H[1-6]|UL|OL|PRE|BLOCKQUOTE|TABLE|HR|DIV|SECTION|DETAILS|FIGURE|DL)$/.test(n.nodeName);
const toMd = () => {
  let out = lead, last = null, loose = '';
  const put = (text, src) => {
    if (!text.trim()) return;
    if (last) out += last.src && last.src.gap && (/\S/.test(last.src.gap) || (src && src.i === last.src.i + 1)) ? last.src.gap : '\n\n';
    out += text;
    last = { src };
  };
  const flush = () => { if (loose) put(blockMd(loose), null); loose = ''; };
  for (const n of doc.childNodes) {
    if (!isBlock(n)) { loose += n.nodeType === 1 ? n.outerHTML : esc(n.textContent); continue; }
    flush();
    const src = SRC.get(n) || null;
    put(src && src.html === n.outerHTML ? src.raw : blockMd(n.outerHTML), src);
  }
  flush();
  if (last && last.src && /\S/.test(last.src.gap)) out += last.src.gap;
  return out.replace(/\s*$/, '\n');
};

// The note as a page. keep: what's there stays where it reads the same, so your cursor does too.
function draw(n, keep) {
  const front = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(n.text || '');
  const tokens = marked.lexer((n.text || '').slice(front ? front[0].length : 0), { gfm: true });
  lead = front ? front[0] : '';
  const page = document.createElement('div');
  let was = null;
  const blocks = [];
  for (const tok of FILES.apart(tokens)) {
    const box = document.createElement('div');
    const one = [tok]; one.links = tokens.links;
    box.innerHTML = tok.html || marked.parser(one, { gfm: true, renderer: FILES.renderer });
    const el = box.children.length === 1 && isBlock(box.firstElementChild) && ![...box.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim()) ? box.firstElementChild : null;
    // Nothing to see (space, a comment, a link's address): kept where it was.
    if (!box.children.length && !box.textContent.trim()) { if (was) was.gap += tok.raw; else lead += tok.raw; continue; }
    const tail = tok.gap === undefined ? /\s*$/.exec(tok.raw)[0] : tok.gap;
    if (el) { was = { i: blocks.length, raw: tok.html ? tok.raw : tok.raw.slice(0, tok.raw.length - tail.length), gap: tail, el }; blocks.push(was); page.append(el); }
    else { was = { i: blocks.length, gap: tail }; blocks.push(was); page.append(...box.childNodes); }
  }
  if (!page.firstChild) page.innerHTML = '<p><br></p>';
  for (const c of page.querySelectorAll('input[type=checkbox]')) { c.removeAttribute('disabled'); c.setAttribute('contenteditable', 'false'); }
  for (const a of page.querySelectorAll('a[href]')) a.setAttribute('data-href', a.getAttribute('href'));
  for (const b of blocks) if (b.el) SRC.set(b.el, { i: b.i, raw: b.raw, gap: b.gap, html: b.el.outerHTML });
  if (keep) into(page); else doc.replaceChildren(...page.childNodes);
}
// Someone else's version goes in block by block: the ones that read the same are left alone, also
// the one you're in. When yours is one that changed, the cursor goes to the same place in it.
function into(page) {
  const md = (n) => { if (!isBlock(n)) return null; const s = SRC.get(n); return (s && s.html === n.outerHTML ? s.raw : blockMd(n.outerHTML)).trim() + FILES.stateOf(n); };
  const old = [...doc.childNodes], neu = [...page.childNodes], O = old.map(md), N = neu.map(md);
  const stays = new Array(neu.length).fill(-1); // a new block → the one there that says the same
  let a = 0, z = 0;
  while (a < old.length && a < neu.length && O[a] !== null && O[a] === N[a]) { stays[a] = a; a++; }
  while (z < old.length - a && z < neu.length - a && O[old.length - 1 - z] !== null && O[old.length - 1 - z] === N[neu.length - 1 - z]) { stays[neu.length - 1 - z] = old.length - 1 - z; z++; }
  for (let j = a, i = a; j < neu.length - z; j++) { if (N[j] === null) continue; const at = O.indexOf(N[j], i); if (at >= 0 && at < old.length - z) { stays[j] = at; i = at + 1; } }
  // Where the cursor is, when its block is one that goes.
  const sel = getSelection();
  let caret = null;
  if (sel.rangeCount && doc.contains(sel.anchorNode) && sel.anchorNode !== doc) {
    const i = old.findIndex((n) => n.contains(sel.anchorNode));
    if (i >= 0 && !stays.includes(i)) {
      let before = i; while (before >= 0 && !stays.includes(before)) before--;
      const r = document.createRange(); r.selectNodeContents(old[i]); r.setEnd(sel.anchorNode, sel.anchorOffset);
      let to = (before < 0 ? -1 : stays.indexOf(before)) + (i - before);
      const last = neu.findIndex((n, j) => j >= to && stays[j] >= 0);
      to = Math.max(0, Math.min(to, (last >= 0 ? last : neu.length) - 1));
      // The new one that reads most like yours, also when another came in above it.
      const was = old[i].textContent, like = (j) => {
        const s = neu[j].textContent; let p = 0, q = 0;
        while (p < was.length && p < s.length && was[p] === s[p]) p++;
        while (q < was.length - p && q < s.length - p && was[was.length - 1 - q] === s[s.length - 1 - q]) q++;
        return p + q;
      };
      const first = before < 0 ? 0 : stays.indexOf(before) + 1;
      let best = stays[to] < 0 ? like(to) : -1;
      for (let j = first; j < neu.length && stays[j] < 0; j++) { const l = like(j); if (l > best) { best = l; to = j; } }
      caret = { to: neu[to], was, at: r.toString().length };
    }
  }
  const kept = new Set(stays.filter((i) => i >= 0));
  old.forEach((n, i) => { if (!kept.has(i)) n.remove(); });
  let next = null;
  for (let j = neu.length - 1; j >= 0; j--) {
    if (stays[j] < 0) { doc.insertBefore(neu[j], next); next = neu[j]; continue; }
    next = old[stays[j]];
    const s = SRC.get(neu[j]);
    if (s) SRC.set(next, Object.assign({}, s, { html: next.outerHTML }));
  }
  if (!caret || !doc.contains(caret.to)) return;
  // The same place in its words as they are now: after what comes before it, or before what follows.
  const now = caret.to.textContent, was = caret.was;
  let p = 0, q = 0;
  while (p < was.length && p < now.length && was[p] === now[p]) p++;
  while (q < was.length - p && q < now.length - p && was[was.length - 1 - q] === now[now.length - 1 - q]) q++;
  let left = caret.at <= p ? caret.at : caret.at >= was.length - q ? now.length - (was.length - caret.at) : Math.min(caret.at, now.length - q);
  const walk = document.createTreeWalker(caret.to, NodeFilter.SHOW_TEXT), r = document.createRange();
  let t = null, n;
  while ((n = walk.nextNode())) { t = n; if (left <= n.length) break; left -= n.length; }
  if (t) r.setStart(t, Math.min(left, t.length)); else r.setStart(caret.to, 0);
  r.collapse(true);
  sel.removeAllRanges(); sel.addRange(r);
}
function chrome() {
  const n = S.note;
  document.title = n.title || 'Note';
  $('pbName').textContent = document.title;
  const folder = n.rel.includes('/') ? n.rel.split('/').slice(0, -1).join('/') + ' · ' : '';
  // Just typed: Saving…, then Saved for a minute, then who and when as everywhere.
  const how = S.told ? 'Not saved' : S.saving || S.dirty ? 'Saving…' : Date.now() - S.savedAt < 60000 && n.by === 'You' ? 'Saved' : byAt(n.by, n.at);
  $('pbMeta').textContent = folder + (n.locked ? n.locked.replace(/ Make a copy.*$/, '') : how);
  titled();
  // Beside a task its name, this and the menus are the panel's bar (docs/PANEL.md); formatting stays here.
  $('clip').hidden = !!n.locked;
  Frame.set({ title: document.title, meta: $('pbMeta').textContent, actions: [
    ...(n.locked ? [] : [{ id: 'clip', icon: 'clip', title: 'Add a picture or file' }]),
    { id: 'comment', icon: 'comment', label: 'Comment', on: !!(C && C.mode) },
    { id: 'more', icon: 'more', title: 'More', menu: MORE() },
  ] });
}
// The name is in the bar only when its heading isn't on screen (or it has none).
function titled() {
  const h = doc.querySelector(':scope > h1');
  document.body.classList.toggle('titled', !!h && !!h.textContent.trim() && h.getBoundingClientRect().bottom > $('scroll').getBoundingClientRect().top + 4 && h.getBoundingClientRect().top < $('scroll').getBoundingClientRect().bottom - 4);
}
$('scroll').addEventListener('scroll', titled, { passive: true });
// … : what takes the note out of Pylon or looks after it. What's in it changes by typing or asking.
const MORE = () => [{ id: 'share', label: 'Share…' }, { sep: true }, { id: 'x:pdf', label: 'Export as PDF' }, { id: 'x:docx', label: 'Export as Word' }, { id: 'x:md', label: 'Export as Markdown' }, { id: 'x:html', label: 'Export as web page' }, { id: 'x:copy', label: 'Copy as Markdown' }, { sep: true }, ...PIN.items(), ...window.ui.finder({ id: 'reveal', label: 'Show in Finder' }), { sep: true }, { id: 'delete', label: 'Delete note…', danger: true }];
Frame.on((id) => {
  if (id === 'comment') { if (C) C.toggle(); } else if (id === 'clip') FILES.pick(); else moreDo(id);
});
function moreDo(id) {
  if (id === 'share') sharePop($('pbMore'), 'notes', REL, document.title);
  else if (id.startsWith('x:')) exportAs(id.slice(2));
  else if (id === 'reveal') call('note-reveal', REL);
  else if (id === 'delete') askDelete();
  else PIN.act(id);
}
// Export and delete, from the toolbar's menus or the panel's bar.
async function exportAs(as) {
  await save();
  const r = await call('note-export', { rel: REL, as });
  if (r && r.copied) toast('Copied as Markdown');
  else if (r && r.saved) toast('Exported');
}
const PIN = pinsOf(() => ({ kind: 'note', item: REL }), () => { if (S.note) chrome(); });
async function askDelete() {
  if (await window.ui.confirm(`Delete “${document.title}”?`, 'It moves to the Trash.', 'Delete', { danger: true })) { clearTimeout(saveTimer); S.dirty = false; if (S.saving) await S.saving; await call('note-delete', REL); }
}
async function load(force) {
  const n = await call('note-get', REL);
  // You typed while it was on its way: after that's saved (with theirs in it), not over it.
  if (!force && n && (S.dirty || S.saving)) { again(); return; }
  if (!n) { document.title = 'Note'; doc.removeAttribute('contenteditable'); doc.innerHTML = '<p class="faint">Note not found.</p>'; return; }
  const same = S.note && n.text === S.text, held = JSON.stringify(n.files), came = held !== S.held;
  // Someone else's change (an agent, someone it's shared with): their name, in their color.
  if (S.note && !same && n.by && n.by !== 'You') showWho(n.by);
  S.note = n;
  // Shared with you to view: read, not written.
  doc.setAttribute('contenteditable', n.locked ? 'false' : 'true');
  document.body.classList.toggle('locked', !!n.locked);
  S.held = held;
  if (force || !same || came) {
    // Keep the reader's place when the note changes under them.
    const top = $('scroll').scrollTop;
    S.text = n.text;
    draw(n, !force && !!doc.firstChild);
    $('scroll').scrollTop = top;
  }
  chrome();
  // A new, empty note: its title ready to type over.
  if (S.first && /^#\s+Untitled\s*$/.test(n.text.trim())) {
    const h = doc.querySelector('h1');
    if (h) { doc.focus(); const r = document.createRange(); r.selectNodeContents(h); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
  }
  S.first = false;
}

let whoT = 0;
function showWho(by) {
  const w = $('who');
  w.textContent = by;
  w.style.setProperty('--m', whoColor(by));
  w.hidden = false;
  w.classList.remove('go'); void w.offsetWidth; w.classList.add('go');
  clearTimeout(whoT);
  whoT = setTimeout(() => { w.hidden = true; }, 5000);
}
// Saving: shortly after you stop typing, and when you leave the page.
let saveTimer = null, unsavedAt = 0;
// Pylon waits for the last words before it closes this page (or quits).
const unsaved = (on) => { if (!!unsavedAt === on) return; unsavedAt = on ? Date.now() : 0; call('unsaved', on).catch(() => {}); };
window.pylonLeave = async () => { if (S.saving) await S.saving; await save(); };
function edited() {
  S.dirty = true;
  unsaved(true);
  S.typedAt = Date.now();
  const h = doc.querySelector('h1');
  if (h && h.textContent.trim()) document.title = h.textContent.trim();
  chrome();
  clearTimeout(saveTimer);
  // Writing without a pause is saved as it goes, too.
  saveTimer = setTimeout(save, Math.max(0, Math.min(700, unsavedAt + 4000 - Date.now())));
}
async function save() {
  clearTimeout(saveTimer);
  if (!S.dirty || !S.note) return;
  if (S.saving) { await S.saving; return save(); }
  const text = toMd();
  S.dirty = false;
  // With the text this began from: what someone else changed meanwhile is kept, not written over.
  let failed = '';
  S.saving = call('note-save', { rel: REL, ws: S.note.ws, text, base: S.text }).catch((e) => { failed = String(e.message || e); return null; });
  chrome();
  const r = await S.saving;
  S.saving = null;
  if (failed) { S.dirty = true; chrome(); if (S.told !== failed) { S.told = failed; toast(`Couldn’t save: ${failed}`); } clearTimeout(saveTimer); saveTimer = setTimeout(save, 5000); return; }
  S.told = '';
  S.text = text;
  if (!S.dirty) unsaved(false); else unsavedAt = Date.now();
  if (r && r.copy) toast(`Someone else changed the same lines. Theirs is kept as “${r.copy}”.`);
  S.savedAt = Date.now();
  S.note.at = Date.now();
  S.note.by = 'You';
  chrome();
}
doc.addEventListener('input', edited);
// A checklist box: ticking it is an edit.
doc.addEventListener('click', (e) => {
  const c = e.target.closest('input[type=checkbox]');
  if (c) { c.toggleAttribute('checked', c.checked); edited(); return; }
  const a = e.target.closest('a[data-href]');
  if (a && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (FILES.open(a.dataset.href)) return; call('open', { url: a.dataset.href }).catch(() => {}); }
});

// Typing Markdown at the start of a line: "# " a heading, "- " a list, "1. " a numbered list,
// "[] " a checklist, "> " a quote.
function blockOf(node) {
  let n = node && node.nodeType === 3 ? node.parentNode : node;
  while (n && n !== doc && !/^(P|H[1-6]|LI|DIV|BLOCKQUOTE|PRE)$/.test(n.nodeName)) n = n.parentNode;
  return n && n !== doc ? n : null;
}
doc.addEventListener('keydown', (e) => {
  if (e.key !== ' ' || e.metaKey || e.ctrlKey || e.altKey) return;
  const sel = getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return;
  const b = blockOf(sel.anchorNode);
  if (!b) return;
  const r = document.createRange();
  r.selectNodeContents(b);
  r.setEnd(sel.anchorNode, sel.anchorOffset);
  const typed = r.toString();
  const kinds = { '#': 'h1', '##': 'h2', '###': 'h3', '-': 'ul', '*': 'ul', '1.': 'ol', '[]': 'check', '[ ]': 'check', '>': 'blockquote' };
  const k = kinds[typed];
  if (!k || (b.nodeName === 'LI' && k !== 'check')) return;
  e.preventDefault();
  r.deleteContents();
  // An emptied line keeps its place (else the change lands on the line before).
  if (!b.textContent) { b.innerHTML = '<br>'; const at = document.createRange(); at.setStart(b, 0); at.collapse(true); sel.removeAllRanges(); sel.addRange(at); }
  if (/^h\d$|blockquote/.test(k)) document.execCommand('formatBlock', false, k);
  else if (k === 'ul') document.execCommand('insertUnorderedList');
  else if (k === 'ol') document.execCommand('insertOrderedList');
  else check();
  edited();
});
function check() {
  let li = blockOf(getSelection().anchorNode);
  if (!li || li.nodeName !== 'LI') { document.execCommand('insertUnorderedList'); li = blockOf(getSelection().anchorNode); }
  if (!li || li.nodeName !== 'LI') return;
  const box = li.querySelector(':scope > input[type=checkbox]');
  if (box) { if (box.nextSibling && box.nextSibling.nodeType === 3) box.nextSibling.textContent = box.nextSibling.textContent.replace(/^[\s ]/, ''); box.remove(); return; }
  const c = document.createElement('input');
  c.type = 'checkbox';
  c.setAttribute('contenteditable', 'false');
  li.insertBefore(c, li.firstChild);
  const sp = document.createTextNode(' ');
  li.insertBefore(sp, c.nextSibling);
  // Typing goes after the box.
  const r = document.createRange();
  r.setStart(sp, 1);
  r.collapse(true);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

// The bar: back to the list, and … (Comment is pylonPageComments').
document.addEventListener('click', async (e) => {
  if (e.target.closest('#pbBack')) { call('open-list', 'notes'); return; }
  if (e.target.closest('#clip')) { FILES.pick(); return; }
  const m = e.target.closest('#pbMore');
  if (!m) return;
  await PIN.look();
  popMenu(m, MORE(), moreDo);
});
// Comment: on a paragraph, a heading, a list item or a row of a table in the note.
const C = typeof pylonPageComments === 'function' ? pylonPageComments({ key: () => 'note:' + REL, part: (el) => (el.closest('#doc') ? el.closest('li, p, h1, h2, h3, h4, h5, h6, pre, blockquote, tr') || null : null) }) : null;

// Someone else changed it (an agent, another editor): shown at once, unless you're mid-sentence.
let soon = null;
api.on('notes', (d) => {
  if (!d || d.rel !== REL) return;
  clearTimeout(soon);
  soon = setTimeout(again, 120);
});
function again() {
  clearTimeout(soon);
  if (S.dirty || S.saving || Date.now() - S.typedAt < 1500) soon = setTimeout(again, 800); else load();
}
every(30000, () => { if (S.note && !S.dirty) chrome(); });
// Shared, or not any more: whether it can be written may have changed.
api.on('share', async (x) => { if (!x || !x.list || x.app !== 'notes' || x.item !== REL) return; const n = await call('note-get', REL).catch(() => null); if (n && S.note && !!n.locked !== !!S.note.locked) load(); });
load(true);
