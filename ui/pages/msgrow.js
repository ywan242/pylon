'use strict';
// The small row under a message, any message: Copy and when it was written, only while that's pointed at (the Mac, task.js) or once it's
// tapped (the phone, phone/app.js). One element over the conversation, so nothing moves: the room under a message is always there (the CSS).
// A step in an opened list has none: there it's at the right end of the step's first line, where the words leave room for it.
const ROW_COPY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>';
const ROW_OWN = '.you, .youfiles, .yf', ROW_OF = `${ROW_OWN}, .say, .fm-msg, .queued`;
const ROW_IN = '.wst > .say, .abody > .say'; // (those have it in their first line)
// A step's words leave that room (the CSS): when, its time in words; one of an earlier day is longer.
const rowSpace = (when) => (when ? ` data-rt="${when.includes(',') ? 'far' : 'near'}"` : '');
// The words as they were written, and with their looks for what takes those (html: '' when they have none).
function copyWords(text, html) {
  const as = (type, s) => new Blob([s], { type });
  if (!html || typeof ClipboardItem === 'undefined') return navigator.clipboard.writeText(text);
  return navigator.clipboard.write([new ClipboardItem({ 'text/plain': as('text/plain', text), 'text/html': as('text/html', html) })]);
}

// o: { holder(): the conversation (what it's in is what scrolls with it), of(el) → { key, when, text, html: its looks (none: ''; a function) } of
//   that message, null: none, hover: a mouse points, still, fade (FADE, words.js), said(ok): it was copied }
// → { point(target): that's pointed at now (null: nothing), has(target): its message shows its row, put(): it was drawn again }
function ownRow(o) {
  let el = null, on = null, x = null, is = '', watch = null;
  const inRow = (y) => !!el && !!y && el.contains(y);
  function messageAt(y) {
    const h = o.holder(), m = y && y.closest && h && y.closest(ROW_OF);
    if (!m || !h.contains(m) || m.dataset.saying !== undefined) return null; // (still being written)
    const n = m.matches('.youfiles, .yf') ? m.nextElementSibling : null; // (a picture sent with words: those are the message)
    return m.closest('.queued') || (n && n.matches('.you') ? n : m); // (one that waits: with what's under it, Send now)
  }
  function hide() { if (el) el.remove(); if (watch) watch.disconnect(); on = x = null; is = ''; }
  // Where it's laid out, whatever moves it right now.
  function placeOf(y, host) { let left = 0, top = 0; for (let e = y; e && e !== host; e = e.offsetParent) { left += e.offsetLeft; top += e.offsetTop; } return { left, top }; }
  // What it stands under: the phone has a message in parts around a command, and a line of its own under one that waits.
  function under(m) {
    const n = m.nextElementSibling, p = m.parentElement;
    return n && n.matches('.meta.r1') ? n : m.matches('.say') && p.matches('.list-in') ? p.lastElementChild : m;
  }
  function look(m) { on = m; if (typeof ResizeObserver !== 'undefined') { watch = watch || new ResizeObserver(put); watch.disconnect(); watch.observe(m); watch.observe(o.holder()); } }
  function put() {
    const h = o.holder(), host = h && h.parentElement;
    if (!h) { hide(); return; }
    // Drawn anew: the same message where it is now. And one whose words stand now, under a mouse that didn't move.
    if (on && !h.contains(on)) { const k = x && x.key, m = [...h.querySelectorAll(ROW_OF)].map(messageAt).find((y) => y && (o.of(y) || {}).key === k); if (m) look(m); else hide(); }
    if (!on && o.hover) { const m = messageAt([...h.querySelectorAll(`:is(${ROW_OF}):hover`)].pop()); if (m) look(m); }
    if (!on) return;
    x = o.of(on);
    if (!x) { hide(); return; }
    if (!el) { el = document.createElement('div'); el.addEventListener('click', (e) => { if (x && e.target.closest('button')) copyWords(x.text, x.html ? x.html(x.text) : '').then(() => o.said(true), () => o.said(false)); }); }
    const said = `${x.key} ${x.when} ${!!x.text}`, came = el.parentElement !== host, mine = on.matches(`${ROW_OWN}, .queued`);
    if (said !== is) { is = said; el.innerHTML = `${x.text ? `<button aria-label="Copy" title="Copy">${ROW_COPY}</button>` : ''}${x.when ? `<time>${x.when}</time>` : ''}`; }
    if (came) host.append(el);
    // (An agent's message has its words beside its letter.)
    const b = on.querySelector(':scope > .fm-body') || on, inline = on.matches(ROW_IN), u = under(b), p = placeOf(b, host), end = placeOf(u, host).top + u.offsetHeight;
    const n = (on.closest('.convo > *') || on).nextElementSibling, ago = n && n.querySelector(':scope > .ago'); // ("5 min ago": gone meanwhile)
    el.className = `ownrow${mine ? ' mine' : ''}${inline ? ' in' : ''}${ago ? ' last' : ''}`;
    el.style.left = mine || inline ? '' : `${p.left}px`; el.style.right = mine || inline ? `${host.clientWidth - p.left - b.offsetWidth}px` : '';
    el.style.top = `${inline ? p.top + ((parseFloat(getComputedStyle(b).lineHeight) || 20) - 20) / 2 : end - 1}px`; // (a pixel over it: places are rounded, and the mouse must not fall between)
    if (came && !o.still()) el.animate([{ opacity: 0 }, { opacity: 1 }], o.fade);
  }
  function point(target) {
    if (inRow(target)) return;
    const m = messageAt(target);
    if (m && m === on) return;
    hide();
    if (m) { look(m); put(); }
  }
  return { point, put, has: (y) => !!on && (inRow(y) || messageAt(y) === on) };
}
if (typeof module !== 'undefined') module.exports = { ownRow, rowSpace };
