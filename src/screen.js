'use strict';
// pyl screen: what the user has open in Pylon, and what's selected there, when an agent asks.
// Nothing of it goes with a message. When the user writes to an agent, Pylon keeps (in memory, for
// that agent only) what was selected then, as they may click elsewhere before the agent looks.
const fs = require('fs');
const path = require('path');

const PRINT = 4000;   // characters of a selection an agent gets in the answer; more goes to a file
const HEAD = 800;     // …with this much of its start shown
const MOST = 2000000; // characters read from a page at most

// Read in the page: what's selected, and where. A page of Pylon's says its own (window.pylonSelected:
// a sheet's cells, the open entry, the picked artboard); else the words selected. Never what's in a
// password, card or code field (by its kind, or by what its name, id, label or hint says), or drawn as
// dots; no field at all on a page Pylon filled from the vault (noFields).
const read1 = (noFields) => `(() => {
  const MOST = ${MOST};
  const out = (text, where) => ({ text: String(text).slice(0, MOST), cut: String(text).length > MOST, where: where || '' });
  const line = (el) => String((el && el.textContent) || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
  // In a conversation, another agent's card (ui/pages/needs.js) is for the user only: read as if it weren't there.
  const own1 = location.protocol === 'browser:', cards = own1 ? [...document.querySelectorAll('.needc, .needsaid')] : [];
  let a = document.activeElement;
  if (a && own1 && a.closest('.needc')) return null;
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) {
    if (${!!noFields}) return null;
    let from = 0, to = 0;
    try { from = a.selectionStart || 0; to = a.selectionEnd || 0; } catch (e) { /* a kind without one */ }
    const dots = getComputedStyle(a).webkitTextSecurity;
    const says = [a.name, a.id, a.getAttribute('autocomplete'), a.getAttribute('aria-label'), a.placeholder, a.title, a.className, ...[...(a.labels || [])].map((l) => l.textContent)].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\\-]+/g, ' ');
    const shut = a.type === 'password' || (dots && dots !== 'none')
      || /pass.?(word|wd|code|phrase)|passwd|\\bpwd|\\bpin\\d?\\b|card.?(num|no\\b|holder|code)|\\bcc.?(num|name|no\\b|exp|c?[cs]vc?)|credit.?card|debit.?card|\\bcv[cv]2?|\\bcsc\\b|security.?(code|number)|expir|\\bexp\\b|one.?time|\\botp|\\b2fa|\\bmfa|verification|\\b(auth|verify|sms|login|sign.?in|access|confirm(ation)?|backup|recovery|reset|device|email|phone|text).?code|passkey|token\\b|\\btoken|secret|api.?key|private.?key|\\bssn\\b|social.?security|\\biban|account.?num|routing/i.test(says);
    if (to > from && !shut) return out(a.value.slice(from, to), 'in a field' + (a.getAttribute('aria-label') || a.placeholder ? ' (' + (a.getAttribute('aria-label') || a.placeholder) + ')' : ''));
  }
  const s = getSelection(), was = cards.map((x) => x.style.display);
  for (const x of cards) x.style.setProperty('display', 'none', 'important');
  const text = s && s.rangeCount && !s.isCollapsed ? s.toString() : '';
  cards.forEach((x, i) => { x.style.display = was[i]; });
  if (text.trim()) {
    const r = s.getRangeAt(0), of = (n) => (n.nodeType === 1 ? n : n.parentElement);
    const x = of(r.startContainer), y = of(r.endContainer);
    const p = x && x.closest('.pdfViewer .page'), q = y && y.closest('.pdfViewer .page');
    if (p) return out(text, 'page ' + p.dataset.pageNumber + (q && q !== p ? ' to ' + q.dataset.pageNumber : ''));
    const l = x && x.closest('pre.text > .ln'), m = y && y.closest('pre.text > .ln');
    if (l) { const all = [...l.parentNode.children], i = all.indexOf(l) + 1, j = m ? all.indexOf(m) + 1 : i; return out(text, i === j ? 'line ' + i : 'lines ' + i + ' to ' + j); }
    let under = '';
    for (const h of document.querySelectorAll('h1, h2, h3, h4')) {
      if (h.contains(r.startContainer)) { under = ''; break; }
      if (!(h.compareDocumentPosition(r.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
      if (h.getClientRects().length && line(h)) under = line(h);
    }
    return out(text, under ? 'under “' + under + '”' : '');
  }
  const own = window.pylonSelected && window.pylonSelected();
  if (own) return Object.assign({ where: '', text: '' }, own, { text: String(own.text || '').slice(0, MOST), cut: String(own.text || '').length > MOST });
  return null;
})()`;

