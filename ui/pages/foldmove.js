'use strict';
// How a turn folds into its one line (docs/DESIGN-SYSTEM.md, "A conversation"): the Mac's page and the phone's. It's laid out at once as it
// ends up; what stays comes to its place by a transform, and a copy of what's gone goes in under the line as its room closes, so
// at the end of a conversation the answer doesn't move at all.
// o: { holder: what the rows are in, clip: what cuts them off (they're drawn in it), view: what scrolls, still }
const FOLD_MS = 450, FOLD_EASE = 'cubic-bezier(0.25, 0.2, 0.15, 0.95)';
function foldMover(o) {
  // (A message that waited is one of the rows by itself: it's the same one once it's taken up.)
  const rows = (h, l = []) => { for (const x of h.children) { if (x.matches('.queued') || getComputedStyle(x).display === 'contents') rows(x, l); else if (!x.closest('.foldgone')) l.push(x); } return l; };
  const same = (x) => (x.matches('.sum') ? `line ${x.dataset.turn || x.dataset.fold}` : `${x.tagName} ${x.textContent}`); // (which row it is, also when it's drawn again; a turn's line says something else once it's over)
  let end = null;
  // Before it's drawn. null: nothing moves.
  function was() {
    if (o.still() || !o.holder()) return null;
    const v = o.view().getBoundingClientRect(), l = [];
    for (const el of rows(o.holder())) {
      const r = el.getBoundingClientRect();
      if (r.height) l.push({ is: same(el), y: r.top, b: r.bottom, x: r.left, w: r.width, copy: r.bottom > v.top && r.top < v.bottom ? el.cloneNode(true) : null });
    }
    if (end) end();
    return { l };
  }
  function go(a) {
    if (!a || o.still()) return;
    const v = o.view().getBoundingClientRect(), all = [], how = { duration: FOLD_MS, easing: FOLD_EASE, fill: 'backwards' };
    a.l.forEach((x, i) => { x.i = i; });
    const now = rows(o.holder()).map((el) => ({ el, r: el.getBoundingClientRect() })).filter((x) => x.r.height);
    // Which is which: as many as can be, in their order (two lines may say the same: "Worked for 3s"), and of two the last.
    const is = now.map((x) => same(x.el)), n = a.l.length, most = Array.from({ length: is.length + 1 }, () => new Uint16Array(n + 1));
    for (let i = 1; i <= is.length; i++) for (let j = 1; j <= n; j++) most[i][j] = is[i - 1] === a.l[j - 1].is ? most[i - 1][j - 1] + 1 : Math.max(most[i - 1][j], most[i][j - 1]);
    for (let i = is.length, j = n; i && j;) { if (is[i - 1] === a.l[j - 1].is) now[--i].was = a.l[--j]; else if (most[i - 1][j] >= most[i][j - 1]) i--; else j--; }
    const kept = now.filter((x) => x.was), by = (x) => x.was.y - x.r.top;
    // (What's new where something goes shows once that's faded: never two lines of words through each other.)
    const goes = kept.some((x, k) => a.l.slice(k ? kept[k - 1].was.i + 1 : 0, x.was.i).some((y) => y.copy));
    const come = (d) => [{ opacity: 0, transform: `translateY(${d}px)` }, ...(goes ? [{ opacity: 0, offset: 0.45 }] : []), { opacity: 1, transform: 'none' }];
    for (const [k, x] of now.entries()) {
      const up = now.slice(0, k).findLast((y) => y.was), d = x.was ? by(x) : up ? by(up) : 0;
      if (Math.max(x.r.bottom, x.r.bottom + d) < v.top || Math.min(x.r.top, x.r.top + d) > v.bottom) continue;
      if (!x.was) all.push(x.el.animate(come(d), how));
      else if (Math.abs(d) > 0.5) all.push(x.el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], how));
    }
    // What's gone, between two rows that stayed: it goes along with the one over it, and is cut off where the one under it comes.
    const clip = o.clip(), c = clip.getBoundingClientRect(), gone = [];
    for (let k = 0; k < kept.length; k++) {
      const up = kept[k - 1], down = kept[k], l = a.l.slice(up ? up.was.i + 1 : 0, down.was.i).filter((x) => x.copy);
      if (!l.length) continue;
      const top = l[0].y, tall = down.was.y - top, d = up ? up.r.top - up.was.y : 0, box = document.createElement('div');
      box.className = `${o.holder().className} foldgone`; box.setAttribute('aria-hidden', 'true');
      box.style.cssText = `position:absolute;display:block;margin:0;padding:0;max-width:none;min-height:0;transform:none;pointer-events:none;left:${l[0].x - c.left}px;top:${top - c.top}px;width:${Math.max(...l.map((x) => x.x + x.w)) - l[0].x}px;height:${tall}px`;
      for (const x of l) {
        for (const e of [x.copy, ...x.copy.querySelectorAll('[id]')]) e.removeAttribute('id');
        x.copy.style.cssText += `;position:absolute;margin:0;left:${x.x - l[0].x}px;top:${x.y - top}px;width:${x.w}px;max-width:none`;
        box.append(x.copy);
      }
      clip.append(box); gone.push(box);
      all.push(box.animate([{ opacity: 1, transform: 'none', clipPath: 'inset(0 0 0 0)' }, { opacity: 0, offset: 0.55 }, { opacity: 0, transform: `translateY(${d}px)`, clipPath: `inset(0 0 ${tall}px 0)` }], { ...how, fill: 'both' }));
    }
    const t = setTimeout(() => end && end(), FOLD_MS + 30); // (by the clock: off screen no frames are drawn, and an animation wouldn't end)
    end = () => { clearTimeout(t); end = null; for (const x of all) x.cancel(); for (const x of gone) x.remove(); };
  }
  return { was, go };
}
if (typeof module !== 'undefined') module.exports = { foldMover };
