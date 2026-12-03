// Shared chat: messages from another channel in the session get that channel's avatar (looked up once per channel).
import { useEffect, useState } from 'react';
import { useSession } from '../../session';
import { helix } from '../../twitch/helix';

type Chan = { name: string; avatar?: string };
const cache = new Map<string, Promise<Chan>>();

function channel(id: string): Promise<Chan> {
  if (useSession.getState().demo) return Promise.resolve({ name: 'pal_streamer' });
  return helix(`/users?id=${encodeURIComponent(id)}`).then((r) => ({ name: r.data[0]?.display_name ?? 'another channel', avatar: r.data[0]?.profile_image_url }));
}

export function SharedSource({ id }: { id: string }) {
  const [c, setC] = useState<Chan | null>(null);
  useEffect(() => {
    if (!cache.has(id)) cache.set(id, channel(id).catch(() => ({ name: 'another channel' })));
    let live = true;
    cache.get(id)!.then((x) => live && setC(x));
    return () => void (live = false);
  }, [id]);
  const title = `Shared chat: from ${c?.name ?? 'another channel'}`;
  return c?.avatar ? <img className="shared-src" src={c.avatar} alt="" title={title} /> : <span className="shared-src" title={title}>{c?.name[0]?.toUpperCase() ?? '?'}</span>;
}
