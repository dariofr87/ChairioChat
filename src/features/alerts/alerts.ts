// Stream alerts as chat lines. Subs/gifts/raids come from IRC (any channel); follows/redeems/ads from EventSub.
import type { IrcMsg } from '../../twitch/irc';
import { on } from '../../twitch/events';
import { useSettings, type Settings } from '../../settings';
import { useChat, type ChatMsg } from '../chat/store';
import { credit, useStats } from '../stream/stats';

type Alert = Pick<ChatMsg, 'text' | 'login' | 'name' | 'raid'>;

/** IRC USERNOTICE -> alert, or null when filtered out. Twitch's system-msg already reads well. */
export function usernoticeToAlert(m: IrcMsg, s: Settings): Alert | null {
  const t = m.tags;
  const id = t['msg-id'] ?? '';
  if (id === 'subgift' && t['msg-param-community-gift-id']) return null; // one line per mystery gift, not per sub
  if (/sub|gift/.test(id) && !s.alertSubs) return null;
  if (id === 'raid' && !s.alertRaids) return null;
  const text = [t['system-msg'], m.params[1]].filter(Boolean).join(' · ');
  if (!text) return null;
  return { text, login: t.login, name: t['display-name'], raid: id === 'raid' ? t.login : undefined };
}

/** Watch streak ("viewermilestone"): a chat message with a streak chip, not an event. */
export function watchStreak(m: IrcMsg): Omit<ChatMsg, 'seq'> | null {
  const t = m.tags;
  if (t['msg-id'] !== 'viewermilestone' || t['msg-param-category'] !== 'watch-streak') return null;
  return {
    kind: 'msg',
    id: t.id || crypto.randomUUID(),
    ts: Number(t['tmi-sent-ts']) || Date.now(),
    login: t.login,
    name: t['display-name'] || t.login,
    color: t.color,
    badges: t.badges,
    emotes: t.emotes,
    text: m.params[1] ?? '',
    streak: Number(t['msg-param-value']) || 1,
  };
}

export function addUsernotice(m: IrcMsg) {
  const streak = watchStreak(m);
  if (streak) return useChat.getState().add(streak);
  const a = usernoticeToAlert(m, useSettings.getState());
  if (!a) return;
  useChat.getState().add({ kind: 'alert', ...a });
  const id = m.tags['msg-id'];
  credit(id === 'raid' ? 'Raiders' : /gift/.test(id) ? 'Gifted subs' : /sub/.test(id) ? 'Subscribers' : 'Thanks', a.name);
}

const alert = (text: string) => useChat.getState().add({ kind: 'alert', text });

on('channel.follow', '2', 'mod', (ev) => {
  credit('Followers', ev.user_name);
  if (useSettings.getState().alertFollows) alert(`${ev.user_name} followed`);
});
on('channel.channel_points_custom_reward_redemption.add', '1', 'broadcaster', (ev) =>
  useSettings.getState().alertRedeems &&
  alert(`${ev.user_name} redeemed ${ev.reward.title} (${ev.reward.cost} points)${ev.user_input ? `: ${ev.user_input}` : ''}`),
);
on('channel.ad_break.begin', '1', 'broadcaster', (ev) => {
  const start = Date.parse(ev.started_at) || Date.now();
  useStats.setState({ adRun: { start, end: start + ev.duration_seconds * 1000 } });
  alert(`Ad break started: ${ev.duration_seconds}s${ev.is_automatic ? ' (automatic)' : ''}`);
});
