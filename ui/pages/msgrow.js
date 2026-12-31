'use strict';
// The small row under a message: Copy and when it was written (drawn in "A row under each answer"). Under a job's answer it's always there,
// once the job is over, below its last words (endOf, turns.js): a part of the conversation. Under the user's own message only while that's
// pointed at (the Mac, task.js) or once it's tapped (the phone, phone/app.js): one element over the conversation, in the gap that's there, so
// nothing moves; of several of their messages in a row only the last has it.
const ROW_COPY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>';
const ROW_OWN = '.you, .youfiles, .yf';
// key: whose words Copy takes; when: the time in words, '' when it isn't known.
const rowHtmlOf = (key, when) => `<div class="arw"><button data-copyrow="${key}" aria-label="Copy" title="Copy">${ROW_COPY}</button>${when ? `<time>${when}</time>` : ''}</div>`;
// The words as they were written, and with their looks for what takes those (html: '' when they have none).
function copyWords(text, html) {
  const as = (type, s) => new Blob([s], { type });
  if (!html || typeof ClipboardItem === 'undefined') return navigator.clipboard.writeText(text);
  return navigator.clipboard.write([new ClipboardItem({ 'text/plain': as('text/plain', text), 'text/html': as('text/html', html) })]);
}

// o: { holder(): the conversation (what it's in is what scrolls with it), of(el) → { key, when, copy: it has words } of that message, null: none, still, fade (FADE, words.js) }
// → { point(target): that's pointed at now (null: nothing), has(target): its message shows its row, put(): it was drawn again }
function ownRow(o) {
  let el = null, on = null, is = '', watch = null;
  const inRow = (x) => !!el && !!x && el.contains(x);
  const mine = (x) => (x && x.matches(ROW_OWN) ? x : x && x.querySelector(':scope > .you, :scope > .youfiles, :scope > .yf'));
  // What comes after it on the page, whatever it's in.
  function after(x) {
    const h = o.holder();
    for (let n = x; n && n !== h; n = n.parentElement) for (let y = n.nextElementSibling; y; y = y.nextElementSibling) if (y.childElementCount || y.textContent) return y;
    return null;
  }
  function messageAt(x) {
    const h = o.holder(), m = x && x.closest && h && x.closest(ROW_OWN);
    if (!m || !h.contains(m)) return null;
    const n = m.matches('.you') ? null : m.nextElementSibling; // (a picture sent with words: those are the message)
    return n && n.matches('.you') ? n : m;
  }
  function hide() { if (el) el.remove(); if (watch) watch.disconnect(); on = null; is = ''; }
  function put() {
    if (!on) return;
    const h = o.holder(), host = h && h.parentElement, x = h && h.contains(on) && !mine(after(on)) ? o.of(on) : null;
    if (!x) { hide(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'ownrow'; }
    const said = `${x.key} ${x.when} ${x.copy}`, came = el.parentElement !== host;
    if (said !== is) { is = said; el.innerHTML = rowHtmlOf(x.key, x.when); if (!x.copy) el.querySelector('button').remove(); }
    if (came) host.append(el);
    // Where it's laid out, whatever moves it right now.
    let left = 0, top = 0;
    for (let e = on; e && e !== host; e = e.offsetParent) { left += e.offsetLeft; top += e.offsetTop; }
    el.style.right = `${host.clientWidth - left - on.offsetWidth}px`; el.style.top = `${top + on.offsetHeight}px`;
    if (came && !o.still()) el.animate([{ opacity: 0 }, { opacity: 1 }], o.fade);
  }
  function point(target) {
    if (inRow(target)) return;
    const m = messageAt(target);
    if (m === on) return;
    hide();
    if (!m) return;
    on = m; put();
    if (on && typeof ResizeObserver !== 'undefined') { watch = watch || new ResizeObserver(put); watch.observe(on); watch.observe(o.holder()); }
  }
  return { point, put, has: (x) => !!on && (inRow(x) || messageAt(x) === on) };
}
if (typeof module !== 'undefined') module.exports = { rowHtmlOf, copyWords, ownRow };
