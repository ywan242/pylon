'use strict';
// A design in its tab: its artboards side by side, for looking at and leaving notes on. Agents
// draw the artboards (pyl designs write); people point at a part and say what to change, then send
// the notes to the agent. Nothing here edits an artboard.
const ITEM = params.get('d') || '';
const S = { d: null, notes: [], h: {}, zoom: 1, px: 0, py: 0, fit: true, mode: null, sel: null, draft: null, hot: null, sig: '', editing: null, showDone: false };
const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4];
const ZMIN = 0.1, ZMAX = 4;
const MORE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';
const canvas = $('canvas'), stage = $('stage');

const boardOf = (id) => S.d && S.d.boards.find((b) => b.id === id);
const boardEl = (id) => stage.querySelector(`.board[data-b="${CSS.escape(id)}"]`);
const docOf = (id) => { const f = boardEl(id) && boardEl(id).querySelector('iframe'); try { return f && f.contentDocument; } catch (e) { return null; } };
const heightOf = (b) => b.h || S.h[b.id] || 800;
const locked = () => !!(S.d && S.d.locked);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// What a part of an artboard is called, for the note and for the agent: “Post” button, heading, an image.
const KINDS = { a: 'link', button: 'button', img: 'image', svg: 'image', input: 'field', textarea: 'field', select: 'menu', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading', p: 'text', span: 'text', label: 'label', li: 'list item', ul: 'list', ol: 'list', nav: 'navigation', header: 'header', footer: 'footer', table: 'table', tr: 'row', td: 'cell', th: 'cell', aside: 'sidebar', section: 'section', form: 'form' };
function describe(el) {
  const tag = el.tagName.toLowerCase();
  const kind = KINDS[tag] || (el.closest('svg') ? 'image' : 'box');
  let name = el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('placeholder') || '';
  if (!name && kind !== 'box' && kind !== 'section' && kind !== 'list') name = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!name && kind === 'box') { const t = (el.textContent || '').replace(/\s+/g, ' ').trim(); if (t && t.length <= 40) name = t; }
  if (name.length > 40) name = name.slice(0, 38).trim() + '…';
  return name ? `“${name}” ${kind}` : kind === 'box' ? 'a box' : kind;
}
// A CSS path from the artboard's body, so the agent (and this page) can find the element again.
function pathOf(el) {
  const out = [];
  for (let e = el; e && e.tagName && e.tagName !== 'BODY' && e.tagName !== 'HTML'; e = e.parentElement) {
    if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { out.unshift('#' + e.id); return out.join(' > '); }
    const tag = e.tagName.toLowerCase();
    let i = 1;
    for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
    out.unshift(`${tag}:nth-of-type(${i})`);
  }
  return ['body'].concat(out).join(' > ');
}
// Where a note sits now: its element if it's still there, else where it was.
function rectOf(n) {
  const a = n.anchor || {}, b = boardOf(n.board);
  if (!b) return null;
  if (a.kind === 'el') {
    const doc = docOf(n.board);
    let el = null;
    try { el = doc && a.path ? doc.querySelector(a.path) : null; } catch (e) { el = null; }
    if (el) { const r = el.getBoundingClientRect(); if (r.width || r.height) return { x: r.left, y: r.top, w: r.width, h: r.height }; }
    return { x: a.x, y: a.y, w: a.w, h: a.h };
  }
  if (a.kind === 'area') return { x: a.x, y: a.y, w: a.w, h: a.h };
  return null;
}
function whereOf(n) {
  const a = n.anchor || {}, b = boardOf(n.board);
  const on = a.kind === 'el' ? (a.label || a.tag) : a.kind === 'area' ? 'An area' : 'The whole artboard';
  const cap = on.charAt(0).toUpperCase() + on.slice(1);
  return S.d.boards.length > 1 && b ? `${cap} · ${b.title}` : cap;
}

