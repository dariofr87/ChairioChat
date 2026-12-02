// EventSub over WebSocket: subscribes after welcome, follows reconnect messages, forwards notifications.
type OnEvent = (type: string, event: any) => void;

export function connectEventSub(subscribe: (sessionId: string) => Promise<void>, onEvent: OnEvent) {
  let ws: WebSocket | null = null;
  let closed = false;
  const open = (url = 'wss://eventsub.wss.twitch.tv/ws', fresh = true) => {
    const s = new WebSocket(url);
    if (fresh) ws = s;
    s.onmessage = (e) => {
      const { metadata, payload } = JSON.parse(e.data);
      const type = metadata.message_type;
      if (type === 'session_welcome') {
        if (fresh) subscribe(payload.session.id).catch((err) => onEvent('error', err));
        else {
          // Twitch moved us: subscriptions carry over, drop the old socket.
          const old = ws;
          ws = s;
          old?.close();
        }
      } else if (type === 'session_reconnect') open(payload.session.reconnect_url, false);
      else if (type === 'notification') onEvent(payload.subscription.type, payload.event);
    };
    s.onclose = () => {
      if (s === ws && !closed) setTimeout(() => open(), 3000);
    };
  };
  open();
  return {
    close: () => {
      closed = true;
      ws?.close();
    },
  };
}
