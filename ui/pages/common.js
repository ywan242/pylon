'use strict';
// Shared by Pylon's pages (with md.js before it). Everything goes through window.browser, which only these pages get.
const api = window.browser;
const $ = (id) => document.getElementById(id);
const ago = (t) => { if (!t) return 'never'; const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const params = new URLSearchParams(location.search);
const STATUS = { running: 'Working', needs: 'Needs you', done: 'Done', failed: 'Failed', stopped: 'Stopped', new: 'New' };
const chipOf = (c, size) => (c && c.icon ? `<span class="chip fav"${size ? ` style="width:${size}px;height:${size}px;border-radius:${Math.round(size / 4)}px"` : ''}><img src="${esc(c.icon)}" alt=""></span>` : c ? `<span class="chip" style="background:${esc(c.color)};color:${esc(c.fg || '#fff')}${size ? `;width:${size}px;height:${size}px;border-radius:${Math.round(size / 4)}px;font-size:${Math.round(size * 0.45)}px` : ''}">${esc(c.letter)}</span>` : '');

// A toast (ui.toast in ui.js): one line, at most one action. toast('Moved to Trash', { action: 'Undo', run }).
function toast(text, o) { return window.ui ? window.ui.toast(text, o) : null; }
// A small menu under a button (Export ▾): items are { id, label, hint, danger } or { sep: true };
// pick(id) on a click. The shared menu (ui.menu in ui.js): a second click closes it, as do a click
// elsewhere and esc.
function popMenu(anchor, items, pick) {
  if (!anchor.dataset.align) anchor.dataset.align = 'end';
  return window.ui.menu(anchor, items.map((x) => (x.sep ? 'sep' : { label: x.label, detail: x.hint, danger: x.danger, disabled: x.disabled, run: () => pick(x.id) })));
}
// Loads again a moment after it's asked to (ms, or what later() is given), however often that is; at once when the page
// comes on screen. Told while it's behind another, it hears of it only then (src/page-tell.js). always: it loads again
// each time it comes on screen, told or not.
function settle(load, ms, always) {
  let t = 0;
  const go = () => { t = 0; load(); };
  api.on('seen', (on) => { if (on && (t || always)) { clearTimeout(t); go(); } });
  return (wait) => { clearTimeout(t); t = setTimeout(go, typeof wait === 'number' ? wait : ms); };
}
// Every ms, what goes on by itself (a clock, "2 min ago"): only while the page is on screen, and once as it comes there.
function every(ms, fn) {
  setInterval(() => { if (api.seen()) fn(); }, ms);
  api.on('seen', (on) => { if (on) fn(); });
}
const CHEVRON = '<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>';
// Another Mac's Pylon, shown here, and that Mac can't be reached (src/there.js): what a page asks for by itself meanwhile fails
// without a word; only what was just clicked or sent says so.
let macOff = false, didAt = 0;
api.on('off', (d) => { macOff = !!(d && d.name); });
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { didAt = Date.now(); }, true);
const CALLS = new Set(); // on their way to Pylon
async function call(cmd, arg) {
  const p = api.invoke(cmd, arg);
  CALLS.add(p);
  try { return await p; } catch (e) { if (!macOff || Date.now() - didAt < 800) toast(String(e.message || e)); throw e; } finally { CALLS.delete(p); }
}
// Boxes that save when you leave them (a name, what it's for). Closing the page with one half
// typed counts as leaving it: Pylon waits for pylonLeave (src/tabs.js). pylonEdit: the page's own.
const SAVED_ON_LEAVING = '#cname, #about, #bname, [data-ws-name], [data-set-text], [data-model], #tTitle';
const savedOnLeaving = (t) => t && t.matches && t.matches(SAVED_ON_LEAVING);
document.addEventListener('input', (e) => { if (savedOnLeaving(e.target)) api.invoke('unsaved', true).catch(() => {}); });
document.addEventListener('focusout', (e) => { if (savedOnLeaving(e.target)) setTimeout(() => Promise.allSettled([...CALLS]).then(() => api.invoke('unsaved', false)).catch(() => {}), 0); });
window.pylonLeave = async () => {
  if (savedOnLeaving(document.activeElement)) document.activeElement.blur();
  if (window.pylonEdit) await window.pylonEdit();
  await Promise.allSettled([...CALLS]);
};
function applyPrefs(p) {
  if (!p) return;
  document.body.classList.toggle('small', p.uiText === 'small');
  document.body.classList.toggle('large', p.uiText === 'large');
}
api.invoke('prefs').then(applyPrefs);

