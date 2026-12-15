// Small line icons for event lines (follow, raid, sub, prime, gift, ban...). Subs use the channel's own sub badge when loaded.
import { badgeMap } from './emotes';
import type { ChatMsg } from './store';

export type IconName = 'poll' | 'prediction' | 'automod' | 'bits' | 'follow' | 'raid' | 'sub' | 'prime' | 'gift' | 'redeem' | 'ad' | 'donation' | 'ban' | 'timeout' | 'unban' | 'mod' | 'warn' | 'shoutout' | 'streak' | 'race' | 'hype';

const PATHS: Record<IconName, string> = {
  poll: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  prediction: 'M12 3a7 7 0 1 0 0 14 7 7 0 1 0 0-14zM6 21h12M8 17l-1 4M16 17l1 4M10 7.5a3 3 0 0 1 3-1.5',
  automod: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 8v5M12 16.5h0',
  bits: 'M6 3h12l4 6-10 12L2 9zM2 9h20M9.5 3 8 9l4 12 4-12-1.5-6',
  follow: 'M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z',
  raid: 'M3 11a9 7 0 0 1 18 0M3 11c1.5-1.3 3-1.3 4.5 0 1.5-1.3 3-1.3 4.5 0 1.5-1.3 3-1.3 4.5 0 1.5-1.3 3-1.3 4.5 0M3 11l7 7M21 11l-7 7M12 11v7M10 18h4v3h-4z',
  sub: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z',
  prime: 'M3 7l4.5 4L12 4l4.5 7L21 7l-2 11H5zM5 21h14',
  gift: 'M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C10 4 7 3.5 7 6s3 2 5 2zm0 0c2-4 5-4.5 5-2s-3 2-5 2z',
  redeem: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 7v10M8.5 12h7',
  ad: 'M3 6h18v12H3zM8 21h8M10 9.5v5l4-2.5z',
  donation: 'M12 3v18M16.5 7H10a2.5 2.5 0 0 0 0 5h4a2.5 2.5 0 0 1 0 5H7.5',
  ban: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM5.6 5.6l12.8 12.8',
  timeout: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 7v5l3 2',
  unban: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM8 12l3 3 5-6',
  mod: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  warn: 'M12 3 2 20h20zM12 10v4M12 17h0',
  shoutout: 'M3 10v4h4l7 5V5L7 10zM17 9a4 4 0 0 1 0 6M19.5 6.5a7.5 7.5 0 0 1 0 11',
  hype: 'M4 17h13l3-4V9h-5V5H7v4H4zM6 17v2M10 17v2M15 17v2M2 21h20M9 5V3M7 9h4',
  race: 'M5 21V4M5 4h14l-3 4.5 3 4.5H5M9 4v9M13 4v9M5 8.5h14',
  streak: 'M12 22c4 0 7-3 7-7 0-4-3-6-4-10-1 2-2 3-3 3 0-2-1-4-3-6 0 4-4 7-4 13 0 4 3 7 7 7z',
};

export function EventIcon({ m }: { m: ChatMsg }) {
  if (!m.icon) return null;
  const tag = m.icon === 'sub' ? m.badges?.split(',').find((b) => b.startsWith('subscriber/')) : undefined;
  const sub = tag && badgeMap.get(tag);
  if (sub) return <img className="evicon badge" src={sub.url} alt="" title={sub.title} />;
  return (
    <svg className={`evicon ${m.icon}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[m.icon]} />
    </svg>
  );
}
