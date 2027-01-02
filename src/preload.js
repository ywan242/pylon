'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CHANNELS = ['pyl', 'add-conn', 'agent-window', 'new-ws', 'choose-conns', 'focus-address', 'prefs', 'prompt', 'prompt-done', 'voice', 'voice-toggle', 'voice-level', 'side-toast', 'devices', 'device-dialog', 'off', 'place'];

addEventListener('paste', (e) => { if (e.isTrusted) ipcRenderer.send('pasted'); }, true); // (as in page-preload.js)

// An error comes as main threw it: Electron puts "Error invoking remote method 'page': Error:" before its words. Taken off
// here, so no page shows it.
const asSaid = (p) => p.catch((e) => { throw new Error(String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')); });
contextBridge.exposeInMainWorld('browser', {
  invoke: (cmd, arg) => asSaid(ipcRenderer.invoke('ui', cmd, arg)),
  // Where a file dropped on the side panel is.
  pathOf: (f) => { try { const p = webUtils.getPathForFile(f) || ''; ipcRenderer.send('dropped', p); return p; } catch (e) { return ''; } },
  on: (channel, fn) => {
    if (CHANNELS.includes(channel)) ipcRenderer.on(channel, (e, data) => fn(data));
  },
});
