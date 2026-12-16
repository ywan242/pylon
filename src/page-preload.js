'use strict';
// Runs in every tab, in a world of its own that the page can't reach.
// - On Pylon's own pages (browser://home, connection, task, term, settings) it gives them a
//   way to talk to Pylon. No other page gets it.
// - On every other page it notices when a form with sign-in, card or address fields is sent, and
//   tells the browser, which may offer to save it to the vault. Nothing is kept unless you say so.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

if (location.protocol === 'browser:') {
  const EVENTS = ['cards', 'pyl', 'settings', 'status', 'login', 'vault', 'focus', 'tasks', 'memo', 'term', 'activity', 'gate', 'pane', 'notes', 'triggers', 'calendar', 'files', 'sheet', 'sheets', 'designs', 'dashboards', 'builds', 'share', 'frame', 'tasklive', 'designlive', 'changepoint', 'changefocus', 'asks', 'setupstate', 'setup', 'ws', 'design'];
  contextBridge.exposeInMainWorld('browser', {
    invoke: (cmd, arg) => ipcRenderer.invoke('page', cmd, arg),
    // Where a file dropped on the page is on disk (Files moves it from there).
    pathOf: (f) => { try { return webUtils.getPathForFile(f) || ''; } catch (e) { return ''; } },
    on: (ch, fn) => { if (EVENTS.includes(ch)) ipcRenderer.on('page:' + ch, (e, d) => fn(d)); },
  });
} else if (location.protocol === 'app:') {
  // An app made for Pylon (docs/APPS.md): its page gets one object, pylon, and nothing else of
  // Pylon's. Calls go to its own functions only (main checks the page is the app's own).
  const cmd = location.hostname;
  const ev = {};
  const frameFns = [];
  const fire = (name, v) => { for (const fn of ev[name] || []) { try { fn(v); } catch (e) { console.error(e); } } };
  ipcRenderer.on('app:event', (e, d) => { if (d && d.event) fire(d.event, d.values); });
  // Its data/ edited from outside: a page listening for data.changed reads it again; others reload.
  ipcRenderer.on('app:data', (e, d) => { if ((ev['data.changed'] || []).length) fire('data.changed', { files: (d && d.files) || [] }); else location.reload(); });
  // Its changes (asked with Ask for a change or pylon.agent.ask): the app hears of them (asks), and
  // Pylon rings the part each was asked about while it's being made.
  let askList = [];
  const pub = (x) => ({ id: x.id, n: x.n, state: x.state, title: x.title || '', files: (x.files || []).slice() });
  ipcRenderer.on('app:asks', (e, d) => { askList = (d && d.list) || []; fire('asks', { list: askList.map(pub) }); askRings(askList, (d && d.point) || ''); });
  const askNow = () => ipcRenderer.invoke('app', 'asks', {}).catch(() => {});
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', askNow); else askNow();
  ipcRenderer.on('app:frame-action', (e, id) => { for (const fn of frameFns) { try { fn(String(id)); } catch (er) { console.error(er); } } });
  // Bytes for a file argument: a Blob, ArrayBuffer or typed array.
  const bytesOf = async (v) => (v instanceof Blob ? new Uint8Array(await v.arrayBuffer()) : v instanceof ArrayBuffer ? new Uint8Array(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : v);
  const url = (sub, p) => `app://${cmd}/${sub}/${String(p || '').split('/').map(encodeURIComponent).join('/')}`;
  // Jobs its functions hand the page (ctx.page.run): Pylon runs them in a hidden copy of the page.
  const jobFns = {};
  const jobsWaiting = [];
  const outBytes = async (v) => {
    if (v instanceof Blob) return new Uint8Array(await v.arrayBuffer());
    if (v instanceof ArrayBuffer) return new Uint8Array(v);
    if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    if (Array.isArray(v)) return Promise.all(v.map(outBytes));
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = await outBytes(x); return o; }
    return v;
  };
  const runJob = async (j) => {
    let r;
    try { r = { id: j.id, value: await outBytes(await jobFns[j.name](j.args || {})) }; }
    catch (e) { r = { id: j.id, error: String((e && e.message) || e) }; }
    ipcRenderer.invoke('app', 'job-done', r).catch(() => {});
  };
  ipcRenderer.on('app:job', (e, j) => {
    if (!j || !j.name) return;
    if (jobFns[j.name]) runJob(j); else jobsWaiting.push(j);
  });
  contextBridge.exposeInMainWorld('pylon', {
    call: async (fn, args) => {
      const a = {};
      for (const [k, v] of Object.entries(args || {})) a[k] = await bytesOf(v);
      try { return await ipcRenderer.invoke('app', 'call', { fn: String(fn), args: a }); }
      catch (e) { throw new Error(String(e.message || e).replace(/^Error invoking remote method 'app': (Error: )?/, '')); }
    },
    data: (p) => url('_data', p),
    asset: (p) => url('_assets', p),
    frame: { set: (f) => ipcRenderer.invoke('app', 'frame', f || {}), on: (fn) => { if (typeof fn === 'function') frameFns.push(fn); } },
    on: (name, fn) => { if (typeof fn === 'function') (ev[String(name)] = ev[String(name)] || []).push(fn); },
    toast: (text) => ipcRenderer.invoke('app', 'toast', String(text || '')),
    // Hand something to an agent: the task working on these files gets it (or a new one starts).
    // Only right after the person clicks or types, so a page can't start agents by itself.
    agent: {
      ask: async (text, o) => {
        if (!navigator.userActivation || !navigator.userActivation.isActive) throw new Error('pylon.agent.ask works right after the person clicks or presses a key.');
        o = o || {};
        const pic = o.picture === true ? true : o.picture && typeof o.picture === 'object' ? { x: o.picture.x, y: o.picture.y, w: o.picture.w || o.picture.width, h: o.picture.h || o.picture.height } : false;
        try { return await ipcRenderer.invoke('app', 'agent-ask', { text: String(text || ''), files: o.files || [], title: String(o.title || ''), picture: pic, fast: !!o.fast, ring: String(o.ring || '').slice(0, 300) }); }
        catch (e) { throw new Error(String(e.message || e).replace(/^Error invoking remote method 'app': (Error: )?/, '')); }
      },
      // The changes asked on this app that are waiting or being made: { id, n, state, title, files }.
      asks: () => askList.map(pub),
      // Shows a change's card in the task it's in (its thread, Reply), e.g. when its ring is clicked.
      show: (id) => ipcRenderer.invoke('app', 'ask-focus', { id: String(id || '') }).catch(() => false),
    },
    share: () => ipcRenderer.invoke('app', 'share', {}),
    // ctx.page.run(name, args) in its functions lands here; what fn returns (bytes too) goes back.
    jobs: {
      on: (name, fn) => {
        if (typeof fn !== 'function') return;
        jobFns[String(name)] = fn;
        for (const j of jobsWaiting.splice(0)) { if (jobFns[j.name]) runJob(j); else jobsWaiting.push(j); }
      },
      // True in the hidden page Pylon opens for jobs: draw nothing the person would see.
      hidden: /[?&]job=1\b/.test(location.search),
    },
  });
  // Beside a task that builds it: point at a part of the running app and ask for a change. All of
  // it is Pylon's, in a closed shadow root over the page; the app's page and its pylon don't change.
  const builder = (b) => { if (b && b.on) pointTools(b); };
  ipcRenderer.on('app:builder', (e, b) => builder(b));
  ipcRenderer.invoke('app', 'builder', {}).then(builder, () => {});
}

