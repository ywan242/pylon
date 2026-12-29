'use strict';
// When an agent hands the user something on a page (a robot check, a code, details only they know),
// the page shows one box saying what to do, with Done and ×. Nothing is marked on the page itself, and
// there are no steps to follow (the user, 2026-12-28: "an overall box … but don't do step by step guide").
// The agent's command (pyl web <conn> guide) waits for it, so the user never has to come back and say so.
// Runs in Pylon's tools world, drawn in a closed shadow root: the page can't read it or press it.

function guide() {
  // o: { say, who }
  return function (o) {
    if (window.__pylGuide) window.__pylGuide.remove();
    let closed = false, said = false, waits = []; // said: the user pressed Done
    const host = document.createElement('pyl-guide');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    const root = host.attachShadow({ mode: 'closed' });
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    root.innerHTML = `<style>
      *{box-sizing:border-box}
      .note{position:fixed;top:16px;right:16px;width:min(300px,calc(100vw - 32px));pointer-events:auto;background:#fff;color:#16171A;
        border:1px solid rgba(0,0,0,.14);border-radius:12px;padding:12px 14px;font:13px/1.45 -apple-system,system-ui,sans-serif;
        box-shadow:0 10px 30px rgba(0,0,0,.16);cursor:grab;animation:in .2s ease-out}
      .from{display:flex;align-items:center;gap:6px;color:#6B6E76;font-size:12px}
      .dot{width:7px;height:7px;border-radius:50%;background:#D85A30;flex:none}
      .x{margin-left:auto;border:0;background:none;color:#6B6E76;font-size:16px;line-height:1;cursor:pointer;padding:2px 4px;border-radius:4px}
      .x:hover{background:rgba(0,0,0,.06)}
      .say{margin:6px 0 10px;white-space:pre-line;overflow-wrap:anywhere;max-height:40vh;overflow:auto}
      .done{display:block;margin-left:auto;font:500 12px -apple-system,system-ui,sans-serif;color:#16171A;background:#fff;border:1px solid rgba(0,0,0,.2);border-radius:6px;padding:4px 10px;cursor:pointer}
      .done:hover{background:#F4F4F2}
      @keyframes in{from{opacity:0;transform:translateY(-6px)}}
      @media (prefers-reduced-motion:reduce){.note{animation:none}}
    </style>
    <div class="note"><div class="from"><span class="dot"></span><span>${esc(o.who)}</span><button class="x" aria-label="Close">×</button></div>
    <div class="say">${esc(o.say)}</div><button class="done">Done</button></div>`;
    const note = root.querySelector('.note');
    root.querySelector('.x').addEventListener('click', (e) => { if (e.isTrusted) { closed = true; remove(); } });
    root.querySelector('.done').addEventListener('click', (e) => { if (e.isTrusted) { said = true; remove(); } });
    // It may lie on what it asks for: dragged, it goes where the user wants it.
    let from = null;
    const put = (x, y) => {
      // Inside a dialog drawn with a transform, "fixed" is the dialog's box, not the window's.
      const h = host.getBoundingClientRect(), n = note.getBoundingClientRect();
      Object.assign(note.style, { right: 'auto', left: `${Math.max(0, Math.min(innerWidth - n.width, x)) - h.left}px`, top: `${Math.max(0, Math.min(innerHeight - n.height, y)) - h.top}px` });
    };
    // Dragged somewhere, and the page made smaller since: back inside.
    const inside = () => { if (!note.style.left) return; const n = note.getBoundingClientRect(); if (n.right > innerWidth || n.bottom > innerHeight) put(n.left, n.top); };
    note.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; const n = note.getBoundingClientRect(); from = { x: e.clientX - n.left, y: e.clientY - n.top }; note.setPointerCapture(e.pointerId); e.preventDefault(); });
    note.addEventListener('pointermove', (e) => {
      if (!from) return;
      put(e.clientX - from.x, e.clientY - from.y);
    });
    for (const k of ['pointerup', 'pointercancel']) note.addEventListener(k, () => { from = null; });
    // A modal dialog open on the page (a "verify it's you" box) sits above everything else, and
    // the rest of the page takes no clicks: the box goes inside it, so it shows and works.
    const home = () => Array.from(document.querySelectorAll('dialog')).filter((d) => { try { return d.matches(':modal'); } catch (e) { return false; } }).pop() || document.documentElement;
    const settle = () => { const h = home(); if (host.parentNode !== h) h.appendChild(host); inside(); };
    settle();
    const timer = setInterval(settle, 150);
    const state = () => ({ closed, said });
    function remove() {
      clearInterval(timer);
      host.remove();
      // Closed or done, its last state stays for the command to read; stopped, nothing does.
      if (window.__pylGuide === g) window.__pylGuide = closed || said ? { remove() {}, wait: () => Promise.resolve(), state } : null;
      waits.forEach((f) => f()); waits = [];
    }
    const g = window.__pylGuide = { remove, state, wait: (ms) => new Promise((res) => { waits.push(res); setTimeout(res, ms); }) };
    return true;
  };
}

const start = (o) => `(${guide().toString()})(${JSON.stringify(o)})`;
// The box's state, as soon as it's done or closed, or after ms; null when the page has gone (it
// moved on, or loaded again).
const state = (ms) => `(async () => { const g = window.__pylGuide; if (!g) return null; await g.wait(${ms}); return (window.__pylGuide || g).state(); })()`;
const stop = () => '(() => { if (window.__pylGuide) window.__pylGuide.remove(); return true; })()';

module.exports = { start, state, stop };
