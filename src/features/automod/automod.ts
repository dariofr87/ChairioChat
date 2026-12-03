// AutoMod queue: held messages show in the chat column, highlighted red, with Allow / Deny until a mod decides or Twitch expires them.
import { on } from '../../twitch/events';
import { helix } from '../../twitch/helix';
import { useSession } from '../../session';
import { useChat } from '../chat/store';
import { knownColor } from '../chat/colors';

const lineId = (msgId: string) => `automod-${msgId}`;

/** EventSub automod.message.hold (v2; v1 fields as fallback) -> held event line. */
export function heldEvent(ev: any) {
  const why = ev.reason === 'blocked_term' ? 'blocked term' : (ev.automod?.category ?? ev.category ?? 'AutoMod').replace(/_/g, ' ');
  return {
    kind: 'mod' as const,
    icon: 'automod' as const,
    id: lineId(ev.message_id),
    text: `AutoMod held a message from ${ev.user_name} (${why})`,
    names: [{ name: ev.user_name, color: knownColor(ev.user_login) }],
    target: ev.user_login,
    held: { msgId: ev.message_id, text: ev.message?.text ?? '', why },
  };
}

const resolve = (msgId: string, status: string) => {
  const m = useChat.getState().messages.find((x) => x.id === lineId(msgId));
  if (m?.held && !m.held.status) useChat.getState().patch(m.id, { held: { ...m.held, status: status.toLowerCase() } });
};

on('automod.message.hold', '2', 'mod', (ev) => useChat.getState().add(heldEvent(ev)));
on('automod.message.update', '2', 'mod', (ev) => resolve(ev.message_id, ev.status));

/** Allow or deny a held message (the demo decides locally). */
export async function decide(msgId: string, allow: boolean) {
  const { auth, demo } = useSession.getState();
  if (!demo) {
    if (!auth) throw new Error('Log in first.');
    await helix('/moderation/automod/message', { method: 'POST', body: { user_id: auth.userId, msg_id: msgId, action: allow ? 'ALLOW' : 'DENY' } });
  }
  resolve(msgId, allow ? 'approved' : 'denied');
}
