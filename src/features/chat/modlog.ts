// Moderation events for the events column: who did it (in their chat color), bans red, timeouts yellow, Unban button.
import { on } from '../../twitch/events';
import { duration } from '../../clock';
import { useChat, type ChatMsg } from './store';
import { colorOf, knownColor } from './colors';

type Event = Omit<ChatMsg, 'seq' | 'id' | 'ts'>;

/** EventSub channel.moderate -> event line. Colors are looked up by the caller. */
export function modEvent(ev: any, modColor?: string, targetColor?: string, now = Date.now()): Event {
  const a: string = ev.action;
  const info = ev[a] ?? {};
  const mod = { name: ev.moderator_user_name, color: modColor };
  const target = info.user_name ? { name: info.user_name, color: targetColor } : null;
  const names = target ? [mod, target] : [mod];
  const by = ` by ${mod.name}`;
  const base = { kind: 'mod' as const, names, say: info.reason || undefined, target: info.user_login };
  switch (a) {
    case 'ban':
      return { ...base, icon: 'ban', text: `${target?.name} was banned${by}`, unban: info.user_login };
    case 'timeout':
      return { ...base, icon: 'timeout', text: `${target?.name} was timed out${info.expires_at ? ` for ${duration(Math.max(1, (Date.parse(info.expires_at) - now) / 1000))}` : ''}${by}`, unban: info.user_login };
    case 'unban':
      return { ...base, icon: 'unban', text: `${target?.name} was unbanned${by}` };
    case 'untimeout':
      return { ...base, icon: 'unban', text: `${target?.name}'s timeout was removed${by}` };
    case 'warn':
      return { ...base, icon: 'warn', text: `${target?.name} was warned${by}` };
    case 'delete':
      return { ...base, icon: 'mod', text: `${mod.name} deleted a message from ${target?.name}`, say: info.message_body };
    default:
      return { ...base, icon: 'mod', text: `${mod.name} ${a.replace(/_/g, ' ')}${target ? ` ${target.name}` : ''}` };
  }
}

on('channel.warning.acknowledge', '1', 'mod', (ev) =>
  useChat.getState().add({ kind: 'mod', icon: 'warn', target: ev.user_login, names: [{ name: ev.user_name, color: knownColor(ev.user_login) }], text: `${ev.user_name} acknowledged the warning` }),
);

/** IRC CLEARCHAT, used when the EventSub mod log is off: no mod name available. */
export function clearchatEvent(login?: string, secs?: string): Event {
  if (!login) return { kind: 'mod', icon: 'mod', text: 'Chat was cleared.' };
  const names = [{ name: login, color: knownColor(login) }];
  const target = login;
  return secs
    ? { kind: 'mod', icon: 'timeout', names, target, text: `${login} was timed out for ${duration(Number(secs))}`, unban: login }
    : { kind: 'mod', icon: 'ban', names, target, text: `${login} was banned`, unban: login };
}

on('channel.moderate', '2', 'mod', async (ev) => {
  const now = Date.now();
  const target = ev[ev.action]?.user_login;
  const [mc, tc] = await Promise.all([colorOf(ev.moderator_user_login, ev.moderator_user_id), target ? colorOf(target) : undefined]);
  useChat.getState().add(modEvent(ev, mc, tc, now));
});
