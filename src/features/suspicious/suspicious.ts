// Suspicious users (Twitch's ban-evasion / low-trust flags): chips on their messages; restricted users' messages
// (hidden from everyone but mods) are added to chat. Needs moderator:read:suspicious_users.
import { create } from 'zustand';
import { on } from '../../twitch/events';
import { useChat } from '../chat/store';
import { knownColor } from '../chat/colors';

export type Suspect = { status: 'monitored' | 'restricted'; why: string };
export const useSuspects = create<Record<string, Suspect>>(() => ({}));

/** EventSub low_trust_status + evaluation -> chip status and tooltip text. null = not suspicious anymore. */
export function suspect(ev: any): Suspect | null {
  const s = ev.low_trust_status;
  if (s !== 'active_monitoring' && s !== 'restricted') return null;
  const evasion = ev.ban_evasion_evaluation === 'likely' ? 'likely ban evader' : ev.ban_evasion_evaluation === 'possible' ? 'possible ban evader' : '';
  const types = (ev.types ?? []).map((t: string) => t.replace(/_/g, ' '));
  const shared = ev.shared_ban_channel_ids?.length ? `banned in ${ev.shared_ban_channel_ids.length} other channel(s)` : '';
  return { status: s === 'restricted' ? 'restricted' : 'monitored', why: [evasion, shared, ...types].filter(Boolean).join(', ') || 'flagged by a mod' };
}

const set = (login: string, s: Suspect | null) =>
  useSuspects.setState((all) => {
    const next = { ...all };
    if (s) next[login] = s;
    else delete next[login];
    return next;
  }, true);

on('channel.suspicious_user.message', '1', 'mod', (ev) => {
  const s = suspect(ev);
  set(ev.user_login, s);
  // Monitored users' messages also arrive over IRC; restricted ones only reach mods through this event.
  if (s?.status === 'restricted')
    useChat.getState().add({ kind: 'msg', modOnly: true, id: ev.message?.message_id, text: ev.message?.text ?? '', login: ev.user_login, name: ev.user_name, color: knownColor(ev.user_login) });
});
on('channel.suspicious_user.update', '1', 'mod', (ev) => set(ev.user_login, suspect(ev)));
