'use strict';
// Something of someone else's agent, beside its conversation (browser://theirs/?t=<conversation>&k=<which>): its
// copy, to look at and comment on, or the line why it can't be seen. src/theirs.js says what's in one; src/main.js
// (theirsCommand) gets it. Nothing here can be typed in, and a design's artboards are shut in as in Designs.
const view = $('view'), TASK = params.get('t') || '', KEY = params.get('k') || '';
const S = { d: null, sig: '', err: '', tab: 0, want: 0, h: {}, go: params.get('b') || '' };
const ask = (op, a) => api.invoke('theirs', Object.assign({ op }, a)).catch((e) => { throw new Error(String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')); });
$('bar').outerHTML = pageBar({ title: '', app: 'agents' });
{ const i = document.querySelector('.pgbar .appi'); if (i) i.remove(); }
$('comment').hidden = $('pbMore').hidden = true;

const svg = (d) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MAC = svg('<rect x="2" y="2.5" width="12" height="8.5" rx="2"/><path d="M8 11v2.5M5.5 13.5h5"/>');
const PERSON = svg('<circle cx="8" cy="5.25" r="2.5"/><path d="M3 13.25c.4-2.6 2.4-4 5-4s4.6 1.4 5 4M2.5 2.5l11 11"/>');
const KIND = { dashboard: svg('<path d="M3 13V8M6.33 13V4M9.67 13V6.5M13 13V3"/>'), site: svg('<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c3.5 3.5 3.5 7.5 0 11M8 2.5c-3.5 3.5-3.5 7.5 0 11"/>') };
const iconOf = (d) => (d.state === 'over' ? PERSON : d.state === 'off' ? MAC : d.kind === 'site' && d.look && (d.look.icon || d.look.letter) ? chipOf(d.look, 20) : KIND[d.kind] || KIND_ICON[d.kind] || KIND_ICON.note);

/* ---------- The bar ---------- */
const clock = (t) => (new Date(t).toDateString() === new Date().toDateString() ? new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
const EXPORTS = {
  design: [['pdf', 'PDF'], ['png', 'PNG'], ['jpg', 'JPEG'], ['webp', 'WebP'], ['svg', 'SVG'], ['html', 'HTML']],
  note: [['pdf', 'PDF'], ['docx', 'Word'], ['md', 'Markdown'], ['html', 'web page']],
  sheet: [['xlsx', 'Excel'], ['csv', 'CSV'], ['tsv', 'TSV'], ['pdf', 'PDF']],
};
let bar = { on: false, label: 'Comment', key: 'C' };
const COMMENT = $('comment').querySelector('svg').outerHTML;
function header() {
  const d = S.d;
  if (!d) return;
  const seen = !d.line, menu = (seen && EXPORTS[d.kind]) || [];
  const meta = `${d.from}’s${d.off && d.state !== 'over' ? ` · Offline${seen ? `, from ${clock(d.got)}` : ''}` : seen && d.at ? ` · ${whenAt(d.at)}` : ''}`;
  document.title = d.name;
  $('pbName').textContent = d.name;
  $('pbMeta').textContent = meta;
  $('comment').hidden = !seen;
  $('comment').innerHTML = `${COMMENT}<span>${esc(bar.label)}</span> <span class="ui-kbd">${esc(bar.key)}</span>`;
  $('comment').setAttribute('aria-pressed', String(bar.on));
  $('pbMore').hidden = !menu.length;
  Frame.set({ title: d.name, meta, actions: [...(seen ? [{ id: 'comment', icon: 'comment', label: bar.label, key: bar.key, on: bar.on }] : []), ...(menu.length ? [{ id: 'more', icon: 'more', title: 'More', menu: menu.map(([id, l]) => ({ id: 'x:' + id, label: `Export as ${l}` })) }] : [])] });
}
async function exportAs(as) {
  try { const r = await ask('export', { as, sheet: S.d.table ? S.d.table.tabs[S.d.table.tab] : '' }); if (r && r.error) toast(r.error); else if (r && r.saved) toast('Exported'); } catch (e) { toast(e.message); }
}
Frame.on((id) => { if (id === 'comment') C.toggle(); else if (id.startsWith('x:')) exportAs(id.slice(2)); });
$('pbMore').onclick = () => popMenu($('pbMore'), (EXPORTS[S.d.kind] || []).map(([id, l]) => ({ id, label: `Export as ${l}` })), exportAs);
setInterval(header, 30000); // (how long ago)

/* ---------- What's in it ---------- */
function draw() {
  const d = S.d, at = view.scrollTop;
  view.className = `view ${d.line ? '' : d.kind}`;
  if (d.line) { view.innerHTML = `<div class="ui-empty">${iconOf(d)}<p>${esc(d.line)}</p></div>`; return; }
  if (d.kind === 'design') { boards(); return; }
  if (d.kind === 'note') {
    view.innerHTML = `<article class="doc">${d.html}</article>`;
    for (const i of view.querySelectorAll('i.tk')) { const c = document.createElement('input'); c.type = 'checkbox'; c.disabled = true; if (i.classList.contains('on')) c.setAttribute('checked', ''); i.replaceWith(c); }
  } else if (d.kind === 'sheet') sheet();
  else {
    view.innerHTML = d.tiles.length ? `<div id="grid" class="dgrid4">${d.tiles.map((t) => `<section class="ui-card tile w${t.w}${t.as === 'line' || t.as === 'bar' ? ' chart' : ''}${t.h ? ' sized' : ''}" style="grid-column:span ${t.w}${t.h ? `;grid-row:span ${t.h}` : ''}" data-part="${esc(t.id)}" data-label="${esc(t.title)}"><div class="th"><span class="tt">${esc(t.title)}</span></div>${body(t)}</section>`).join('')}</div>` : emptyState(KIND.dashboard, 'No tiles yet', '');
    fit();
  }
  view.scrollTop = at;
}
// A dashboard's tiles take the rows their content needs, as on its own page.
function fit() {
  if (!S.d || S.d.kind !== 'dashboard' || S.d.line) return;
  for (const el of view.querySelectorAll('.tile:not(.sized)')) { el.style.gridRow = 'span 1'; el.style.alignSelf = 'start'; el.style.gridRow = `span ${Math.max(1, Math.ceil((el.offsetHeight + 16) / 148 - 0.05))}`; el.style.alignSelf = ''; }
  drawCharts(S.d.tiles);
}
function sheet() {
  const t = S.d.table, r = new Set(t.right), b = new Set(t.bold), was = view.querySelector('.tsheet'), x = was ? [was.scrollLeft, was.scrollTop] : [0, 0];
  const col = (c) => { let s = ''; for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; };
  const row = (cells, i, tag) => `<tr${b.has(i) ? ' class="b"' : ''}>${cells.map((v, c) => `<${tag}${r.has(c) ? ' class="r"' : ''} data-part="${esc(`${t.tabs[t.tab]}!${col(c)}${i + 1}`)}" data-label="${col(c)}${i + 1}"${v.length > 40 ? ` title="${esc(v)}"` : ''}>${esc(v)}</${tag}>`).join('')}</tr>`;
  view.innerHTML = `<div class="tsheet"><table>${t.head ? `<thead>${row(t.rows[0], 0, 'th')}</thead>` : ''}<tbody>${t.rows.map((v, i) => (t.head && !i ? '' : row(v, i, 'td'))).join('')}</tbody></table>${t.of > t.rows.length ? `<div class="more"><button class="ui-button sm" id="rows">Show more rows</button></div>` : ''}</div>`
    + (t.tabs.length > 1 ? `<div class="ttabs">${t.tabs.map((n, i) => `<button class="ui-button quiet sm" data-tab="${i}" aria-pressed="${i === t.tab}">${esc(n)}</button>`).join('')}</div>` : '');
  view.querySelector('.tsheet').scrollTo(...x);
}

/* ---------- A design's artboards ---------- */
const boardEl = (id) => view.querySelector(`[data-b="${CSS.escape(id)}"]`);
const frameOf = (id) => { const b = boardEl(id); return b && b.querySelector('iframe'); };
const heightOf = (b) => b.h || S.h[b.id] || 600;
const scaleOf = (b) => Math.min(1, Math.max(120, view.clientWidth - 32) / b.w);
const srcOf = (b) => `board?t=${encodeURIComponent(TASK)}&k=${KEY}&b=${encodeURIComponent(b.id)}&v=${S.d.at}-${S.d.got}`;
function boards() {
  const l = S.d.boards;
  if (!l.length) { view.innerHTML = emptyState(KIND_ICON.design, 'No artboards yet', ''); return; }
  const same = [...view.querySelectorAll('[data-b]')].map((x) => x.dataset.b).join() === l.map((b) => b.id).join();
  if (!same) {
    view.innerHTML = `<div class="tboards">${l.map((b) => `<section class="tboard" data-b="${esc(b.id)}"><div class="bt"></div><div class="tframe"><iframe sandbox="allow-same-origin" tabindex="-1"></iframe></div></section>`).join('')}</div>`;
    for (const b of l) frameOf(b.id).addEventListener('load', () => measure(b.id));
  }
  for (const b of l) {
    const f = frameOf(b.id);
    boardEl(b.id).querySelector('.bt').textContent = b.title;
    f.title = b.title;
    if (f.getAttribute('src') !== srcOf(b)) f.src = srcOf(b);
  }
  sizes();
}
// One without a height of its own is as tall as what's in it.
function measure(id) {
  const b = S.d.boards && S.d.boards.find((x) => x.id === id), f = frameOf(id);
  let doc = null;
  try { doc = f.contentDocument; } catch (e) { /* loading */ }
  if (!b || !doc) return;
  if (!b.h) { f.style.height = '1px'; S.h[id] = Math.min(20000, Math.max(200, doc.documentElement.scrollHeight, Math.ceil(doc.documentElement.getBoundingClientRect().height))); }
  sizes();
}
function sizes() {
  if (!S.d || !S.d.boards || S.d.line) return;
  for (const b of S.d.boards) {
    const el = boardEl(b.id), k = scaleOf(b), h = heightOf(b);
    if (!el) continue;
    el.style.width = Math.round(b.w * k) + 'px';
    Object.assign(el.querySelector('.tframe').style, { height: Math.round(h * k) + 'px' });
    Object.assign(el.querySelector('iframe').style, { width: b.w + 'px', height: h + 'px', transform: `scale(${k})` });
  }
  if (S.go) {
    const q = S.go.trim().toLowerCase(), b = S.d.boards.find((x) => x.id === q) || S.d.boards.find((x) => x.title.toLowerCase() === q);
    if (b) boardEl(b.id).scrollIntoView({ block: 'start' });
    if (!b || b.h || S.h[b.id]) S.go = '';
  }
}
let rz = 0;
new ResizeObserver(() => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { sizes(); fit(); }); }).observe(view);

/* ---------- Comments (comment.js) ---------- */
const box = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height });
const round = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
const inFrame = (f, r) => { const a = f.getBoundingClientRect(), b = f.offsetWidth ? a.width / f.offsetWidth : 1; return { x: a.left + r.x * b, y: a.top + r.y * b, w: r.w * b, h: r.h * b }; };
const C = pylonComments({
  mount: () => document.body,
  area: () => { const r = view.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; },
  hit: (x, y) => {
    const el = C.under(x, y);
    if (!el || el === view || !view.contains(el)) return null;
    if (el.tagName === 'IFRAME') {
      const b = S.d.boards.find((z) => z.id === el.closest('[data-b]').dataset.b), a = el.getBoundingClientRect(), k = a.width / el.offsetWidth, doc = el.contentDocument, on = { board: b.id, boardTitle: b.title };
      const in_ = doc && doc.elementFromPoint((x - a.left) / k, (y - a.top) / k);
      if (!in_ || in_ === doc.body || in_ === doc.documentElement) return Object.assign(on, { anchor: { kind: 'board' }, rect: box(a), label: 'The whole artboard' });
      const r = box(in_.getBoundingClientRect());
      return Object.assign(on, { anchor: Object.assign({ kind: 'el', path: partPath(in_) }, round(r)), rect: inFrame(el, r), label: partName(in_) });
    }
    const p = el.closest('[data-part]') || (el.closest('.doc') !== el && el.closest('.doc') ? el : null);
    if (!p) return null;
    const r = box(p.getBoundingClientRect());
    return { anchor: Object.assign({ kind: 'el', path: p.dataset.part ? `[data-part="${CSS.escape(p.dataset.part)}"]` : partPath(p) }, round(r)), rect: r, label: p.dataset.label || partName(p) };
  },
  drag: () => null,
  rect: (it) => {
    const f = it.board ? frameOf(it.board) : null, a = it.anchor || {};
    if (it.board && !f) return null;
    if (f && a.kind === 'board') return box(f.getBoundingClientRect());
    let el = null;
    try { el = (f ? f.contentDocument : document).querySelector(a.path); } catch (e) { /* loading, or not there */ }
    return !el ? null : f ? inFrame(f, box(el.getBoundingClientRect())) : box(el.getBoundingClientRect());
  },
  call: (op, a) => (op === 'get' ? ask('comments') : ['draft', 'send'].includes(op) ? ask(op, a) : Promise.resolve(null)),
  say: (e) => toast(String((e && e.message) || e)),
  bar: (b) => { if (JSON.stringify(b) !== JSON.stringify(bar)) { bar = b; header(); } },
});