// Scroll bars show only while scrolling (page.css): the element being scrolled is marked for a
// moment.
const scrollMarks = new Map();
document.addEventListener('scroll', (e) => {
  const el = e.target === document ? document.documentElement : e.target;
  if (!el || !el.classList) return;
  el.classList.add('scrolling');
  clearTimeout(scrollMarks.get(el));
  scrollMarks.set(el, setTimeout(() => el.classList.remove('scrolling'), 900));
}, true);
api.on('settings', () => api.invoke('prefs').then(applyPrefs));

document.addEventListener('click', (e) => { const a = e.target.closest('a[data-href]'); if (a) { e.preventDefault(); api.invoke('open', { url: a.dataset.href }); } });

// Pin or Unpin in the ⋯ of a note, a sheet or a design: first wherever files are listed.
async function pinChoice(kind, item) {
  const x = await call('shelf-key', { kind, item });
  return { id: 'pin', label: x.pin ? 'Unpin' : 'Pin', run: () => call('shelf-pin', { key: x.key, on: !x.pin }) };
}

// The panel's frame (docs/PANEL.md). Beside a task, a page has no header of its own: the panel draws
// one bar for it, from what the page says here, and passes back what was pressed. body.framed is set
// while it's in the panel, so its CSS can leave its own header out. As its own tab nothing changes.
//   Frame.set({ back, title, crumbs: [{ id, text }], meta, actions: [{ id, label | icon, title, primary, on, group, menu: [{ id, label } | { sep: true }] }] })
//   Frame.on((id) => …)        what was pressed: an action's, a menu item's or a crumb's id, or 'back'
//   Frame.framed               true while it's beside a task
const Frame = {
  framed: false, spec: null, fns: [],
  set(spec) { Frame.spec = spec; api.invoke('frame', spec).catch(() => {}); },
  on(fn) { Frame.fns.push(fn); },
  mark(on) {
    Frame.framed = !!on;
    document.documentElement.classList.toggle('framed', Frame.framed);
    if (document.body) document.body.classList.toggle('framed', Frame.framed);
  },
};
api.on('frame', (d) => {
  if (!d) return;
  if ('framed' in d) Frame.mark(d.framed);
  if (d.act) for (const fn of Frame.fns) fn(d.act);
});
api.invoke('framed').then((on) => Frame.mark(on)).catch(() => {});
document.addEventListener('DOMContentLoaded', () => Frame.mark(Frame.framed));

