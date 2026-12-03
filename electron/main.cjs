// Electron shell: one window, overlay server, CORS fix for Twitch auth and Kick, links open in the system browser.
const { app, BrowserWindow, shell, session, dialog } = require('electron');
const path = require('node:path');
const { startServer } = require('./server.cjs');

const OVERLAY_PORT = 3737; // shortcut: fixed port, must match src/features/overlays/bridge.ts

// One copy at a time. A second launch asks the open window which copy to keep ('second-instance' below)
// and waits up to 2 min for the lock: it starts if the old one closes, or gets closed by it.
if (app.requestSingleInstanceLock({ pid: process.pid })) start();
else {
  const since = Date.now();
  const wait = setInterval(() => {
    if (app.requestSingleInstanceLock({ retry: true })) clearInterval(wait), start();
    else if (Date.now() - since > 120_000) app.exit();
  }, 500);
}

function start() { app.whenReady().then(() => {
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
  let asking = false;
  app.on('second-instance', async (_e, _argv, _cwd, data) => {
    if (data?.retry || asking) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    asking = true;
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      title: 'ChatDeck is already open',
      message: 'ChatDeck is already open',
      detail: 'Which one do you want to keep?',
      buttons: ['Keep this window', 'Close this window, open the new one'],
      defaultId: 0,
      cancelId: 0,
    });
    asking = false;
    if (response === 1) app.quit();
    else if (data?.pid) try { process.kill(data.pid); } catch {}
  });
}); }

app.on('window-all-closed', () => app.quit());
