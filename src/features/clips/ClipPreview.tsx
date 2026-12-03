// Clip preview under chat lines that contain a Twitch clip link: thumbnail, title, channel, who clipped it.
import { useEffect, useState } from 'react';
import { useSession } from '../../session';
import { helix } from '../../twitch/helix';

type Clip = { title: string; thumbnail_url?: string; broadcaster_name: string; creator_name: string; view_count: number; duration: number; url: string };

const RE = /(?:clips\.twitch\.tv\/|twitch\.tv\/\w+\/clip\/)([\w-]+)/i;
export const clipSlug = (text: string) => text.match(RE)?.[1];

const cache = new Map<string, Promise<Clip | null>>();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A new clip takes a few seconds to show up in the API, so retry a couple of times. */
async function fetchClip(id: string): Promise<Clip | null> {
  if (useSession.getState().demo)
    return { title: 'Insane 1v4 clutch on the last round', broadcaster_name: 'demo', creator_name: 'ModMarta', view_count: 1342, duration: 28, url: `https://clips.twitch.tv/${id}` };
  for (let i = 0; i < 3; i++) {
    const c = (await helix(`/clips?id=${encodeURIComponent(id)}`)).data[0];
    if (c) return c;
    await wait(5000);
  }
  return null;
}

export function ClipPreview({ text }: { text: string }) {
  const id = clipSlug(text);
  const auth = useSession((s) => s.auth);
  const demo = useSession((s) => s.demo);
  const [clip, setClip] = useState<Clip | null>(null);
  useEffect(() => {
    if (!id || (!auth && !demo)) return;
    if (!cache.has(id)) cache.set(id, fetchClip(id).catch(() => null));
    let live = true;
    cache.get(id)!.then((c) => live && setClip(c));
    return () => void (live = false);
  }, [id, !!auth, demo]);
  if (!clip) return null;
  const secs = Math.round(clip.duration);
  return (
    <a className="clip-card" href={clip.url} target="_blank" rel="noreferrer">
      {clip.thumbnail_url ? <img src={clip.thumbnail_url} alt="" /> : <span className="clip-thumb">▶</span>}
      <span>
        <b>{clip.title}</b>
        <small>{clip.broadcaster_name} · clipped by {clip.creator_name} · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')} · {clip.view_count.toLocaleString()} views</small>
      </span>
    </a>
  );
}
