// Website leaderboard upload: puts cr-leaderboard.json (and, on request, the page itself) into your GitHub Pages repo through
// GitHub's API, after every paid race and at most every 30 min while balances change. The token stays in this PC's settings.
import { create } from 'zustand';
import { useSettings } from '../../settings';
import { useSession } from '../../session';
import { useCRating, websiteData } from './crating';
import page from '../../../website/cr-leaderboard.html?raw';

export const UPLOAD_EVERY = 30 * 60_000;
export const useWebsite = create<{ status: string; at: number; sent: string }>(() => ({ status: '', at: 0, sent: '' }));

type Target = { repo: string; branch: string; folder: string; token: string };
const target = (): Target | null => {
  const s = useSettings.getState();
  const repo = s.ghPagesRepo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !s.ghPagesToken.trim()) return null;
  return { repo, branch: s.ghPagesBranch.trim(), folder: s.ghPagesFolder.trim().replace(/^\/+|\/+$/g, ''), token: s.ghPagesToken.trim() };
};
export const uploadReady = () => !!target();

/** Where the page shows up on GitHub Pages (owner.github.io/repo/folder/…; a custom domain works too). */
export function pageUrl() {
  const t = target() ?? { repo: useSettings.getState().ghPagesRepo.trim(), folder: useSettings.getState().ghPagesFolder.trim().replace(/^\/+|\/+$/g, '') };
  const [owner, name] = t.repo.split('/');
  if (!owner || !name) return '';
  const base = name.toLowerCase() === `${owner.toLowerCase()}.github.io` ? `https://${name.toLowerCase()}` : `https://${owner.toLowerCase()}.github.io/${name}`;
  return `${base}/${t.folder ? `${t.folder}/` : ''}cr-leaderboard.html`;
}

const b64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

async function why(res: Response) {
  const m = ((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? res.statusText;
  if (res.status === 401) return 'GitHub refused the token (expired or mistyped?)';
  if (res.status === 403 || res.status === 404) return `GitHub said "${m}": check the repo name and that the token has Contents: Read and write on it`;
  return `GitHub said "${m}" (${res.status})`;
}

/** Creates or replaces one file in the repo (GitHub's contents API needs the current file's sha to replace it). */
async function put(t: Target, name: string, text: string, message: string, retry = true): Promise<void> {
  const path = [t.folder, name].filter(Boolean).join('/');
  const url = `https://api.github.com/repos/${t.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  const headers = { Authorization: `Bearer ${t.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  const cur = await fetch(`${url}${t.branch ? `?ref=${encodeURIComponent(t.branch)}` : ''}`, { headers, cache: 'no-store' });
  if (!cur.ok && cur.status !== 404) throw new Error(await why(cur));
  const sha = cur.ok ? ((await cur.json()) as { sha?: string }).sha : undefined;
  const res = await fetch(url, { method: 'PUT', headers, body: JSON.stringify({ message, content: b64(text), sha, ...(t.branch && { branch: t.branch }) }) });
  if (res.status === 409 && retry) return put(t, name, text, message, false); // changed in between: fetch the new sha once
  if (!res.ok) throw new Error(await why(res));
}

const viewersOf = (json: string) => JSON.stringify(JSON.parse(json).viewers);

/** Uploads the leaderboard file. Skipped in demo, without settings, or when nothing changed since the last upload (unless forced). */
export async function uploadLeaderboard(force = false) {
  const t = target();
  if (!t || useSession.getState().demo) return;
  const json = websiteData(useSession.getState().channel);
  const now = viewersOf(json);
  if (!force && now === useWebsite.getState().sent) return;
  useWebsite.setState({ status: 'Uploading…' });
  try {
    await put(t, 'cr-leaderboard.json', json, 'cRating leaderboard update');
    useWebsite.setState({ status: 'Uploaded', at: Date.now(), sent: now });
  } catch (e) {
    useWebsite.setState({ status: `Upload failed: ${e instanceof Error ? e.message : e}` });
  }
}

/** One-off: puts the page itself next to the file. */
export async function uploadPage() {
  const t = target();
  if (!t) return;
  useWebsite.setState({ status: 'Uploading the page…' });
  try {
    await put(t, 'cr-leaderboard.html', page, 'cRating leaderboard page');
    await uploadLeaderboard(true);
  } catch (e) {
    useWebsite.setState({ status: `Upload failed: ${e instanceof Error ? e.message : e}` });
  }
}

/** Auto-upload while cRating runs: after each paid or refunded race, and every 30 min if balances changed. */
export function startWebsiteUpload(): () => void {
  const unsub = useCRating.subscribe((s, p) => void (s.last !== p.last && s.last && setTimeout(() => void uploadLeaderboard(), 5_000)));
  const id = setInterval(() => void uploadLeaderboard(), UPLOAD_EVERY);
  return () => (unsub(), clearInterval(id));
}
