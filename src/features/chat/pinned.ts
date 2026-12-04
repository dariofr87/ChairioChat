// Twitch's own pinned chat message (the one mods pin in chat), shown at the bottom of the events column.
// Current pin: Helix GET /chat/pins (mods only). Changes: Twitch PubSub topic pinned-chat-updates-v1.<channel id>
// (undocumented, no login needed; same as Chatterino), plus a poll every 2 min in case PubSub goes away.
import { create } from 'zustand';
import { helix } from '../../twitch/helix';
import { useSession } from '../../session';
import { useChat, type ChatMsg } from './store';

export type Pin = { id: string; text: string; login: string; name: string; userId?: string; by: string; startsAt: number; endsAt?: number };
export const usePinned = create<{ pin: Pin | null }>(() => ({ pin: null }));

const ids = () => {
  const s = useSession.getState();
  return s.roomId && s.auth?.userId ? `broadcaster_id=${s.roomId}&moderator_id=${s.auth.userId}` : null;
};

/** Twitch's GET /chat/pins item -> Pin. */
export function toPin(d: any): Pin {
  return {
    id: d.message_id,
    text: d.message?.text ?? '',
    login: d.sender_user_login,
    name: d.sender_user_name || d.sender_user_login,
    userId: d.sender_user_id,
    by: d.pinned_by_user_name || d.pinned_by_user_login || '',
    startsAt: Date.parse(d.starts_at) || Date.now(),
    endsAt: d.ends_at ? Date.parse(d.ends_at) : undefined,
  };
}

let asked = 0;
export async function refreshPin() {
  const q = ids();
  if (!q) return;
  const n = ++asked; // only the newest answer counts
  try {
    const d = await helix(`/chat/pins?${q}`);
    if (n === asked) usePinned.setState({ pin: d.data?.[0] ? toPin(d.data[0]) : null });
  } catch { /* not a mod here, or Twitch hiccup: keep what we have */ }
}

export async function unpin() {
  const pin = usePinned.getState().pin;
  if (!pin) return;
  if (!useSession.getState().demo) await helix(`/chat/pins?${ids()}&message_id=${encodeURIComponent(pin.id)}`, { method: 'DELETE' });
  usePinned.setState({ pin: null });
}

/** Pins a chat line in Twitch chat until it's unpinned. Twitch refuses (409) while another message is pinned, so that one is unpinned first. */
export async function pinMessage(m: ChatMsg) {
  const pin: Pin = { id: m.id, text: m.text, login: m.login!, name: m.name!, userId: m.userId, by: useSession.getState().auth?.login ?? 'you', startsAt: Date.now() };
  const s = useSession.getState();
  if (!s.demo) {
    const put = () => helix('/chat/pins', { method: 'PUT', body: { broadcaster_id: s.roomId, moderator_id: s.auth?.userId, message_id: m.id } });
    try {
      await put();
    } catch (e) {
      if (!usePinned.getState().pin) throw e;
      await unpin();
      await put();
    }
  }
  usePinned.setState({ pin });
  if (!s.demo) refreshPin(); // Twitch's own copy (pinned by, end time)
}

/** Watches pins for a channel (Twitch user id, or 'demo'). Returns stop. */
export function startPins(channelId: string) {
  usePinned.setState({ pin: null });
  if (channelId === 'demo') return demoPins();
  let ws: WebSocket | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout>;
  let ping: ReturnType<typeof setInterval>;
  const connect = () => {
    ws = new WebSocket('wss://pubsub-edge.twitch.tv');
    ws.onopen = () => {
      ws?.send(JSON.stringify({ type: 'LISTEN', nonce: 'pins', data: { topics: [`pinned-chat-updates-v1.${channelId}`] } }));
      ping = setInterval(() => ws?.send('{"type":"PING"}'), 4 * 60_000);
      refreshPin(); // may have changed while disconnected
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.type === 'RECONNECT') return ws?.close();
      if (m.type !== 'MESSAGE') return;
      const type = JSON.parse(m.data?.message ?? '{}').type;
      if (type === 'unpin-message') usePinned.setState({ pin: null });
      else refreshPin(); // pin-message, update-message
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (!stopped) retry = setTimeout(connect, 5000);
    };
  };
  connect();
  const poll = setInterval(refreshPin, 2 * 60_000);
  return () => { stopped = true; clearTimeout(retry); clearInterval(poll); clearInterval(ping); ws?.close(); };
}

/** Demo: pins a recent chat line after a few seconds, for 2 minutes. */
function demoPins() {
  const t = setTimeout(() => {
    const m = useChat.getState().messages.filter((x) => x.kind === 'msg' && x.login).slice(-1)[0];
    if (m) usePinned.setState({ pin: { id: m.id, text: m.text, login: m.login!, name: m.name!, userId: m.userId, by: 'ModMarta', startsAt: Date.now(), endsAt: Date.now() + 120_000 } });
  }, 4000);
  return () => clearTimeout(t);
}