// Each agent and person in their own color, the same everywhere (a sheet's boxes, a note's chip).
const WHO_COLORS = ['#7A5AF8', '#E8572B', '#1E6FB8', '#C11574', '#1F8A5B', '#B7791F', '#0E7490', '#B42318'];
function whoColor(who) { let h = 0; for (const ch of String(who || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return WHO_COLORS[h % WHO_COLORS.length]; }

// Share: one card for every app. app: 'sheets' | 'notes'; ref: the sheet's file or the note's path.
// Who has it (here now or not), a link anyone can use to edit or view, and stopping or leaving.
const LINK_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M6.5 9.5l3-3M5 7.5l-1.3 1.3a2.4 2.4 0 003.4 3.4L8.5 11M11 8.5l1.3-1.3a2.4 2.4 0 00-3.4-3.4L7.5 5"/></svg>';
function sharePop(anchor, app, ref, title) {
  const old = document.querySelector('.spop');
  if (old) { old.close(); if (old.owner === anchor) return; }
  const m = document.createElement('section');
  m.className = 'spop';
  m.owner = anchor;
  m.setAttribute('aria-label', 'Share');
  const isApp = app === 'apps'; // an app: anyone with the link can install it, and gets its updates
  let as = isApp ? 'view' : 'edit', v = null;
  const person = (name, sub, right, here) => `<div class="sp-p"><span class="sp-av" style="background:${whoColor(name)}">${esc(String(name || '?').slice(0, 1).toUpperCase())}</span><div class="sp-n"><div>${esc(name)}</div>${sub ? `<div class="sp-s${here ? ' here' : ''}">${esc(sub)}</div>` : ''}</div><span class="sp-r">${esc(right)}</span></div>`;
  const role = (r) => (r === 'owner' ? 'Owner' : isApp ? 'Installed' : r === 'edit' ? 'Can edit' : r === 'view' ? 'Can view' : '');
  const linkRow = () => `<div class="sp-link">${LINK_ICON}<span class="grow">${isApp ? 'Anyone with the link can install it' : `Anyone with the link can <select class="sp-as" aria-label="Access"><option value="edit"${as === 'edit' ? ' selected' : ''}>edit</option><option value="view"${as === 'view' ? ' selected' : ''}>view</option></select>`}</span><button class="ui-button sm" data-sp="copy">Copy link</button></div>`;
  async function draw() {
    v = await call('share-get', { app, ref }).catch(() => null);
    if (!v) { m.close(); return; }
    let h = `<div class="sp-h">Share “${esc(v.title || title || '')}”</div>`;
    if (v.none) {
      if (!v.can) h += `<p class="sp-note">${esc(v.why)}</p>`;
      else h += linkRow();
    } else {
      const owner = v.role === 'owner';
      h += '<div class="sp-ps">';
      h += owner ? person(v.me + ' (you)', '', 'Owner') : person(v.from, (v.people.find((p) => p.role === 'owner') || {}).here ? 'Here now' : '', 'Owner', true);
      for (const p of v.people) if (p.role !== 'owner') h += person(p.name, p.here ? 'Here now' : '', role(p.role), true);
      if (!owner) h += person(v.me + ' (you)', '', role(v.role));
      h += '</div>';
      if (v.edit || owner) h += linkRow();
      h += `<div class="sp-foot">${v.offline ? '<span class="sp-off">Offline</span>' : v.full ? `<span class="sp-off">${esc(v.full)}</span>` : ''}<span class="grow"></span><button class="link bad" data-sp="stop">${owner ? 'Stop sharing' : 'Leave'}</button></div>`;
    }
    m.innerHTML = h;
  }
  m.close = () => { m.remove(); anchor.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', key, true); };
  const away = (e) => { if (!m.contains(e.target) && !anchor.contains(e.target)) m.close(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); m.close(); } };
  m.addEventListener('change', (e) => { if (e.target.classList.contains('sp-as')) as = e.target.value; });
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-sp]');
    if (!b) return;
    if (b.dataset.sp === 'copy') {
      b.disabled = true;
      try {
        if (v.none) { v = await call('share-start', { app, ref }); }
        await call('share-copy', { id: v.id, as });
        toast('Link copied');
        await draw();
      } finally { b.disabled = false; }
    } else if (b.dataset.sp === 'stop') {
      const owner = v.role === 'owner';
      const sure = owner
        ? await ui.confirm(isApp ? `Stop sharing ${v.title}?` : `Stop sharing “${v.title}”?`, isApp ? 'People who installed it keep it, without updates.' : 'Everyone else keeps the copy they have.', 'Stop sharing')
        : await ui.confirm(`Leave “${v.title}”?`, 'You keep your copy.', 'Leave');
      if (!sure) return;
      await call('share-stop', { id: v.id });
      await draw();
    }
  });
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = Math.round(r.bottom + 6) + 'px';
  m.style.left = Math.round(Math.max(8, Math.min(r.right - 340, innerWidth - 348))) + 'px';
  anchor.setAttribute('aria-expanded', 'true');
  document.addEventListener('mousedown', away, true);
  document.addEventListener('keydown', key, true);
  sharePop.live = () => { if (m.isConnected) draw(); };
  draw();
}
api.on('share', () => { if (sharePop.live) sharePop.live(); });
// "· Alex's" after a shared item's name, or a small mark on one you share.
function shareBadge(sh) {
  if (!sh) return '';
  return sh.owner ? `<span class="sbadge">· ${esc(sh.owner)}’s</span>` : `<span class="sbadge mine" title="Shared with ${sh.people} ${sh.people === 1 ? 'person' : 'people'}">Shared</span>`;
}

