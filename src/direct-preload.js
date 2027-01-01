'use strict';
// For the page that holds the direct connections (ui/direct.html): what src/direct.js and it say to each other.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('direct', { on: (fn) => ipcRenderer.on('direct', (e, m) => fn(m)), say: (m) => ipcRenderer.send('direct', m) });