// Rings on the parts of an app's page being changed (the ones pointed at with Ask for a change),
// in a closed shadow root of Pylon's own; a click on one shows its card in the task. The card a
// person points at in the task (point) gets an outline.
function askRings(list, point) {
  const S = askRings.s || (askRings.s = { host: null, root: null, list: [], point: '', t: 0 });
  S.list = list.filter((x) => x.anchor && (x.anchor.w || x.anchor.path) && (x.state === 'working' || x.id === point));
  S.point = point;
  if (!S.host) {
    S.host = document.createElement('pylon-rings');
    S.host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none';
    S.root = S.host.attachShadow({ mode: 'closed' });
    S.root.innerHTML = `<style>
      svg{position:fixed;overflow:visible;pointer-events:none}
      rect{fill:none;stroke:#E8572B;stroke-opacity:.2;stroke-width:2.5px}
      rect.run{stroke-opacity:1;stroke-linecap:round;stroke-dasharray:22 78;animation:run 1.6s linear infinite}
      svg.pt rect{stroke-opacity:1}
      a{position:fixed;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:#E8572B;color:#fff;font:600 11px/18px -apple-system,system-ui,sans-serif;text-align:center;pointer-events:auto;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.3)}
      @keyframes run{to{stroke-dashoffset:-100}}
      @media (prefers-reduced-motion:reduce){rect.run{animation:none;stroke-dasharray:none}}
    </style><div id="r"></div>`;
    S.root.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[data-id]'); if (a) ipcRenderer.invoke('app', 'ask-focus', { id: a.dataset.id }).catch(() => {}); });
  }
  if (S.list.length && !S.host.isConnected) document.documentElement.appendChild(S.host);
  const box = (a) => {
    if (a.path) { try { const el = document.querySelector(a.path); if (el) { const r = el.getBoundingClientRect(); if (r.width || r.height) return { x: r.left, y: r.top, w: r.width, h: r.height }; } } catch (e) { /* not a selector here */ } }
    // A ring the page moves itself (pylon.agent.ask's ring): none while its element isn't there.
    if (a.follow) return null;
    return { x: a.x - (scrollX - (a.sx || 0)), y: a.y - (scrollY - (a.sy || 0)), w: a.w, h: a.h };
  };
  const draw = () => {
    S.t = 0;
    const out = S.root.getElementById('r');
    if (!S.list.length) { out.innerHTML = S.last = ''; S.host.remove(); return; }
    const h = S.list.map((x) => {
      const b = box(x.anchor), run = x.state === 'working';
      if (!b) return '';
      return `<svg class="${run ? '' : 'pt'}" style="left:${b.x - 5}px;top:${b.y - 5}px;width:${b.w + 10}px;height:${b.h + 10}px"><rect width="100%" height="100%" rx="8" pathLength="100"/>${run ? '<rect class="run" width="100%" height="100%" rx="8" pathLength="100"/>' : ''}</svg>` +
        `<a data-id="${String(x.id).replace(/[^\w-]/g, '')}" title="Change ${x.n}: show it in the task" style="left:${b.x + b.w + 3}px;top:${b.y - 3}px">${x.n}</a>`;
    }).join('');
    if (h !== S.last) out.innerHTML = S.last = h;
    S.t = setTimeout(draw, 120); // follows scrolling and the page changing
  };
  clearTimeout(S.t);
  draw();
}

