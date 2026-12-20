'use strict';
// The agent's pointer on a page: where it clicks, what it types, which keys it presses, so the
// user can follow along. Drawn by Pylon inside the page (its own isolated world, a closed
// shadow root that takes no clicks), never seen by the agent: it's hidden for screenshots.

const SCRIPT = String.raw`(() => {
  if (window.__pylPointer) return window.__pylPointer;
  const host = document.createElement('pyl-agent-pointer');
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;display:block;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = '<style>'
    + ':host{all:initial}'
    + '.p{position:fixed;left:0;top:0;transform:translate(-100px,-100px);transition:transform .18s cubic-bezier(.3,.7,.2,1),opacity .3s;opacity:0;will-change:transform}'
    + '.p svg{display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))}'
    + '.tag{position:absolute;left:16px;top:18px;white-space:nowrap;font:600 11px/1 -apple-system,system-ui,sans-serif;color:#fff;background:#E8572B;padding:4px 7px;border-radius:9px;box-shadow:0 1px 3px rgba(0,0,0,.25)}'
    + '.tag kbd{font:600 10.5px ui-monospace,Menlo,monospace;background:rgba(255,255,255,.22);border-radius:4px;padding:1px 5px;margin-left:5px}'
    + '.r{position:fixed;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;border:2px solid #E8572B;animation:r .55s ease-out forwards}'
    + '@keyframes r{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}'
    + '.f{position:fixed;border-radius:6px;box-shadow:0 0 0 2px #E8572B,0 0 0 6px rgba(232,87,43,.22);transition:opacity .4s;opacity:0}'
    + '</style>'
    + '<div class="f"></div><div class="p"><svg width="20" height="22" viewBox="0 0 20 22"><path d="M2 1.5 L2 17.5 L6.3 13.6 L9.2 20.2 L12.1 18.9 L9.3 12.4 L15.2 12.2 Z" fill="#E8572B" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><div class="tag"></div></div>';
  const p = root.querySelector('.p'), tag = root.querySelector('.tag'), ring = root.querySelector('.f');
  const mount = () => { if (!host.isConnected) (document.body || document.documentElement).appendChild(host); };
  let x = -100, y = -100, idle = null, who = 'Agent', target = null, follow = null;
  // Where the page puts this overlay: the window's corner, unless something around it (a transform on
  // the body, say) moves what's fixed. Points are in the window's terms, so take that away.
  const at = () => { const h = host.getBoundingClientRect(); return [h.left, h.top]; };
  // The outline stays on its field while the page moves (a menu opens, the page scrolls); gone with it.
  const place = () => {
    if (!target || !target.isConnected) { ring.style.opacity = '0'; target = null; clearInterval(follow); follow = null; return; }
    const b = target.getBoundingClientRect(), [ox, oy] = at();
    if (b.width < 1 && b.height < 1) { ring.style.opacity = '0'; return; }
    Object.assign(ring.style, { left: b.left - ox + 'px', top: b.top - oy + 'px', width: b.width + 'px', height: b.height + 'px' });
  };
  const unring = () => { ring.style.opacity = '0'; target = null; clearInterval(follow); follow = null; };
  const label = (extra) => { tag.textContent = who; if (extra) { const k = document.createElement('kbd'); k.textContent = extra; tag.appendChild(k); } };
  const later = () => { clearTimeout(idle); idle = setTimeout(() => { p.style.opacity = '0'; unring(); }, 6000); };
  const api = {
    // Glide to a point; resolves once it's there.
    move(nx, ny, name) {
      mount();
      if (name) who = name;
      label();
      const first = p.style.opacity !== '1';
      const [ox, oy] = at();
      if (first) { p.style.transition = 'none'; p.style.transform = 'translate(' + (nx - ox) + 'px,' + (ny - oy + 40) + 'px)'; p.getBoundingClientRect(); p.style.transition = ''; }
      p.style.opacity = '1';
      p.style.transform = 'translate(' + (nx - ox) + 'px,' + (ny - oy) + 'px)';
      const far = Math.hypot(nx - x, ny - y) > 2 || first;
      x = nx; y = ny;
      later();
      return new Promise((r) => setTimeout(r, far ? 200 : 0));
    },
    click(cx, cy) {
      mount();
      const d = document.createElement('div');
      const [ox, oy] = at();
      d.className = 'r'; d.style.left = cx - ox + 'px'; d.style.top = cy - oy + 'px';
      root.appendChild(d);
      setTimeout(() => d.remove(), 600);
      later();
    },
    // The field it's typing into, outlined; and keys it presses, on its tag.
    field() {
      mount();
      let el = document.activeElement;
      while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
      if (!el || el === document.body) { unring(); return; }
      target = el;
      place();
      ring.style.opacity = target ? '1' : '0';
      if (!follow) follow = setInterval(place, 100);
      const b = el.getBoundingClientRect();
      if (p.style.opacity !== '1') api.move(Math.min(b.right - 8, b.left + 24), b.top + b.height / 2, '');
      later();
    },
    keys(text) { mount(); label(text); p.style.opacity = '1'; later(); },
    typing(on) { label(on ? 'typing' : ''); if (!on) setTimeout(unring, 1200); later(); },
    // Out of sight while the agent takes a screenshot; back after.
    hide(h) { host.style.visibility = h ? 'hidden' : ''; },
  };
  Object.defineProperty(window, '__pylPointer', { value: api });
  return api;
})()`;

const WORLD = 'pyl-pointer';
const call = (t, expr) => t.evalIsolated(`(${SCRIPT}, window.__pylPointer.${expr})`, WORLD).catch(() => {});

module.exports = {
  move: (t, x, y, who) => { try { const b = t.view.getBounds(), z = t.wc.getZoomFactor(); t.agentSpot = { at: Date.now(), to: [x * z / b.width, y * z / b.height] }; } catch (e) { /* no view */ } return call(t, `move(${+x || 0}, ${+y || 0}, ${JSON.stringify(String(who || 'Agent').slice(0, 40))})`); },
  click: (t, x, y) => call(t, `click(${+x || 0}, ${+y || 0})`),
  field: (t) => call(t, 'field()'),
  keys: (t, text) => call(t, `keys(${JSON.stringify(String(text).slice(0, 30))})`),
  typing: (t, on) => call(t, `typing(${on ? 'true' : 'false'})`),
  hide: (t, h) => call(t, `hide(${h ? 'true' : 'false'})`),
};
