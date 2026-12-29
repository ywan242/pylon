'use strict';
// A website of the other Mac's Pylon, shown and used here: its pictures drawn as they come, and what's done on them told
// (src/site-far.js does it on the page there). Nothing of it is kept here.
const c = document.getElementById('c'), x = c.getContext('2d'), t = document.getElementById('t');
const ask = (cmd, a) => window.browser.invoke(cmd, a);
let g = 0, on = false, turn = Promise.resolve();

function look() {
  g = Date.now(); on = false; box = []; drew = 0;
  const mine = g;
  ask('site-on', { g, k: devicePixelRatio }).then(() => { if (g === mine) on = true; }, (e) => {
    // A Pylon there from before this: the page that says where the website is.
    if (/Unknown/.test(e.message)) location.replace('browser://away/' + location.search);
    else if (g === mine) setTimeout(() => { if (g === mine) look(); }, 1000); // (not on screen there yet, or the connection was lost: said again too when it's back)
  });
}
window.browser.on('site', (d) => {
  if (d.again) { look(); return; }
  if (d.g !== g) return;
  if (d.cursor) { c.style.cursor = CURSORS[d.cursor] || d.cursor; return; }
  if (d.d) turn = turn.then(() => draw(d)).catch(() => {}).then(() => { if (d.g === g) { drew = d.n; soon(); } });
});
const CURSORS = { pointer: 'default', hand: 'pointer', crosshair: 'crosshair', 'm-panning': 'grabbing', custom: 'default', null: 'default', nodrop: 'no-drop', dnd: 'default' };
async function draw(d) {
  const p = await createImageBitmap(new Blob([d.d], { type: 'image/jpeg' }));
  if (d.g !== g) return;
  if (c.width !== d.s[0] || c.height !== d.s[1]) { c.width = d.s[0]; c.height = d.s[1]; }
  x.drawImage(p, ...d.b);
  p.close();
  const w = document.getElementById('wait');
  if (w) w.remove();
}

/* ---------- What's done here ---------- */
// Moves and scrolls go together, 30 times a second; a click or a key at once, with what came before it.
let box = [], drew = 0, last = 0, timer = null;
function flush() {
  clearTimeout(timer); timer = null;
  if (!box.length && !drew) return;
  last = performance.now();
  ask('site-do', { g, l: box, drew }).catch(() => {});
  box = []; drew = 0;
}
const soon = () => { if (!timer) timer = setTimeout(flush, Math.max(0, last + 33 - performance.now())); };
function say(a) {
  if (!on) return;
  const p = box[box.length - 1];
  if (p && p.t === a.t && a.t === 'move') Object.assign(p, a);
  else if (p && p.t === a.t && a.t === 'wheel') { p.dx += a.dx; p.dy += a.dy; } else box.push(a);
  if (a.t === 'move' || a.t === 'wheel') soon(); else flush();
}
const mods = (e) => [e.shiftKey && 'shift', e.ctrlKey && 'control', e.altKey && 'alt', e.metaKey && 'meta', e.buttons & 1 && 'leftButtonDown', e.buttons & 4 && 'middleButtonDown', e.buttons & 2 && 'rightButtonDown'].filter(Boolean);
// (The picture keeps its shape: while a new size is on its way there's room beside it.)
function at(e) {
  const r = c.getBoundingClientRect(), k = Math.min(r.width / c.width, r.height / c.height), w = c.width * k, h = c.height * k;
  return { x: (e.clientX - r.left - (r.width - w) / 2) / w, y: (e.clientY - r.top - (r.height - h) / 2) / h };
}
c.addEventListener('pointerdown', (e) => {
  c.setPointerCapture(e.pointerId);
  t.style.left = e.clientX + 'px'; t.style.top = e.clientY + 'px';
  t.focus({ preventScroll: true });
});
c.addEventListener('mousedown', (e) => { e.preventDefault(); say({ t: 'down', ...at(e), b: e.button, c: e.detail, m: mods(e) }); });
c.addEventListener('mouseup', (e) => say({ t: 'up', ...at(e), b: e.button, c: e.detail, m: mods(e) }));
c.addEventListener('mousemove', (e) => say({ t: 'move', ...at(e), m: mods(e) }));
c.addEventListener('mouseleave', () => say({ t: 'out' }));
c.addEventListener('wheel', (e) => { e.preventDefault(); const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1; say({ t: 'wheel', ...at(e), dx: e.deltaX * k, dy: e.deltaY * k, m: mods(e) }); }, { passive: false });
c.addEventListener('contextmenu', (e) => e.preventDefault()); // (the page's own comes from there)

// A letter with a key of its own goes as that key; what's made of several (an accent, Chinese, dictation, the emoji
// list) is written here first, and goes as words.
const EDIT = { a: 'selectAll', z: 'undo' };
t.addEventListener('keydown', (e) => {
  if (e.isComposing || e.key === 'Dead' || e.key === 'Process' || e.keyCode === 229) return;
  const k = e.key.toLowerCase(), cmd = e.metaKey && !e.ctrlKey && !e.altKey;
  if (cmd && EDIT[k]) { e.preventDefault(); say({ t: k === 'z' && e.shiftKey ? 'redo' : EDIT[k] }); return; }
  if (cmd && !/^(Enter|Backspace|Arrow\w+)$/.test(e.key)) return; // Pylon's own, and ⌘C, ⌘X, ⌘V: below
  if (/^(Shift|Control|Alt|Meta|CapsLock|Fn)$/.test(e.key)) return;
  if (e.key.length === 1 && !/^[ -~]$/.test(e.key)) return;
  e.preventDefault();
  // (⌥ is how some keyboards write @ or |: then the letter is all there is.)
  const wrote = e.key.length === 1 && e.altKey && !e.ctrlKey;
  say({ t: 'key', k: e.key, p: !e.metaKey && !e.ctrlKey, m: mods(e).filter((m) => !(wrote && m === 'alt')) });
});
const wrote = () => { const s = t.value; t.value = ''; if (s) say({ t: 'text', s }); };
t.addEventListener('input', (e) => { if (!e.isComposing) wrote(); });
t.addEventListener('compositionend', () => setTimeout(wrote, 0));
document.addEventListener('paste', (e) => { e.preventDefault(); const s = e.clipboardData.getData('text/plain'); if (s) say({ t: 'paste', s }); });
document.addEventListener('copy', (e) => { e.preventDefault(); say({ t: 'copy' }); });
document.addEventListener('cut', (e) => { e.preventDefault(); say({ t: 'cut' }); });
addEventListener('focus', () => t.focus({ preventScroll: true }));
t.focus({ preventScroll: true });
look();
