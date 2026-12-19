'use strict';
// Shared by Pylon's pages. Everything goes through window.browser, which only these pages get.
const api = window.browser;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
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
const CHEVRON = '<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>';
const CALLS = new Set(); // on their way to Pylon
async function call(cmd, arg) {
  const p = api.invoke(cmd, arg);
  CALLS.add(p);
  try { return await p; } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method 'page': (Error: )?/, '')); throw e; } finally { CALLS.delete(p); }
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

// A Markdown table: | a | b | rows, the second a |---|:--:| line that also sets each column's
// alignment. A header row with nothing in it (agents write | | | for a two-column list) is left out.
const TABLE_ROW = /^\s*\|.*\|\s*$/, TABLE_SEP = /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-*:?\s*\|?\s*$/;
function mdTable(lines, inline) {
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  const head = cells(lines[0]);
  const align = cells(lines[1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''));
  // A short cell (a number, a name) stays on one line, a long one wraps at a readable width; what
  // doesn't fit then scrolls sideways (pyl.css).
  const size = (c) => { const n = c.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '').length; return n <= 24 ? ' class="short"' : n > 48 ? ' class="long"' : ''; };
  const td = (tag, c, i) => `<${tag}${tag === 'td' ? size(c) : ''}${align[i] ? ` style="text-align:${align[i]}"` : ''}>${inline(c)}</${tag}>`;
  const rows = lines.slice(2).map(cells);
  const thead = head.some((c) => c) ? `<thead><tr>${head.map((c, i) => td('th', c, i)).join('')}</tr></thead>` : '';
  return `<div class="mdtable"><table>${thead}<tbody>${rows.map((r) => `<tr>${head.map((_, i) => td('td', r[i] || '', i)).join('')}</tr>`).join('')}</tbody></table></div>`;
}
// A little Markdown for agents' answers: paragraphs, lists, **bold**, `code`, code blocks, links, tables.
function md(text) {
  const blocks = String(text || '').split(/```/);
  return blocks.map((b, i) => {
    // A shell block is marked, so the task page can offer to run it.
    if (i % 2) return `<pre class="mdpre"${/^(sh|bash|zsh|shell|console)\n/i.test(b) ? ' data-sh' : ''}>${esc(b.replace(/^\w*\n/, ''))}</pre>`;
    const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" data-href="$2">$1</a>')
      .replace(/\[([^\]]+)\]\(design:([^)]+)\)/g, '<a href="#" data-dlink="$2">$1</a>'); // an artboard (design-link)
    return b.split(/\n{2,}/).map((para) => {
      const lines = para.split('\n').filter((l) => l.trim());
      if (!lines.length) return '';
      // Tables, with any lines around them rendered as usual.
      const t = lines.findIndex((l, j) => TABLE_ROW.test(l) && lines[j + 1] && TABLE_SEP.test(lines[j + 1]));
      if (t >= 0) {
        let end = t + 2;
        while (end < lines.length && TABLE_ROW.test(lines[end])) end++;
        const around = (ls) => (ls.length ? md(ls.join('\n')) : '');
        return around(lines.slice(0, t)) + mdTable(lines.slice(t, end), inline) + around(lines.slice(end));
      }
      // An indented line under an item is the rest of it.
      const ITEM = /^\s*([-*]|\d+\.)\s+/;
      for (let j = 1; j < lines.length; j++) if (ITEM.test(lines[j - 1]) && /^\s{2,}/.test(lines[j]) && !ITEM.test(lines[j])) { lines[j - 1] += ' ' + lines[j].trim(); lines.splice(j--, 1); }
      if (lines.every((l) => ITEM.test(l))) {
        const ol = /^\s*\d+\./.test(lines[0]);
        const from = ol ? Number(/\d+/.exec(lines[0])[0]) : 1; // numbered as written: a list may go on from an earlier one
        return `<${ol ? 'ol' : 'ul'}${from !== 1 ? ` start="${from}"` : ''}>${lines.map((l) => `<li>${inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ''))}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`;
      }
      // A list right under its line of text, with no blank line between (not a year or a signature).
      const li = lines.findIndex((l) => ITEM.test(l));
      if (li > 0 && lines.slice(li).every((l) => ITEM.test(l)) && /^\s*([-*]|1\.)\s/.test(lines[li]) && (lines.length - li > 1 || /[:*]\s*$/.test(lines[li - 1]))) return md(lines.slice(0, li).join('\n')) + md(lines.slice(li).join('\n'));
      if (/^#{1,4}\s/.test(lines[0])) return `<p><b>${inline(lines[0].replace(/^#+\s*/, ''))}</b>${lines.length > 1 ? '<br>' + lines.slice(1).map(inline).join('<br>') : ''}</p>`;
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    }).join('');
  }).join('');
}
document.addEventListener('click', (e) => { const a = e.target.closest('a[data-href]'); if (a) { e.preventDefault(); api.invoke('open', { url: a.dataset.href }); } });

