// Raids: live channels you follow, start a raid (Twitch counts down ~90s), cancel it. The demo fakes all of it.
import { create } from 'zustand';
import { helix, userId } from '../../twitch/helix';
import { useSession } from '../../session';
import { on, emit } from '../../twitch/events';

export type LiveChannel = { id: string; login: string; name: string; game: string; title: string; viewers: number; thumb?: string; startedAt: number };
type Raid = { raiding: { name: string; login: string; at: number } | null };
export const useRaid = create<Raid>(() => ({ raiding: null }));

const DEMO: LiveChannel[] = [
  ['cozy_crow', 'Stardew Valley', 'chill farming + chat', 38],
  ['pal_streamer', 'Just Chatting', 'coffee and questions ☕', 212],
  ['speedy_sal', 'Celeste', 'any% attempts, PB pace?', 91],
  ['lofi_luna', 'Music', 'making beats live', 15],
].map(([login, game, title, viewers], i) => ({ id: `demo-${i}`, login: login as string, name: login as string, game: game as string, title: title as string, viewers: viewers as number, startedAt: Date.now() - (i + 1) * 47 * 60_000 }));

/** Live channels you follow, most viewers first. */
export async function liveFollowed(): Promise<LiveChannel[]> {
  const { auth, demo } = useSession.getState();
  if (demo) return DEMO;
  if (!auth) throw new Error('Log in first.');
  const r = await helix(`/streams/followed?user_id=${auth.userId}&first=100`);
  return r.data.map((s: any) => ({
    id: s.user_id, login: s.user_login, name: s.user_name, game: s.game_name, title: s.title, viewers: s.viewer_count,
    thumb: s.thumbnail_url?.replace('{width}', '320').replace('{height}', '180'), startedAt: Date.parse(s.started_at),
  }));
}

export async function startRaid(to: { id?: string; login: string; name: string }) {
  const { roomId, demo } = useSession.getState();
  if (!demo) {
    if (!roomId) throw new Error('Join your channel first.');
    await helix(`/raids?from_broadcaster_id=${roomId}&to_broadcaster_id=${to.id ?? (await userId(to.login))}`, { method: 'POST' });
  }
  useRaid.setState({ raiding: { name: to.name, login: to.login.toLowerCase(), at: Date.now() } });
}

const cd = () => (window as any).chairiochat as { raidWindow?: (c: string) => Promise<void>; raidWindowClose?: () => Promise<void> } | undefined;

/** Raid Now: opens your Twitch popout chat (Electron window; a browser tab outside Electron), where Twitch shows Raid Now. */
export async function raidNow() {
  const { channel, demo } = useSession.getState();
  const r = useRaid.getState().raiding;
  if (!r) return;
  if (demo) return emit('channel.raid', { from_broadcaster_user_login: 'demo', to_broadcaster_user_login: r.login, to_broadcaster_user_name: r.name, viewers: 42 });
  const app = cd();
  if (app?.raidWindow) await app.raidWindow(channel);
  else window.open(`https://www.twitch.tv/popout/${channel}/chat?popout=`, '_blank');
}

// Your raid went out (Raid Now or the countdown): open the raided channel in the browser, close the Twitch window.
on('channel.raid', '1', 'broadcaster', (ev) => {
  const r = useRaid.getState().raiding;
  if (!r || ev.to_broadcaster_user_login?.toLowerCase() !== r.login) return;
  useRaid.setState({ raiding: null });
  cd()?.raidWindowClose?.();
  window.open(`https://www.twitch.tv/${r.login}`, '_blank');
}, (broadcasterId) => ({ from_broadcaster_user_id: broadcasterId }));

export async function cancelRaid() {
  const { roomId, demo } = useSession.getState();
  if (!demo) await helix(`/raids?broadcaster_id=${roomId}`, { method: 'DELETE' });
  useRaid.setState({ raiding: null });
}
