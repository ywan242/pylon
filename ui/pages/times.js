'use strict';
// When a message was written: pointed at on the Mac (task.js), tapped on the phone (phone/app.js), it shows the time (drawn in "A
// compacted conversation", "Message times"). Beside the user's own, at its left; of an agent's words at the right end of the paragraph
// pointed at, on its last line. A full one: on the nearest line of that message that has room, else in the gap under it; never on words.
// One element, outside the conversation, so nothing in that is drawn again and it's in nobody's selection. Only the message pointed at is measured.
const TIME = { gap: 10, room: 12, mac: { size: 12, line: 21, two: 16 }, phone: { size: 13, line: 23, two: 17 } }; // gap: from the bubble; room: from the words before it
const TIME_OWN = '.you, .youfiles, .yf', TIME_BOX = '.mdtable, .mdpre, .runcard, img'; // (a box: all of it counts as words)
const TIME_BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, .mdtable, .mdpre, .runcard';

// o: { kind: 'mac' or 'phone', holder(): the conversation (what it's in is what scrolls with it), when(el): that message's time in words, '': none,
//   still, fade (FADE, words.js) } → { point(target, y): that's pointed at now (null: nothing), has(target): its message shows its time,
//   put(): it was drawn again, or is another size }
function messageTimes(o) {
  const Z = TIME[o.kind];
  let el = null, on = null, block = null, from = 0, words = '', lines = null, watch = null; // on: the message; block: the part of it pointed at (none: from, how far down it); lines: that message's, once measured
  const mine = (x) => x.matches(TIME_OWN);
  function messageAt(x) {
    const h = o.holder(), m = x && x.closest && h && x.closest(`${TIME_OWN}, .say`);
    if (!m || !h.contains(m)) return null;
    // (A picture sent with words: those are the message.)
    const next = m.matches('.youfiles, .yf') && m.nextElementSibling;
    return next && next.matches('.you') ? next : m;
  }
  function hide() { if (el) el.remove(); if (watch) watch.disconnect(); on = block = lines = null; words = ''; }

  // The lines of words in it, from its own top left corner, and its boxes.
  function measure() {
    const at = on.getBoundingClientRect(), of = (r) => ({ top: r.top - at.top, bottom: r.bottom - at.top, right: r.right - at.left }), all = [], r = document.createRange();
    const w = document.createTreeWalker(on, NodeFilter.SHOW_ALL, (n) => (n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : n.nodeType === 1 && n.matches(TIME_BOX) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP));
    while (w.nextNode()) { r.selectNodeContents(w.currentNode); for (const x of r.getClientRects()) if (x.width > 0.5) all.push({ ...of(x), node: w.currentNode }); }
    all.sort((a, b) => a.top - b.top);
    const rows = [];
    for (const x of all) {
      const l = rows[rows.length - 1];
      if (!l || x.top > (l.top + l.bottom) / 2) { rows.push({ ...x }); continue; }
      if (x.bottom - x.top > l.bottom - l.top) l.node = x.node;
      l.top = Math.min(l.top, x.top); l.bottom = Math.max(l.bottom, x.bottom); l.right = Math.max(l.right, x.right);
    }
    return { rows, boxes: [...on.querySelectorAll(TIME_BOX)].map((x) => of(x.getBoundingClientRect())), right: at.width };
  }
  // The middle of a line, where the time stands on what its words stand on.
  const middle = (l) => (l.top + l.bottom) / 2 + (parseFloat(getComputedStyle(l.node.parentElement).fontSize) - Z.size) * 0.355;
  function lineFor(wide) {
    const { rows, boxes, right } = lines, half = Z.size * 0.6, at = on.getBoundingClientRect().top, b = block && block.getBoundingClientRect(), top = b ? b.top - at : from, bottom = b ? b.bottom - at : top;
    const free = (l) => l.right + TIME.room <= right - wide && !boxes.some((x) => x.right > right - wide && x.top < l.bottom && x.bottom > l.top) && !rows.some((x) => x !== l && x.right > right - wide && (x.top + x.bottom) / 2 + half > l.top && (x.top + x.bottom) / 2 - half < l.bottom);
    const c = (l) => (l.top + l.bottom) / 2, own = block && !block.matches(TIME_BOX) ? rows.filter((l) => c(l) > top && c(l) < bottom).pop() : null;
    const far = (l) => (own ? Math.abs(c(l) - c(own)) : c(l) < top ? top - c(l) : c(l) > bottom ? c(l) - bottom : 0);
    let best = null;
    for (const l of rows) if ((!best || far(l) < far(best)) && free(l)) best = l;
    return best;
  }
  // How much is free under it.
  function under() {
    let n = on;
    const h = o.holder();
    while (n !== h) {
      if (!n.nextElementSibling) { n = n.parentElement; continue; }
      n = n.nextElementSibling;
      const r = (getComputedStyle(n).display === 'contents' && n.firstElementChild ? n.firstElementChild : n).getBoundingClientRect();
      if (r.height) return r.top - on.getBoundingClientRect().bottom;
    }
    return h.getBoundingClientRect().bottom - on.getBoundingClientRect().bottom;
  }
  // Where it's laid out, whatever moves it right now.
  function placeOf(host) { let x = 0, y = 0; for (let e = on; e && e !== host; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; } return { x, y }; }

  function put() {
    const h = o.holder(), host = h && h.parentElement;
    if (!on || !h || !h.contains(on)) { hide(); return; }
    if (!words) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('time'); el.className = 'tmh'; }
    const own = mine(on), cut = own ? words.lastIndexOf(', ') : -1, said = cut > 0 ? `${words.slice(0, cut)}\n${words.slice(cut + 2)}` : words, came = el.parentElement !== host;
    if (came) host.append(el);
    if (el.textContent !== said) el.textContent = said;
    const p = placeOf(host), H = on.offsetHeight, W = on.offsetWidth;
    el.style.lineHeight = `${cut > 0 ? Z.two : Z.line}px`;
    const wide = Math.ceil(el.getBoundingClientRect().width), high = cut > 0 ? 2 * Z.two : Z.line;
    let right = p.x + W, t = null; // right: where it ends
    if (own) { // its last line, or in the middle of a low one
      if (p.x - TIME.gap - wide >= 4) { right = p.x - TIME.gap; t = cut > 0 ? Math.max(H - high - 11, (H - high) / 2) : H - high - 8 + 0.7; }
    } else {
      lines = lines || measure();
      const l = lineFor(wide);
      if (l) t = middle(l) - high / 2;
    }
    if (t === null) {
      if (cut > 0) { el.textContent = words; el.style.lineHeight = `${Z.line}px`; }
      if (under() < Z.size + 4) { el.remove(); return; }
      t = H + 2 - (Z.line - Z.size - 3) / 2;
    }
    el.style.right = `${host.clientWidth - right}px`; el.style.top = `${p.y + t}px`;
    if (came && !o.still()) el.animate([{ opacity: 0 }, { opacity: 1 }], o.fade);
  }
  function point(target, y = 0) {
    if (el && target === el) return;
    const m = messageAt(target);
    if (!m) { hide(); return; }
    const b = mine(m) ? null : target.closest(TIME_BLOCK), part = b && m.contains(b) ? b : null;
    // (Between two paragraphs: it stays where it is.)
    if (m === on && (part === block || !part)) return;
    if (m !== on) {
      hide();
      on = m; words = o.when(m);
      if (typeof ResizeObserver !== 'undefined') { watch = watch || new ResizeObserver(() => { if (on) { lines = null; put(); } }); watch.observe(m); watch.observe(o.holder()); }
    }
    block = part; from = y - m.getBoundingClientRect().top;
    put();
  }
  return { point, has: (x) => !!el && el.isConnected && messageAt(x) === on, put: () => { if (on) { lines = null; words = o.when(on); put(); } } };
}
if (typeof module !== 'undefined') module.exports = { messageTimes };
