'use strict';
// A website used from the phone, live (src/site-far.js at the home, ui/pages/site.js is the same for a Mac): its pictures
// drawn as they come, and what fingers do on it. Words don't go this way: app.js, siteType.
// o: { begin(a) → { live, tab }, say(d) (over the link, at once or not at all), size() → [w, h], drawn() }
module.exports = function live(o) {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  let g = 0, tab = 0, box = [], drew = 0, last = 0, timer = null, turn = Promise.resolve();
  function flush() {
    clearTimeout(timer); timer = null;
    if (!box.length && !drew) return;
    last = performance.now();
    o.say({ v: tab, g, l: box, drew });
    box = []; drew = 0;
  }
  const soon = () => { if (!timer) timer = setTimeout(flush, Math.max(0, last + 33 - performance.now())); };
  async function draw(d) {
    const p = await createImageBitmap(new Blob([Uint8Array.from(atob(d.d), (y) => y.charCodeAt(0))], { type: 'image/jpeg' }));
    if (d.g !== g) return;
    if (c.width !== d.s[0] || c.height !== d.s[1]) { c.width = d.s[0]; c.height = d.s[1]; }
    x.drawImage(p, ...d.b);
    p.close();
    o.drawn();
  }
  return {
    el: c,
    get tab() { return tab; },
    async begin() {
      const mine = g = Date.now(), [w, h] = o.size();
      box = []; drew = 0;
      const r = await o.begin({ g, k: devicePixelRatio, w, h });
      if (mine === g) tab = r && r.live ? r.tab : 0;
      return !!tab;
    },
    got(d) { if (d.g === g && d.d) turn = turn.then(() => draw(d)).catch(() => {}).then(() => { if (d.g === g) { drew = d.n; soon(); } }); },
    // Moves and scrolls go together, 30 times a second; a finger down or up at once, with what came before it.
    touch(a) {
      if (!tab) return;
      const p = box[box.length - 1];
      if (p && p.t === a.t && a.t === 'move') Object.assign(p, a);
      else if (p && p.t === a.t && a.t === 'wheel') { p.dx += a.dx; p.dy += a.dy; } else box.push(a);
      if (a.t === 'move' || a.t === 'wheel') soon(); else flush();
    },
    end() { g = 0; tab = 0; clearTimeout(timer); box = []; },
  };
};
