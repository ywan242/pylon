// Pylon's shared behavior for the ui- components in system.css: menus, popovers, dialogs, toasts
// and tooltips, with the motion and keyboard rules in docs/DESIGN-SYSTEM.md. Pylon's pages load it
// as ui.js; apps people make as /_pylon/ui.js. It adds one global, `ui`.
(function () {
  'use strict';
  if (window.ui && window.ui.version) return;
  const D = document;
  const el = (tag, cls, text) => { const e = D.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // A toast whose time is up fades out. What the person closes is gone at once.
  function leave(node) {
    if (!node || !node.isConnected) return;
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 100); // (--d-fade)
  }

  // Place a floating thing under (or above) an element or at a point, inside the window.
  function place(node, at) {
    const r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
    const w = node.offsetWidth, h = node.offsetHeight, W = innerWidth, H = innerHeight;
    let x = at instanceof Element && at.dataset.align === 'end' ? r.right - w : r.left;
    let y = r.bottom + 4;
    if (y + h > H - 8) y = Math.max(8, r.top - h - 4);
    x = Math.max(8, Math.min(x, W - w - 8));
    node.style.left = x + 'px'; node.style.top = y + 'px';
  }

  // ---- Menu: ui.menu(anchorOrPoint, items). An item: { label, detail, icon (svg text), danger,
  // disabled, run } or 'sep' or { group: 'Title' }. A second click on the same anchor closes it.
  let open = null;
  // (A line is between two parts: none first or last, nor two together, when what was there is left out.)
  const trim = (l) => l.filter(Boolean).filter((x, i, a) => x !== 'sep' || (i && a[i - 1] !== 'sep')).filter((x, i, a) => x !== 'sep' || (i && i < a.length - 1));
  function closeMenu() { if (!open) return; const o = open; open = null; o.off(); o.node.remove(); if (o.anchor && o.anchor.setAttribute) o.anchor.setAttribute('aria-expanded', 'false'); }
  function menu(at, items, opt) {
    const same = open && open.anchor === at;
    closeMenu();
    if (same) return null;
    const m = el('div', 'ui-menu'); m.setAttribute('role', 'menu');
    for (const it of trim(items || [])) {
      if (it === 'sep') { m.appendChild(el('hr')); continue; }
      if (it.group) { m.appendChild(el('div', 'ui-group', it.group)); continue; }
      const b = el('button', it.danger ? 'danger' : ''); b.setAttribute('role', 'menuitem'); b.type = 'button';
      if (it.icon) b.insertAdjacentHTML('beforeend', it.icon);
      b.appendChild(el('span', 'ui-name', it.label));
      if (it.detail) b.appendChild(el('span', 'ui-detail', it.detail));
      if (it.disabled) b.disabled = true;
      b.onclick = (e) => { e.stopPropagation(); closeMenu(); if (it.run) it.run(e); };
      m.appendChild(b);
    }
    if (opt && opt.className) m.classList.add(...opt.className.split(' '));
    D.body.appendChild(m);
    place(m, at);
    if (at && at.setAttribute) at.setAttribute('aria-expanded', 'true');
    const btns = () => [...m.querySelectorAll('button:not(:disabled)')];
    const onDown = (e) => { if (!m.contains(e.target) && e.target !== at && !(at instanceof Element && at.contains(e.target))) closeMenu(); };
    const onKey = (e) => {
      const list = btns(), i = list.indexOf(D.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); if (at && at.focus) at.focus(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); list[e.key === 'Home' ? 0 : list.length - 1].focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); (list[i + 1] || list[0]).focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (list[i - 1] || list[list.length - 1]).focus(); }
    };
    setTimeout(() => { D.addEventListener('mousedown', onDown, true); }, 0);
    D.addEventListener('keydown', onKey, true);
    addEventListener('blur', closeMenu);
    open = { node: m, anchor: at, off: () => { D.removeEventListener('mousedown', onDown, true); D.removeEventListener('keydown', onKey, true); removeEventListener('blur', closeMenu); } };
    return m;
  }

  // ---- Popover: ui.popover(anchor, node) shows any content in the menu's surface.
  function popover(at, content) {
    closeMenu();
    const p = el('div', 'ui-popover');
    if (typeof content === 'string') p.innerHTML = content; else p.appendChild(content);
    D.body.appendChild(p); place(p, at);
    const onDown = (e) => { if (!p.contains(e.target) && !(at instanceof Element && at.contains(e.target))) done(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(); } };
    function done() { D.removeEventListener('mousedown', onDown, true); D.removeEventListener('keydown', onKey, true); p.remove(); }
    setTimeout(() => D.addEventListener('mousedown', onDown, true), 0);
    D.addEventListener('keydown', onKey, true);
    p.close = done;
    return p;
  }

  // ---- Dialog: ui.dialog({ title, text, body (node), actions: [{ label, primary, danger, run }] }).
  // Resolves with the label chosen, or null when closed. Escape closes it; focus stays inside.
  function dialog(o) {
    return new Promise((resolve) => {
      const back = D.activeElement;
      const s = el('div', 'ui-scrim'), d = el('div', 'ui-dialog' + (o.wide ? ' wide' : ''));
      d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
      if (o.title) { const h = el('h2', '', o.title); h.id = 'ui-dlg-t'; d.setAttribute('aria-labelledby', h.id); d.appendChild(h); }
      if (o.text) d.appendChild(el('p', '', o.text));
      if (o.body) d.appendChild(o.body);
      const row = el('div', 'ui-actions');
      const acts = o.actions || [{ label: 'Cancel' }, { label: 'OK', primary: true }];
      let first = null;
      for (const a of acts) {
        const b = el('button', 'ui-button' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : ''), a.label); b.type = 'button';
        b.onclick = async () => { if (a.run && (await a.run()) === false) return; close(a.label); };
        row.appendChild(b);
        if (a.primary) first = b;
      }
      d.appendChild(row); s.appendChild(d); D.body.appendChild(s);
      const focusable = () => [...d.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled);
      (d.querySelector('input, textarea, select') || first || focusable()[0] || d).focus();
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(null); }
        else if (e.key === 'Tab') {
          const f = focusable(); if (!f.length) return;
          const i = f.indexOf(D.activeElement);
          if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
        } else if (e.key === 'Enter' && first && D.activeElement && D.activeElement.tagName === 'INPUT') { e.preventDefault(); first.click(); }
      };
      s.addEventListener('mousedown', (e) => { if (e.target === s) close(null); });
      D.addEventListener('keydown', onKey, true);
      function close(v) { D.removeEventListener('keydown', onKey, true); s.remove(); if (back && back.focus) back.focus(); resolve(v); }
    });
  }
  // ui.confirm('Delete “Budget 2027”?', 'It goes to the Trash.', 'Delete') → true or false.
  const confirm = (title, text, yes, opt) => dialog({ title, text, actions: [{ label: 'Cancel' }, { label: yes || 'OK', primary: true, danger: opt && 'danger' in opt ? !!opt.danger : /delete|remove|trash|sign out|stop|discard/i.test(yes || '') }] }).then((v) => v === (yes || 'OK'));

  // ---- Toast: ui.toast('Note moved to Trash', { action: 'Undo', run }). One at a time; stays 4s,
  // longer while hovered.
  let last = null;
  function toast(text, o) {
    if (last) last.remove();
    const t = el('div', 'ui-toast'); t.setAttribute('role', 'status');
    t.appendChild(el('span', '', text));
    if (o && o.action) { const b = el('button', '', o.action); b.type = 'button'; b.onclick = () => { t.remove(); if (o.run) o.run(); }; t.appendChild(b); }
    D.body.appendChild(t); last = t;
    let timer = null;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => leave(t), (o && o.ms) || 4000); };
    t.onmouseenter = () => clearTimeout(timer); t.onmouseleave = arm; arm();
    return t;
  }

  // ---- Tooltips: any element with data-tip (or an icon button's aria-label) after 500ms of hover.
  let tip = null, tipT = null;
  D.addEventListener('mouseover', (e) => {
    const t = e.target.closest && e.target.closest('[data-tip], .ui-icon-button[aria-label]');
    clearTimeout(tipT);
    if (tip) { tip.remove(); tip = null; }
    if (!t) return;
    tipT = setTimeout(() => {
      if (!t.isConnected || !t.matches(':hover')) return;
      tip = el('div', 'ui-tooltip', t.dataset.tip || t.getAttribute('aria-label'));
      D.body.appendChild(tip);
      const r = t.getBoundingClientRect();
      // Inside its own column, where another page is laid over the rest (a task with a page beside it).
      const col = t.closest('[data-tips]'), edge = Math.min(innerWidth, col ? col.getBoundingClientRect().right : innerWidth);
      let x = r.left + r.width / 2 - tip.offsetWidth / 2, y = r.bottom + 6;
      if (y + tip.offsetHeight > innerHeight - 4) y = r.top - tip.offsetHeight - 6;
      tip.style.left = Math.max(4, Math.min(x, edge - tip.offsetWidth - 4)) + 'px'; tip.style.top = y + 'px';
    }, 500);
  });
  const noTip = () => { clearTimeout(tipT); if (tip) { tip.remove(); tip = null; } };
  for (const ev of ['mousedown', 'keydown', 'scroll']) D.addEventListener(ev, noTip, true);
  for (const ev of ['resize', 'blur']) addEventListener(ev, noTip);

  // ---- A site's own icon may be all black or all white, on nothing: it would vanish on a page of the
  // same shade. One like that gets a plate behind it (.chip.plate), the other shade.
  const plates = new Map();
  function plateFor(img) {
    if (plates.has(img.src)) return plates.get(img.src);
    let v = '';
    try {
      const c = D.createElement('canvas'); c.width = c.height = 16;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 16, 16);
      const p = x.getImageData(0, 0, 16, 16).data; let n = 0, sum = 0;
      for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 128) { n++; sum += 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]; }
      if (n && n < 230) v = sum / n < 60 ? 'black' : sum / n > 225 ? 'white' : '';
    } catch (e) { /* another site's picture: not ours to read */ }
    plates.set(img.src, v);
    return v;
  }
  D.addEventListener('load', (e) => {
    const img = e.target;
    if (!img || img.tagName !== 'IMG' || !img.parentNode.matches('.chip.fav')) return;
    const v = plateFor(img);
    if (v) img.parentNode.classList.add('plate-' + v);
  }, true);

  // Typing Chinese, Japanese or Korean: the keys that choose a word (Enter, the arrows, Escape) are
  // the keyboard's, not the page's. A search box looks once the word is in: redrawing the page
  // halfway would take the word away.
  window.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) e.stopImmediatePropagation(); }, true);
  const searching = (t) => t && t.matches && t.matches('input[type="search"]');
  window.addEventListener('input', (e) => { if (e.isComposing && searching(e.target)) e.stopImmediatePropagation(); }, true);
  window.addEventListener('compositionend', (e) => { if (searching(e.target)) setTimeout(() => e.target.dispatchEvent(new Event('input', { bubbles: true })), 0); }, true);

  // Part of a page drawn again while something is typed in it: the words, the cursor and the form
  // around them stay. keeping(id, draw) is draw, done so.
  const typed = 'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea';
  const sign = (f) => [f.tagName, f.id, f.name, f.type, f.getAttribute('aria-label')].join('|');
  function keeping(id, draw) {
    return (...a) => {
      const box = D.getElementById(id), at = D.activeElement;
      if (!box || !at || !box.contains(at) || !at.matches(typed)) return draw(...a);
      const form = at.form ? [...at.form.querySelectorAll(typed)] : [at];
      const had = form.map((f) => [sign(f), f.value]), me = sign(at);
      let sel = null;
      try { sel = [at.selectionStart, at.selectionEnd]; } catch (e) { /* a date, a number: no cursor */ }
      const r = draw(...a);
      if (at.isConnected) return r;
      const now = [...box.querySelectorAll(typed)];
      const f = now.find((x) => sign(x) === me);
      if (!f) return r;
      for (const [s, v] of had) { const x = now.find((y) => sign(y) === s); if (x && x.value !== v) x.value = v; }
      f.focus({ preventScroll: true });
      if (sel && sel[0] != null) try { f.setSelectionRange(sel[0], sel[1]); } catch (e) { /* none */ }
      return r;
    };
  }

  // One drawing for each kind of thing, in its color (.ui-k-… in the style): the left panel, Files, a card, an app's empty page.
  const KINDS = {
    note: '<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3M6 8.5h4M6 11h3"/>',
    sheet: '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M6.5 6.5V13"/>',
    folder: '<path d="M2.5 4.5v8h11v-6.5H8L6.5 4.5z"/>',
    design: '<path d="M4.5 4.5h7v7h-7zM4.5 1.75v1M11.5 1.75v1M4.5 13.25v1M11.5 13.25v1M1.75 4.5h1M1.75 11.5h1M13.25 4.5h1M13.25 11.5h1"/>',
    video: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M6.75 6v4L10 8z"/>',
    dashboard: '<path d="M3 13V8M6.33 13V4M9.67 13V6.5M13 13V3"/>',
    event: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v2.5M10.5 2v2.5"/>',
    app: '<rect x="3" y="3" width="10" height="10" rx="2.5"/>',
    picture: '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 11l3-3 3 3 2-2 2.5 2.5"/>',
    doc: '<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/>',
  };
  const kinds = Object.fromEntries(Object.entries(KINDS).map(([k, d]) => [k, `<svg class="ui-k ui-k-${k}" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`]));
  const kind = (k) => kinds[k] || kinds.doc;

  // On a server (src/where.js) there's no Finder: what only shows something there is left out. finder(an item) → [it], or [].
  const server = !!window.ON_SERVER, finder = (it) => (server ? [] : [it]);

  window.ui = { version: 1, kinds, kind, keeping, menu, closeMenu, popover, dialog, confirm, toast, place, server, finder };
})();
