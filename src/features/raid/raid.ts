// Raids: live channels you follow, start a raid (Twitch counts down ~90s), cancel it. The demo fakes all of it.
import { create } from 'zustand';
import { helix, userId } from '../../twitch/helix';
import { useSession } from '../../session';

export type LiveChannel = { id: string; login: string; name: string; game: string; title: string; viewers: number; thumb?: string; startedAt: number };
type Raid = { raiding: { name: string; at: number } | null };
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
  useRaid.setState({ raiding: { name: to.name, at: Date.now() } });
}

export async function cancelRaid() {
  const { roomId, demo } = useSession.getState();
  if (!demo) await helix(`/raids?broadcaster_id=${roomId}`, { method: 'DELETE' });
  useRaid.setState({ raiding: null });
}
