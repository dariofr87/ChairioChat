// Preload: what the page may ask the main process for (start with Windows, the Twitch chat window for Raid Now, chat logs, iRacing telemetry bytes).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('chairiochat', {
  setAutostart: (on) => ipcRenderer.invoke('autostart', !!on),
  setGpu: (on) => ipcRenderer.invoke('gpu', !!on),
  raidWindow: (channel) => ipcRenderer.invoke('raidWindow', String(channel)),
  raidWindowClose: () => ipcRenderer.invoke('raidWindowClose'),
  irsdk: (offset, len) => ipcRenderer.invoke('irsdk', offset, len), // iRacing shared memory bytes or null
  logs: {
    append: (batch) => ipcRenderer.send('log:append', batch),
    list: () => ipcRenderer.invoke('log:list'),
    read: (channel, day, before) => ipcRenderer.invoke('log:read', channel, day, before),
    search: (channel, query) => ipcRenderer.invoke('log:search', channel, query),
    open: () => ipcRenderer.invoke('log:open'),
  },
  data: {
    read: (name) => ipcRenderer.invoke('data:read', name),
    write: (name, text) => ipcRenderer.invoke('data:write', name, text),
  },
});
