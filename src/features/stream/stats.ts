// Stream stats: live viewer count/uptime (Helix) and top chatters counted since joining.
import { create } from 'zustand';
import { helix } from '../../twitch/helix';

type Stats = {
  counts: Record<string, { name: string; n: number }>;
  live: { viewers: number; startedAt: number; game: string } | null;
  credits: Record<string, string[]>; // section -> names, for the credits overlay
};

export const useStats = create<Stats>(() => ({ counts: {}, live: null, credits: {} }));

export function credit(section: string, name?: string) {
  if (!name) return;
  useStats.setState((s) => {
    const names = s.credits[section] ?? [];
    return names.includes(name) ? s : { credits: { ...s.credits, [section]: [...names, name] } };
  });
}

export function countChatter(login: string, name: string) {
  useStats.setState((s) => ({ counts: { ...s.counts, [login]: { name, n: (s.counts[login]?.n ?? 0) + 1 } } }));
}

export const topChatters = (counts: Stats['counts'], n = 5) => Object.values(counts).sort((a, b) => b.n - a.n).slice(0, n);

export async function refreshLive(roomId: string) {
  const s = (await helix(`/streams?user_id=${roomId}`)).data[0];
  useStats.setState({ live: s ? { viewers: s.viewer_count, startedAt: Date.parse(s.started_at), game: s.game_name } : null });
}
