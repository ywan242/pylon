'use strict';
// Comment (docs/COMMENTS.md): point at parts of a page and write; what you wrote goes as one message
// to the agent that made it. The same box, pins and picker on a design, a dashboard and an app's
// page: design.js and dashboard.js call pylonComments themselves. Over an app's page the box, the
// picker and Send are in a view of Pylon's own (comment.html, comment-over.js), as an app could type
// and press Enter in its own page; the page itself shows only numbered pins, and says where its
// parts are (the end of this file, run in the world its preload has).
//
// o: { mount (where its element goes), area() (the screen rect it may draw in), hit(x, y) → { anchor,
//   rect, label, board, boardTitle } | null (or a promise of it), drag(x0, y0, x1, y1) → the same, or null where areas
//   aren't a thing, rect(item, box) → the part's screen rect now (bare: its words only on pointing), or null (box: for the one being written, also where it's nearest to when out of sight), call(op, args), bar({ on, label,
//   key }), on(item | null) (the one being written, or pointed at in its conversation), pans (the page under it takes the scroll wheel itself), wheel(e) (it's scrolled elsewhere),
//   apart (its marks aren't in the page's picture), write(draft) (a draft is written on elsewhere) }
// What a part is called: “Buy now button”, “Text “Free delivery””, an image.
const PART_KINDS = { a: 'link', button: 'button', img: 'image', svg: 'image', canvas: 'canvas', input: 'field', textarea: 'field', select: 'menu', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading', p: 'text', span: 'text', b: 'text', strong: 'text', small: 'text', label: 'label', li: 'list item', ul: 'list', ol: 'list', nav: 'navigation', header: 'header', footer: 'footer', table: 'table', tr: 'row', td: 'cell', th: 'cell', aside: 'sidebar', section: 'section', form: 'form', dialog: 'dialog' };
function partName(el) {
  const kind = PART_KINDS[el.tagName.toLowerCase()] || (el.closest('svg') ? 'image' : 'box');
  const words = (el.textContent || '').replace(/\s+/g, ' ').trim();
  let name = el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('placeholder') || '';
  if (!name && (!['box', 'section', 'list', 'form', 'table'].includes(kind) || (kind === 'box' && words.length <= 40))) name = words;
  if (name.length > 40) name = name.slice(0, 38).trim() + '…';
  const Kind = kind[0].toUpperCase() + kind.slice(1);
  if (!name) return Kind;
  return ['link', 'button', 'heading', 'field', 'menu', 'image', 'label'].includes(kind) ? `${name} ${kind}` : `${Kind} “${name}”`;
}
// A CSS path from the page's body, so the agent (and the page) can find the part again.
function partPath(el) {
  const out = [];
  for (let e = el; e && e.tagName && e.tagName !== 'BODY' && e.tagName !== 'HTML'; e = e.parentElement) {
    if (e.id && /^[A-Za-z][\w-]*$/.test(e.id) && e.ownerDocument.querySelectorAll('#' + e.id).length === 1) { out.unshift('#' + e.id); return out.join(' > '); }
    const tag = e.tagName.toLowerCase();
    let i = 1, more = false;
    for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
    for (let s = e.nextElementSibling; s && !more; s = s.nextElementSibling) more = s.tagName === e.tagName;
    out.unshift(i > 1 || more ? `${tag}:nth-of-type(${i})` : tag);
  }
  return ['body'].concat(out).join(' > ');
}
// Scrolls what's under the mouse, as the wheel would.
function scrollUnder(el, dx, dy) {
  for (; el; el = el.parentElement) {
    const s = getComputedStyle(el), root = el === document.scrollingElement;
    const y = el.scrollHeight > el.clientHeight + 1 && (root || /auto|scroll/.test(s.overflowY)), x = el.scrollWidth > el.clientWidth + 1 && (root || /auto|scroll/.test(s.overflowX));
    if ((y && dy) || (x && dx)) { el.scrollBy(dx, dy); return true; }
  }
  return false;
}
function pylonComments(o) {
  const S = { mode: false, drafts: [], pins: [], to: null, agents: [], next: 1, cur: null, menu: false, point: '', sending: false, only: false, err: '', seen: new Map() };
  const esc = (t) => String(t === undefined || t === null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const CHEV = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6.25 8 9.75l3.5-3.5"/></svg>';
  const UP = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M4 7.5l4-4 4 4"/></svg>';
  const TICK = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.3l2.4 2.4 4.6-5.2"/></svg>';
  const PLUS = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
  // A plain element: a custom one's name could be taken by an app's page, which then gets its root.
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483600;pointer-events:none;display:block;margin:0;padding:0;border:0;overflow:hidden';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    * { box-sizing: border-box; }
    #hover, #pins, #boxes { font: 13px/1.5 var(--font, -apple-system, system-ui, sans-serif); color: var(--text); -webkit-font-smoothing: antialiased; text-align: left; letter-spacing: normal; }
    button { font: inherit; color: inherit; border: 0; background: none; padding: 0; margin: 0; cursor: default; }
    [hidden] { display: none !important; }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .layer { position: absolute; inset: 0; pointer-events: auto; cursor: crosshair; }
    .part, .tag, .pin, .said { position: absolute; left: 0; top: 0; pointer-events: none; }
    .part { border-radius: 5px; box-shadow: 0 0 0 1.5px var(--accent); }
    .part.wait { box-shadow: 0 0 0 1px var(--accent); opacity: .7; } .part.hover { background: var(--accent-soft); }
    .tag { background: var(--accent); color: var(--bg); font-size: 11px; line-height: 16px; padding: 0 6px; border-radius: 4px; white-space: nowrap; max-width: 280px; overflow: hidden; text-overflow: ellipsis; }
    .pin { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font: var(--w-title, 500) 11px/1 var(--font, system-ui); font-variant-numeric: tabular-nums; background: var(--bg); color: var(--text-dim); box-shadow: 0 0 0 1px var(--line-strong), 0 1px 3px rgba(16,17,20,.16); pointer-events: auto; transition: opacity 160ms; }
    .pin::after { content: ''; position: absolute; inset: -5px; border-radius: 50%; }
    .pin.draft { color: var(--accent-text); box-shadow: 0 0 0 1.5px var(--accent), 0 1px 3px rgba(16,17,20,.16); }
    .pin.working { color: var(--text); box-shadow: 0 0 0 2px var(--agent), 0 1px 3px rgba(16,17,20,.16); }
    .pin.needs { background: var(--agent); color: var(--bg); box-shadow: 0 0 0 2px var(--bg); }
    .pin.done { background: var(--accent); color: var(--bg); box-shadow: 0 0 0 2px var(--bg); } .pin.failed { background: var(--bad); color: var(--bg); box-shadow: 0 0 0 2px var(--bg); }
    .pin.hot { outline: 2px solid var(--text); outline-offset: 3px; } .pin.leaving { opacity: 0; }
    .said { height: 24px; line-height: 24px; max-width: 220px; overflow: hidden; text-overflow: ellipsis; padding: 0 8px; border-radius: 6px; background: var(--bg-raised); box-shadow: var(--e-1); font-size: 12px; color: var(--text-dim); white-space: nowrap; }
    .box { position: absolute; width: 320px; max-width: calc(100% - 16px); border-radius: 12px; background: var(--bg-raised); box-shadow: var(--e-2); pointer-events: auto; }
    .box textarea { display: block; width: 100%; min-height: 52px; max-height: 180px; padding: 12px 14px 4px; border: 0; outline: 0; background: none; resize: none; font: 13px/20px var(--font, system-ui); color: var(--text); }
    .box textarea::placeholder { color: var(--text-faint); }
    .ft { display: flex; align-items: center; gap: 6px; padding: 4px 8px 8px; }
    .to { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 6px; border-radius: 6px; font-size: 12px; color: var(--text-dim); min-width: 0; }
    .to:enabled:hover { background: var(--hover); } .to.open { background: var(--pressed); } .to b { font-weight: var(--w-label, 450); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .to svg { color: var(--text-faint); flex: none; }
    .mark { width: 18px; height: 18px; flex: none; border-radius: 5px; box-shadow: inset 0 0 0 1px var(--line-strong); background: var(--bg); color: var(--text-dim); display: grid; place-items: center; font: 600 10px/1 var(--font, system-ui); }
    .send { margin-left: auto; flex: none; height: 28px; min-width: 28px; border-radius: 14px; display: inline-flex; align-items: center; justify-content: center; gap: 4px; background: var(--solid); color: var(--on-solid); font: var(--w-label, 450) 12px/1 var(--font, system-ui); }
    .send.n { padding: 0 8px 0 11px; } .send:disabled { opacity: .3; }
    .err { padding: 0 14px 10px; font-size: 12px; line-height: 16px; color: var(--bad); }
    .menu { position: absolute; width: 260px; max-height: 380px; overflow: auto; overscroll-behavior: contain; padding: 4px; border-radius: 8px; background: var(--bg-raised); box-shadow: var(--e-2); pointer-events: auto; }
    .menu .g { padding: 6px 8px 2px; font-size: 12px; color: var(--text-faint); }
    .menu button { width: 100%; height: 28px; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-radius: 6px; text-align: left; white-space: nowrap; }
    .menu button:hover, .menu button:focus { background: var(--hover); outline: 0; } .menu .d { margin-left: auto; padding-left: 12px; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--text-faint); font-size: 12px; } .menu .nm { flex: none; max-width: 60%; overflow: hidden; text-overflow: ellipsis; }
    .menu svg { width: 16px; height: 16px; color: var(--text-dim); } .menu hr { border: 0; height: 1px; background: var(--line); margin: 4px 0; }
    @media (prefers-reduced-motion: reduce) { .pin { transition: none; } }
  </style><div class="layer" id="layer" hidden></div><div id="hover"></div><div id="pins"></div><div id="boxes"></div>`;
  const $ = (id) => root.getElementById(id);
  let A = { left: 0, top: 0, width: 0, height: 0 }; // where the host is now
  const all = () => S.drafts.filter((d) => !S.cur || d.id !== S.cur.id).concat(S.cur ? [S.cur] : []);

  /* ---------- What's drawn, and kept on its part as the page moves */
  let sig = '', frame = 0;
  const things = new Map(); // pin key → { it, pin, part, said }
  function draw() {
    const list = all(), many = list.length > 1;
    const want = [];
    for (const d of list) want.push({ key: 'd' + d.n, it: d, cls: 'draft', face: d.n, part: d.ask ? '' : d === S.cur ? 'part' : 'part wait', said: d === S.cur ? '' : d.text, pin: d !== S.cur || (many && !d.ask) });
    for (const p of S.pins) want.push({ key: p.id, it: p, cls: p.state, face: p.state === 'done' ? TICK : p.state === 'failed' ? '!' : p.n, part: S.point === p.id ? 'part' : '', said: '', pin: true, hot: S.point === p.id });
    const s = JSON.stringify(want.map((w) => [w.key, w.cls, w.part, w.said, w.pin, w.hot]));
    if (s !== sig) {
      sig = s;
      things.clear();
      const box = $('pins');
      box.innerHTML = '';
      const add = (cls, html, tag) => { const e = document.createElement(tag || 'div'); e.className = cls; e.innerHTML = html || ''; box.appendChild(e); return e; };
      for (const w of want) {
        const T = { it: w.it, part: w.part ? add(w.part) : null };
        if (w.pin) {
          T.pin = add(`pin ${w.cls}${w.hot ? ' hot' : ''}`, String(w.face), 'button');
          T.pin.dataset.k = w.key;
          T.pin.setAttribute('aria-label', `Comment ${w.it.n}: ${{ draft: 'not sent yet', waiting: 'sent', working: 'being worked on', needs: 'needs you', done: 'done', failed: 'didn’t work' }[w.cls]}`);
          T.pin.title = w.said ? '' : w.it.text || '';
        }
        if (w.said) T.said = add('said', esc(w.said));
        things.set(w.key, T);
      }
    }
    o.bar({ on: S.mode, label: 'Comment', key: S.mode ? 'Esc' : 'C' }); // one name everywhere: pressed while on
    if (o.on) o.on(S.cur || S.pins.find((p) => p.id === S.point) || null);
    $('layer').hidden = !S.mode;
    if (!S.mode) $('hover').innerHTML = '';
    run();
  }
  const put = (e, x, y, w, h) => { const t = `translate(${Math.round(x * 10) / 10}px, ${Math.round(y * 10) / 10}px)`; if (e._t !== t) e.style.transform = e._t = t; if (w !== undefined) { const z = `${w}|${h}`; if (e._z !== z) { e._z = z; e.style.width = w + 'px'; e.style.height = h + 'px'; } } };
  function place() {
    const a = o.area(), k = [a.left, a.top, a.width, a.height].join();
    if (k !== A.k) { A = { left: a.left, top: a.top, width: a.width, height: a.height, k }; Object.assign(host.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' }); }
    const used = new Map(), first = new Map();
    for (const T of things.values()) {
      const r = o.rect(T.it), off = !r;
      for (const e of [T.pin, T.part]) if (e && e.hidden !== off) e.hidden = off;
      if (T.said) { const no = off || !!r.bare; if (T.said.hidden !== no) { T.said.hidden = no; if (T.pin) T.pin.title = no ? T.it.text : ''; } }
      T.at = r;
      if (off) continue;
      const x = r.x - A.left, y = r.y - A.top;
      if (T.part) put(T.part, x - 3, y - 3, r.w + 6, r.h + 6);
      if (T.pin) {
        // Several on one part sit side by side.
        const c = `${Math.round(x / 8)},${Math.round(y / 8)}`, n = used.get(c) || 0;
        used.set(c, n + 1);
        // Then their words would cover each other's numbers: they show on pointing at one.
        const f = first.get(c);
        if (!f) first.set(c, T); else for (const x of [f, T]) if (x.said) { x.said.remove(); x.said = null; x.pin.title = x.it.text; }
        T.px = x - 14 + n * 24; T.py = y - 14;
        if (o.keepIn) { T.px = Math.max(4, Math.min(A.width - 24, T.px)); if (y > -10) T.py = Math.max(4, T.py); }
        put(T.pin, T.px, T.py);
      }
      if (T.said) { const w = T.said.offsetWidth, left = T.px - w - 8; put(T.said, left >= 4 ? left : T.px + 28, T.py - 2); }
    }
    const box = $('boxes').querySelector('.box');
    if (box && S.cur) {
      // (One opened again waits a moment for where its part is; gone, it's near the top.)
      const its = o.rect(S.cur, true) || S.cur.rect, since = box._at || (box._at = Date.now()), r = its || { x: A.left + A.width / 2 - 160, y: A.top + 48, w: 320, h: 0 };
      box.style.opacity = its || Date.now() - since > 500 ? '' : '0';
      const W = box.offsetWidth, H = box.offsetHeight;
      const x = r.x - A.left, y = r.y - A.top;
      const bx = Math.max(8, Math.min(x + W > A.width - 8 ? x + r.w - W : x, A.width - W - 8));
      let by = y + r.h + 10;
      if (by + H > A.height - 8) by = y - H - 10 >= 8 ? y - H - 10 : A.height - H - 8;
      if (r.above !== undefined && r.above - A.top - H - 10 >= 8) by = r.above - A.top - H - 10; // (over what it's about, if there's room)
      by = Math.max(8, by);
      put(box, bx, by);
      const m = $('boxes').querySelector('.menu');
      if (m) { const mh = m.offsetHeight; put(m, Math.max(8, Math.min(bx + 8, A.width - 268)), by + H + 4 + mh <= A.height - 8 ? by + H + 4 : Math.max(8, by - mh - 4)); }
    }
  }
  // Done goes away once it's been on screen for a while.
  function noticed(dt) {
    for (const T of things.values()) {
      if (T.it.state !== 'done') continue;
      const r = T.at, on = !r || (T.px > -10 && T.px < A.width && T.py > -10 && T.py < A.height);
      if (!on || S.point === T.it.id) continue;
      const k = T.it.id, s = (S.seen.get(k) || 0) + dt;
      S.seen.set(k, s);
      if (s > 6000 && !T.gone) { T.gone = true; if (T.pin) T.pin.classList.add('leaving'); setTimeout(() => o.call('seen', { id: k }).then(get).catch(() => {}), 200); }
    }
  }
  let was = 0;
  function run() {
    if (frame) return;
    was = 0;
    const step = (t) => {
      frame = 0;
      if (!things.size && !S.mode && !S.cur) { host.style.display = 'none'; return; }
      host.style.display = 'block';
      if (!host.isConnected) (o.mount() || document.documentElement).appendChild(host);
      place();
      if (was) noticed(Math.min(200, t - was));
      was = t;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  /* ---------- Writing one */
  // What's written is saved as it's written, one save after the other.
  let line = Promise.resolve(), soon = 0;
  function save(d) {
    clearTimeout(soon);
    if (!d || d.ask) return line;
    return (line = line.then(async () => {
      if (!d.id && !d.text.trim()) return;
      if (d.saved === d.text) return;
      const text = d.text;
      const r = await o.call('draft', { id: d.id, text, board: d.board, boardTitle: d.boardTitle, anchor: d.anchor, label: d.label, pic: d.pic });
      d.saved = text;
      d.id = r ? r.id : '';
      if (r) d.n = r.n;
    }).catch((e) => { fail(e); }));
  }
  function fail(e) { S.err = String((e && e.message) || e).replace(/^Error invoking remote method '\w+': (Error: )?/, ''); boxes(); }
  function boxes() {
    const at = $('boxes'), d = S.cur;
    if (!d) { at.innerHTML = ''; return; }
    let box = at.querySelector('.box');
    if (!box || box._d !== d) {
      at.innerHTML = `<div class="box" role="dialog" aria-label="Comment"><textarea rows="1" placeholder="Say what to change" aria-label="Comment"></textarea><div class="err" hidden></div><div class="ft"><button class="to" id="to" aria-haspopup="menu"></button><button class="send" id="send"></button></div></div>`;
      box = at.querySelector('.box');
      box._d = d;
      const ta = box.querySelector('textarea');
      ta.value = d.text;
      ta.addEventListener('input', () => { d.text = ta.value; S.err = ''; grow(ta); boxes(); clearTimeout(soon); soon = setTimeout(() => save(d).then(draw), 400); });
      requestAnimationFrame(() => { grow(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
    }
    const n = (d.ask ? [d] : all()).filter((x) => x.text.trim()).length;
    const to = `<span>To</span>${S.to ? `<span class="mark">${esc(S.to.name.slice(0, 1).toUpperCase())}</span>` : ''}<b>${esc(S.to ? S.to.name : 'Choose an agent')}</b>${S.only ? '' : CHEV}`;
    const tb = box.querySelector('#to'), sb = box.querySelector('#send'), eb = box.querySelector('.err');
    if (tb._h !== to) tb.innerHTML = tb._h = to;
    tb.disabled = S.only;
    tb.classList.toggle('open', S.menu);
    tb.setAttribute('aria-expanded', String(S.menu));
    const face = n > 1 ? `Send ${n}${UP}` : UP;
    if (sb._h !== face) sb.innerHTML = sb._h = face;
    sb.classList.toggle('n', n > 1);
    sb.setAttribute('aria-label', n > 1 ? `Send ${n} comments` : 'Send');
    sb.disabled = !n || !S.to || S.sending;
    eb.hidden = !S.err; eb.textContent = S.err;
    let m = at.querySelector('.menu');
    if (!S.menu) { if (m) m.remove(); return; }
    if (m) return;
    m = document.createElement('div');
    m.className = 'menu'; m.setAttribute('role', 'menu');
    m.innerHTML = S.agents.map((g) => `<div class="g">${esc(g.name)}</div>${g.list.map((x) => `<button role="menuitem" data-to="${esc(x.id)}"><span class="mark">${esc(x.name.slice(0, 1).toUpperCase())}</span><span class="nm">${esc(x.name)}</span><span class="d">${esc(x.about)}</span></button>`).join('')}`).join('') + `${S.agents.length ? '<hr>' : ''}<button role="menuitem" data-new>${PLUS}New agent</button>`;
    at.appendChild(m);
    requestAnimationFrame(() => { const f = (S.to && m.querySelector(`[data-to="${S.to.id}"]`)) || m.querySelector('button'); if (f) f.focus(); });
  }
  function grow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(180, Math.max(52, ta.scrollHeight)) + 'px'; }
  const setMenu = (on) => { S.menu = on; boxes(); if (!on) { const ta = $('boxes').querySelector('textarea'); if (ta) ta.focus(); } };
  // The box closes; what's in it stays as a pin, and an empty one goes.
  async function close() {
    const d = S.cur;
    if (!d) return;
    S.cur = null; S.menu = false; S.err = '';
    if (d.ask) { S.mode = false; boxes(); draw(); return; }
    const i = S.drafts.findIndex((x) => x === d || (d.id && x.id === d.id));
    if (d.text.trim()) { if (i < 0) S.drafts.push(d); else S.drafts[i] = d; } else if (i >= 0) S.drafts.splice(i, 1);
    boxes(); draw();
    await save(d);
    await get();
  }
  async function open(d) {
    if (S.cur) await close();
    S.cur = d; S.err = ''; S.mode = true;
    boxes(); draw();
  }
  let busy = false;
  async function pick(h) {
    if (busy) return;
    busy = true;
    try {
      await close();
      $('hover').innerHTML = '';
      // The picture is of the page as it is: Pylon's own marks off while it's taken.
      if (!o.apart) host.style.visibility = 'hidden';
      if (!o.apart) await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      let pic = null;
      try { pic = await o.call('pic', { rect: h.rect, vw: innerWidth, vh: innerHeight }); } catch (e) { /* without one */ }
      host.style.visibility = '';
      if (!S.mode) return;
      await open({ id: '', n: Math.max(S.next, ...S.drafts.map((x) => x.n + 1)), text: '', anchor: h.anchor, rect: h.rect, label: h.label, board: h.board || '', boardTitle: h.boardTitle || '', pic: pic ? pic.id : '' });
    } finally { busy = false; host.style.visibility = ''; }
  }
  async function send() {
    if (S.sending || !S.cur) return;
    const ask = S.cur.ask;
    if (!(ask ? [S.cur] : all()).some((x) => x.text.trim())) return;
    if (!S.to) { setMenu(true); return; }
    S.sending = true; boxes();
    try {
      if (ask) {
        await ask(S.cur.text);
        S.cur = null; S.menu = false; S.mode = false;
        draw();
        return;
      }
      await save(S.cur);
      if (S.err) return;
      const r = await o.call('send', { to: S.to.id });
      if (r && r.said && o.say) o.say(r.said);
      S.cur = null; S.menu = false; S.mode = false; S.drafts = [];
      boxes(); draw();
    } catch (e) { fail(e); } finally { S.sending = false; boxes(); }
    get();
  }
  function setMode(on) {
    if (S.locked) on = false;
    if (!on && S.cur) close();
    S.mode = !!on;
    draw();
  }
  let asked = 0;
  async function get() {
    const mine = ++asked;
    let v;
    try { v = await o.call('get', {}); } catch (e) { return; }
    if (mine !== asked || !v) return;
    const d = S.cur;
    S.drafts = v.drafts.map((x) => (d && d.id === x.id ? d : Object.assign(x, { saved: x.text })));
    S.pins = v.pins; S.to = v.to; S.agents = v.agents; S.next = v.next; S.locked = !!v.locked; S.only = !!v.only; // (only: it goes to that one, nothing to choose)
    if (S.locked && S.mode) setMode(false);
    boxes(); draw();
  }

  /* ---------- The mouse and the keys */
  let drag = null;
  const layer = $('layer');
  const show = (h, tag) => {
    const x = h.rect.x - A.left, y = h.rect.y - A.top;
    $('hover').innerHTML = `<div class="part hover" style="transform:translate(${x}px,${y}px);width:${h.rect.w}px;height:${h.rect.h}px"></div>${tag ? `<div class="tag" style="transform:translate(${Math.max(0, x)}px,${y >= 20 ? y - 20 : y + h.rect.h + 4}px)">${esc(tag)}</div>` : ''}`;
  };
  // One look at a time, always at where the mouse is now.
  let aim = null, aiming = false;
  layer.addEventListener('mousemove', async (e) => {
    aim = { x: e.clientX, y: e.clientY };
    if (aiming || (S.cur && S.cur.ask)) return;
    aiming = true;
    while (aim && !drag && !busy) {
      const p = aim;
      let h = null;
      try { h = await o.hit(p.x, p.y); } catch (er) { /* the page is loading */ }
      if (!aim || drag || busy || !S.mode) break;
      if (h) show(h, h.label); else $('hover').innerHTML = '';
      if (aim === p) break;
    }
    aiming = false;
  });
  layer.addEventListener('mouseleave', () => { aim = null; if (!drag) $('hover').innerHTML = ''; });
  layer.addEventListener('mousedown', (e) => { if (e.button !== 0) return; e.preventDefault(); drag = { x: e.clientX, y: e.clientY, h: null }; });
  addEventListener('mousemove', (e) => {
    if (!drag || (S.cur && S.cur.ask) || (!drag.h && Math.abs(e.clientX - drag.x) < 6 && Math.abs(e.clientY - drag.y) < 6)) return;
    const h = o.drag ? o.drag(drag.x, drag.y, e.clientX, e.clientY) : null;
    if (h) { drag.h = h; show(h, ''); }
  }, true);
  addEventListener('mouseup', async (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!S.mode) return;
    if (S.cur && S.cur.ask) { close(); return; }
    let h = d.h && d.h.rect.w >= 8 && d.h.rect.h >= 8 ? d.h : null;
    if (!h) { try { h = await o.hit(e.clientX, e.clientY); } catch (er) { /* the page is loading */ } }
    if (!S.mode) return;
    if (h) pick(h); else close();
  }, true);
  // The page under it still scrolls while you point.
  if (!o.pans) {
    layer.addEventListener('wheel', (e) => {
      if (o.wheel ? o.wheel(e) : scrollUnder(under(e.clientX, e.clientY), e.deltaX, e.deltaY)) { e.preventDefault(); $('hover').innerHTML = ''; }
    }, { passive: false });
  }
  function under(x, y) { const v = host.style.display; host.style.display = 'none'; const el = document.elementFromPoint(x, y); host.style.display = v; return el; }
  root.addEventListener('click', (e) => {
    if (!e.isTrusted) return; // the person's own clicks only
    const t = e.target;
    const pin = t.closest('.pin');
    if (pin) {
      const T = things.get(pin.dataset.k);
      if (!T) return;
      if (pin.dataset.k[0] === 'd' && T.it.state === undefined) { if (o.write) o.write(T.it); else if (T.it !== S.cur) open(T.it); }
      else o.call('open', { id: T.it.id }).then(get).catch((er) => o.say && o.say(er));
      return;
    }
    if (t.closest('#to')) { setMenu(!S.menu); return; }
    if (t.closest('#send')) { send(); return; }
    const a = t.closest('[data-to]');
    if (a) { const id = a.dataset.to; o.call('to', { id }).then(() => { const x = S.agents.flatMap((g) => g.list).find((y) => y.id === id); if (x) S.to = x; setMenu(false); get(); }).catch(fail); return; }
    if (t.closest('[data-new]')) { S.menu = false; boxes(); save(S.cur).then(() => o.call('new-agent', {})).catch(fail); } // the box stays: once it's made, it's the one it goes to
  });
  root.addEventListener('mousedown', (e) => { if (S.menu && !e.target.closest('.menu, #to')) setMenu(false); });
  root.addEventListener('keydown', (e) => {
    const inMenu = e.target.closest('.menu');
    if (e.key === 'Escape') { e.preventDefault(); if (S.menu) setMenu(false); else if (S.cur) close(); }
    else if (inMenu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const l = [...inMenu.querySelectorAll('button')], i = l.indexOf(root.activeElement);
      l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus();
    } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.tagName === 'TEXTAREA') { e.preventDefault(); send(); }
  });
  // What's typed in the box is the box's: not the page's own keys.
  for (const k of ['keydown', 'keyup', 'keypress', 'input', 'paste', 'wheel']) $('boxes').addEventListener(k, (e) => { if (k !== 'keydown') e.stopPropagation(); });
  root.addEventListener('keydown', (e) => e.stopPropagation());
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !S.mode || S.cur || e.defaultPrevented) return;
    e.preventDefault(); e.stopImmediatePropagation();
    setMode(false);
  }, true);
  addEventListener('pagehide', () => { if (S.cur) save(S.cur); });

  get();
  return {
    get, setMode, toggle: () => setMode(!S.mode), under, host,
    get mode() { return S.mode; },
    saved: () => line,
    // Pointing, with one written before opened again.
    start: async (id) => { setMode(true); if (!id) return; await get(); const d = S.drafts.find((x) => x.id === id); if (d && S.mode && !S.cur) open(d); },
    point: (id) => { if (S.point !== (id || '')) { S.point = id || ''; draw(); } },
    // Something asked on the page (a new tile, an app's pylon.agent.ask) that no agent is responsible
    // for: the same box, to choose who gets it. send(words) sends it; closed without, it isn't sent.
    ask: async (h, text, send) => { await close(); await open({ id: '', n: 0, text, anchor: h.anchor, rect: h.rect, label: '', ask: send }); },
    // A comment begun by the page itself (a tile that fails: Fix).
    begin: async (h, text) => { S.mode = true; draw(); await pick(h); if (S.cur) { S.cur.text = text || ''; const ta = $('boxes').querySelector('textarea'); if (ta) { ta.value = S.cur.text; ta.dispatchEvent(new Event('input')); } } },
  };
}
// On an app's page (see the top): its pins, and where its parts are for the view laid over it.
if (typeof pylonPart !== 'undefined' && pylonPart && !pylonPart.on) {
  pylonPart.on = true;
  const boxOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const rectOf = (a) => {
    a = a || {};
    if (a.kind === 'el') { let el = null; try { el = document.querySelector(a.path); } catch (e) { /* not there */ } if (el) { const r = boxOf(el); if (r.w || r.h) return r; } }
    return { x: a.x - (scrollX - (a.sx || 0)), y: a.y - (scrollY - (a.sy || 0)), w: a.w, h: a.h };
  };
  const C = pylonComments({
    mount: () => document.documentElement, keepIn: true,
    area: () => ({ left: 0, top: 0, width: document.documentElement.clientWidth || innerWidth, height: innerHeight }),
    hit: () => null,
    rect: (it) => rectOf(it.anchor),
    call: (op, args) => pylonPart.invoke(Object.assign({ op }, args)),
    write: (d) => pylonPart.invoke({ op: 'write', id: d.id }).catch(() => {}),
    bar: () => {},
  });
  pylonPart.hear((m) => { if (m && 'point' in m) C.point(m.point); else C.get(); });
  pylonPart.ask = (q) => {
    if (q.wheel) return scrollUnder(C.under(q.wheel.x, q.wheel.y), q.wheel.dx, q.wheel.dy);
    if (q.hit) {
      const el = C.under(q.hit.x, q.hit.y);
      if (!el || el === document.body || el === document.documentElement) return null;
      const r = boxOf(el);
      return { anchor: Object.assign({ kind: 'el', path: partPath(el), sx: scrollX, sy: scrollY }, r), rect: r, label: partName(el) };
    }
    return { sx: scrollX, sy: scrollY, rects: (q.rects || []).map(rectOf) };
  };
}
// Pylon's own apps' pages (a note, a sheet, the lists, Files, Calendar): Comment in the page bar
// (#comment, pageBar in common.js) and C, the parts (an element with data-part and data-label, else
// what's under the pointer), and the pins. o: { key() (the page's, as Pylon names it: ownPage in
// main.js), part(el) (the part an element is in, or null), area() (where it may draw), typed() (true
// where C is typed into the page, as in a sheet: then only the button turns Comment on), onMode(on) }
function pylonPageComments(o) {
  const btn = () => document.getElementById('comment');
  const boxOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const partOf = (el, x, y) => (o.part ? o.part(el, x, y) : el && (el.closest('[data-part]') || el));
  const typed = () => !!(o.typed && o.typed());
  const pathOf = (el) => (el.dataset && el.dataset.part ? `[data-part="${CSS.escape(el.dataset.part)}"]` : partPath(el));
  let bar = null, barBtn = null;
  const hitOf = (el) => {
    if (!el || el === document.body || el === document.documentElement || el.closest('.pgbar')) return null;
    const r = boxOf(el);
    return { anchor: Object.assign({ kind: 'el', path: pathOf(el) }, r), rect: r, label: (el.dataset && el.dataset.label) || partName(el) };
  };
  const C = pylonComments({
    mount: () => document.body,
    area: o.area || (() => { const h = document.querySelector('.pgbar'), top = h ? Math.max(0, h.getBoundingClientRect().bottom) : 0; return { left: 0, top, width: document.documentElement.clientWidth, height: innerHeight - top }; }),
    hit: (x, y) => { const at = C.under(x, y); return hitOf(at && partOf(at, x, y)); },
    drag: () => null,
    rect: (it) => { let el = null; try { el = document.querySelector(it.anchor.path); } catch (e) { /* not there */ } return el ? boxOf(el) : null; },
    call: (op, args) => window.browser.invoke('comments', Object.assign({ op }, args)),
    say: (e) => { if (window.ui) window.ui.toast(String((e && e.message) || e)); },
    bar: (b) => {
      if ((JSON.stringify(b) === JSON.stringify(bar) && btn() === barBtn) || !btn()) return;
      if (o.onMode && (!bar || bar.on !== b.on)) o.onMode(b.on);
      bar = b; barBtn = btn();
      // Pointing, keys go to the box, never into a note or a cell being typed in.
      const a = document.activeElement;
      if (b.on && a && a !== document.body && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName))) a.blur();
      const icon = btn().querySelector('svg');
      const kbd = b.on || !typed() ? ` <span class="ui-kbd">${b.key.replace(/[&<>]/g, '')}</span>` : '';
      btn().innerHTML = `${icon ? icon.outerHTML : ''}${b.label.replace(/[&<>]/g, '')}${kbd}`;
      btn().setAttribute('aria-pressed', String(b.on));
    },
  });
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#comment')) C.toggle(); });
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'c' && e.key !== 'C') || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
    if (typed()) return;
    e.preventDefault(); C.toggle();
  });
  window.browser.on('comments', (m) => { if (!m || m.key !== o.key()) return; if ('point' in m) C.point(m.point); else C.get(); });
  C.on = (el) => { const h = hitOf(el); if (h) C.begin(h); }; // a comment on this part, from the page (an event's Comment)
  return C;
}
