'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CHANNELS = ['pyl', 'add-conn', 'agent-window', 'new-ws', 'choose-conns', 'focus-address', 'prefs', 'prompt', 'prompt-done', 'voice', 'voice-toggle', 'voice-level', 'side-toast', 'devices', 'device-dialog'];

addEventListener('paste', (e) => { if (e.isTrusted) ipcRenderer.send('pasted'); }, true); // (as in page-preload.js)

contextBridge.exposeInMainWorld('browser', {
  invoke: (cmd, arg) => ipcRenderer.invoke('ui', cmd, arg),
  // Where a file dropped on the side panel is.
  pathOf: (f) => { try { const p = webUtils.getPathForFile(f) || ''; ipcRenderer.send('dropped', p); return p; } catch (e) { return ''; } },
  on: (channel, fn) => {
    if (CHANNELS.includes(channel)) ipcRenderer.on(channel, (e, data) => fn(data));
  },
});
