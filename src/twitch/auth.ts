// Twitch login via Device Code Flow (no redirect URL needed) + token refresh.
import { useSession } from '../session';
import { useSettings } from '../settings';

// Add a scope here when a feature needs it; users then log in again.
export const SCOPES = [
  'chat:read',
  'chat:edit',
  'user:write:chat',
  'moderator:manage:banned_users',
  'moderator:manage:chat_messages',
  // channel.moderate (mod log) needs all of these:
  'moderator:read:banned_users',
  'moderator:read:blocked_terms',
  'moderator:read:chat_messages',
  'moderator:read:chat_settings',
  'moderator:read:unban_requests',
  'moderator:read:warnings',
  'moderator:read:moderators',
  'moderator:read:vips',
  // phase 2: alerts, polls, stream panel
  'moderator:read:followers',
  'moderator:manage:shoutouts',
  'channel:read:redemptions',
  'channel:read:hype_train',
  'channel:manage:polls',
  'channel:manage:predictions',
  'channel:manage:broadcast',
  'channel:read:ads',
  'channel:manage:ads',
  'clips:edit',
  'channel:edit:commercial', // run ads from the footer
  'channel:manage:moderators', // /mod /unmod
  'channel:manage:vips', // /vip /unvip
  // chat modes, AutoMod queue
  'moderator:manage:chat_settings',
  'moderator:manage:shield_mode',
  'moderator:read:shield_mode',
  'moderator:manage:automod',
  // warnings, raids, suspicious users
  'moderator:manage:warnings',
  'user:read:follows',
  'channel:manage:raids',
  'moderator:read:suspicious_users',
  'moderator:read:chatters', // cRating: everyone watching earns, not only chatters
  'user:manage:whispers', // cRating: !cr and !odds answer in a whisper
].join(' ');

const ID = 'https://id.twitch.tv/oauth2';
const post = (path: string, body: Record<string, string>) =>
  fetch(`${ID}/${path}`, { method: 'POST', body: new URLSearchParams(body) });
const clientId = () => useSettings.getState().clientId.trim();

export type DeviceCode = { device_code: string; user_code: string; verification_uri: string; interval: number; expires_in: number };

export async function startLogin(scopes = SCOPES): Promise<DeviceCode> {
  if (!clientId()) throw new Error('Add your Twitch Client ID in Settings first.');
  const r = await post('device', { client_id: clientId(), scopes });
  if (!r.ok) throw new Error(`Twitch refused the login request (${r.status}). Check the Client ID.`);
  return r.json();
}

/** Polls until the user approves on twitch.tv/activate, then logs you in. */
export async function finishLogin(d: DeviceCode, cancelled: () => boolean) {
  const t = await pollToken(d, cancelled);
  useSession.setState({ auth: { ...t, ...(await whoIs(t.token)), scopes: SCOPES } });
}

/** Device Code polling: the tokens once the code is approved on twitch.tv/activate. */
export async function pollToken(d: DeviceCode, cancelled: () => boolean, scopes = SCOPES) {
  const until = Date.now() + d.expires_in * 1000;
  while (Date.now() < until && !cancelled()) {
    await new Promise((res) => setTimeout(res, d.interval * 1000));
    const r = await post('token', {
      client_id: clientId(),
      scopes,
      device_code: d.device_code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    });
    const j = await r.json();
    if (r.ok) return { token: j.access_token as string, refresh: j.refresh_token as string };
    if (j.message !== 'authorization_pending') throw new Error(`Login failed: ${j.message}`);
  }
  throw new Error('Login timed out. Try again.');
}

/** Which account a token belongs to. */
export async function whoIs(token: string) {
  const r = await fetch(`${ID}/validate`, { headers: { Authorization: `OAuth ${token}` } });
  if (!r.ok) throw new Error('Twitch rejected the new token.');
  const v = await r.json();
  return { login: v.login as string, userId: v.user_id as string };
}

/** New tokens from a refresh token, or null when it is no longer valid. Each refresh token works once. */
export async function refreshWith(refresh: string) {
  const r = await post('token', { client_id: clientId(), grant_type: 'refresh_token', refresh_token: refresh });
  if (!r.ok) return null;
  const j = await r.json();
  return { token: j.access_token as string, refresh: j.refresh_token as string };
}

/**
 * Returns false (and logs out) when the refresh token is no longer valid. Refresh tokens work once, so parallel
 * callers (e.g. many requests hitting 401 together) share one refresh instead of racing and logging you out.
 */
let refreshing: Promise<boolean> | null = null;
export const refreshToken = (): Promise<boolean> => (refreshing ??= doRefresh().finally(() => (refreshing = null)));

async function doRefresh(): Promise<boolean> {
  const auth = useSession.getState().auth;
  if (!auth) return false;
  const t = await refreshWith(auth.refresh);
  useSession.setState({ auth: t ? { ...auth, ...t } : null });
  return !!t;
}
