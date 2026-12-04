// Preload: the one thing the page may ask the main process for (start with Windows).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('chatdeck', { setAutostart: (on) => ipcRenderer.invoke('autostart', !!on) });
