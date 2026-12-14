// Stream alerts as chat lines. Subs/gifts/raids/watch streaks come from IRC (any channel); follows/redeems/ads/shoutouts from EventSub.
import type { IrcMsg } from '../../twitch/irc';
import { on } from '../../twitch/events';
import { useSettings, type Settings } from '../../settings';
import { useChat, type ChatMsg } from '../chat/store';
import { credit, useStats } from '../stream/stats';
import { colorOf, knownColor } from '../chat/colors';
import { isFirstToday } from '../chat/hello';
import { fire } from '../triggers/triggers';
import { giftReceived } from '../crating/run';
import { helix } from '../../twitch/helix';
import { useSession } from '../../session';

type Alert = Pick<ChatMsg, 'text' | 'login' | 'name' | 'raid' | 'icon' | 'names' | 'say' | 'badges'>;

/** IRC USERNOTICE -> alert, or null when filtered out. Twitch's system-msg already reads well. */
export function usernoticeToAlert(m: IrcMsg, s: Settings): Alert | null {
  const t = m.tags;
  const id = t['msg-id'] ?? '';
  if (id === 'subgift' && t['msg-param-community-gift-id']) return null; // one line per mystery gift, not per sub
  if (/sub|gift/.test(id) && !s.alertSubs) return null;
  if (id === 'raid' && !s.alertRaids) return null;
  const sys = t['system-msg'];
  const say = m.params[1];
  if (!sys && !say) return null;
  const icon = id === 'raid' ? 'raid' : /gift/.test(id) ? 'gift' : /sub/.test(id) ? (t['msg-param-sub-plan'] === 'Prime' ? 'prime' : 'sub') : undefined;
  const names = [
    { name: t['display-name'], color: t.color },
    { name: t['msg-param-recipient-display-name'], color: knownColor(t['msg-param-recipient-user-name']) },
  ].filter((n) => n.name);
  return { text: sys || say, say: sys ? say : undefined, icon, names, badges: t.badges, login: t.login, name: t['display-name'], raid: id === 'raid' ? t.login : undefined };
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

/** USERNOTICE -> trigger event (fires even when the alert line is turned off). */
function fireUsernotice(m: IrcMsg) {
  const t = m.tags;
  const id = t['msg-id'] ?? '';
  const user = t['display-name'] || t.login || '';
  const plan = t['msg-param-sub-plan'];
  const tier = plan === 'Prime' ? 'Prime' : plan ? `Tier ${Number(plan) / 1000}` : undefined;
  const login = t.login ?? '';
  const num = (k: string) => Number(t[k]) || 0;
  // cRating for the recipient: every subgift, including each sub of a gift bomb
  if (id === 'subgift') giftReceived(t['msg-param-recipient-user-name'] ?? '', t['msg-param-recipient-display-name'] ?? '', tier);
  if (id === 'sub' || id === 'resub') {
    const months = num('msg-param-cumulative-months') || 1;
    fire(plan === 'Prime' ? 'prime' : 'sub', {
      user, login, tier, amount: months, months, message: m.params[1] ?? '',
      streak: t['msg-param-should-share-streak'] === '1' ? num('msg-param-streak-months') : '',
      multimonth: num('msg-param-multimonth-duration') || 1,
    });
  } else if (id === 'submysterygift' || (id === 'subgift' && !t['msg-param-community-gift-id'])) {
    // A gift bomb is one submysterygift followed by one subgift per sub (those have community-gift-id): fire once.
    const anonymous = /^ananonymousgifter$/i.test(login);
    const gifts = id === 'subgift' ? 1 : num('msg-param-mass-gift-count') || 1;
    fire('gift', {
      user: anonymous ? 'Anonymous' : user, login, tier, amount: gifts, gifts, anonymous: anonymous ? 'yes' : 'no',
      totalgifts: anonymous ? '' : num('msg-param-sender-count') || '',
      recipient: id === 'subgift' ? t['msg-param-recipient-display-name'] ?? '' : '',
      recipientmonths: id === 'subgift' ? num('msg-param-months') || 1 : '',
      giftmonths: num('msg-param-gift-months') || 1,
    });
  } else if (id === 'raid') fire('raid', { user, login, amount: num('msg-param-viewerCount'), raiders: num('msg-param-viewerCount') });
}

/** Watch streak -> events line ("X is on a 7-stream watch streak"), shown whether or not they wrote a message. */
export function streakAlert(m: IrcMsg): Alert | null {
  const s = watchStreak(m);
  if (!s) return null;
  const name = s.name!;
  return { icon: 'streak', text: `${name} is on a ${s.streak}-stream watch streak`, names: [{ name, color: s.color }], login: s.login, name, badges: s.badges };
}

export function addUsernotice(m: IrcMsg) {
  fireUsernotice(m);
  const streak = watchStreak(m);
  if (streak) {
    if (useSettings.getState().alertStreaks) useChat.getState().add({ kind: 'alert', ...streakAlert(m)! });
    // Their message (if any) goes to chat with a 🔥 chip; it counts as their first message today (Say hello box).
    if (streak.text.trim()) useChat.getState().add({ ...streak, hello: isFirstToday(m.params[0], streak.login!) });
    return;
  }
  const a = usernoticeToAlert(m, useSettings.getState());
  if (!a) return;
  const lineId = crypto.randomUUID();
  useChat.getState().add({ kind: 'alert', id: lineId, ...a });
  const id = m.tags['msg-id'];
  if (id === 'raid') raidInfo(lineId, m.tags['user-id']);
  credit(id === 'raid' ? 'Raiders' : /gift/.test(id) ? 'Gifted subs' : /sub/.test(id) ? 'Subscribers' : 'Thanks', a.name);
}

/** Raid line: add what the raider was streaming (title · category) once Twitch tells us. */
async function raidInfo(lineId: string, userId?: string) {
  const { demo, auth } = useSession.getState();
  const c = demo ? { title: 'Speedrunning until I drop', game_name: 'Celeste' }
    : userId && auth ? (await helix(`/channels?broadcaster_id=${userId}`).catch(() => null))?.data?.[0] : null;
  if (c?.title || c?.game_name) useChat.getState().patch(lineId, { say: [c.title, c.game_name].filter(Boolean).join(' · ') });
}

/** Event line; the user's name is shown in their chat color (looked up once if they never chatted). */
async function alert(text: string, icon: ChatMsg['icon'], name?: string, login?: string, id?: string, say?: string) {
  const color = login ? await colorOf(login, id) : undefined;
  useChat.getState().add({ kind: 'alert', text, icon, say, names: name ? [{ name, color }] : undefined });
}

on('channel.follow', '2', 'mod', (ev) => {
  credit('Followers', ev.user_name);
  fire('follow', { user: ev.user_name, login: ev.user_login });
  if (useSettings.getState().alertFollows) alert(`${ev.user_name} followed`, 'follow', ev.user_name, ev.user_login, ev.user_id);
});
on('channel.channel_points_custom_reward_redemption.add', '1', 'broadcaster', (ev) => {
  fire('redeem', { user: ev.user_name, login: ev.user_login, reward: ev.reward.title, amount: ev.reward.cost, cost: ev.reward.cost, message: ev.user_input });
  if (useSettings.getState().alertRedeems)
    alert(`${ev.user_name} redeemed ${ev.reward.title} (${ev.reward.cost} points)`, 'redeem', ev.user_name, ev.user_login, ev.user_id, ev.user_input || undefined);
});
on('channel.ad_break.begin', '1', 'broadcaster', (ev) => {
  const start = Date.parse(ev.started_at) || Date.now();
  useStats.setState({ adRun: { start, end: start + ev.duration_seconds * 1000 } });
  fire('ad', { user: '', amount: ev.duration_seconds, seconds: ev.duration_seconds });
  alert(`Ad break started: ${ev.duration_seconds}s${ev.is_automatic ? ' (automatic)' : ''}`, 'ad');
});

// Shoutouts (needs moderator:manage:shoutouts, which login already asks for): given by you or a mod, and received.
on('channel.shoutout.create', '1', 'mod', async (ev) => {
  if (!useSettings.getState().alertShoutouts) return;
  const [mc, tc] = await Promise.all([colorOf(ev.moderator_user_login, ev.moderator_user_id), colorOf(ev.to_broadcaster_user_login, ev.to_broadcaster_user_id)]);
  useChat.getState().add({
    kind: 'alert', icon: 'shoutout', text: `${ev.moderator_user_name} gave a shoutout to ${ev.to_broadcaster_user_name}`,
    names: [{ name: ev.moderator_user_name, color: mc }, { name: ev.to_broadcaster_user_name, color: tc }],
  });
});
on('channel.shoutout.receive', '1', 'mod', async (ev) => {
  if (!useSettings.getState().alertShoutouts) return;
  const color = await colorOf(ev.from_broadcaster_user_login, ev.from_broadcaster_user_id);
  useChat.getState().add({
    kind: 'alert', icon: 'shoutout', text: `${ev.from_broadcaster_user_name} shouted you out to ${ev.viewer_count} viewers`,
    names: [{ name: ev.from_broadcaster_user_name, color }],
  });
});
