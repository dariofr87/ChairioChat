// Twitch Helix API: one fetch helper (auto token refresh) + the few lookups several features share.
import { useSession } from '../session';
import { useSettings } from '../settings';
import { refreshToken } from './auth';

export async function helix(path: string, opts: { method?: string; body?: unknown } = {}, retry = true): Promise<any> {
  const auth = useSession.getState().auth;
  if (!auth) throw new Error('Log in first.');
  const r = await fetch(`https://api.twitch.tv/helix${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      'Client-Id': useSettings.getState().clientId.trim(),
      Authorization: `Bearer ${auth.token}`,
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401 && retry && (await refreshToken())) return helix(path, opts, false);
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.message ?? `Twitch error ${r.status}`);
  return r.status === 204 ? null : r.json();
}

export async function userId(login: string): Promise<string> {
  const d = await helix(`/users?login=${encodeURIComponent(login.replace(/^@/, '').toLowerCase())}`);
  if (!d.data[0]) throw new Error(`No Twitch user named ${login}.`);
  return d.data[0].id;
}