// Notes, Sheets, Files, Calendar, Designs and Dashboards show one workspace's: beside the title,
// which, and a click picks another (Pylon switches to it and opens the same app there).
(function wsPicker() {
  const k = location.host;
  if (!['notes', 'sheets', 'files', 'calendar', 'designs', 'dashboards', 'videos'].includes(k) || !api) return;
  let W = null;
  const mount = () => {
    const h = document.querySelector('.ui-page-head h1');
    if (!W || W.list.length < 2 || !h || h.parentNode.querySelector('.wspick, #pbBack')) return;
    const id = params.get('ws') || W.cur, w = W.list.find((x) => x.id === id);
    if (!w) return;
    const b = document.createElement('button');
    b.className = 'wspick'; b.dataset.align = 'start';
    b.title = 'Which workspace’s';
    b.setAttribute('aria-haspopup', 'menu');
    b.innerHTML = `${esc(w.name)}${CHEVRON}`;
    b.addEventListener('click', (e) => { e.stopPropagation(); popMenu(b, W.list.map((x) => ({ id: x.id, label: x.name, hint: x.id === id ? '✓' : '' })), (to) => { if (to !== id) call('ws-here', to); }); });
    const n = h.nextElementSibling;
    (n && (n.classList.contains('ui-count') || n.id === 'yr') ? n : h).after(b);
  };
  api.invoke('ws-list').then((r) => { W = r; mount(); new MutationObserver(mount).observe(document.body, { childList: true, subtree: true }); }).catch(() => {});
})();

// The one bar on an app's page (docs/DESIGN-SYSTEM.md, "Page bar"): back (inside an item), the name,
// one quiet line (who changed it, when; Saved), then Comment (C) and …. … only takes a thing out of
// Pylon or looks after it (Share, Export, Show in Finder, Archive): what's in it changes by asking.
const PB_ICON = {
  back: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>',
  comment: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z"/></svg>',
  search: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25 13.5 13.5"/></svg>',
  more: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/></svg>',
};
const PB_APP = { note: 'notes', design: 'designs', dashboard: 'dashboards', video: 'videos', file: 'files' }[location.host] || location.host;
// o: { back: true, app (whose icon, when not the page's), title, count, meta, comment: true, more: true, extra: '<html before Comment>' }
function pageBar(o) {
  return `<header class="ui-page-head pgbar">${o.back ? `<button class="ui-button ui-icon-button quiet back" id="pbBack" aria-label="Back">${PB_ICON.back}</button>` : ''}<img class="appi" src="app-${o.app || PB_APP}.svg" alt="" draggable="false"><h1 id="pbName">${esc(o.title || '')}</h1>${o.count ? `<span class="ui-count">${esc(o.count)}</span>` : ''}<span class="meta" id="pbMeta">${esc(o.meta || '')}</span><span class="ui-spacer"></span>${o.extra || ''}`
    + (o.comment === false ? '' : `<button class="ui-button quiet cbtn" id="comment" aria-pressed="false">${PB_ICON.comment}<span>Comment</span>${o.kbd === false ? '' : '<span class="ui-kbd">C</span>'}</button>`)
    + (o.more === false ? '' : `<button class="ui-button ui-icon-button quiet" id="pbMore" data-align="end" aria-label="More" aria-haspopup="menu" aria-expanded="false">${PB_ICON.more}</button>`) + '</header>';
}
const pbSearch = (q, words) => `<label class="ui-search">${PB_ICON.search}<input id="q" class="ui-field" type="search" placeholder="${esc(words)}" value="${esc(q)}" aria-label="${esc(words)}"></label>`;

// When, the same words in every app: just now, 5 min ago, 3 h ago, yesterday, Dec 18, Dec 18, 2025.
function whenAt(t) {
  if (!t) return '';
  const d = new Date(t), n = new Date(), s = (n - d) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  if (new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1).toDateString() === d.toDateString()) return 'yesterday';
  return d.toLocaleDateString('en-US', Object.assign({ month: 'short', day: 'numeric' }, d.getFullYear() === n.getFullYear() ? {} : { year: 'numeric' }));
}
// Who and when: "Assistant · 2 min ago".
const byAt = (by, t) => [by, whenAt(t)].filter(Boolean).join(' · ');

