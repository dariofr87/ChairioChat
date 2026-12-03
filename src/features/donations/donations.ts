// StreamElements and Streamlabs donations as chat alerts. Both use legacy socket.io (Engine.IO v3), spoken here directly.
import { useChat } from '../chat/store';
import { useSettings } from '../../settings';
import { credit } from '../stream/stats';
import { fire } from '../triggers/triggers';

type Emit = (event: string, data: unknown) => void;

/** Minimal socket.io v2 client: connect, ping, emit, receive events. */
export function socketIo(url: string, onOpen: (emit: Emit) => void, onEvent: (name: string, data: any) => void) {
  let ws: WebSocket;
  let ping: ReturnType<typeof setInterval>;
  let closed = false;
  const open = () => {
    ws = new WebSocket(url);
    ws.onmessage = (e) => {
      const s = String(e.data);
      if (s[0] === '0') ping = setInterval(() => ws.send('2'), JSON.parse(s.slice(1)).pingInterval);
      else if (s === '40') onOpen((n, d) => ws.send('42' + JSON.stringify([n, d])));
      else if (s.startsWith('42')) {
        const [name, data] = JSON.parse(s.slice(2));
        onEvent(name, data);
      }
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (!closed) setTimeout(open, 5000);
    };
  };
  open();
  return () => {
    closed = true;
    ws.close();
  };
}

export function donation(name: string, amount: string, message?: string) {
  credit('Donations', name);
  fire('donation', { user: name, amount, message });
  if (useSettings.getState().alertDonations) useChat.getState().add({ kind: 'alert', icon: 'donation', text: `${name} donated ${amount}`, say: message || undefined, names: [{ name }] });
}

export function startStreamElements(jwt: string) {
  return socketIo(
    'wss://realtime.streamelements.com/socket.io/?EIO=3&transport=websocket',
    (emit) => emit('authenticate', { method: 'jwt', token: jwt.trim() }),
    (name, d) => {
      if (name === 'authenticated') useChat.getState().notice('StreamElements connected.');
      else if (name === 'unauthorized') useChat.getState().notice('StreamElements: token rejected. Copy the JWT again.');
      else if (name === 'event' && d.type === 'tip') donation(d.data.displayName ?? d.data.username, `${d.data.amount} ${d.data.currency ?? ''}`.trim(), d.data.message);
      // Test events from the StreamElements dashboard ("Emulate").
      else if (name === 'event:test' && d.listener === 'tip-latest') donation(d.event.name, String(d.event.amount), d.event.message);
    },
  );
}

export function startStreamlabs(socketToken: string) {
  return socketIo(
    `wss://sockets.streamlabs.com/socket.io/?EIO=3&transport=websocket&token=${encodeURIComponent(socketToken.trim())}`,
    () => useChat.getState().notice('Streamlabs connected.'),
    (name, d) => {
      if (name === 'event' && d.type === 'donation') for (const m of d.message) donation(m.name, m.formatted_amount ?? String(m.amount), m.message);
    },
  );
}
