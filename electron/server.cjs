// Local server for OBS (127.0.0.1 only): serves overlay pages from dist/ and relays messages between the app and overlays.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { WebSocketServer } = require('ws');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

function startServer(port, root) {
  const retained = new Map(); // last message per type, sent to overlays that connect later
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/overlay.html';
    const file = path.join(root, path.normalize(p));
    if (!file.startsWith(root)) return res.writeHead(404).end();
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(data);
    });
  });
  // Only ChairioChat (file:// page or dev server) and overlay pages served here may connect. Browsers send an Origin,
  // so a random website can't push text onto your stream; tools without one (OBS docks, scripts) still can.
  const allowed = new Set([undefined, 'null', 'file://', `http://127.0.0.1:${port}`, `http://localhost:${port}`, 'http://localhost:5173', 'http://127.0.0.1:5173']);
  const wss = new WebSocketServer({ server, verifyClient: ({ origin }) => allowed.has(origin) });
  wss.on('connection', (ws) => {
    for (const m of retained.values()) ws.send(m);
    ws.on('message', (raw) => {
      const s = raw.toString();
      let msg;
      try {
        msg = JSON.parse(s);
      } catch {
        return;
      }
      if (msg.retain) retained.set(msg.type, s);
      for (const c of wss.clients) if (c !== ws && c.readyState === 1) c.send(s);
    });
  });
  // Port taken (another ChairioChat or app): log and keep the app running without overlays. wss re-emits server
  // errors and throws if nobody listens, which was the crash.
  // Retries a few times: when switching copies, the old one may still be letting go of the port.
  let tries = 0;
  const onError = (e) => {
    if (e.code === 'EADDRINUSE' && ++tries <= 5) return setTimeout(() => server.listen(port, '127.0.0.1'), 1000);
    console.error(`Overlay server could not start on port ${port}:`, e.message);
  };
  server.on('error', onError);
  wss.on('error', onError);
  server.listen(port, '127.0.0.1');
}

module.exports = { startServer };
