'use strict';
// The running row: what an agent is doing, in one line over the message box (docs/DESIGN-SYSTEM.md, "The row at work"; drawn in
// the design "The running row, moving"), on the Mac (task.js) and the phone (phone/app.js) alike. It stands outside what scrolls,
// so it keeps its distance to the box whatever the conversation does; the conversation keeps room for it at its end (.rowroom).
// One element for as long as it's there: only its words, its time and its width change.
const ROW = {
  hold: 800, // each message stays this long at least; then the newest shows, those in between never do
  mac: { max: 360, left: 30, right: 30, gap: 8, time: 74 }, // left: before the words; right: the arrow; gap: before the time; time: room kept for it
  phone: { max: 320, left: 32, right: 34, gap: 10, time: 44 },
  spring: 'cubic-bezier(0.25, 0.2, 0.15, 0.95)', out: 'cubic-bezier(0.2, 0.8, 0.2, 1)', in: 'cubic-bezier(0.4, 0, 1, 1)',
};
// Never the last word before the dots.
const HANGS = /^(a|an|the|of|on|in|to|and|or|with|for|at|by|from|its|every|·|–|—|-|&|\+)$/i;

// Pylon's crystal (assets/icon.svg), the mark for at work: light goes round its four faces. All of a round is drawn once, side by
// side in one picture that steps past (pyl.css and the phone's app.css: rowgem), so only one thing moves. The first drawing has all faces lit: at rest.
const GEM = (() => {
  const N = 36, S = 14, faces = [['M0-6.2-4.4-.64 0 .54Z', '#A9E4FF'], ['M0-6.2 4.4-.64 0 .54Z', '#62BDF2'], ['M4.4-.64 0 .54 0 6.2Z', '#2563B8'], ['M-4.4-.64 0 .54 0 6.2Z', '#3D8FDF']]; // clockwise
  const light = (u) => (u < 0.2 ? Math.sin(u / 0.4 * Math.PI) : u < 0.85 ? (1 + Math.cos((u - 0.2) / 0.65 * Math.PI)) / 2 : 0); // up fast, down slowly
  const one = (n) => `<g transform="translate(${n * S + S / 2} ${S / 2})">${faces.map(([d, c], i) => `<path d="${d}" fill="${c}" stroke="${c}" stroke-width=".12" stroke-linejoin="round" opacity="${n ? (0.22 + 0.78 * light(((n - 1) / N - i / 4 + 1) % 1)).toFixed(3) : 1}"/>`).join('')}</g>`;
  const w = (N + 1) * S;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${S}" viewBox="0 0 ${w} ${S}">${Array.from({ length: N + 1 }, (_, n) => one(n)).join('')}</svg>`)}")`;
})();
function gem() {
  const g = Object.assign(document.createElement('span'), { className: 'rgem' });
  g.append(document.createElement('i')); g.firstChild.style.backgroundImage = GEM;
  return g;
}

// As much of a text as fits in room, with "…": whole words, but a very long one (a path) is cut by letters. wide(n): how wide its
// first n letters are; dots: how wide "…" is.
function fitWords(text, room, wide, dots) {
  if (wide(text.length) <= room) return text;
  const ends = [...text.matchAll(/\S+/g)].map((m) => [m.index, m.index + m[0].length]);
  let n = 0;
  while (n < ends.length && wide(ends[n][1]) + dots <= room) n++;
  const next = ends[n];
  if (next && (!n || wide(next[1]) - wide(next[0]) > room / 2)) {
    let lo = next[0], hi = next[1];
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (wide(m) + dots <= room) lo = m; else hi = m - 1; }
    if (/[\uD800-\uDBFF]/.test(text[lo - 1] || '')) lo--; // (half an emoji)
    if (!n || lo - next[0] >= 3) return `${text.slice(0, lo)}…`;
  }
  const w = text.slice(0, ends[n - 1][1]).split(/\s+/);
  while (w.length > 1 && HANGS.test(w[w.length - 1].replace(/[,;:]$/, ''))) w.pop();
  return `${w.join(' ').replace(/[,;:]$/, '')}…`;
}

// o: { at(): what holds it, kind: 'mac' or 'phone', arrow: its svg, less, still (words.js) }
// → { set(id, now), end() }. id: the conversation; now: null (nothing runs), or { text, time ('': none yet), over (its turn is over,
//   it only waits), mark (HTML in place of the crystal), open, data (its data- attributes when it can be clicked), tip }
function rowMover(o) {
  const Z = ROW[o.kind];
  let R = null, who = '', T = 0; // R: the row there now; T: the wait for the next message
  const part = (cls, tag = 'span') => Object.assign(document.createElement(tag), { className: cls });
  const width = (el) => el.getBoundingClientRect().width;

  function make() {
    const el = part(`rowm ${o.kind}`, 'button'), mk = part('rmk'), ly = part('rly'), w = part('rwo'), t = part('rti'), ar = part('rar'), me = part('rme');
    el.type = 'button';
    mk.append(gem()); ar.innerHTML = o.arrow; me.setAttribute('aria-hidden', 'true');
    ly.append(w, t); el.append(mk, ly, ar, me);
    return { el, mk, ly, w, t, me, now: null, next: null, words: [], slot: 0, since: 0, wide: 0, mark: '', max: 0 };
  }
  // Words of the text that fit now.
  function fit(text) {
    const node = document.createTextNode(text), r = document.createRange();
    R.me.replaceChildren('…'); const dots = width(R.me);
    R.me.replaceChildren(node); r.setStart(node, 0);
    const wide = (n) => { r.setEnd(node, n); return r.getBoundingClientRect().width; };
    const s = fitWords(text, R.max - Z.left - Z.right - Math.max(Z.time, R.slot), wide, dots);
    R.me.replaceChildren();
    return s.split(/\s+/);
  }
  const most = () => Math.min(Z.max, o.at().clientWidth);

  // Its width follows what's in it, from where it is.
  function size(moves) {
    const to = Math.min(R.max, Math.ceil(Z.left + width(R.w) + R.slot + Z.right)), from = R.wide && moves ? width(R.el) : to;
    if (to === R.wide) return;
    R.wide = to; R.el.style.width = `${to}px`;
    if (R.go) R.go.cancel();
    R.go = Math.abs(from - to) > 0.5 && !o.still() ? R.el.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: 360, easing: ROW.spring }) : null;
  }
  // The words, from the one that changed on. moves: the old ones go up and the new ones come from below.
  function say(text, moves) {
    const to = fit(text), was = R.words;
    let k = 0;
    while (k < to.length && k < was.length && was[k].textContent === to[k]) k++;
    const lo = o.less(), quiet = !moves || document.hidden;
    if (!quiet && !lo && (was.length > k || R.t.textContent)) {
      const old = part('rol'), at = R.ly.getBoundingClientRect().left;
      const put = (x, from) => { const c = part(x.className); c.textContent = x.textContent; c.style.left = `${from - at}px`; old.append(c); };
      for (const b of was.slice(k)) put(b, b.getBoundingClientRect().left);
      if (R.t.textContent) put(R.t, R.t.getBoundingClientRect().left);
      R.ly.append(old);
      const a = old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }], { duration: 100, easing: ROW.in, fill: 'forwards' });
      a.onfinish = a.oncancel = () => old.remove();
    }
    R.words = was.slice(0, k);
    R.w.replaceChildren();
    to.forEach((x, i) => {
      if (i) R.w.append(' ');
      if (i >= k) {
        const b = part('rw'); b.textContent = x; R.words.push(b);
        if (!quiet) b.animate(lo ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], lo ? 100 : { duration: 240, delay: 100 + Math.min(i - k, 4) * 30, easing: ROW.out, fill: 'backwards' });
      }
      R.w.append(R.words[i]);
    });
  }
  // The time: its room opens, then it fades in; after that its digits just change. The room only grows during one message.
  function clock(time, moves) {
    if (R.t.textContent === time) return;
    const first = !R.t.textContent;
    R.t.textContent = time;
    const w = time ? Math.ceil(width(R.t)) + Z.gap : 0;
    if (w > R.slot) { R.slot = w; if (w > Z.time) say(R.now.text, false); } // (longer than the room kept: a word less)
    if (first && moves && !document.hidden) R.t.animate([{ opacity: 0 }, { opacity: 1 }], o.less() ? 100 : { duration: 240, delay: 120, easing: ROW.out, fill: 'backwards' });
  }
  function mark(html, moves) {
    if (R.mark === html) return;
    R.mark = html;
    if (html) R.mk.innerHTML = html; else R.mk.replaceChildren(gem());
    R.mk.classList.toggle('in', !!html);
    if (html && moves && !o.still()) R.mk.firstElementChild.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.3, 1.4, 0.5, 1)' });
  }
  // What a click does is always what runs now, whatever the words still say.
  function use(now) {
    const { el } = R, data = now.data || {};
    el.disabled = !now.data;
    for (const k of Object.keys(el.dataset)) if (!(k in data)) delete el.dataset[k];
    for (const k in data) if (el.dataset[k] !== String(data[k])) el.dataset[k] = data[k];
    if (now.data && now.open !== undefined) el.setAttribute('aria-expanded', String(!!now.open)); else el.removeAttribute('aria-expanded');
    if (now.tip && now.data) el.title = now.tip; else el.removeAttribute('title');
  }
  function show(now, moves) {
    const same = R.now && R.now.text === now.text;
    R.now = now; R.next = null; clearTimeout(T);
    if (!same) {
      R.el.setAttribute('aria-label', now.text);
      say(now.text, moves);
      R.t.textContent = ''; R.slot = 0; R.since = performance.now();
    }
    mark(now.mark || '', moves);
    R.el.classList.toggle('over', !!now.over); // (the crystal rests: it only waits)
    clock(now.time || '', moves);
    size(moves);
  }

  function set(id, now) {
    const at = o.at(), other = id !== who; // (another conversation: it's simply there, or not)
    who = id;
    if (R && (!at || !at.contains(R.el))) end();
    if (!at) return;
    if (!now) { leave(!other); return; }
    if (R && other) end();
    const fresh = !R;
    if (fresh) { R = make(); at.append(R.el); watch(at); }
    const max = most();
    if (!max) { R.next = now; use(now); return; } // (not on screen: as soon as it is)
    if (R.max !== max) refit(max);
    use(now);
    const wait = R.now && R.now.text !== now.text ? ROW.hold - (performance.now() - R.since) : 0;
    if (wait > 0) { R.next = now; clearTimeout(T); T = setTimeout(() => { if (R && R.next) show(R.next, true); }, wait); return; }
    show(now, !fresh && !!R.now);
    if (fresh && !other && !document.hidden) R.el.animate([{ opacity: 0, transform: o.less() ? 'none' : 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: o.less() ? 100 : 160, easing: ROW.out });
  }
  // Another width: at once.
  function refit(max) {
    R.max = max;
    if (R.now) { say(R.now.text, false); size(false); } else if (R.next) show(R.next, false);
  }
  let seen = null;
  function watch(at) {
    if (seen) seen.disconnect();
    seen = new ResizeObserver(() => { const max = R && o.at() ? most() : 0; if (max && max !== R.max) refit(max); });
    seen.observe(at);
  }
  function leave(moves) {
    if (!R) return;
    const { el } = R;
    if (!moves || document.hidden) { end(); return; }
    clearTimeout(T); R = null;
    el.inert = true; el.setAttribute('aria-hidden', 'true');
    for (const k of Object.keys(el.dataset)) delete el.dataset[k];
    const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: ROW.in, fill: 'forwards' });
    a.onfinish = a.oncancel = () => el.remove();
  }
  function end() { clearTimeout(T); if (R) R.el.remove(); R = null; }
  return { set, end, el: () => (R ? R.el : null) };
}
if (typeof module !== 'undefined') module.exports = { rowMover, fitWords };