// The header, the artboards list, and the meta line.
function header() {
  const d = S.d;
  document.title = d.title;
  $('name').textContent = d.title;
  const by = d.by ? (d.by === 'You' ? 'edited by you' : d.by) : '';
  const meta = [`v${d.version}`, by, ago(d.at)].filter(Boolean).join(' · ');
  $('meta').innerHTML = esc(meta) + (d.taskName ? ` · <button class="link" data-act="task" title="Open the task">${esc(d.taskName)}</button>` : '');
  Frame.set({ title: d.title, meta, actions: [{ id: 'share', label: 'Share' }] });
  $('lock').hidden = !locked();
  $('lock').textContent = d.locked || '';
  $('tools').hidden = locked();
}
function side() {
  const d = S.d;
  let h = '<h2>Artboards</h2>';
  for (const b of d.boards) {
    const open = S.notes.filter((n) => n.board === b.id && n.state === 'open').length;
    const bits = [`<span>${b.w}</span>`];
    if (open) bits.push(`<span class="open">${plural(open, 'note')}</span>`);
    if (b.ok) bits.push('<span class="ok">Looks good</span>');
    h += `<button class="ab${S.sel === b.id ? ' on' : ''}" data-board="${esc(b.id)}"><span class="n">${esc(b.title)}</span><span class="s">${bits.join('')}</span></button>`;
  }
  if (!d.boards.length) h += '<p class="faint" style="padding:0 8px">None yet.</p>';
  $('side').innerHTML = h;
  const ok = boardOf(S.sel) && boardOf(S.sel).ok;
  const g = document.querySelector('[data-act="ok"]');
  g.classList.toggle('on', !!ok);
  g.textContent = ok ? '✓ Looks good' : 'Looks good';
  g.disabled = !boardOf(S.sel);
}

// The artboards, each its own page in a frame with no scripts. Built again only when the design
// changes; notes are drawn over them.
function boards() {
  const d = S.d;
  const sig = d.version + '|' + d.boards.map((b) => `${b.id}:${b.w}:${b.h}:${b.title}`).join(',');
  if (sig === S.sig) { for (const b of d.boards) { const t = boardEl(b.id); if (t) t.querySelector('.okb').hidden = !b.ok; } return; }
  S.sig = sig;
  S.h = {};
  if (!d.boards.length) { stage.innerHTML = '<div class="dmissing">No artboards yet. An agent adds them with pyl designs write.</div>'; layout(); return; }
  stage.innerHTML = d.boards.map((b) => `<section class="board${S.sel === b.id ? ' sel' : ''}" data-b="${esc(b.id)}">
    <div class="bt"><b>${esc(b.title)}</b><span>${b.w}${b.h ? ' × ' + b.h : ''}</span><span class="okb" ${b.ok ? '' : 'hidden'}>✓ Looks good</span></div>
    <div class="bframe" style="width:${b.w}px;height:${heightOf(b)}px"><iframe sandbox="allow-same-origin" tabindex="-1" title="${esc(b.title)}" src="board?d=${encodeURIComponent(ITEM)}&amp;b=${encodeURIComponent(b.id)}&amp;v=${d.version}"></iframe>
    <div class="ov"><div class="mk"></div></div></div></section>`).join('');
  for (const b of d.boards) {
    const f = boardEl(b.id).querySelector('iframe');
    f.addEventListener('load', () => {
      let doc = null;
      try { doc = f.contentDocument; } catch (e) { doc = null; }
      if (doc && !b.h) {
        // Measured in a short frame, so the page isn't stretched to fill the old height.
        f.parentElement.style.height = '1px';
        const h = Math.max(200, doc.documentElement.scrollHeight);
        S.h[b.id] = Math.min(h, 20000);
        f.parentElement.style.height = S.h[b.id] + 'px';
      }
      layout();
      marks();
    });
  }
  layout();
}
// The canvas: the stage is moved and scaled, not scrolled, so it pans freely in any direction.
// S.px, S.py: where the stage's top left sits in the canvas, in screen pixels.
const topPad = () => parseFloat(getComputedStyle(canvas).paddingTop) || 0;
function layout() {
  const z = S.zoom;
  if (S.fit) {
    const w = stage.offsetWidth;
    const fit = w ? Math.max(ZMIN, Math.min(1, (canvas.clientWidth - 8) / w)) : 1;
    S.zoom = Math.round(fit * 100) / 100;
    S.px = Math.max(0, (canvas.clientWidth - w * S.zoom) / 2);
    S.py = topPad();
  }
  place();
  $('pct').textContent = Math.round(S.zoom * 100) + '%';
  if (z !== S.zoom) placeComposer();
}
// Keeps some of the artboards in view, so they can't be panned away and lost.
function place() {
  const w = stage.offsetWidth * S.zoom, h = stage.offsetHeight * S.zoom;
  const kx = Math.min(w, canvas.clientWidth / 3), ky = Math.min(h, canvas.clientHeight / 3);
  S.px = Math.min(canvas.clientWidth - kx, Math.max(kx - w, S.px));
  S.py = Math.min(canvas.clientHeight - ky, Math.max(ky - h, S.py));
  stage.style.transform = `translate(${S.px}px, ${S.py}px) scale(${S.zoom})`;
  stage.style.setProperty('--iz', String(1 / S.zoom));
}
function setZoom(z, at) {
  const old = S.zoom;
  z = Math.max(ZMIN, Math.min(ZMAX, z));
  S.fit = false;
  const ax = at ? at.x : canvas.clientWidth / 2, ay = at ? at.y : canvas.clientHeight / 2;
  const wx = (ax - S.px) / old, wy = (ay - S.py) / old;
  S.zoom = Math.round(z * 1000) / 1000;
  S.px = ax - wx * S.zoom;
  S.py = ay - wy * S.zoom;
  layout();
}
function panBy(dx, dy, smooth) {
  S.fit = false;
  S.px += dx;
  S.py += dy;
  if (smooth) {
    stage.style.transition = 'transform 0.25s ease';
    setTimeout(() => { stage.style.transition = ''; }, 260);
  }
  place();
}

