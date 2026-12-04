// Preload: what the page may ask the main process for (start with Windows, the Twitch chat window for Raid Now).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('chatdeck', {
  setAutostart: (on) => ipcRenderer.invoke('autostart', !!on),
  raidWindow: (channel) => ipcRenderer.invoke('raidWindow', String(channel)),
  raidWindowClose: () => ipcRenderer.invoke('raidWindowClose'),
});