const within = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => setTimeout(r, ms, null))]);
// What a page gives back is the page's word: only the plain fields of it, as strings.
function clean(v) {
  if (!v || typeof v !== 'object') return null;
  const s = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
  const r = { text: s(v.text, MOST), where: s(v.where, 200).replace(/\s+/g, ' '), what: s(v.what, 200).replace(/\s+/g, ' '), cut: !!v.cut, table: !!v.table, tab: s(v.tab, 40) };
  return r.text.trim() || r.what || r.tab ? r : null;
}
// own: a page of Pylon's (its own world has pylonSelected); any other is read from a world the page can't reach.
async function read(wc, own, noFields) {
  const READ = read1(noFields);
  const r = clean(await within(own ? wc.executeJavaScript(READ) : wc.executeJavaScriptInIsolatedWorld(1213, [{ code: READ }]), 1500));
  if (r || own) return r;
  // Words selected inside a frame of the page.
  try {
    const fr = wc.mainFrame.framesInSubtree.filter((f) => f !== wc.mainFrame).slice(0, 20);
    return (await Promise.all(fr.map((f) => within(f.executeJavaScript(READ), 1000)))).map(clean).find((x) => x && x.text.trim()) || null;
  } catch (e) { return null; }
}

const count = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;
const lines = (t) => t.replace(/\n$/, '').split('\n').length;
// How much it is: "117 cells" is the page's own words (what); words by their length.
const much = (s) => s.what || `${count(lines(s.text), 'line')}, ${count(s.text.length, 'character')}`;
const glimpse = (s) => { const t = s.text.replace(/\s+/g, ' ').trim(); return t && !s.table ? ` “${t.slice(0, 100)}${t.length > 100 ? '…' : ''}”` : ''; };
const summary = (s) => (s ? `Selected: ${much(s)}${s.where ? ', ' + s.where : ''}.${glimpse(s)}` : 'Nothing selected.');

// The selection for an agent: all of it when it's short, else a file with all of it and its start.
function give(s, dir, name) {
  const top = `${much(s)}${s.where ? ', ' + s.where : ''}${s.cut ? ` (the first ${(MOST / 1e6)} million characters)` : ''}`;
  if (!s.text.trim()) return `${top}.`;
  if (s.text.length <= PRINT) return `${top}:\n\n${s.text}`;
  const safe = String(name || 'Selection').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim().slice(0, 60) || 'Selection';
  const file = path.join(dir, `${safe} ${Date.now().toString(36)}.${s.table ? 'tsv' : 'txt'}`);
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, s.text, { flag: 'wx' }); }
  catch (e) { return `${top}. It’s long, and couldn’t be saved: something else is at ${dir}. Move that away, then ask again.`; }
  let head = s.text.split('\n', 10).join('\n').slice(0, HEAD);
  if (s.table && head.length === HEAD && head.includes('\n')) head = head.slice(0, head.lastIndexOf('\n'));
  return `${top}. All of it is in a file (${count(lines(s.text), 'line')}${s.table ? ', a tab between cells' : ''}):\n  ${file}\nRead the part you need, or work on it with a script, rather than reading it all. It starts:\n\n${head}\n…`;
}
module.exports = { read1, read, summary, give, clean, PRINT };