// Pins and marked areas over each artboard.
function marks() {
  if (!S.d) return;
  for (const b of S.d.boards) {
    const t = boardEl(b.id);
    if (!t) continue;
    const W = b.w;
    let h = '';
    for (const n of S.notes.filter((x) => x.board === b.id)) {
      if (n.state === 'done' && !S.showDone) continue;
      const r = rectOf(n);
      if (r && n.anchor.kind === 'area') h += `<div class="area${n.state === 'done' ? ' done' : ''}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></div>`;
      const x = r ? Math.min(r.x + r.w, W - 14) : W - 16, y = r ? Math.max(r.y, 14) : 16;
      h += `<div class="pin ${n.state}${S.hot === n.id ? ' hot' : ''}" data-note="${esc(n.id)}" style="left:${x}px;top:${y}px" title="${esc(n.text)}">${n.n}</div>`;
    }
    t.querySelector('.mk').innerHTML = h;
  }
}

// The feedback panel: notes to send, notes with the agent, and done ones with the agent's reply.
function feedSkeleton() {
  $('feed').innerHTML = `<div class="fh"><b>Feedback</b><span class="faint" id="fcount"></span></div><div class="list" id="nlist"></div>
    <div class="foot" id="foot"><textarea id="extra" placeholder="Anything else" aria-label="Anything else"></textarea>
    <button class="btn primary" id="send" data-act="send">Send</button><div class="to" id="to"></div></div>`;
}
function noteRow(n) {
  const mine = n.state === 'open';
  const body = S.editing === n.id
    ? `<textarea data-edit="${esc(n.id)}" aria-label="Note">${esc(n.text)}</textarea>`
    : `<div class="tx">${esc(n.text)}</div>`;
  const rp = n.reply && n.reply.text ? `<div class="rp"><b>${esc(n.reply.by || 'Agent')}:</b> ${esc(n.reply.text)}</div>` : '';
  const old = n.state === 'done' ? '' : (n.v && n.v < S.d.version ? ` · on v${n.v}` : '');
  return `<div class="note ${n.state}${S.hot === n.id ? ' hot' : ''}" data-note="${esc(n.id)}"><span class="num">${n.n}</span><div class="bd">
    <div class="on">${esc(whereOf(n))}${n.by && n.by !== 'You' && n.by !== S.d.me ? ' · ' + esc(n.by) : ''}${old}</div>${body}${rp}</div>
    ${locked() ? '' : `<button class="nm" data-nmenu="${esc(n.id)}" data-open="${mine ? 1 : 0}" aria-label="More" aria-haspopup="menu" aria-expanded="false">${MORE}</button>`}</div>`;
}
function feed() {
  if (!$('nlist')) feedSkeleton();
  const open = S.notes.filter((n) => n.state === 'open'), sent = S.notes.filter((n) => n.state === 'sent'), done = S.notes.filter((n) => n.state === 'done');
  $('fcount').textContent = open.length ? `${plural(open.length, 'note')}, not sent` : sent.length ? 'With the agent' : '';
  let h = '';
  if (!S.notes.length) h = `<div class="empty">${locked() ? 'No notes.' : 'Press <b>C</b> and click a part of an artboard to leave a note on it, or <b>M</b> and drag over an area.'}</div>`;
  h += open.map(noteRow).join('');
  if (sent.length) h += `<div class="grp">Sent${S.d.taskName ? ` to <button class="link" data-act="task">${esc(S.d.taskName)}</button>` : ''} · waiting</div>` + sent.map(noteRow).join('');
  if (done.length) h += `<div class="grp">Done · <button class="link" data-act="showdone">${S.showDone ? 'Hide on artboards' : 'Show on artboards'}</button></div>` + done.map(noteRow).join('');
  const list = $('nlist'), top = list.scrollTop;
  list.innerHTML = h;
  list.scrollTop = top;
  const ed = list.querySelector('textarea[data-edit]');
  if (ed && document.activeElement !== ed) { ed.focus(); ed.setSelectionRange(ed.value.length, ed.value.length); }
  $('foot').hidden = locked();
  sendButton();
}
function sendButton() {
  const open = S.notes.filter((n) => n.state === 'open').length, more = $('extra').value.trim();
  const b = $('send');
  b.disabled = !open && !more;
  b.textContent = open ? `Send ${plural(open, 'note')} to the agent` : 'Send to the agent';
  $('to').textContent = S.d.taskName ? `Goes to the task “${S.d.taskName}”` : 'Starts a new task';
}