// A row in an app's list. o: { cls, attrs, icon, name, badge: '<html>', line, end: '<html at the
// right>', mark: fn (how words are written: the ones searched for marked) }
const appRow = (o) => { const w = o.mark || esc; return `<div class="irow${o.cls ? ' ' + o.cls : ''}" ${o.attrs || ''} role="button" tabindex="0">${o.icon || ''}<span class="nm"><b><span class="t">${w(o.name)}</span>${o.badge || ''}</b>${o.line ? `<small>${w(o.line)}</small>` : ''}</span><span class="st">${o.end || ''}</span></div>`; };
// One drawing for each kind of thing, in its app's color (.k-… in page.css); a file or a picture is gray.
const kindIcon = (k, d) => `<svg class="k-${k}" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const KIND_ICON = {
  note: kindIcon('note', '<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3M6 8.5h4M6 11h3"/>'),
  sheet: kindIcon('sheet', '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M6.5 6.5V13"/>'),
  folder: kindIcon('folder', '<path d="M2.5 4.5v8h11v-6.5H8L6.5 4.5z"/>'),
  design: kindIcon('design', '<path d="M4.5 4.5h7v7h-7zM4.5 1.75v1M11.5 1.75v1M4.5 13.25v1M11.5 13.25v1M1.75 4.5h1M1.75 11.5h1M13.25 4.5h1M13.25 11.5h1"/>'),
  video: kindIcon('video', '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M6.75 6v4L10 8z"/>'),
  dashboard: kindIcon('dashboard', '<path d="M3 13V8M6.33 13V4M9.67 13V6.5M13 13V3"/>'),
  event: kindIcon('file', '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v2.5M10.5 2v2.5"/>'),
  app: kindIcon('file', '<rect x="3" y="3" width="10" height="10" rx="2.5"/>'),
  picture: kindIcon('file', '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 11l3-3 3 3 2-2 2.5 2.5"/>'),
  doc: kindIcon('file', '<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/>'),
};
// Draws only what differs, the rest stays as it is (a card doesn't come in anew, selected text stays selected): for what
// changes all the time while an agent works, the conversation and what needs you.
// el._was: what was drawn, before anything on the page touched it, to compare with.
function patch(el, html) {
  if (el._html === html) return;
  const now = document.createElement('template');
  now.innerHTML = html;
  if (el._was) patchKids(el, el._was, now.content); else el.replaceChildren(now.content.cloneNode(true));
  el._html = html; el._was = now.content;
}
function patchKids(live, was, now) {
  const L = [...live.childNodes], W = [...was.childNodes], N = [...now.childNodes];
  if (L.length !== W.length) { live.replaceChildren(...N.map((n) => n.cloneNode(true))); return; }
  let a = 0, z = 0;
  while (a < W.length && a < N.length && W[a].isEqualNode(N[a])) a++;
  while (z < W.length - a && z < N.length - a && W[W.length - 1 - z].isEqualNode(N[N.length - 1 - z])) z++;
  const w = W.length - z, n = N.length - z, after = L[w] || null;
  for (let i = a; i < Math.max(w, n); i++) {
    if (i >= n) L[i].remove();
    else if (i >= w) live.insertBefore(N[i].cloneNode(true), after);
    else if (W[i].isEqualNode(N[i])) continue;
    else if (W[i].nodeType === 3 && N[i].nodeType === 3 && L[i].data === W[i].data && N[i].data.startsWith(W[i].data)) L[i].appendData(N[i].data.slice(W[i].data.length)); // (what's selected in it stays so)
    else if (W[i].nodeType === 1 && W[i].tagName !== 'BUTTON' && W[i].firstChild && N[i].nodeType === 1 && W[i].cloneNode(false).isEqualNode(N[i].cloneNode(false))) patchKids(L[i], W[i], N[i]);
    else L[i].replaceWith(N[i].cloneNode(true));
  }
}
// An app's list in its page (#main): the bar, and under it what scrolls, kept where it was when it's drawn again.
function putList(bar, html) {
  const was = document.querySelector('#main > .ilist'), top = was ? was.scrollTop : 0;
  $('main').innerHTML = `${bar}<div class="ilist">${html}</div>`;
  if (top) document.querySelector('#main > .ilist').scrollTop = top;
}
// Nothing here yet, in every app: a gray icon, a title, one line.
const emptyState = (icon, title, line) => `<div class="ui-empty">${icon}<h2>${esc(title)}</h2>${line ? `<p>${esc(line)}</p>` : ''}</div>`;
