'use strict';
// While the user signs in in Chrome (chrome.js): a small card of Pylon's over it, with the one button that
// brings them back, and what macOS can tell about that Chrome (its windows, which app is in front). The
// card never takes the keyboard: the user may be typing a password.
const { BrowserWindow, screen } = require('electron');
const { execFile } = require('child_process');
const path = require('path');

const WIDE = 500, PAD = 24, UP = 56; // the card, the room its shadow needs, and how far above the screen's lower edge
const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let logo = '';
const mark = () => { if (!logo) try { logo = 'data:image/png;base64,' + require('electron').nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png')).resize({ width: 56 }).toPNG().toString('base64'); } catch (e) { /* without */ } return logo; };

// { show({ title, sub, busy, buttons }), hide(), close() }. on(id): a button was clicked.
function card({ css, on }) {
  let w = null, ready = null, over = false;
  const make = () => {
    const at = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, h = 64 + 2 * PAD;
    w = new BrowserWindow({ type: 'panel', width: WIDE + 2 * PAD, height: h, x: Math.round(at.x + (at.width - WIDE) / 2 - PAD), y: Math.round(at.y + at.height - UP - 64 - PAD),
      frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, focusable: false, acceptFirstMouse: true, skipTaskbar: true, show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    w.setAlwaysOnTop(true, 'floating');
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    w.on('closed', () => { w = null; });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    const wc = w.webContents;
    ready = w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><meta charset="utf-8"><title>Pylon</title><style>${css()}
      html, body { background: transparent; overflow: hidden; user-select: none; cursor: default; } body { padding: ${PAD}px; }
.fc { width: ${WIDE}px; min-height: 64px; padding: 12px 14px; display: flex; align-items: center; gap: 12px; border-radius: var(--r-xl); background: var(--ask); color: var(--ask-text); box-shadow: 0 0 0 1px var(--ask-ring), var(--e-2); font: var(--t-base)/20px var(--font); -webkit-app-region: drag; }
      .fc img { width: 28px; height: 28px; flex: none; } .tx { flex: 1; min-width: 0; } .tx b { display: block; font-weight: var(--w-label); } .tx small { display: block; font-size: var(--t-sm); line-height: 17px; color: var(--ask-dim); }
      .fc button { -webkit-app-region: no-drag; height: 30px; padding: 0 14px; border: 0; border-radius: var(--r-lg); font: inherit; font-weight: var(--w-label); background: var(--ask-text); color: var(--ask); white-space: nowrap; flex: none; }
      .fc button.q { background: none; color: var(--ask-dim); padding: 0 4px; } .fc button.q:hover { color: var(--ask-text); }
      .fc .ui-spinner { margin: 0 8px; border-color: color-mix(in srgb, var(--ask-text) 25%, transparent); border-top-color: var(--ask-text); }</style><div class="fc"></div>`)).then(async () => {
      // The page has no way into Pylon: it's asked which button was clicked, again and again.
      (async () => { while (!over && !wc.isDestroyed()) { const id = await wc.executeJavaScript('new Promise((r) => { window.said = r; })'); if (!over) on(String(id)); } })().catch(() => { /* closed */ });
    }).catch(() => {});
  };
  return {
    async show(x) {
      if (over) return;
      if (!w) make();
      await ready;
      if (!w || over) return;
      const html = `<img alt="" src="${mark()}"><span class="tx"><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span>${x.busy ? '<span class="ui-spinner sm"></span>' : x.buttons.map((b) => `<button class="${b.primary ? '' : 'q'}" data-id="${esc(b.id)}">${esc(b.label)}</button>`).join('')}`;
      const h = await w.webContents.executeJavaScript(`(() => { const f = document.querySelector('.fc'); f.innerHTML = ${JSON.stringify(html)};
        f.onclick = (e) => { const b = e.target.closest('[data-id]'); if (!b || f.dataset.sent) return; f.dataset.sent = '1'; window.said(b.dataset.id); }; delete f.dataset.sent; return Math.ceil(f.getBoundingClientRect().height); })()`).catch(() => 64);
      if (!w || over) return;
      const b = w.getBounds(), tall = h + 2 * PAD;
      if (tall !== b.height) w.setBounds({ x: b.x, y: b.y + b.height - tall, width: b.width, height: tall });
      if (!this.hidden) w.showInactive();
    },
    hidden: false,
    hide(yes) { this.hidden = !!yes; if (!w) return; if (yes) w.hide(); else w.showInactive(); },
    close() { over = true; if (w) w.destroy(); w = null; },
  };
}

// What macOS says without asking anyone: { front: the app in front (its number), windows: how many windows
// pid has, seen: whether macOS says anything about windows at all }.
const ASK = `ObjC.import('AppKit'); ObjC.import('CoreGraphics');
function run(a) { const l = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(0, 0))) || [], f = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  return JSON.stringify({ front: f.isNil() ? 0 : f.processIdentifier, seen: l.length > 0, windows: l.filter((w) => w.kCGWindowOwnerPID === Number(a[0]) && w.kCGWindowLayer === 0 && w.kCGWindowAlpha > 0 && w.kCGWindowBounds.Width > 200 && w.kCGWindowBounds.Height > 200).length }); }`;
const look = (pid) => new Promise((resolve) => execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', ASK, String(pid)], { timeout: 5000 }, (err, out) => { try { resolve(JSON.parse(out)); } catch (e) { resolve({ front: 0, seen: false, windows: 0 }); } }));

// That app in front, as it is: nothing in it loads again. → whether it came.
const toFront = (pid) => new Promise((resolve) => execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `ObjC.import('AppKit'); function run(a) { const p = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(a[0])); return !p.isNil() && p.activateWithOptions(3) ? 'yes' : 'no'; }`, String(pid)], { timeout: 5000 }, (err, out) => resolve(!err && /yes/.test(out))));

module.exports = { card, look, toFront };
