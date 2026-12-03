// Kick chat, read-only: chatroom id from kick.com, then Kick's public Pusher socket. Sending needs Kick OAuth (not built).
import { useChat } from '../chat/store';
import { tokenize, type Part } from '../chat/emotes';

const PUSHER = 'wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0&flash=false';

/** "[emote:123:KEKW] hi" -> emote + text parts. */
export function kickParts(content: string): Part[] {
  const out: Part[] = [];
  let i = 0;
  for (const m of content.matchAll(/\[emote:(\d+):([^\]]+)\]/g)) {
    out.push(...tokenize(content.slice(i, m.index)));
    out.push({ t: 'emote', v: m[2], url: `https://files.kick.com/emotes/${m[1]}/fullsize` });
    i = m.index! + m[0].length;
  }
  out.push(...tokenize(content.slice(i)));
  return out;
}

export function startKick(slug: string) {
  let ws: WebSocket | null = null;
  let closed = false;
  const chat = useChat.getState();
  (async () => {
    const r = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(slug.trim().toLowerCase())}`);
    if (!r.ok) throw new Error(`channel "${slug}" not found (${r.status})`);
    const room = (await r.json()).chatroom.id;
    if (closed) return;
    const open = () => {
      ws = new WebSocket(PUSHER);
      ws.onopen = () => ws!.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: `chatrooms.${room}.v2` } }));
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.event === 'pusher:ping') ws!.send('{"event":"pusher:pong","data":{}}');
        else if (m.event === 'App\\Events\\ChatMessageEvent') {
          const d = JSON.parse(m.data);
          chat.add({
            kind: 'msg',
            platform: 'kick',
            id: `kick-${d.id}`,
            text: d.content.replace(/\[emote:\d+:([^\]]+)\]/g, '$1'),
            parts: kickParts(d.content),
            login: d.sender.slug,
            name: d.sender.username,
            color: d.sender.identity?.color,
          });
        } else if (m.event === 'App\\Events\\MessageDeletedEvent') chat.markDeleted(`kick-${JSON.parse(m.data).message.id}`);
      };
      ws.onclose = () => void (!closed && setTimeout(() => !closed && open(), 3000));
    };
    open();
    chat.notice(`Kick chat connected: ${slug}`);
  })().catch((e) => chat.notice(`Kick: ${e.message}`));
  return () => {
    closed = true;
    ws?.close();
  };
}
