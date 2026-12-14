// Optional second Twitch account the bot speaks as (replies, timed messages, trigger chat actions).
// Saved on this computer; needs permission to send chat and whispers. Without it the bot uses your account.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { startLogin, pollToken, whoIs, refreshWith, type DeviceCode } from '../../twitch/auth';
import type { Auth } from '../../session';
import { useSettings } from '../../settings';

export const BOT_SCOPES = 'user:write:chat user:manage:whispers';
export const useBotAccount = create<{ account: Auth | null }>()(persist(() => ({ account: null as Auth | null }), { name: 'bot-account' }));

export const botLoginStart = () => startLogin(BOT_SCOPES);
export async function botLoginFinish(d: DeviceCode, cancelled: () => boolean) {
  const t = await pollToken(d, cancelled, BOT_SCOPES);
  const who = await whoIs(t.token);
  useBotAccount.setState({ account: { ...t, ...who, scopes: BOT_SCOPES } });
  return who.login;
}

// Shared refresh, same reason as the main login: refresh tokens work once.
let refreshing: Promise<boolean> | null = null;
const refresh = () =>
  (refreshing ??= (async () => {
    const a = useBotAccount.getState().account;
    const t = a && (await refreshWith(a.refresh));
    useBotAccount.setState({ account: a && t ? { ...a, ...t } : null });
    return !!t;
  })().finally(() => (refreshing = null)));

/** POST to Helix as the bot account (token refreshed once on 401). */
async function botPost(path: string, body: unknown, retry = true): Promise<any> {
  const a = useBotAccount.getState().account!;
  const r = await fetch(`https://api.twitch.tv/helix${path}`, {
    method: 'POST',
    headers: { 'Client-Id': useSettings.getState().clientId.trim(), Authorization: `Bearer ${a.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (r.status === 401 && retry) {
    if (await refresh()) return botPost(path, body, false);
    throw new Error('the bot account was logged out. Log it in again in the Bot panel.');
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.message ?? `Twitch error ${r.status}`);
  return j;
}

/** Sends a chat message in channel `roomId` as the bot account. */
export async function sendAsBot(roomId: string, message: string, replyTo?: string): Promise<void> {
  const a = useBotAccount.getState().account!;
  const j = await botPost('/chat/messages', { broadcaster_id: roomId, sender_id: a.userId, message, reply_parent_message_id: replyTo });
  if (j?.data?.[0] && !j.data[0].is_sent) throw new Error(j.data[0].drop_reason?.message ?? 'Twitch did not send it.');
}

/** True when the bot account was logged in with permission to whisper. */
export const botWhispers = () => !!useBotAccount.getState().account?.scopes?.includes('user:manage:whispers');

/** Whispers user id `to` as the bot account. */
export async function whisperAsBot(to: string, message: string): Promise<void> {
  await botPost(`/whispers?from_user_id=${useBotAccount.getState().account!.userId}&to_user_id=${to}`, { message });
}

export const botLogin = () => useBotAccount.getState().account?.login;
