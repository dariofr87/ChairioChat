// Chat modes (emote-only, followers-only, slow, subs-only, unique chat, shield): state from IRC ROOMSTATE, changes via Helix.
import { useSession, type Room } from '../../session';
import { helix } from '../../twitch/helix';


/** IRC ROOMSTATE tags -> changed fields (the first ROOMSTATE has all of them, later ones only what changed). */
export function roomFromTags(t: Record<string, string>): Partial<Room> {
  const r: Partial<Room> = {};
  if ('emote-only' in t) r.emote = t['emote-only'] === '1';
  if ('followers-only' in t) r.followers = Number(t['followers-only']);
  if ('slow' in t) r.slow = Number(t.slow);
  if ('subs-only' in t) r.subs = t['subs-only'] === '1';
  if ('r9k' in t) r.unique = t.r9k === '1';
  return r;
}

const merge = (p: Partial<Room>) => useSession.setState((s) => ({ room: { ...s.room, ...p } }));
export const applyRoom = (t: Record<string, string>) => merge(roomFromTags(t));

/** Changes chat modes. The demo just flips them locally. */
export async function setModes(p: Partial<Room>) {
  const { auth, roomId, demo } = useSession.getState();
  if (demo) return merge(p);
  if (!auth || !roomId) throw new Error('Log in to change chat modes.');
  const q = `broadcaster_id=${roomId}&moderator_id=${auth.userId}`;
  if (p.shield !== undefined) {
    await helix(`/moderation/shield_mode?${q}`, { method: 'PUT', body: { is_active: p.shield } });
    merge({ shield: p.shield });
  }
  const body: Record<string, unknown> = {};
  if (p.emote !== undefined) body.emote_mode = p.emote;
  if (p.subs !== undefined) body.subscriber_mode = p.subs;
  if (p.unique !== undefined) body.unique_chat_mode = p.unique;
  if (p.followers !== undefined) Object.assign(body, { follower_mode: p.followers >= 0 }, p.followers >= 0 && { follower_mode_duration: p.followers });
  if (p.slow !== undefined) Object.assign(body, { slow_mode: p.slow > 0 }, p.slow > 0 && { slow_mode_wait_time: p.slow });
  if (!Object.keys(body).length) return;
  const d = (await helix(`/chat/settings?${q}`, { method: 'PATCH', body })).data[0];
  merge({
    emote: d.emote_mode,
    subs: d.subscriber_mode,
    unique: d.unique_chat_mode,
    followers: d.follower_mode ? d.follower_mode_duration ?? 0 : -1,
    slow: d.slow_mode ? d.slow_mode_wait_time ?? 0 : 0,
  });
}

/** Shield mode isn't in ROOMSTATE: ask once when you moderate a channel. */
export async function loadShield() {
  const { auth, roomId } = useSession.getState();
  if (!auth || !roomId) return;
  const d = await helix(`/moderation/shield_mode?broadcaster_id=${roomId}&moderator_id=${auth.userId}`);
  merge({ shield: !!d.data[0]?.is_active });
}

/** Short labels for the active modes, e.g. ["Slow 30s", "Emote only"]. */
export function activeModes(r: Room): string[] {
  const dur = (m: number) => (m === 0 ? '' : m < 60 ? ` ${m}m` : m < 1440 ? ` ${m / 60}h` : ` ${Math.round(m / 1440)}d`);
  return [
    r.shield && 'Shield',
    r.emote && 'Emote only',
    r.followers >= 0 && `Followers${dur(r.followers)}`,
    r.slow > 0 && `Slow ${r.slow}s`,
    r.subs && 'Subs only',
    r.unique && 'Unique',
  ].filter(Boolean) as string[];
}
