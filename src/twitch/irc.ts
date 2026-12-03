// Twitch IRC over WebSocket: line parser + connection with auto-reconnect.
export type IrcMsg = { tags: Record<string, string>; prefix: string; command: string; params: string[] };

const ESC: Record<string, string> = { s: ' ', ':': ';', '\\': '\\', r: '\r', n: '\n' };
const unescape = (v: string) => v.replace(/\\(.)/g, (_, c: string) => ESC[c] ?? c);

export function parseLine(line: string): IrcMsg {
  const tags: Record<string, string> = {};
  let i = 0;
  if (line[0] === '@') {
    const sp = line.indexOf(' ');
    for (const kv of line.slice(1, sp).split(';')) {
      const eq = kv.indexOf('=');
      if (eq < 0) tags[kv] = '';
      else tags[kv.slice(0, eq)] = unescape(kv.slice(eq + 1));
    }
    i = sp + 1;
  }
  let prefix = '';
  if (line[i] === ':') {
    const sp = line.indexOf(' ', i);
    prefix = line.slice(i + 1, sp);
    i = sp + 1;
  }
  const t = line.indexOf(' :', i);
  const [command = '', ...params] = (t < 0 ? line.slice(i) : line.slice(i, t)).split(' ').filter(Boolean);
  if (t >= 0) params.push(line.slice(t + 2));
  return { tags, prefix, command, params };
}

type Opts = {
  channel: string;
  auth: () => { login: string; token: string } | null; // read on every (re)connect so a refreshed token is used
  onAuthFail?: () => Promise<unknown>; // token rejected: refresh it before reconnecting
  onMsg: (m: IrcMsg) => void;
  onState: (s: 'connecting' | 'connected' | 'disconnected') => void;
};

export function connectIrc(o: Opts) {
  let ws: WebSocket;
  let closed = false;
  let delay = 1000;
  let fixing: Promise<unknown> | null = null;
  const open = () => {
    const a = o.auth();
    o.onState('connecting');
    ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    ws.onopen = () => {
      delay = 1000;
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      if (a) ws.send(`PASS oauth:${a.token}`);
      ws.send(`NICK ${a ? a.login : 'justinfan' + ((Math.random() * 1e5) | 0)}`);
      ws.send(`JOIN #${o.channel.toLowerCase()}`);
      o.onState('connected');
    };
    ws.onmessage = (e) => {
      for (const l of String(e.data).split('\r\n')) {
        if (!l) continue;
        const m = parseLine(l);
        if (m.command === 'PING') ws.send(`PONG :${m.params[0]}`);
        else if (m.command === 'RECONNECT') ws.close();
        else if (m.command === 'NOTICE' && /authentication failed|improperly formatted auth/i.test(m.params[1] ?? '')) fixing = o.onAuthFail?.().catch(() => {}) ?? null;
        else o.onMsg(m);
      }
    };
    ws.onclose = () => {
      o.onState('disconnected');
      if (closed) return;
      const wait = delay;
      delay = Math.min(delay * 2, 30000);
      Promise.resolve(fixing).finally(() => ((fixing = null), closed || setTimeout(open, wait)));
    };
  };
  open();
  return {
    send: (raw: string) => ws.readyState === WebSocket.OPEN && ws.send(raw),
    close: () => {
      closed = true;
      ws.close();
    },
  };
}
