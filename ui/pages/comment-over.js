'use strict';
// Commenting on an app's page (docs/COMMENTS.md): a clear page of Pylon's own, laid over the app's
// while the person points and writes (commentWrite in comments-main.js). The app's page can't see it, type in
// it or press its buttons; this one asks it, through Pylon, only where its parts are.
const ask = (q) => window.browser.invoke('comment-ask', q);
const at = new Map(); // a part (its anchor, as JSON) → where it was last { rect, used }
let scroll = { sx: 0, sy: 0 };
let said = ''; // the button, as Pylon last heard it
const C = pylonComments({
  mount: () => document.body, keepIn: true, apart: true,
  area: () => ({ left: 0, top: 0, width: innerWidth, height: innerHeight }),
  hit: (x, y) => ask({ hit: { x, y } }),
  drag: (x0, y0, x1, y1) => { const rect = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }; return { anchor: Object.assign({ kind: 'area' }, scroll, rect), rect, label: 'An area' }; },
  rect: (it) => {
    const k = JSON.stringify(it.anchor || {}), was = at.get(k);
    if (was) { was.used = Date.now(); return was.rect; }
    at.set(k, { rect: it.rect || null, used: Date.now() });
    return it.rect || null;
  },
  wheel: (e) => { ask({ wheel: { x: e.clientX, y: e.clientY, dx: e.deltaX, dy: e.deltaY } }).catch(() => {}); return true; },
  call: (op, args) => window.browser.invoke('comments', Object.assign({ op }, args)),
  // Over: once what's written is saved, Pylon takes this view away.
  bar: (b) => { const k = JSON.stringify(b); if (k === said) return; said = k; if (b.on) window.browser.invoke('comment-bar', b).catch(() => {}); else C.saved().then(() => window.browser.invoke('comment-close')); },
});
// The parts move as the page under this one scrolls and changes.
(async () => {
  for (;;) {
    const now = Date.now();
    for (const [k, v] of at) if (now - v.used > 2000) at.delete(k);
    const keys = [...at.keys()];
    try {
      const r = await ask({ rects: keys.map((k) => JSON.parse(k)) });
      if (r) { scroll = { sx: r.sx, sy: r.sy }; keys.forEach((k, i) => { const v = at.get(k); if (v && r.rects[i]) v.rect = r.rects[i]; }); }
      else await new Promise((res) => setTimeout(res, 100)); // the page is loading
    } catch (e) { return; } // it's gone, and this with it
    await new Promise((res) => requestAnimationFrame(res));
  }
})();
window.browser.on('comments', (m) => { if (!m) return; if (m.toggle) C.setMode(false); else if ('point' in m) C.point(m.point); else C.get(); });
const q = new URLSearchParams(location.search);
// Asked on the app's page, with nobody working on the app: only who gets it is chosen here.
if (q.get('ask')) {
  C.setMode(true); // (off, Pylon takes this view away)
  const rect = { x: Math.max(8, innerWidth / 2 - 160), y: 8, w: 320, h: 0 };
  window.browser.invoke('comments', { op: 'asked' }).then((r) => (r ? C.ask({ anchor: Object.assign({ kind: 'area', sx: 0, sy: 0 }, rect), rect }, r.text, (text) => window.browser.invoke('comments', { op: 'ask', text })) : window.browser.invoke('comment-close')));
} else C.start(q.get('id') || '');