// Leaving a note: Comment points at an element, Mark an area drags a box.
function setMode(m) {
  if (locked()) m = null;
  S.mode = S.mode === m ? null : m;
  document.body.classList.toggle('mode-comment', S.mode === 'comment');
  document.body.classList.toggle('mode-mark', S.mode === 'mark');
  for (const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === S.mode);
  const hint = $('hint');
  hint.hidden = !S.mode;
  hint.textContent = S.mode === 'comment' ? 'Click a part of an artboard · Esc to stop' : S.mode === 'mark' ? 'Drag over an area · Esc to stop' : '';
  if (!S.mode) clearHover();
}
function clearHover() { for (const e of stage.querySelectorAll('.ov .hl:not(.draft), .ov .tag, .ov .drag')) e.remove(); }
function pointIn(ov, e) { const r = ov.getBoundingClientRect(); return { x: (e.clientX - r.left) / S.zoom, y: (e.clientY - r.top) / S.zoom }; }
function hitAt(bid, p) {
  const doc = docOf(bid);
  if (!doc) return null;
  const el = doc.elementFromPoint(p.x, p.y);
  if (!el || el === doc.body || el === doc.documentElement) return null;
  return el;
}
function hover(ov, bid, e) {
  clearHover();
  const el = hitAt(bid, pointIn(ov, e));
  if (!el) return;
  const r = el.getBoundingClientRect();
  ov.insertAdjacentHTML('beforeend', `<div class="hl" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"></div><div class="tag" style="left:${r.left}px;top:${r.top - 3}px">${esc(describe(el))}</div>`);
}
function startDraft(bid, anchor) {
  S.draft = { board: bid, anchor, text: '' };
  S.sel = bid;
  for (const t of stage.querySelectorAll('.board')) t.classList.toggle('sel', t.dataset.b === bid);
  side();
  placeComposer(true);
}
function placeComposer(focus) {
  const old = stage.querySelector('.composer');
  const dr = S.draft;
  if (!dr) { if (old) old.remove(); stage.querySelectorAll('.ov .draft').forEach((e) => e.remove()); return; }
  const t = boardEl(dr.board), b = boardOf(dr.board);
  if (!t || !b) { S.draft = null; if (old) old.remove(); return; }
  const ov = t.querySelector('.ov');
  const a = dr.anchor;
  const num = S.notes.reduce((m, x) => Math.max(m, x.n || 0), 0) + 1;
  let c = old;
  if (!c || c.parentElement !== ov) {
    if (old) old.remove();
    c = document.createElement('div');
    c.className = 'composer';
    c.innerHTML = `<div class="on"><b>${num}</b> On ${esc(a.kind === 'el' ? a.label : a.kind === 'area' ? 'this area' : 'this artboard')}</div>
      <textarea aria-label="Note" placeholder="What should change?"></textarea>
      <div class="row"><button class="btn small quiet" data-act="cancel">Cancel</button><button class="btn small primary" data-act="add">Add note ↵</button></div>`;
    ov.appendChild(c);
    c.querySelector('textarea').value = dr.text;
  }
  stage.querySelectorAll('.ov .draft').forEach((e) => e.remove());
  if (a.kind === 'el') ov.insertAdjacentHTML('afterbegin', `<div class="hl draft" style="left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px"></div>`);
  if (a.kind === 'area') ov.insertAdjacentHTML('afterbegin', `<div class="area draft" style="left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px"></div>`);
  const cw = 280 / S.zoom;
  const x = Math.max(0, Math.min(a.kind === 'board' ? 16 : a.x, b.w - cw));
  const y = a.kind === 'board' ? 16 : a.y + a.h + 8 / S.zoom;
  c.style.left = x + 'px';
  c.style.top = y + 'px';
  if (focus) c.querySelector('textarea').focus();
}
function cancelDraft() { S.draft = null; placeComposer(); }
async function addNote() {
  const dr = S.draft;
  if (!dr) return;
  const text = (stage.querySelector('.composer textarea') || {}).value || '';
  if (!text.trim()) { stage.querySelector('.composer textarea').focus(); return; }
  const btn = stage.querySelector('.composer [data-act="add"]');
  if (btn) btn.disabled = true;
  try {
    await call('design-note-add', { item: ITEM, board: dr.board, anchor: dr.anchor, text });
    S.draft = null;
    placeComposer();
    await load();
  } catch (e) { if (btn) btn.disabled = false; }
}

