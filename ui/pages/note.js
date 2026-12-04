// A note in its own tab: the Markdown file shown as a page you write in. It saves as you type, shows
// an agent's edits as they land, and exports.
import { marked } from './marked.js';
import TurndownService from './turndown.js';
import { gfm } from './turndown-gfm.js';

const REL = params.get('f') || '';
const doc = $('doc');
const S = { note: null, text: '', dirty: false, savedAt: 0, typedAt: 0, saving: null, first: true };

const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced', emDelimiter: '*', hr: '---' });
td.use(gfm);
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
const toMd = () => {
  return td.turndown(doc.innerHTML).replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '\n');
};
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 45 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago'; };

// The note as a page.
function draw(n) {
  doc.innerHTML = marked.parse(n.text || '', { gfm: true }) || '<p><br></p>';
  for (const c of doc.querySelectorAll('input[type=checkbox]')) { c.removeAttribute('disabled'); c.setAttribute('contenteditable', 'false'); }
  for (const a of doc.querySelectorAll('a[href]')) a.setAttribute('data-href', a.getAttribute('href'));
}
function chrome() {
  const n = S.note;
  document.title = n.title || 'Note';
  const folder = n.rel.includes('/') ? n.rel.split('/').slice(0, -1).join('/') + ' · ' : '';
  $('meta').textContent = n.locked ? `${folder}${n.locked.replace(/ Make a copy.*$/, '')}` : `${folder}${S.saving ? 'Saving…' : S.dirty ? 'Edited' : `Saved · ${n.by === 'You' ? 'edited' : 'edited by ' + n.by} ${ago(n.at)}`}`;
  // Beside a task its name, this and the menus are the panel's bar (docs/PANEL.md); formatting stays here.
  Frame.set({ title: document.title, meta: $('meta').textContent, actions: [
    { id: 'export', label: 'Export', menu: [{ id: 'x:pdf', label: 'PDF' }, { id: 'x:docx', label: 'Word' }, { id: 'x:md', label: 'Markdown' }, { id: 'x:html', label: 'Web page' }, { sep: true }, { id: 'x:copy', label: 'Copy as Markdown' }] },
    { id: 'more', icon: 'more', title: 'More', menu: [{ id: 'reveal', label: 'Show in Finder' }, { sep: true }, { id: 'delete', label: 'Delete note…' }] },
    { id: 'share', label: 'Share' },
  ] });
}
Frame.on(async (id) => {
  if (id === 'share') { sharePop($('share'), 'notes', REL, document.title); return; }
  if (id.startsWith('x:')) {
    await save();
    const r = await call('note-export', { rel: REL, as: id.slice(2) });
    if (r && r.copied) toast('Copied as Markdown');
    else if (r && r.saved) toast('Exported');
  } else if (id === 'reveal') call('note-reveal', REL);
  else if (id === 'delete' && confirm(`Delete “${document.title}”? It goes to the Trash.`)) call('note-delete', REL);
});
async function load(force) {
  const n = await call('note-get', REL);
  if (!n) { document.title = 'Note'; doc.removeAttribute('contenteditable'); doc.innerHTML = '<p class="faint">This note isn’t there any more.</p>'; return; }
  const same = S.note && n.text === S.text;
  // Someone else's change (an agent, someone it's shared with): their name, in their color.
  if (S.note && !same && n.by && n.by !== 'You') showWho(n.by);
  S.note = n;
  // Shared with you to view: read, not written.
  doc.setAttribute('contenteditable', n.locked ? 'false' : 'true');
  document.body.classList.toggle('locked', !!n.locked);
  if (force || !same) {
    // Keep the reader's place when the note changes under them.
    const top = $('scroll').scrollTop;
    S.text = n.text;
    draw(n);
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
let saveTimer = null;
function edited() {
  S.dirty = true;
  S.typedAt = Date.now();
  const h = doc.querySelector('h1');
  if (h && h.textContent.trim()) document.title = h.textContent.trim();
  chrome();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 700);
}
async function save() {
  clearTimeout(saveTimer);
  if (!S.dirty || !S.note) return;
  const text = toMd();
  S.dirty = false;
  S.saving = call('note-save', { rel: REL, text }).catch(() => { S.dirty = true; });
  chrome();
  await S.saving;
  S.saving = null;
  S.text = text;
  S.savedAt = Date.now();
  S.note.at = Date.now();
  S.note.by = 'You';
  chrome();
}
window.addEventListener('beforeunload', () => { if (S.dirty) save(); });
doc.addEventListener('input', edited);
// A checklist box: ticking it is an edit.
doc.addEventListener('click', (e) => {
  const c = e.target.closest('input[type=checkbox]');
  if (c) { c.toggleAttribute('checked', c.checked); edited(); return; }
  if (e.target.closest('#share')) { sharePop($('share'), 'notes', REL, document.title); return; }
  const a = e.target.closest('a[data-href]');
  if (a && (e.metaKey || e.ctrlKey)) { e.preventDefault(); call('open', { url: a.dataset.href }).catch(() => {}); }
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

// The toolbar.
document.addEventListener('mousedown', (e) => { if (e.target.closest('[data-fmt]')) e.preventDefault(); }); // keep the selection in the note
document.addEventListener('click', async (e) => {
  const f = e.target.closest('[data-fmt]');
  if (f) {
    doc.focus();
    const k = f.dataset.fmt;
    if (k === 'heading') {
      const cur = String(document.queryCommandValue('formatBlock') || '').toLowerCase();
      document.execCommand('formatBlock', false, { h1: 'h2', h2: 'h3', h3: 'p' }[cur] || 'h1');
    } else if (k === 'bold' || k === 'italic') document.execCommand(k);
    else if (k === 'code') { const t = String(getSelection()); document.execCommand('insertHTML', false, `<code>${esc(t || 'code')}</code>`); }
    else if (k === 'ul') document.execCommand('insertUnorderedList');
    else if (k === 'ol') document.execCommand('insertOrderedList');
    else if (k === 'check') check();
    edited();
    return;
  }
  const menus = { export: 'exportMenu', more: 'moreMenu' };
  const b = e.target.closest('[data-act], [data-export]');
  const open = (id) => { for (const [k, m] of Object.entries(menus)) { $(m).hidden = m !== id; const t = document.querySelector(`[data-act="${k}"]`); if (t) t.setAttribute('aria-expanded', String(m === id)); } };
  if (!b || !b.closest('.menuwrap')) open('');
  if (!b) return;
  if (b.dataset.export) {
    open('');
    await save();
    const r = await call('note-export', { rel: REL, as: b.dataset.export });
    if (r && r.copied) toast('Copied as Markdown');
    else if (r && r.saved) toast('Exported');
    return;
  }
  const act = b.dataset.act;
  if (menus[act]) { open($(menus[act]).hidden ? menus[act] : ''); return; }
  if (act === 'reveal') { open(''); call('note-reveal', REL); }
  if (act === 'delete') {
    if (b.dataset.sure) { await call('note-delete', REL); return; }
    b.dataset.sure = '1';
    b.textContent = 'Delete it — sure?';
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('exportMenu').hidden = true; $('moreMenu').hidden = true; } });

// Someone else changed it (an agent, another editor): shown at once, unless you're mid-sentence.
let soon = null;
api.on('notes', (d) => {
  if (!d || d.rel !== REL) return;
  clearTimeout(soon);
  soon = setTimeout(function again() {
    if (S.dirty || S.saving || Date.now() - S.typedAt < 1500) { soon = setTimeout(again, 800); return; }
    load();
  }, 120);
});
setInterval(() => { if (S.note && !S.dirty) chrome(); }, 30000);
// Shared, or not any more: whether it can be written may have changed.
api.on('share', async () => { const n = await call('note-get', REL).catch(() => null); if (n && S.note && !!n.locked !== !!S.note.locked) load(); });
load(true);
