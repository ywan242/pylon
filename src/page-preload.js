'use strict';
// Runs in every tab, in a world of its own that the page can't reach.
// - On Pylon's own pages (browser://home, connection, task, term, settings) it gives them a
//   way to talk to Pylon. No other page gets it.
// - On every other page it notices when a form with sign-in, card or address fields is sent, and
//   tells the browser, which may offer to save it to the vault. Nothing is kept unless you say so.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

if (location.protocol === 'browser:') {
  const EVENTS = ['pyl', 'settings', 'status', 'login', 'vault', 'focus', 'tasks', 'memo', 'term', 'activity', 'gate', 'pane', 'notes', 'triggers', 'calendar', 'files', 'sheet', 'sheets', 'designs', 'dashboards', 'share', 'frame', 'tasklive', 'designlive'];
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
  ipcRenderer.on('app:frame-action', (e, id) => { for (const fn of frameFns) { try { fn(String(id)); } catch (er) { console.error(er); } } });
  // Bytes for a file argument: a Blob, ArrayBuffer or typed array.
  const bytesOf = async (v) => (v instanceof Blob ? new Uint8Array(await v.arrayBuffer()) : v instanceof ArrayBuffer ? new Uint8Array(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : v);
  const url = (sub, p) => `app://${cmd}/${sub}/${String(p || '').split('/').map(encodeURIComponent).join('/')}`;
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
    share: () => ipcRenderer.invoke('app', 'share', {}),
  });
} else {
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
