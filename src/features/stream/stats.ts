// Stream stats: live viewer count/uptime (Helix) and top chatters counted since joining.
import { create } from 'zustand';
import { helix } from '../../twitch/helix';
import { emit } from '../../twitch/events';
import { useSession } from '../../session';
import { useChat } from '../chat/store';
import { clock, time } from '../../clock';

type Stats = {
  counts: Record<string, { name: string; n: number }>;
  live: { viewers: number; startedAt: number; game: string } | null;
  credits: Record<string, string[]>; // section -> names, for the credits overlay
  ads: { next: number; snoozes: number; last: number } | null; // broadcaster only; last = when the last ad ended (0 = none known)
  adRun: { start: number; end: number } | null; // ad break in progress (EventSub), for the ad timer overlay
};

export const useStats = create<Stats>(() => ({ counts: {}, live: null, credits: {}, ads: null, adRun: null }));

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

// Twitch documents next_ad_at loosely: accept unix seconds or an ISO date.
export const adTime = (v: unknown) => (!v ? 0 : /^\d+$/.test(String(v)) ? Number(v) * 1000 : Date.parse(String(v)));
const missed = new Set<number>(); // scheduled times already reported
const adsWatched = () => useSession.getState().demo || useSession.getState().liveEvents.includes('channel.ad_break.begin');
/** Events-column line when an ad didn't run. */
export const adFailed = (text: string) => useChat.getState().add({ kind: 'alert', icon: 'ad', text });

const readAds = (d: any) => {
  const a = d.data[0];
  const last = adTime(a.last_ad_at);
  const end = last + (Number(a.duration) || 0) * 1000;
  // A scheduled ad time passed (1.5 min ago) but no ad break started: Twitch skipped it.
  const { ads: prev, adRun } = useStats.getState();
  if (prev?.next && prev.next < Date.now() - 90_000 && !(adRun && adRun.start >= prev.next - 120_000) && adsWatched() && !missed.has(prev.next)) {
    missed.add(prev.next);
    adFailed(`The ad scheduled for ${time(prev.next)} didn't run. Twitch may have held it back (ad frequency limit).`);
  }
  useStats.setState((s) => ({
    ads: { next: adTime(a.next_ad_at), snoozes: a.snooze_count, last: Math.max(last ? end : 0, s.ads?.last ?? 0) },
    adRun: !s.adRun && last && end > Date.now() ? { start: last, end } : s.adRun, // ad already running (e.g. app opened mid-break)
  }));
};

export const refreshAds = async (roomId: string) => readAds(await helix(`/channels/ads?broadcaster_id=${roomId}`));
export const snoozeAd = async (roomId: string) => {
  const ads = useStats.getState().ads;
  if (useSession.getState().demo && ads) return useStats.setState({ ads: { ...ads, next: ads.next + 5 * 60_000, snoozes: ads.snoozes - 1 } });
  return readAds(await helix(`/channels/ads/schedule/snooze?broadcaster_id=${roomId}`, { method: 'POST' }));
};

/** Starts an ad break now. Twitch answers with a cooldown if one ran recently. */
/** Twitch refusing (cooldown) or never starting it (no ad break event within 20s) posts an events line. */
export async function runAd(roomId: string, length = 90) {
  const t0 = Date.now();
  if (useSession.getState().demo) {
    const r = useStats.getState().adRun;
    if (r && t0 < r.end + 8 * 60_000) {
      const why = `Ad didn't run: too soon after the last one. Try again in ${clock(r.end + 8 * 60_000 - t0)} (demo).`;
      adFailed(why);
      throw new Error(why);
    }
    return demoAd(length, false);
  }
  let d: any;
  try {
    d = (await helix('/channels/commercial', { method: 'POST', body: { broadcaster_id: roomId, length } })).data[0];
  } catch (e) {
    adFailed(`Ad didn't run: ${(e as Error).message}`);
    throw e;
  }
  await refreshAds(roomId).catch(() => {});
  if (adsWatched())
    setTimeout(() => {
      const r = useStats.getState().adRun;
      if (!r || r.start < t0 - 5000)
        adFailed(`The ${length}s ad didn't start. Twitch probably held it back (too soon after the last ad).${d.retry_after ? ` Next try in ${clock(d.retry_after * 1000)}.` : ''}`);
    }, 20_000);
  return d.message ? String(d.message) : `Running a ${d.length}s ad.`;
}

/** Demo: an ad break through the real EventSub handler (event line, ad overlay), next one in 20 min. */
export function demoAd(length: number, automatic: boolean) {
  emit('channel.ad_break.begin', { duration_seconds: length, started_at: new Date().toISOString(), is_automatic: automatic });
  useStats.setState((s) => ({ ads: { next: Date.now() + 20 * 60_000, snoozes: s.ads?.snoozes ?? 3, last: s.ads?.last ?? 0 } }));
  return `Running a ${length}s ad (demo).`;
}