// Mouse on an artboard while leaving a note.
let drag = null;
stage.addEventListener('mousemove', (e) => {
  if (S.mode !== 'comment' || drag || S.draft) return;
  const ov = e.target.closest('.ov');
  if (!ov || e.target.closest('.composer')) { clearHover(); return; }
  hover(ov, ov.closest('.board').dataset.b, e);
});
stage.addEventListener('mouseleave', () => { if (!drag) clearHover(); });
stage.addEventListener('mousedown', (e) => {
  const ov = e.target.closest('.ov');
  if (!ov || e.target.closest('.composer') || e.target.closest('.pin') || e.button !== 0) return;
  if (!S.mode) return;
  const bid = ov.closest('.board').dataset.b;
  e.preventDefault();
  if (S.draft) { const ta = stage.querySelector('.composer textarea'); if (ta && ta.value.trim()) { ta.focus(); return; } cancelDraft(); }
  if (S.mode === 'comment') {
    const p = pointIn(ov, e), el = hitAt(bid, p);
    clearHover();
    if (!el) { startDraft(bid, { kind: 'board' }); return; }
    const r = el.getBoundingClientRect();
    startDraft(bid, { kind: 'el', path: pathOf(el), tag: el.tagName.toLowerCase(), label: describe(el), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
  } else if (S.mode === 'mark') {
    const p = pointIn(ov, e);
    drag = { ov, bid, x0: p.x, y0: p.y, el: document.createElement('div') };
    drag.el.className = 'area drag';
    ov.appendChild(drag.el);
  }
});
window.addEventListener('mousemove', (e) => {
  if (!drag) return;
  const p = pointIn(drag.ov, e);
  const x = Math.min(p.x, drag.x0), y = Math.min(p.y, drag.y0), w = Math.abs(p.x - drag.x0), h = Math.abs(p.y - drag.y0);
  Object.assign(drag.el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  drag.r = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
});
window.addEventListener('mouseup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  d.el.remove();
  if (d.r && d.r.w >= 8 && d.r.h >= 8) startDraft(d.bid, Object.assign({ kind: 'area' }, d.r));
});
// Scroll pans; ⌘ or ctrl with scroll (and a trackpad pinch) zooms at the pointer.
canvas.addEventListener('wheel', (e) => {
  if (e.target.closest('.composer textarea')) return;
  e.preventDefault();
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
  let dx = e.deltaX * k, dy = e.deltaY * k;
  if (e.ctrlKey || e.metaKey) {
    const r = canvas.getBoundingClientRect();
    setZoom(S.zoom * Math.exp(-Math.max(-50, Math.min(50, dy)) * 0.01), { x: e.clientX - r.left, y: e.clientY - r.top });
    return;
  }
  if (e.shiftKey && !dx) { dx = dy; dy = 0; }
  panBy(-dx, -dy);
}, { passive: false });

// Drag to pan: hold space and drag, drag with the middle button, or drag when not leaving a note.
let pan = null, panned = false, space = false;
function setSpace(on) { space = on; document.body.classList.toggle('pan-ready', on); }
canvas.addEventListener('mousedown', (e) => {
  panned = false;
  if (e.target.closest('.composer, .pin')) return;
  const free = !S.mode && e.button === 0;
  if (!(space && e.button === 0) && e.button !== 1 && !free) return;
  e.preventDefault();
  e.stopPropagation();
  pan = { x: e.clientX, y: e.clientY, moved: false };
  if (space || e.button === 1) document.body.classList.add('panning');
}, true);
window.addEventListener('mousemove', (e) => {
  if (!pan) return;
  const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
  if (!pan.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
  if (!pan.moved) { pan.moved = true; document.body.classList.add('panning'); }
  pan.x = e.clientX; pan.y = e.clientY;
  panBy(dx, dy);
});
window.addEventListener('mouseup', () => {
  if (!pan) return;
  panned = pan.moved;
  pan = null;
  document.body.classList.remove('panning');
});
canvas.addEventListener('click', (e) => { if (panned) { e.stopPropagation(); panned = false; } }, true);
canvas.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
window.addEventListener('keyup', (e) => { if (e.code === 'Space') setSpace(false); });
window.addEventListener('blur', () => setSpace(false));
window.addEventListener('resize', () => { if (S.fit) layout(); });

function showNote(id, scroll) {
  S.hot = id;
  marks();
  for (const r of document.querySelectorAll('.note')) r.classList.toggle('hot', r.dataset.note === id);
  const n = S.notes.find((x) => x.id === id);
  if (!n) return;
  if (n.state === 'done' && !S.showDone) { S.showDone = true; marks(); feed(); }
  if (scroll === 'canvas') {
    const pin = stage.querySelector(`.pin[data-note="${CSS.escape(id)}"]`);
    if (pin) {
      const p = pin.getBoundingClientRect(), c = canvas.getBoundingClientRect();
      panBy(c.left + c.width / 2 - (p.left + p.width / 2), c.top + c.height / 2 - (p.top + p.height / 2), true);
    }
  } else {
    const row = document.querySelector(`.note[data-note="${CSS.escape(id)}"]`);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}
function selectBoard(id, scroll) {
  S.sel = id;
  for (const t of stage.querySelectorAll('.board')) t.classList.toggle('sel', t.dataset.b === id);
  side();
  const t = boardEl(id);
  if (scroll && t) panBy(40 - (S.px + t.offsetLeft * S.zoom), topPad() - S.py, true);
}
async function saveEdit(ta) {
  const id = ta.dataset.edit, text = ta.value.trim();
  S.editing = null;
  if (text) await call('design-note-set', { item: ITEM, id, text }).catch(() => {});
  load();
}

document.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.closest('#share')) { sharePop($('share'), 'designs', ITEM, S.d ? S.d.title : ''); return; }
  const z = t.closest('[data-zoom]');
  if (z) {
    const i = ZOOMS.findIndex((x) => x >= S.zoom - 0.001);
    if (z.dataset.zoom === 'fit') { S.fit = true; layout(); }
    else if (z.dataset.zoom === 'in') setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS[i] > S.zoom + 0.001 ? i : i + 1)] || 2);
    else setZoom(ZOOMS[Math.max(0, i - 1)] || 0.25);
    return;
  }
  const md = t.closest('[data-mode]');
  if (md) { setMode(md.dataset.mode); return; }
  const a = t.closest('[data-act]');
  if (a) {
    const act = a.dataset.act;
    if (act === 'task') call('design-task', S.d.task);
    else if (act === 'cancel') cancelDraft();
    else if (act === 'add') addNote();
    else if (act === 'showdone') { S.showDone = !S.showDone; marks(); feed(); }
    else if (act === 'ok' && S.sel) { const b = boardOf(S.sel); await call('design-ok', { item: ITEM, board: S.sel, ok: !(b && b.ok) }); load(); }
    else if (act === 'send') {
      a.disabled = true;
      try {
        const r = await call('design-send', { item: ITEM, text: $('extra').value });
        $('extra').value = '';
        toast(r && r.name ? `Sent to “${r.name}”` : 'Sent');
        await load();
      } catch (err) { a.disabled = false; }
    }
    return;
  }
  const nm = t.closest('[data-nmenu]');
  if (nm) {
    const id = nm.dataset.nmenu;
    const items = nm.dataset.open === '1' ? [{ id: 'edit', label: 'Edit' }, { id: 'del', label: 'Delete' }] : [{ id: 'del', label: 'Delete' }];
    popMenu(nm, items, async (k) => {
      if (k === 'edit') { S.editing = id; feed(); }
      else if (k === 'del') { await call('design-note-set', { item: ITEM, id, remove: true }); load(); }
    });
    return;
  }
  const pin = t.closest('.pin[data-note]');
  if (pin) { showNote(pin.dataset.note, 'feed'); return; }
  const row = t.closest('.note[data-note]');
  if (row && !t.closest('textarea')) { showNote(row.dataset.note, 'canvas'); return; }
  const ab = t.closest('[data-board]');
  if (ab) { selectBoard(ab.dataset.board, true); return; }
  const bt = t.closest('.board .bt');
  if (bt) selectBoard(bt.closest('.board').dataset.b, false);
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'extra') sendButton();
  if (e.target.closest('.composer') && S.draft) S.draft.text = e.target.value;
});
document.addEventListener('keydown', (e) => {
  const t = e.target;
  const typing = t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable;
  if (t.closest && t.closest('.composer') && t.tagName === 'TEXTAREA') {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); addNote(); }
    else if (e.key === 'Escape') { e.preventDefault(); cancelDraft(); }
    return;
  }
  if (t.dataset && t.dataset.edit) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); saveEdit(t); }
    else if (e.key === 'Escape') { e.preventDefault(); S.editing = null; feed(); }
    return;
  }
  if (t.id === 'extra' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('send').click(); return; }
  if (!typing && (e.metaKey || e.ctrlKey) && !e.altKey) {
    if (e.key === '=' || e.key === '+') { e.preventDefault(); document.querySelector('[data-zoom="in"]').click(); }
    else if (e.key === '-') { e.preventDefault(); document.querySelector('[data-zoom="out"]').click(); }
    else if (e.key === '0') { e.preventDefault(); setZoom(1); }
    return;
  }
  if (typing || e.altKey) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) setSpace(true); return; }
  if (e.shiftKey && e.code === 'Digit1') { e.preventDefault(); S.fit = true; layout(); return; }
  if (e.shiftKey && e.code === 'Digit0') { e.preventDefault(); setZoom(1); return; }
  if (e.key === 'Escape') { if (S.draft) cancelDraft(); else if (S.mode) setMode(null); else if (S.hot) { S.hot = null; marks(); feed(); } }
  else if (e.key === 'c' || e.key === 'C') { e.preventDefault(); setMode('comment'); }
  else if (e.key === 'm' || e.key === 'M') { e.preventDefault(); setMode('mark'); }
});
document.addEventListener('focusout', (e) => { if (e.target.dataset && e.target.dataset.edit && S.editing) saveEdit(e.target); });

Frame.on((id) => { if (id === 'share') sharePop($('share'), 'designs', ITEM, S.d ? S.d.title : ''); });

async function load() {
  const d = await call('design-get', ITEM).catch(() => null);
  if (!d) {
    S.d = null;
    document.title = 'Design';
    $('name').textContent = 'Not found';
    $('tools').hidden = true;
    stage.innerHTML = '<div class="dmissing">This design isn’t here any more.</div>';
    $('feed').innerHTML = '';
    $('side').innerHTML = '';
    S.sig = '';
    return;
  }
  S.d = d;
  S.notes = d.notes || [];
  if (!boardOf(S.sel)) S.sel = d.boards[0] ? d.boards[0].id : null;
  if (S.draft && !boardOf(S.draft.board)) S.draft = null;
  if (locked() && S.mode) setMode(null);
  header();
  side();
  boards();
  marks();
  feed();
  placeComposer();
}
let soon = null;
const later = () => { clearTimeout(soon); soon = setTimeout(load, 120); };
api.on('designs', (ev) => { if (!ev || !ev.item || ev.item === ITEM) later(); });
api.on('share', later);
setInterval(() => { if (document.visibilityState === 'visible' && S.d) header(); }, 60000);
load();
