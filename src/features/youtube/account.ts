// YouTube login (Google device code: enter a code on google.com/device) + API calls as you. Tokens stay on this computer.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useSettings } from '../../settings';

const OAUTH = 'https://oauth2.googleapis.com';
const SCOPE = 'https://www.googleapis.com/auth/youtube'; // title, category, thumbnail; the only write scope Google allows for device login

type Account = { token: string; refresh: string; expires: number; channel: string };
export const useYouTubeAccount = create<{ account: Account | null }>()(persist(() => ({ account: null as Account | null }), { name: 'youtube-account' }));

export type GoogleCode = { device_code: string; user_code: string; verification_url: string; interval: number; expires_in: number };

const creds = () => {
  const s = useSettings.getState();
  return { client_id: s.youtubeClientId.trim(), client_secret: s.youtubeClientSecret.trim() };
};
const post = async (path: string, body: Record<string, string>) => {
  const r = await fetch(`${OAUTH}/${path}`, { method: 'POST', body: new URLSearchParams(body) });
  return { ok: r.ok, j: await r.json().catch(() => ({})) };
};

export async function ytLoginStart(): Promise<GoogleCode> {
  const c = creds();
  if (!c.client_id || !c.client_secret) throw new Error('Add the YouTube OAuth client ID and secret in Settings → Connections first.');
  const { ok, j } = await post('device/code', { client_id: c.client_id, scope: SCOPE });
  if (!ok) throw new Error(`Google refused the login request: ${j.error_description ?? j.error ?? 'check the client ID'}.`);
  return j;
}

/** Polls until you approve on google.com/device, then saves the tokens. Returns your channel name. */
export async function ytLoginFinish(d: GoogleCode, cancelled: () => boolean) {
  const until = Date.now() + d.expires_in * 1000;
  let wait = d.interval || 5;
  while (Date.now() < until && !cancelled()) {
    await new Promise((res) => setTimeout(res, wait * 1000));
    const { ok, j } = await post('token', { ...creds(), device_code: d.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
    if (ok) {
      const account = { token: j.access_token, refresh: j.refresh_token, expires: Date.now() + j.expires_in * 1000, channel: '' };
      useYouTubeAccount.setState({ account });
      const me = await ytApi('channels?part=snippet&mine=true').catch(() => null);
      const channel = me?.items?.[0]?.snippet?.title ?? 'your channel';
      useYouTubeAccount.setState({ account: { ...useYouTubeAccount.getState().account!, channel } });
      return channel;
    }
    if (j.error === 'slow_down') wait += 5;
    else if (j.error !== 'authorization_pending') throw new Error(`Login failed: ${j.error_description ?? j.error}`);
  }
  throw new Error('Login timed out. Try again.');
}

// Shared refresh: parallel calls wait for one. Google keeps the same refresh token.
let refreshing: Promise<boolean> | null = null;
const refresh = () =>
  (refreshing ??= (async () => {
    const a = useYouTubeAccount.getState().account;
    if (!a) return false;
    const { ok, j } = await post('token', { ...creds(), refresh_token: a.refresh, grant_type: 'refresh_token' });
    useYouTubeAccount.setState({ account: ok ? { ...a, token: j.access_token, expires: Date.now() + j.expires_in * 1000 } : null });
    return ok;
  })().finally(() => (refreshing = null)));

/** YouTube Data API call as you. `path` is relative to /youtube/v3/, or a full URL (uploads). */
export async function ytApi(path: string, init: RequestInit = {}, retry = true): Promise<any> {
  let a = useYouTubeAccount.getState().account;
  if (!a) throw new Error('Log in to YouTube first.');
  if (Date.now() > a.expires - 60_000 && (await refresh())) a = useYouTubeAccount.getState().account!;
  const url = path.startsWith('https://') ? path : `https://www.googleapis.com/youtube/v3/${path}`;
  const r = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${a.token}` } });
  if (r.status === 401 && retry) {
    if (await refresh()) return ytApi(path, init, false);
    throw new Error('YouTube logged you out. Log in again.');
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error?.message ?? `YouTube error ${r.status}`);
  return j;
}
