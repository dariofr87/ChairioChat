// Electron shell: one window, overlay server, CORS fix for Twitch auth and Kick, links open in the system browser.
const { app, BrowserWindow, shell, session } = require('electron');
const path = require('node:path');
const { startServer } = require('./server.cjs');

const OVERLAY_PORT = 3737; // shortcut: fixed port, must match src/features/overlays/bridge.ts

// One copy at a time: opening ChatDeck again focuses the open window.
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  startServer(OVERLAY_PORT, path.join(__dirname, '../dist'));

  // These APIs omit CORS headers; the renderer calls them directly (Twitch device login, Kick chatroom lookup).
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['https://id.twitch.tv/*', 'https://kick.com/api/*'] }, (d, cb) => {
    const headers = Object.fromEntries(
      Object.entries(d.responseHeaders || {}).filter(([k]) => k.toLowerCase() !== 'access-control-allow-origin'),
    );
    cb({ responseHeaders: { ...headers, 'Access-Control-Allow-Origin': ['*'] } });
  });

  const win = new BrowserWindow({
    width: 1000,
    height: 820,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (process.env.VITE_DEV_SERVER_URL) win.loadURL(process.env.VITE_DEV_SERVER_URL);
  else win.loadFile(path.join(__dirname, '../dist/index.html'));
  app.on('second-instance', () => {
    if (win.isMinimized()) win.restore();
    win.focus();
  });
});

app.on('window-all-closed', () => app.quit());
