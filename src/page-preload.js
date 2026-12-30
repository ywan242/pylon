'use strict';
// Runs in every tab, in a world of its own that the page can't reach.
// - On Pylon's own pages (browser://home, connection, task, term, settings) it gives them a
//   way to talk to Pylon. No other page gets it.
// - On every other page it notices when a form with sign-in, card or address fields is sent, and
//   tells the browser, which may offer to save it to the vault. Nothing is kept unless you say so.
const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');

// Pasted, from a menu too: an update by itself waits for what's half written (main.js, quiet).
addEventListener('paste', (e) => { if (e.isTrusted) ipcRenderer.send('pasted'); }, true);

if (location.protocol === 'browser:') {
  const EVENTS = ['seen', 'side', 'shown', 'theirs', 'site', 'cards', 'email', 'usage', 'pyl', 'settings', 'status', 'login', 'vault', 'focus', 'tasks', 'picked', 'barover', 'needs', 'memo', 'term', 'gate', 'pane', 'notes', 'hooks', 'access', 'project', 'calendar', 'files', 'sheet', 'sheets', 'designs', 'dashboards', 'videos', 'share', 'frame', 'tasklive', 'tasksay', 'draft', 'designlive', 'changefocus', 'comments', 'commentfocus', 'asks', 'setup', 'ws', 'design', 'devices', 'answered', 'quiet'];
  let seen = true; // on screen now (src/page-tell.js); document.hidden doesn't know
  ipcRenderer.on('page:seen', (e, on) => { seen = !!on; });
  // An error comes as main threw it: Electron puts "Error invoking remote method 'page': Error:" before its words. Taken off
  // here, so no page shows it.
  const asSaid = (p) => p.catch((e) => { throw new Error(String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')); });
  contextBridge.exposeInMainWorld('browser', {
    seen: () => seen,
    invoke: (cmd, arg) => asSaid(ipcRenderer.invoke('page', cmd, arg)),
    // Where a file dropped on the page is on disk (Files moves it from there).
    pathOf: (f) => { try { const p = webUtils.getPathForFile(f) || ''; ipcRenderer.send('dropped', p); return p; } catch (e) { return ''; } },
    on: (ch, fn) => { if (EVENTS.includes(ch)) ipcRenderer.on('page:' + ch, (e, d) => fn(d)); },
  });
  // A header marked -webkit-app-region: drag moves the window. macOS doesn't always do it for a
  // page in a view of its own; when the press reaches the page, Pylon moves the window itself
  // (winDrag in main). Where macOS does it, the press never gets here.
  const region = (el) => {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.matches('button, a, input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return '';
      const r = getComputedStyle(n).getPropertyValue('-webkit-app-region');
      if (r === 'drag' || r === 'no-drag') return r;
    }
    return '';
  };
  let dragging = false;
  const stop = () => { if (dragging) { dragging = false; ipcRenderer.send('win-drag', 'stop'); } };
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.ctrlKey || e.defaultPrevented || region(e.target) !== 'drag') return;
    e.preventDefault(); // no text selection while moving
    if (e.detail === 2) { stop(); ipcRenderer.send('win-drag', 'double'); return; }
    dragging = true;
    ipcRenderer.send('win-drag', 'start');
  }, true);
  window.addEventListener('mouseup', stop, true);
  window.addEventListener('blur', stop);
  document.addEventListener('visibilitychange', stop);
} else if (location.protocol === 'app:') {
  // An app made for Pylon (docs/APPS.md): its page gets one object, pylon, and nothing else of
  // Pylon's. Calls go to its own functions only (main checks the page is the app's own).
  const cmd = location.hostname;
  // Text put in without a key (dictated, pasted from a menu, from the phone): Enter after it is no click (app-out.js).
  addEventListener('beforeinput', (e) => { if (e.isTrusted) ipcRenderer.send('app-typed'); }, true);
  const ev = {};
  const frameFns = [];
  const fire = (name, v) => { for (const fn of ev[name] || []) { try { fn(v); } catch (e) { console.error(e); } } };
  ipcRenderer.on('app:event', (e, d) => { if (d && d.event) fire(d.event, d.values); });
  // Its data/ edited from outside: a page listening for data.changed reads it again; others reload.
  ipcRenderer.on('app:data', (e, d) => { if ((ev['data.changed'] || []).length) fire('data.changed', { files: (d && d.files) || [] }); else ipcRenderer.invoke('app', 'again').catch(() => location.reload()); });
  // Loaded again: what it showed stays over it until it's drawn, then fades out (src/old-page.js). In a root of its own,
  // so the app's own code never finds it.
  const was = ipcRenderer.sendSync('app:was');
  if (was) {
    const box = document.createElement('div'), c = document.createElement('canvas'), px = new Uint8ClampedArray(was.px);
    for (let i = 0; i < px.length; i += 4) { const b = px[i]; px[i] = px[i + 2]; px[i + 2] = b; }
    c.width = was.w; c.height = was.h;
    c.getContext('2d').putImageData(new ImageData(px, was.w, was.h), 0, 0);
    c.style.cssText = 'display:block;width:100%;height:100%';
    box.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none';
    box.attachShadow({ mode: 'closed' }).append(c);
    const put = () => { if (document.documentElement) document.documentElement.append(box); return !!document.documentElement; };
    if (!put()) new MutationObserver((l, o) => { if (put()) o.disconnect(); }).observe(document, { childList: true });
    let quiet, left = false;
    const leave = () => {
      if (left) return;
      left = true; clearTimeout(quiet); look.disconnect();
      const a = box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 100 : 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' });
      a.onfinish = a.oncancel = () => box.remove();
    };
    // Drawn: loaded, something in it, and nothing more put there for a moment. One that never rests, or stays empty, isn't waited for.
    const some = () => { const b = document.body; return !!b && (!!b.innerText.trim() || !!b.querySelector('canvas, img, svg, video, input, button')); };
    const rest = () => { clearTimeout(quiet); quiet = setTimeout(() => { if (some()) leave(); }, 80); }, look = new MutationObserver(rest);
    addEventListener('load', () => { look.observe(document, { subtree: true, childList: true, characterData: true }); rest(); setTimeout(() => { if (some()) leave(); }, 1000); });
    setTimeout(leave, 3000);
    for (const e of ['pointerdown', 'keydown', 'wheel', 'resize']) addEventListener(e, leave, { capture: true, once: true, passive: true });
  }
  // Its changes (asked with pylon.agent.ask): the app hears of them (asks), and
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
  // Run in the page's own world: on the way to this one only an Error keeps its words (a DOMException, an event or a
  // plain object loses them), so what went wrong is put in words there.
  let inPage = null;
  const tryIn = () => (inPage = inPage || contextBridge.executeInMainWorld({ func: () => {
    const words = (e) => {
      if (e === undefined || e === null || e === '') return '';
      if (typeof e !== 'object') return String(e);
      if (e instanceof Event) { const t = e.target, at = t && t.tagName ? `<${t.tagName.toLowerCase()}> ${t.currentSrc || t.src || t.href || ''}`.trim() : ''; return e.message || words(e.error || e.reason || (t && t.error)) || `“${e.type}”${at ? ` on ${at}` : ''}`; }
      const said = typeof e.message === 'string' ? e.message : '';
      if (e instanceof DOMException) return said ? `${e.name}: ${said}` : e.name;
      if (said) return said;
      if (e instanceof Error) return e.name === 'Error' ? '' : e.name;
      if (e.error) return words(e.error);
      let s = '';
      try { s = JSON.stringify(e); } catch (er) { try { s = Object.entries(e).map(([k, v]) => `${k}: ${v && typeof v === 'object' ? '…' : String(v)}`).join(', '); } catch (x) { /* nothing to say */ } }
      return s && s !== '{}' ? s : (e.constructor && e.constructor !== Object && e.constructor.name) || '';
    };
    return async (fn, args) => {
      try { return { value: await fn(args) }; }
      catch (e) { let s = ''; try { s = words(e); } catch (er) { /* it can't be read */ } return { error: s || 'It failed without saying why.' }; }
    };
  } }));
  const runJob = async (j) => {
    const done = (r) => ipcRenderer.invoke('app', 'job-done', Object.assign({ id: j.id }, r));
    let r;
    try { r = await tryIn()(jobFns[j.name], j.args || {}); if (!r.error) r = { value: await outBytes(r.value) }; }
    catch (e) { r = { error: String((e && e.message) || e) }; }
    done(r).catch((e) => done({ error: `What it gave back can’t be handed over: ${e.message}` })).catch(() => {});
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
  // Beside an agent: the comments' pins on its page (ui/pages/comment.js), which main runs in this
  // world; the app's page and its pylon don't change. Writing one is in a view of Pylon's own.
  const heard = [];
  globalThis.pylonPart = { invoke: (a) => ipcRenderer.invoke('app', 'comments', a), hear: (fn) => heard.push(fn) };
  ipcRenderer.on('app:comments', (e, m) => { for (const fn of heard) fn(m); });
  const pins = () => ipcRenderer.invoke('app', 'beside', {}).catch(() => {});
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', pins); else pins();
}

// Rings on the parts of an app's page being changed (asked with pylon.agent.ask),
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

if (location.protocol !== 'app:' && location.protocol !== 'browser:') {
  // Passkeys on a tab's very first page, before its scripts run (main.js, passkey-help). Later ones have it already.
  if (/^https?:$/.test(location.protocol) && history.length <= 1 && window.PublicKeyCredential) {
    const help = ipcRenderer.sendSync('passkey-help');
    if (help) webFrame.executeJavaScript(help).catch(() => {});
  }
  const WORTH = /pass|user|login|e.?mail|card|cc.?|cvc|cvv|exp|address|street|zip|postal|city|phone|tel|name/i;
  const label = (el) => {
    if (el.labels && el.labels[0]) return el.labels[0].innerText.trim().slice(0, 80);
    return (el.getAttribute('aria-label') || '').slice(0, 80);
  };
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  // Boxes that were for a password once: “show password” makes one an ordinary text box. Seen before the page's own
  // scripts hear of the press or the key.
  const secret = new WeakSet();
  const seen = () => { for (const el of document.querySelectorAll('input[type=password]')) secret.add(el); };
  for (const k of ['pointerdown', 'click', 'keydown', 'focusin', 'input', 'change']) addEventListener(k, seen, true);
  function fieldsIn(root) {
    const out = [];
    for (const el of (root || document).querySelectorAll('input, select')) {
      const type = (el.getAttribute('type') || (el.tagName === 'SELECT' ? 'select' : 'text')).toLowerCase();
      if (['hidden', 'submit', 'button', 'reset', 'checkbox', 'radio', 'file', 'image', 'search', 'range', 'color'].includes(type)) continue;
      const value = el.tagName === 'SELECT' ? ((el.selectedOptions[0] || {}).text || '') : el.value;
      if (!value || !shown(el)) continue;
      out.push({ tag: el.tagName.toLowerCase(), type, name: el.name || '', id: el.id || '', ac: el.getAttribute('autocomplete') || '', label: label(el), placeholder: el.placeholder || '', pw: type === 'password' || secret.has(el), value: String(value).slice(0, 500) });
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
