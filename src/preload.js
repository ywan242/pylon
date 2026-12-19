'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = ['pyl', 'add-conn', 'agent-window', 'new-ws', 'choose-conns', 'focus-address', 'prefs', 'prompt', 'prompt-done', 'voice', 'voice-toggle', 'voice-level'];

contextBridge.exposeInMainWorld('browser', {
  invoke: (cmd, arg) => ipcRenderer.invoke('ui', cmd, arg),
  on: (channel, fn) => {
    if (CHANNELS.includes(channel)) ipcRenderer.on(channel, (e, data) => fn(data));
  },
});
