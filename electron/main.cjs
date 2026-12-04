// Electron shell: one window (remembers its position), overlay server, CORS fix for Twitch auth and Kick, links open in the system browser, start with Windows.
const { app, BrowserWindow, shell, session, dialog, screen, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

// Window position/size, saved in the app's data folder. Ignored if it would open off-screen (e.g. a monitor was unplugged).
const boundsFile = () => path.join(app.getPath('userData'), 'window.json');
function savedBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    const visible = screen.getAllDisplays().some(({ workArea: a }) => b.x < a.x + a.width - 50 && b.x + b.width > a.x + 50 && b.y >= a.y - 10 && b.y < a.y + a.height - 50);
    return visible ? b : null;
  } catch {
    return null;
  }
}
// Start with Windows. From a git checkout it runs start.bat (updates, then launches, as you do by hand); an installed app runs itself.
function setAutostart(on) {
  const bat = path.join(__dirname, '..', 'start.bat');
  const target = !app.isPackaged && fs.existsSync(bat) ? { path: bat, args: [] } : { path: process.execPath, args: [] };
  app.setLoginItemSettings({ openAtLogin: on, name: 'ChatDeck', ...target });
}
ipcMain.handle('autostart', (_e, on) => setAutostart(on));

// Raid Now: Twitch's API can't skip the raid countdown, so open your Twitch popout chat (its raid banner has Raid Now).
// Own persistent session: you log in to twitch.tv here once.
let raidWin = null;
ipcMain.handle('raidWindow', (_e, channel) => {
  if (!/^\w+$/.test(String(channel))) return;
  const url = `https://www.twitch.tv/popout/${channel}/chat?popout=`;
  if (raidWin && !raidWin.isDestroyed()) return void (raidWin.loadURL(url).catch(() => {}), raidWin.focus());
  raidWin = new BrowserWindow({ width: 420, height: 700, title: 'Twitch chat: Raid Now', autoHideMenuBar: true, webPreferences: { partition: 'persist:twitch' } });
  const ua = raidWin.webContents.getUserAgent().replace(/ (chatdeck|Electron)\/\S+/gi, ''); // Twitch treats Electron as an unsupported browser
  raidWin.webContents.setUserAgent(ua);
  raidWin.webContents.setWindowOpenHandler(({ url: u }) => (/^https:\/\/(www\.|id\.|passport\.)?twitch\.tv\//.test(u) ? { action: 'allow' } : (/^https?:\/\//.test(u) && shell.openExternal(u), { action: 'deny' })));
  raidWin.loadURL(url).catch(() => {}); // offline: the window shows Chromium's error page
});
ipcMain.handle('raidWindowClose', () => raidWin && !raidWin.isDestroyed() && raidWin.close());

function rememberBounds(win) {
  let t;
  const save = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (win.isDestroyed() || win.isMinimized()) return;
      try {
        fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
      } catch {}
    }, 500);
  };
  ['move', 'resize', 'maximize', 'unmaximize'].forEach((e) => win.on(e, save));
}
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

  // These APIs omit CORS headers; the renderer calls them directly (Twitch device login, Kick chatroom lookup, StreamElements bot import, Open-Meteo weather for $(weather)).
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['https://id.twitch.tv/*', 'https://kick.com/api/*', 'https://api.streamelements.com/*', 'https://geocoding-api.open-meteo.com/*', 'https://api.open-meteo.com/*'] }, (d, cb) => {
    const headers = Object.fromEntries(
      Object.entries(d.responseHeaders || {}).filter(([k]) => k.toLowerCase() !== 'access-control-allow-origin'),
    );
    const se = d.url.startsWith('https://api.streamelements.com/') ? { 'Access-Control-Allow-Headers': ['Authorization, Accept'] } : {};
    cb({ responseHeaders: { ...headers, ...se, 'Access-Control-Allow-Origin': ['*'] } });
  });

  const saved = savedBounds();
  const win = new BrowserWindow({
    width: saved?.width ?? 1000,
    height: saved?.height ?? 820,
    ...(saved ? { x: saved.x, y: saved.y } : {}),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.cjs') },
  });
  if (saved?.maximized) win.maximize();
  rememberBounds(win);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url === win.webContents.getURL()) return; // reloads are fine
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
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