/* ---------- Kept up ---------- */
let going = null, again = false;
async function load() {
  if (going) { again = true; return going; }
  going = (async () => {
    do {
      again = false;
      try {
        const d = await ask('get', { tab: S.tab, want: S.want }), sig = JSON.stringify(Object.assign({}, d, { off: 0 }));
        S.d = d; S.err = '';
        header();
        if (sig !== S.sig) { S.sig = sig; draw(); C.get(); }
        if (d.line && C.mode) C.setMode(false);
      } catch (e) {
        if (!S.d || S.d.line) { S.sig = ''; if (S.d) { S.d = Object.assign({}, S.d, { state: '', line: e.message, off: false }); header(); } view.className = 'view'; view.innerHTML = `<div class="ui-empty">${KIND_ICON.note}<p>${esc(e.message)}</p><button class="ui-button" id="retry">Try again</button></div>`; }
      }
    } while (again);
  })().finally(() => { going = null; });
  return going;
}
api.on('theirs', (m) => { if (!m || m.t !== TASK || (m.k && m.k !== KEY)) return; if (m.go) { S.go = m.go; sizes(); } else load(); });
document.addEventListener('click', (e) => {
  const t = e.target, tab = t.closest('[data-tab]');
  if (t.closest('a')) { e.preventDefault(); return; } // (common.js opens a web address)
  if (tab) { S.tab = Number(tab.dataset.tab); S.want = 0; load(); } else if (t.closest('#rows')) { S.want = S.d.table.rows.length + 2000; load(); } else if (t.closest('#retry')) load(); else if (t.closest('#comment')) C.toggle();
});
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'c' && e.key !== 'C') || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || !S.d || S.d.line) return;
  if (e.target.closest && e.target.closest('input, textarea, select')) return;
  e.preventDefault(); C.toggle();
});
load();