// Triggers ("when this happens, do that"), on a connection's or app's page: the same section for
// every one. Agents add them (each asks you); here you turn them off, run one, or remove it.
function triggersSection(d) {
  if (!d) return '';
  const head = `<div class="ui-section-head"><h2>Triggers</h2>${d.list.length ? `<span class="ui-count">${d.list.length}</span>` : ''}</div>`;
  if (!d.list.length) return `<section class="ui-section trigs">${head}<div class="ui-hint">None yet. Ask an agent in a task to add one.</div></section>`;
  const row = (t) => {
    const last = t.last ? `${t.last.ok ? '' : '<span class="bad">Failed · </span>'}${esc(ago(t.last.at))}${t.last.result ? ` · ${esc(t.last.result.slice(0, 90))}` : ''}` : t.next ? `Next: ${esc(new Date(t.next).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}` : 'Not run yet';
    return `<div class="trow${t.on ? '' : ' off'}"><button class="ui-switch${t.on ? ' on' : ''}" data-trig-on="${esc(t.id)}" role="switch" aria-checked="${t.on}" aria-label="${t.on ? 'Turn off' : 'Turn on'}"></button>
      <div class="grow"><div class="tw"><b>${esc(t.whenWords[0].toUpperCase() + t.whenWords.slice(1))}${t.ifWords ? `, if ${esc(t.ifWords)}` : ''}</b> → ${esc(t.doWords)}</div><div class="ui-hint tl">${last}</div></div>
      <button class="ui-button quiet sm" data-trig-run="${esc(t.id)}">Run now</button><button class="ui-button quiet sm" data-trig-rm="${esc(t.id)}">Remove</button></div>`;
  };
  return `<section class="ui-section trigs">${head}<div class="ui-rows">${d.list.map(row).join('')}</div></section>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-trig-on], [data-trig-run], [data-trig-rm]');
  if (!b) return;
  if (b.dataset.trigOn) call('trigger-set', { id: b.dataset.trigOn, on: !b.classList.contains('on') });
  else if (b.dataset.trigRun) { b.disabled = true; b.textContent = 'Running…'; call('trigger-run', b.dataset.trigRun).then((r) => toast(r && r.ok ? (r.result || 'Ran') : (r && r.result) || 'Didn’t run')).finally(() => { b.disabled = false; b.textContent = 'Run now'; }); }
  else if (b.dataset.trigRm) { if (await ui.confirm('Remove this trigger?', 'Its agent won’t run on it again.', 'Remove')) call('trigger-remove', b.dataset.trigRm); }
});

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
  const linkRow = () => `<div class="sp-link">${LINK_ICON}<span class="grow">${isApp ? 'Anyone with the link can install it' : `Anyone with the link can <select class="sp-as" aria-label="Access"><option value="edit"${as === 'edit' ? ' selected' : ''}>edit</option><option value="view"${as === 'view' ? ' selected' : ''}>view</option></select>`}</span><button class="btn small" data-sp="copy">Copy link</button></div>`;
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
      h += `<div class="sp-foot">${v.offline ? '<span class="sp-off">Offline</span>' : ''}<span class="grow"></span><button class="link bad" data-sp="stop">${owner ? 'Stop sharing' : 'Leave'}</button></div>`;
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
  if (!['notes', 'sheets', 'files', 'calendar', 'designs', 'dashboards'].includes(k) || !api) return;
  let W = null;
  const mount = () => {
    const h = document.querySelector('.ui-page-head h1');
    if (!W || W.list.length < 2 || !h || h.parentNode.querySelector('.wspick')) return;
    const id = params.get('ws') || W.cur, w = W.list.find((x) => x.id === id);
    if (!w) return;
    const b = document.createElement('button');
    b.className = 'wspick'; b.dataset.align = 'start';
    b.title = 'Which workspace’s';
    b.setAttribute('aria-haspopup', 'menu');
    b.innerHTML = `${esc(w.name)}${CHEVRON}`;
    b.addEventListener('click', (e) => { e.stopPropagation(); popMenu(b, W.list.map((x) => ({ id: x.id, label: x.name, hint: x.id === id ? '✓' : '' })), (to) => { if (to !== id) call('ws-here', to); }); });
    const n = h.nextElementSibling;
    (n && n.classList.contains('ui-count') ? n : h).after(b);
  };
  api.invoke('ws-list').then((r) => { W = r; mount(); new MutationObserver(mount).observe(document.body, { childList: true, subtree: true }); }).catch(() => {});
})();
