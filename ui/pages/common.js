'use strict';
// Shared by Pylon's pages. Everything goes through window.browser, which only these pages get.
const api = window.browser;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ago = (t) => { if (!t) return 'never'; const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const params = new URLSearchParams(location.search);
const STATUS = { running: 'Working', needs: 'Needs you', done: 'Done', failed: 'Failed', stopped: 'Stopped', new: 'New' };
const chipOf = (c, size) => (c && c.icon ? `<span class="chip fav"${size ? ` style="width:${size}px;height:${size}px;border-radius:${Math.round(size / 4)}px"` : ''}><img src="${esc(c.icon)}" alt=""></span>` : c ? `<span class="chip" style="background:${esc(c.color)};color:${esc(c.fg || '#fff')}${size ? `;width:${size}px;height:${size}px;border-radius:${Math.round(size / 4)}px;font-size:${Math.round(size * 0.45)}px` : ''}">${esc(c.letter)}</span>` : '');

function toast(text) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 2400);
}
// A small menu under a button (Export ▾): items are { id, label, hint } or { sep: true }; pick(id) on
// a click. Closes on a click elsewhere or esc.
function popMenu(anchor, items, pick) {
  const old = document.querySelector('.pmenu');
  if (old) { old.remove(); if (old.owner === anchor) return; }
  const m = document.createElement('div');
  m.className = 'pmenu';
  m.setAttribute('role', 'menu');
  m.owner = anchor;
  m.innerHTML = items.map((x) => (x.sep ? '<hr>' : `<button role="menuitem" data-pm="${esc(x.id)}">${esc(x.label)}${x.hint ? `<span>${esc(x.hint)}</span>` : ''}</button>`)).join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = Math.round(r.bottom + 4) + 'px';
  m.style.left = Math.round(Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8))) + 'px';
  anchor.setAttribute('aria-expanded', 'true');
  const close = () => { m.remove(); anchor.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', key, true); };
  const away = (e) => { if (!m.contains(e.target) && !anchor.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('mousedown', away, true);
  document.addEventListener('keydown', key, true);
  m.addEventListener('click', (e) => { const b = e.target.closest('[data-pm]'); if (!b) return; close(); pick(b.dataset.pm); });
}
const CHEVRON = '<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>';
async function call(cmd, arg) {
  try { return await api.invoke(cmd, arg); } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method 'page': (Error: )?/, '')); throw e; }
}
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
  const td = (tag, c, i) => `<${tag}${align[i] ? ` style="text-align:${align[i]}"` : ''}>${inline(c)}</${tag}>`;
  const rows = lines.slice(2).map(cells);
  const thead = head.some((c) => c) ? `<thead><tr>${head.map((c, i) => td('th', c, i)).join('')}</tr></thead>` : '';
  return `<div class="mdtable"><table>${thead}<tbody>${rows.map((r) => `<tr>${head.map((_, i) => td('td', r[i] || '', i)).join('')}</tr>`).join('')}</tbody></table></div>`;
}
// A little Markdown for agents' answers: paragraphs, lists, **bold**, `code`, code blocks, links, tables.
function md(text) {
  const blocks = String(text || '').split(/```/);
  return blocks.map((b, i) => {
    if (i % 2) return `<pre class="mdpre">${esc(b.replace(/^\w*\n/, ''))}</pre>`;
    const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" data-href="$2">$1</a>');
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
      if (lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l))) {
        const ol = /^\s*\d+\./.test(lines[0]);
        return `<${ol ? 'ol' : 'ul'}>${lines.map((l) => `<li>${inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ''))}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`;
      }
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
  const head = `<div class="shead"><h2>Triggers</h2>${d.list.length ? `<span class="faint">${d.list.length}</span>` : ''}</div>`;
  if (!d.list.length) return `<section class="sec trigs">${head}<div class="box pad faint">None yet. Ask an agent in a task, like “every Monday at 9:00, …”${d.events.length ? ` or “when a ${d.events[0].split('.')[0]} is ${(d.events[0].split('.')[1] || d.events[0]).replace(/_/g, ' ')}, …”` : ''}.</div></section>`;
  const row = (t) => {
    const last = t.last ? `${t.last.ok ? '' : '<span class="bad">Failed · </span>'}${esc(ago(t.last.at))}${t.last.result ? ` · ${esc(t.last.result.slice(0, 90))}` : ''}` : t.next ? `Next: ${esc(new Date(t.next).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}` : 'Not run yet';
    return `<div class="trow${t.on ? '' : ' off'}"><button class="switch${t.on ? ' on' : ''}" data-trig-on="${esc(t.id)}" role="switch" aria-checked="${t.on}" aria-label="${t.on ? 'Turn off' : 'Turn on'}"></button>
      <div class="grow"><div class="tw"><b>${esc(t.whenWords[0].toUpperCase() + t.whenWords.slice(1))}${t.ifWords ? `, if ${esc(t.ifWords)}` : ''}</b> → ${esc(t.doWords)}</div><div class="faint tl">${last}</div></div>
      <button class="btn small quiet" data-trig-run="${esc(t.id)}">Run now</button><button class="btn small quiet" data-trig-rm="${esc(t.id)}">Remove</button></div>`;
  };
  return `<section class="sec trigs">${head}<div class="box">${d.list.map(row).join('')}</div></section>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-trig-on], [data-trig-run], [data-trig-rm]');
  if (!b) return;
  if (b.dataset.trigOn) call('trigger-set', { id: b.dataset.trigOn, on: !b.classList.contains('on') });
  else if (b.dataset.trigRun) { b.disabled = true; b.textContent = 'Running…'; call('trigger-run', b.dataset.trigRun).then((r) => toast(r && r.ok ? (r.result || 'Ran') : (r && r.result) || 'Didn’t run')).finally(() => { b.disabled = false; b.textContent = 'Run now'; }); }
  else if (b.dataset.trigRm) { if (b.dataset.sure) call('trigger-remove', b.dataset.trigRm); else { b.dataset.sure = '1'; b.textContent = 'Remove?'; } }
});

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
