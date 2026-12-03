// Chat name colors by login: learned from chat messages, else asked from Twitch once (e.g. mods who never chatted).
import { helix } from '../../twitch/helix';

const known = new Map<string, string>(); // '' = asked, no color set

export const rememberColor = (login: string, color?: string) => void (color && known.set(login.toLowerCase(), color));
export const knownColor = (login?: string) => (login && known.get(login.toLowerCase())) || undefined;

export async function colorOf(login: string, userId?: string) {
  const l = login.toLowerCase();
  if (known.has(l) || !userId) return knownColor(l);
  const c = await helix(`/chat/color?user_id=${userId}`).then((d) => String(d.data[0]?.color ?? ''), () => '');
  known.set(l, c);
  return c || undefined;
}
