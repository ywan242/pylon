'use strict';
// When an agent hands the user a step on a page (agree to terms, type their own details, press
// Submit), the page shows where and what: each control outlined and numbered, and a note listing
// the steps in words. A step is done when the user does it (clicks it, ticks it, fills it in);
// the next one lights up; when all are done the note says so and goes. The agent's command waits
// for that (pyl web <conn> guide), so the user never has to come back and say they've done it.
// If the steps left vanish from the page (it did them itself), the wait ends too.
// Runs in Pylon's tools world (it finds the controls by the refs agents read), drawn in a closed
// shadow root that takes no clicks but the note's own close button.
// A step in a frame from another site (Shopify's settings pages) is outlined by a part of the
// guide running in that frame: rings only, no note. Pylon reads each part's state and tells every
// part what's done (sync), so the note and the rings agree.

function guide() {
  // o: { steps: [{ ref, say }], title, who, why, part }. A step with no ref is another part's;
  // part: this is a frame's part (rings, no note). Returns the state: { done: [..], closed, gone, here }.
  return function (o) {
    const old = window.__pylGuide;
    if (old) old.remove();
    const shown = (el) => {
      if (!el || !el.isConnected) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const s = getComputedStyle(el);
      return s.visibility !== 'hidden' && s.display !== 'none';
    };
    const name = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    // Each step's control, found by its ref; one a page drew again is found by its kind and words.
    const steps = o.steps.map((s) => { if (!s.ref) return { say: s.say, el: null, tag: '', words: '', away: true }; let el = null; try { el = window.__cb.el(s.ref); } catch (e) { /* gone */ } return { say: s.say, el, tag: el ? el.tagName : '', words: el ? name(el) : '' }; });
    const elOf = (s) => {
      if (s.el && s.el.isConnected) return s.el;
      if (!s.tag) return null;
      const again = Array.from(document.getElementsByTagName(s.tag)).find((x) => shown(x) && name(x) === s.words);
      if (again) s.el = again;
      return again || null;
    };
    const done = steps.map(() => false);
    let closed = false, said = false; // said: the user pressed Done

    const host = document.createElement('pyl-guide');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    const root = host.attachShadow({ mode: 'closed' });
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    root.innerHTML = `<style>
      *{box-sizing:border-box}
      .note{position:fixed;top:16px;right:16px;width:min(300px,calc(100vw - 32px));pointer-events:auto;background:#fff;color:#16171A;
        border:1px solid rgba(0,0,0,.14);border-radius:12px;padding:12px 14px;font:13px/1.45 -apple-system,system-ui,sans-serif;
        box-shadow:0 10px 30px rgba(0,0,0,.16);animation:in .2s ease-out}
      .from{display:flex;align-items:center;gap:6px;color:#6B6E76;font-size:12px}
      .dot{width:7px;height:7px;border-radius:50%;background:#D85A30;flex:none}
      .x{margin-left:auto;border:0;background:none;color:#6B6E76;font-size:16px;line-height:1;cursor:pointer;padding:2px 4px;border-radius:4px}
      .x:hover{background:rgba(0,0,0,.06)}
      h1{font-size:14px;font-weight:600;margin:6px 0 10px}
      ol{list-style:none;margin:0;padding:0}
      li{display:flex;gap:8px;margin:0 0 8px;color:#16171A}
      li.later{color:#6B6E76}
      li.done{color:#6B6E76;text-decoration:line-through;text-decoration-color:rgba(0,0,0,.25)}
      .n{flex:none;width:18px;height:18px;border-radius:50%;border:1.5px solid #D85A30;color:#993C1D;font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center;margin-top:1px}
      li.now .n{background:#D85A30;color:#fff}
      li.done .n{background:#3B6D11;border-color:#3B6D11;color:#fff}
      .foot{border-top:1px solid rgba(0,0,0,.08);padding-top:8px;margin-top:4px;color:#6B6E76;font-size:12px;display:flex;align-items:center;gap:8px}
      .done-b{margin-left:auto;flex:none;font:500 12px -apple-system,system-ui,sans-serif;color:#16171A;background:#fff;border:1px solid rgba(0,0,0,.2);border-radius:6px;padding:4px 10px;cursor:pointer}
      .done-b:hover{background:#F4F4F2}
      .ring{position:fixed;border-radius:8px;border:2px solid #D85A30;transition:all .15s ease-out}
      .ring.now{box-shadow:0 0 0 4px rgba(216,90,48,.2);animation:glow 1.6s ease-in-out infinite}
      .ring.later{border-style:dashed;opacity:.55}
      .badge{position:fixed;width:20px;height:20px;border-radius:50%;background:#D85A30;color:#fff;font:600 11px/20px -apple-system,system-ui,sans-serif;text-align:center;box-shadow:0 2px 8px rgba(216,90,48,.4)}
      .badge.later{background:#fff;color:#993C1D;border:1.5px solid #D85A30;line-height:17px}
      .note.end h1{color:#3B6D11}
      @keyframes glow{50%{box-shadow:0 0 0 7px rgba(216,90,48,.12)}}
      @keyframes in{from{opacity:0;transform:translateY(-6px)}}
      @media (prefers-reduced-motion:reduce){.ring.now,.note{animation:none}}
    </style>
    ${o.part ? '' : `<div class="note"><div class="from"><span class="dot"></span><span>${esc(o.who)}${o.why ? ' · ' + esc(o.why) : ''}</span><button class="x" aria-label="Close">×</button></div>
    <h1>${esc(o.title || (steps.length > 1 ? `Your turn: ${steps.length} steps` : 'Your turn'))}</h1><ol></ol>
    <div class="foot"><span>Carries on once you’ve done ${steps.length > 1 ? 'them' : 'it'}</span><button class="done-b">Done</button></div></div>`}
    <div class="marks"></div>`;
    // A modal dialog open on the page (a "verify it's you" box) sits above everything else, and
    // the rest of the page takes no clicks: the note goes inside it, so it shows and works.
    const home = () => Array.from(document.querySelectorAll('dialog')).filter((d) => { try { return d.matches(':modal'); } catch (e) { return false; } }).pop() || document.documentElement;
    const settle = () => { const h = home(); if (host.parentNode !== h) h.appendChild(host); };
    settle();
    const note = root.querySelector('.note'), list = root.querySelector('ol'), marks = root.querySelector('.marks');
    if (!o.part) {
      root.querySelector('.x').addEventListener('click', () => { closed = true; remove(); });
      // Done: the user says it's done, whatever Pylon saw (the page may have done a step itself).
      root.querySelector('.done-b').addEventListener('click', () => { said = true; remove(); });
    }

    const now = () => done.indexOf(false);
    function draw() {
      if (o.part) return;
      const cur = now();
      list.innerHTML = steps.map((s, i) => `<li class="${done[i] ? 'done' : i === cur ? 'now' : 'later'}"><span class="n">${done[i] ? '✓' : i + 1}</span><span>${esc(s.say)}</span></li>`).join('');
      if (cur < 0) {
        note.classList.add('end');
        root.querySelector('h1').textContent = 'Done';
        root.querySelector('.foot').textContent = `${o.who} is carrying on`;
      }
    }
    // Under something else (a warning the page put over it): no ring, which would point at the
    // cover. It comes back when the cover goes.
    const covered = (el) => {
      const b = el.getBoundingClientRect();
      return [0.5, 0.2, 0.8].every((x) => {
        const px = b.left + b.width * x, py = b.top + b.height / 2;
        if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight) return false;
        const t = document.elementFromPoint(px, py);
        return !!t && t !== el && !el.contains(t) && !t.contains(el) && t !== host && !host.contains(t);
      });
    };
    // Outline every step still to do, following the page as it scrolls and redraws.
    function place() {
      settle();
      const cur = now();
      // Inside a dialog drawn with a transform, "fixed" is the dialog's box, not the window's.
      const o = host.getBoundingClientRect();
      let h = '';
      steps.forEach((s, i) => {
        if (done[i]) return;
        const el = elOf(s);
        if (!shown(el) || covered(el)) return;
        const b = el.getBoundingClientRect(), pad = 4, k = i === cur ? 'now' : 'later';
        const r = { left: b.left - o.left, top: b.top - o.top, width: b.width, height: b.height };
        h += `<div class="ring ${k}" style="left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px"></div>`
          + `<div class="badge ${k}" style="left:${Math.max(2, r.left - pad - 10)}px;top:${Math.max(2, r.top - pad - 10)}px">${i + 1}</div>`;
      });
      marks.innerHTML = h;
    }
    // A step is done when the user does it: a click on it (or inside it), a box ticked, a field filled.
    const stepOf = (t) => steps.findIndex((s, i) => !done[i] && (() => { const el = elOf(s); return el && (el === t || el.contains(t) || (t.labels && Array.from(t.labels).some((l) => l === el || el.contains(l)))); })());
    let ending = false;
    const after = () => { draw(); place(); if (now() < 0 && !ending) { ending = true; setTimeout(remove, 1800); } };
    const mark = (i) => { if (i < 0) return; for (let j = 0; j <= i; j++) done[j] = true; after(); };
    // What the other parts saw done.
    const sync = (all) => { let more = false; all.forEach((d, i) => { if (d && !done[i]) { done[i] = true; more = true; } }); if (more) after(); return true; };
    const onClick = (e) => {
      const i = stepOf(e.target);
      if (i < 0) return;
      const el = elOf(steps[i]);
      const field = el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(checkbox|radio|submit|button|image|reset)$/i.test(el.type || '');
      if (!field) mark(i); // a field is done once it's filled in, not when it's clicked into
    };
    const onChange = (e) => {
      const i = stepOf(e.target);
      if (i < 0) return;
      const el = elOf(steps[i]);
      if (el && /^(checkbox|radio)$/i.test(el.type || '') ? el.checked : String((el && el.value) || '').trim()) mark(i);
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('change', onChange, true);
    const timer = setInterval(place, 150);
    function remove() {
      clearInterval(timer);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('change', onChange, true);
      host.remove();
      // Closed or finished, its last state stays for the command to read; stopped, nothing does.
      if (window.__pylGuide === g) window.__pylGuide = closed || said || now() < 0 ? { remove() {}, sync() { return true; }, state: () => ({ done: done.slice(), closed, said, here: steps.map(() => null) }) } : null;
    }
    // gone: every step left has left the page (a dialog closed, or the page did the step itself,
    // like a code box that submits once it's full), so no one can do them any more.
    const gone = () => steps.some((s, i) => !done[i]) && steps.every((s, i) => done[i] || !elOf(s));
    // here: for each of this part's steps, whether its control is still on the page (null: another part's).
    const g = window.__pylGuide = { remove, sync, state: () => ({ done: done.slice(), closed, said, gone: gone(), here: steps.map((s) => (s.away ? null : !!elOf(s))) }) };
    draw();
    place();
    const firstEl = steps[0].away ? null : elOf(steps[0]);
    if (firstEl && !shown(firstEl)) firstEl.scrollIntoView({ block: 'center' });
    else if (firstEl) { const r = firstEl.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) firstEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    return { done: done.slice(), missing: steps.map((s, i) => (s.el || s.away ? -1 : i)).filter((i) => i >= 0) };
  };
}

const start = (o) => `(${guide().toString()})(${JSON.stringify(o)})`;
// The guide's state now; null when the page has gone (it moved on, or loaded again).
const state = () => '(window.__pylGuide ? window.__pylGuide.state() : null)';
const sync = (done) => `(window.__pylGuide ? window.__pylGuide.sync(${JSON.stringify(done)}) : null)`;
const stop = () => '(() => { if (window.__pylGuide) window.__pylGuide.remove(); return true; })()';

module.exports = { start, state, sync, stop };
