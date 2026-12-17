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
    // Text and choices a step is done by filling in, not by clicking into.
    const isText = (el) => (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(checkbox|radio|submit|button|image|reset)$/i.test(el.type || '')) || el.isContentEditable || /^(textbox|searchbox|combobox|spinbutton|slider)$/.test(el.getAttribute('role') || '');
    const valueIn = (el) => String('value' in el ? el.value : el.getAttribute('aria-valuenow') || el.innerText || '').trim();
    // A box or a switch: whether it's on now; null when it's neither.
    const onNow = (el) => {
      if (/^(checkbox|radio)$/i.test(el.type || '')) return el.checked;
      const a = el.getAttribute('aria-checked') || (el.getAttribute('role') === 'switch' ? el.getAttribute('aria-pressed') : null);
      if (a) return a === 'true';
      const c = el.tagName === 'LABEL' ? el.control : null;
      return c && /^(checkbox|radio)$/i.test(c.type || '') ? c.checked : null;
    };
    const isRadio = (el) => /^radio$/i.test(el.type || '') || el.getAttribute('role') === 'radio' || !!(el.tagName === 'LABEL' && el.control && el.control.type === 'radio');
    const alike = (s) => Array.from(s.root.querySelectorAll(s.tag)).filter((x) => name(x) === s.words);
    // Each step's control, found by its ref; one a page drew again is found by its id, or by its
    // kind and words (the same one of several alike).
    const steps = o.steps.map((x) => {
      const s = { say: x.say, el: null, tag: '', words: '', away: !x.ref };
      if (!x.ref) return s;
      try { s.el = window.__cb.el(x.ref); } catch (e) { /* gone */ }
      if (!s.el) return s;
      s.tag = s.el.tagName; s.words = name(s.el); s.root = s.el.getRootNode(); s.id = s.el.id; s.field = s.el.getAttribute('name') || '';
      s.nth = Math.max(0, alike(s).indexOf(s.el));
      s.was = valueIn(s.el); s.on = onNow(s.el);
      return s;
    });
    const elOf = (s) => {
      if (s.el && s.el.isConnected) return s.el;
      if (!s.tag) return null;
      const named = (s.id && Array.from(s.root.querySelectorAll(s.tag)).find((x) => x.id === s.id))
        || (s.field && !isRadio(s.el) && Array.from(s.root.querySelectorAll(s.tag)).find((x) => x.getAttribute('name') === s.field));
      const l = named ? [] : alike(s).filter(shown), again = named || l[Math.min(s.nth, l.length - 1)];
      if (again) s.el = again;
      return again || null;
    };
    const done = steps.map((s, i) => !!(o.done && o.done[i]));
    const passed = steps.map(() => false); // gone past, left as it was: nothing holds the guide up, but nobody did it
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
      list.innerHTML = steps.map((s, i) => `<li class="${passed[i] ? 'later' : done[i] ? 'done' : i === cur ? 'now' : 'later'}"><span class="n">${passed[i] ? '–' : done[i] ? '✓' : i + 1}</span><span>${esc(s.say)}</span></li>`).join('');
      if (cur < 0) {
        note.classList.add('end');
        root.querySelector('h1').textContent = 'Done';
        root.querySelector('.foot').textContent = `${o.who} is carrying on`;
      }
    }
    // Where a step's control shows: a box the site hides and draws itself shows as its label.
    const spot = (el) => {
      if (!el) return null;
      const seen = shown(el) && Number(getComputedStyle(el).opacity) > 0.05;
      return seen ? el : Array.from(el.labels || []).find(shown) || (shown(el) ? el : null);
    };
    const up = (n) => n.parentNode || n.host || null; // (out of a web component too)
    const inside = (n, el) => { for (; n; n = up(n)) if (n === el) return true; return false; };
    const topAt = (x, y) => { let t = document.elementFromPoint(x, y); while (t && t.shadowRoot) { const d = t.shadowRoot.elementFromPoint(x, y); if (!d || d === t) break; t = d; } return t; };
    // Under something else (a warning the page put over it): no ring, which would point at the
    // cover. It comes back when the cover goes.
    const covered = (el, of) => {
      const b = el.getBoundingClientRect();
      return [0.5, 0.2, 0.8].every((x) => {
        const px = b.left + b.width * x, py = b.top + b.height / 2;
        if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight) return false;
        const t = topAt(px, py);
        return !!t && !inside(t, el) && !inside(el, t) && !inside(t, host) && !Array.from(of.labels || []).some((l) => inside(t, l));
      });
    };
    // The note never lies on what it asks for: it goes to another corner then.
    const CORNERS = [['top', 'right'], ['bottom', 'right'], ['top', 'left'], ['bottom', 'left']];
    let corner = 0, others = []; // others: where the frames' own steps are
    function clear(own) {
      const rects = own.concat(others);
      if (!note || !rects.length) return;
      const n = note.getBoundingClientRect(), f = host.getBoundingClientRect();
      const hits = (k) => {
        const [v, h] = CORNERS[k], top = v === 'top' ? f.top + 16 : f.bottom - 16 - n.height, left = h === 'right' ? f.right - 16 - n.width : f.left + 16;
        return rects.some((r) => r.left < left + n.width + 14 && r.right > left - 14 && r.top < top + n.height + 14 && r.bottom > top - 14);
      };
      if (!hits(corner)) return;
      const to = CORNERS.findIndex((c, k) => !hits(k));
      if (to < 0) return;
      corner = to;
      const [v, h] = CORNERS[to];
      Object.assign(note.style, { top: 'auto', bottom: 'auto', left: 'auto', right: 'auto', [v]: '16px', [h]: '16px' });
    }
    // Outline every step still to do, following the page as it scrolls and redraws.
    function place() {
      settle();
      const cur = now();
      // Inside a dialog drawn with a transform, "fixed" is the dialog's box, not the window's.
      const o = host.getBoundingClientRect();
      let h = '';
      const rects = [];
      steps.forEach((s, i) => {
        if (done[i]) return;
        const its = elOf(s), el = spot(its);
        if (!el || covered(el, its)) return;
        rects.push(el.getBoundingClientRect());
        const b = el.getBoundingClientRect(), pad = 4, k = i === cur ? 'now' : 'later';
        const r = { left: b.left - o.left, top: b.top - o.top, width: b.width, height: b.height };
        h += `<div class="ring ${k}" style="left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px"></div>`
          + `<div class="badge ${k}" style="left:${Math.max(2, r.left - pad - 10)}px;top:${Math.max(2, r.top - pad - 10)}px">${i + 1}</div>`;
      });
      if (marks.was !== h) marks.innerHTML = marks.was = h;
      clear(rects);
    }
    // A step is done when the user does it: a click on it (or inside it), a box changed, a field filled.
    const stepOf = (e) => {
      const path = e.composedPath(), t = path[0];
      return steps.findIndex((s, i) => { if (done[i] && !passed[i]) return false; const el = elOf(s); return !!el && (path.includes(el) || Array.from((t && t.labels) || []).some((l) => inside(l, el))); });
    };
    let ending = false, waits = [];
    const told = () => { waits.forEach((f) => f()); waits = []; };
    // The next one, when it's out of sight.
    const reach = () => {
      const s = steps[now()], el = s && !s.away && spot(elOf(s));
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    const after = () => { told(); draw(); place(); if (now() < 0 && !ending) { ending = true; setTimeout(remove, 1800); } else reach(); };
    // Doing one says nothing of the ones before it, but a field that already holds its answer (or
    // a box that's ticked) doesn't hold the guide up once the user has gone past it. It's told as left.
    const mark = (i) => {
      if (i < 0 || (done[i] && !passed[i])) return;
      done[i] = true; passed[i] = false;
      for (let j = 0; j < i; j++) { const el = !done[j] && !steps[j].away && elOf(steps[j]); if (el && (onNow(el) === true || (onNow(el) === null && isText(el) && valueIn(el)))) done[j] = passed[j] = true; }
      after();
    };
    // What the other parts saw done.
    const sync = (all) => { let more = false; all.forEach((d, i) => { if (d && !done[i]) { done[i] = true; more = true; } }); if (more) after(); return true; };
    const onClick = (e) => {
      const i = stepOf(e);
      if (i < 0) return;
      const el = elOf(steps[i]);
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || isText(el)) return; // a field is done once it's filled in, not when it's clicked into
      const on = onNow(el);
      if (on === null) mark(i);
      else if (isRadio(el)) setTimeout(() => { if (onNow(elOf(steps[i]) || el)) mark(i); }, 60); // also one that was chosen already
      // (a box: look() sees it change)
    };
    const onChange = (e) => {
      const i = stepOf(e);
      if (i < 0) return;
      const el = elOf(steps[i]);
      if (isText(el) && valueIn(el)) mark(i);
    };
    // What no event tells of: a box changed from how it was (either way: the step may be to untick
    // it), and a field the page itself filled from what the user picked, once they've left it.
    function look() {
      steps.forEach((s, i) => {
        if ((done[i] && !passed[i]) || s.away) return;
        const el = elOf(s);
        if (!el) return;
        const on = onNow(el);
        if (on !== null) { if (on !== s.on && (on || !isRadio(el))) mark(i); return; }
        if (!isText(el)) return;
        const v = valueIn(el);
        if (v && v !== s.was && !el.matches(':focus, :focus-within') && el.getAttribute('aria-expanded') !== 'true') mark(i);
      });
    }
    document.addEventListener('click', onClick, true);
    document.addEventListener('change', onChange, true);
    const timer = setInterval(() => { look(); place(); }, 150);
    function remove() {
      clearInterval(timer);
      setTimeout(told);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('change', onChange, true);
      host.remove();
      // Closed or finished, its last state stays for the command to read; stopped, nothing does.
      if (window.__pylGuide === g) window.__pylGuide = closed || said || now() < 0 ? { remove() {}, sync() { return true; }, wait() { return Promise.resolve(); }, state: () => ({ done: done.slice(), passed: passed.slice(), closed, said, here: steps.map(() => null) }) } : null;
    }
    // gone: every step left has left the page (a dialog closed, or the page did the step itself,
    // like a code box that submits once it's full), so no one can do them any more.
    const gone = () => steps.some((s, i) => !done[i]) && steps.every((s, i) => done[i] || !elOf(s));
    // here: for each of this part's steps, whether its control is still on the page (null: another part's).
    const wait = (ms) => new Promise((res) => { waits.push(res); setTimeout(res, ms); });
    // Where its steps left to do show, for the note (in the tab) to keep off them.
    const at = () => steps.map((s, i) => { const el = !done[i] && !s.away && spot(elOf(s)); if (!el) return null; const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; });
    const avoid = (l) => { others = l; place(); return true; };
    const g = window.__pylGuide = { remove, sync, wait, at, avoid, state: () => ({ done: done.slice(), passed: passed.slice(), closed, said, gone: gone(), here: steps.map((s) => (s.away ? null : !!elOf(s))) }) };
    draw();
    place();
    reach();
    return { done: done.slice(), missing: steps.map((s, i) => (s.el || s.away ? -1 : i)).filter((i) => i >= 0) };
  };
}

const start = (o) => `(${guide().toString()})(${JSON.stringify(o)})`;
// The guide's state, as soon as a step is done or the note closed (so a click that leaves the page is
// still told), or after ms; null when the page has gone (it moved on, or loaded again).
const state = (ms) => `(async () => { const g = window.__pylGuide; if (!g) return null; await g.wait(${ms}); return (window.__pylGuide || g).state(); })()`;
const sync = (done) => `(window.__pylGuide ? window.__pylGuide.sync(${JSON.stringify(done)}) : null)`;
const at = () => '(window.__pylGuide && window.__pylGuide.at ? window.__pylGuide.at() : null)';
const avoid = (l) => `(window.__pylGuide && window.__pylGuide.avoid ? window.__pylGuide.avoid(${JSON.stringify(l)}) : null)`;
const stop = () => '(() => { if (window.__pylGuide) window.__pylGuide.remove(); return true; })()';

module.exports = { start, state, sync, at, avoid, stop };