// The point-and-ask tools on an app's page (shown when a task builds it).
function pointTools(b) {
  if (pointTools.on) { pointTools.on.agent = b.agent; return; }
  const P = pointTools.on = { agent: b.agent || 'The agent', mode: false, draft: null, drag: null };
  const KINDS = { a: 'link', button: 'button', img: 'image', svg: 'image', canvas: 'canvas', input: 'field', textarea: 'field', select: 'menu', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', p: 'text', span: 'text', label: 'label', li: 'list item', ul: 'list', ol: 'list', nav: 'navigation', header: 'header', footer: 'footer', table: 'table', tr: 'row', td: 'cell', th: 'cell', aside: 'sidebar', section: 'section', form: 'form', dialog: 'dialog' };
  const describe = (el) => {
    const tag = el.tagName.toLowerCase();
    const kind = KINDS[tag] || (el.closest('svg') ? 'image' : 'box');
    let name = el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('placeholder') || '';
    if (!name && !['box', 'section', 'list', 'form', 'table'].includes(kind)) name = (el.textContent || el.value || '').replace(/\s+/g, ' ').trim();
    if (!name && kind === 'box') { const t = (el.textContent || '').replace(/\s+/g, ' ').trim(); if (t && t.length <= 40) name = t; }
    if (name.length > 40) name = name.slice(0, 38).trim() + '…';
    return name ? `“${name}” ${kind}` : kind === 'box' ? 'a box' : kind;
  };
  const pathOf = (el) => {
    const out = [];
    for (let e = el; e && e.tagName && e.tagName !== 'BODY' && e.tagName !== 'HTML'; e = e.parentElement) {
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { out.unshift('#' + e.id); return out.join(' > '); }
      let i = 1;
      for (let x = e.previousElementSibling; x; x = x.previousElementSibling) if (x.tagName === e.tagName) i++;
      out.unshift(`${e.tagName.toLowerCase()}:nth-of-type(${i})`);
    }
    return ['body'].concat(out).join(' > ');
  };
  const host = document.createElement('pylon-point');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    :host{all:initial}
    *{box-sizing:border-box;font:13px/1.4 -apple-system,"Inter",system-ui,sans-serif}
    .pill{position:fixed;right:14px;bottom:14px;pointer-events:auto;display:flex;align-items:center;gap:7px;height:32px;padding:0 12px;border:0;border-radius:16px;background:#16171A;color:#fff;font-weight:500;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.22)}
    .pill:hover{background:#2A2B30}.pill.on,.pill.on:hover{background:#E8572B;color:#fff}
    .pill kbd{font:11px ui-monospace,Menlo,monospace;opacity:.6}
    .layer{position:fixed;inset:0;pointer-events:auto;cursor:crosshair}
    .hl{position:fixed;outline:2px solid #E8572B;outline-offset:1px;background:rgba(232,87,43,.10);border-radius:2px;pointer-events:none}
    .area{position:fixed;border:2px dashed #E8572B;background:rgba(232,87,43,.06);border-radius:3px;pointer-events:none}
    .tag{position:fixed;transform:translateY(-100%);background:#E8572B;color:#fff;font-size:11px;padding:1px 6px;border-radius:4px 4px 4px 0;white-space:nowrap;pointer-events:none}
    .box{position:fixed;width:290px;pointer-events:auto;background:#fff;color:#16171A;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.22),0 0 0 1px rgba(0,0,0,.08);padding:10px;display:flex;flex-direction:column;gap:8px}
    .where{color:#8A8C93;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.where b{color:#E8572B;font-weight:600}
    textarea{min-height:64px;resize:vertical;border:0;border-radius:7px;background:#F6F6F4;box-shadow:inset 0 0 0 1px #E6E6E2;padding:7px 9px;color:inherit;outline:none}
    textarea:focus{box-shadow:inset 0 0 0 1px #C9C9C4}
    .row{display:flex;gap:6px;align-items:center}.who{flex:1;color:#8A8C93;font-size:12px}
    button.go{border:0;border-radius:7px;height:28px;padding:0 11px;background:#E8572B;color:#fff;font-weight:500;cursor:pointer}button.go:disabled{opacity:.5}
    button.x{border:0;background:none;color:#8A8C93;cursor:pointer;height:28px;padding:0 6px}
    .err{color:#C4321E;font-size:12px}
    .note{position:fixed;right:14px;bottom:54px;background:#16171A;color:#fff;border-radius:8px;padding:6px 10px;font-size:12px;pointer-events:none;max-width:320px}
    @media (prefers-color-scheme:dark){.box{background:#232428;color:#ECECEA;box-shadow:0 8px 28px rgba(0,0,0,.5),0 0 0 1px rgba(255,255,255,.1)}textarea{background:#1B1C1F;box-shadow:inset 0 0 0 1px #34353A}.pill{background:#ECECEA;color:#16171A}.pill:hover{background:#fff}}
  </style><div id="marks"></div><div id="ui"></div><button class="pill" id="pill" title="Point at a part of the app and ask for a change">Ask for a change</button>`;
  const $ = (id) => root.getElementById(id);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const hitAt = (x, y) => { host.style.display = 'none'; const el = document.elementFromPoint(x, y); host.style.display = ''; return el && el !== document.body && el !== document.documentElement ? el : null; };
  const note = (text) => { const n = document.createElement('div'); n.className = 'note'; n.textContent = text; root.appendChild(n); setTimeout(() => n.remove(), 3500); };
  function setMode(on) {
    P.mode = on;
    $('pill').classList.toggle('on', on);
    $('pill').innerHTML = on ? 'Click a part, or drag over an area <kbd>esc</kbd>' : 'Ask for a change';
    $('marks').innerHTML = '';
    let layer = root.querySelector('.layer');
    if (on && !layer) { layer = document.createElement('div'); layer.className = 'layer'; root.insertBefore(layer, $('marks')); }
    if (!on && layer) layer.remove();
  }
  function draw(a, label) {
    const r = a.kind === 'area' ? `<div class="area" style="left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px"></div>` : `<div class="hl" style="left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px"></div>`;
    $('marks').innerHTML = r + (label ? `<div class="tag" style="left:${a.x}px;top:${Math.max(16, a.y - 3)}px">${esc(label)}</div>` : '');
  }
  function compose(anchor) {
    setMode(false);
    P.draft = anchor;
    draw(anchor);
    const W = innerWidth, H = innerHeight;
    const x = Math.max(8, Math.min(anchor.x, W - 298));
    let y = anchor.y + anchor.h + 8;
    if (y + 160 > H) y = Math.max(8, anchor.y - 168);
    $('ui').innerHTML = `<div class="box" style="left:${x}px;top:${y}px"><div class="where"><b>On</b> ${esc(anchor.kind === 'area' ? 'this area' : anchor.label)}</div>
      <textarea placeholder="What should change?" aria-label="What should change"></textarea>
      <div class="row"><span class="who">${esc(P.agent)} gets it</span><button class="x" id="cancel">Cancel</button><button class="go" id="ask">Ask ↵</button></div></div>`;
    root.querySelector('textarea').focus();
  }
  function cancel() { P.draft = null; $('ui').innerHTML = ''; $('marks').innerHTML = ''; }
  async function ask() {
    const ta = root.querySelector('textarea');
    const text = ta ? ta.value.trim() : '';
    if (!text) { if (ta) ta.focus(); return; }
    const btn = $('ask'); btn.disabled = true;
    const anchor = P.draft;
    // The picture is of the app as it is: Pylon's marks and box off while it's taken.
    host.style.visibility = 'hidden';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let res;
    try { res = await ipcRenderer.invoke('app', 'ask', { text, anchor, vw: innerWidth, vh: innerHeight, sx: Math.round(scrollX), sy: Math.round(scrollY) }); }
    catch (e) {
      host.style.visibility = '';
      btn.disabled = false;
      const old = root.querySelector('.box .err'); if (old) old.remove();
      btn.closest('.box').insertAdjacentHTML('beforeend', `<div class="err">${esc(String(e.message || e).replace(/^Error invoking remote method 'app': (Error: )?/, ''))}</div>`);
      return;
    }
    host.style.visibility = '';
    cancel();
    note('Asked. Follow it in the task.');
  }
  root.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('#pill')) { if (P.draft) cancel(); setMode(!P.mode); return; }
    if (t.closest('#cancel')) { cancel(); return; }
    if (t.closest('#ask')) ask();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.tagName === 'TEXTAREA') { e.preventDefault(); ask(); }
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && P.mode) { e.preventDefault(); setMode(false); } }, true);
  root.addEventListener('mousemove', (e) => {
    if (!P.mode || !e.target.closest('.layer')) return;
    if (P.drag) {
      const x = Math.min(P.drag.x, e.clientX), y = Math.min(P.drag.y, e.clientY), w = Math.abs(e.clientX - P.drag.x), h = Math.abs(e.clientY - P.drag.y);
      if (w > 5 || h > 5) { P.drag.moved = true; draw({ kind: 'area', x, y, w, h }); }
      return;
    }
    const el = hitAt(e.clientX, e.clientY);
    if (!el) { $('marks').innerHTML = ''; return; }
    const r = el.getBoundingClientRect();
    draw({ kind: 'el', x: r.left, y: r.top, w: r.width, h: r.height }, describe(el));
  });
  root.addEventListener('mousedown', (e) => { if (P.mode && e.button === 0 && e.target.closest('.layer')) { e.preventDefault(); P.drag = { x: e.clientX, y: e.clientY, moved: false }; } });
  root.addEventListener('mouseup', (e) => {
    const d = P.drag;
    P.drag = null;
    if (!P.mode || !d) return;
    const round = (v) => Math.round(v);
    if (d.moved) {
      const x = Math.min(d.x, e.clientX), y = Math.min(d.y, e.clientY);
      compose({ kind: 'area', x: round(x), y: round(y), w: round(Math.abs(e.clientX - d.x)), h: round(Math.abs(e.clientY - d.y)) });
      return;
    }
    const el = hitAt(e.clientX, e.clientY);
    if (!el) return;
    const r = el.getBoundingClientRect();
    compose({ kind: 'el', label: describe(el), path: pathOf(el), tag: el.tagName.toLowerCase(), text: (el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 120), x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height) });
  });
  const put = () => { if (!host.isConnected) document.documentElement.appendChild(host); };
  if (document.documentElement) put(); else addEventListener('DOMContentLoaded', put);
  // Kept last on the page, if the app replaces its body.
  new MutationObserver(put).observe(document, { childList: true, subtree: false });
}

if (location.protocol !== 'app:' && location.protocol !== 'browser:') {
  const WORTH = /pass|user|login|e.?mail|card|cc.?|cvc|cvv|exp|address|street|zip|postal|city|phone|tel|name/i;
  const label = (el) => {
    if (el.labels && el.labels[0]) return el.labels[0].innerText.trim().slice(0, 80);
    return (el.getAttribute('aria-label') || '').slice(0, 80);
  };
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  function fieldsIn(root) {
    const out = [];
    for (const el of (root || document).querySelectorAll('input, select')) {
      const type = (el.getAttribute('type') || (el.tagName === 'SELECT' ? 'select' : 'text')).toLowerCase();
      if (['hidden', 'submit', 'button', 'reset', 'checkbox', 'radio', 'file', 'image', 'search', 'range', 'color'].includes(type)) continue;
      const value = el.tagName === 'SELECT' ? ((el.selectedOptions[0] || {}).text || '') : el.value;
      if (!value || !shown(el)) continue;
      out.push({ tag: el.tagName.toLowerCase(), type, name: el.name || '', id: el.id || '', ac: el.getAttribute('autocomplete') || '', label: label(el), placeholder: el.placeholder || '', value: String(value).slice(0, 500) });
    }
    return out;
  }
  let last = 0;
  function capture(root) {
    const now = Date.now();
    if (now - last < 1200) return;
    const fields = fieldsIn(root);
    const worth = fields.some((f) => f.type === 'password' || f.ac || WORTH.test(`${f.name} ${f.id} ${f.label} ${f.placeholder}`));
    if (!worth) return;
    last = now;
    ipcRenderer.send('form-sent', { url: location.href, fields });
  }
  const ACTION = /sign.?in|log.?in|continue|next|submit|save|place.?order|pay|checkout|register|sign.?up|create|confirm|update|done|add/i;
  addEventListener('submit', (e) => capture(e.target), true);
  addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button, input[type=submit], input[type=button], [role=button], a');
    if (!b) return;
    const form = b.closest('form');
    const text = (b.innerText || b.value || b.getAttribute('aria-label') || '').trim();
    if ((form && (b.type === 'submit' || b.tagName === 'BUTTON')) || ACTION.test(text)) capture(form || document);
  }, true);
  addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') capture(e.target.form || document);
  }, true);
}
