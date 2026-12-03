// Emotes and badges: loads BTTV/FFZ/7TV + Twitch badges, and splits message text into renderable parts.
import { helix } from '../../twitch/helix';

export const emoteMap = new Map<string, string>(); // third-party emote name -> image URL
export const badgeMap = new Map<string, { url: string; title: string }>(); // "set/version" -> image

export type Part = { t: 'text' | 'emote' | 'link' | 'mention'; v: string; url?: string };

const json = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  return r.json();
};
const add = (name: string, url: string) => emoteMap.set(name, url);
const bttv = (e: any) => add(e.code, `https://cdn.betterttv.net/emote/${e.id}/1x.webp`);
const ffz = (sets: any) => Object.values(sets ?? {}).forEach((s: any) => s.emoticons.forEach((e: any) => add(e.name, e.urls['1'])));
const seventv = (e: any) => add(e.name, `https:${e.data.host.url}/1x.webp`);

/** Global emotes, then the channel's on top. Failures are ignored: chat still works without them. */
let loading = ''; // channel whose emotes are wanted: answers for a channel you already left are dropped
export async function loadEmotes(channelId: string) {
  loading = channelId;
  emoteMap.clear();
  const mine = <T,>(f: (d: T) => void) => (d: T) => void (loading === channelId && f(d));
  await Promise.allSettled([
    json('https://api.betterttv.net/3/cached/emotes/global').then(mine((d: any) => d.forEach(bttv))),
    json('https://api.frankerfacez.com/v1/set/global').then(mine((d: any) => ffz(d.sets))),
    json('https://7tv.io/v3/emote-sets/global').then(mine((d: any) => d.emotes.forEach(seventv))),
  ]);
  await Promise.allSettled([
    json(`https://api.betterttv.net/3/cached/users/twitch/${channelId}`).then(mine((d: any) => [...d.channelEmotes, ...d.sharedEmotes].forEach(bttv))),
    json(`https://api.frankerfacez.com/v1/room/id/${channelId}`).then(mine((d: any) => ffz(d.sets))),
    json(`https://7tv.io/v3/users/twitch/${channelId}`).then(mine((d: any) => d.emote_set?.emotes.forEach(seventv))),
  ]);
}

/** Needs login (Helix). Channel badges (sub tiers, bits) override global ones. */
export async function loadBadges(channelId: string) {
  badgeMap.clear();
  for (const path of ['/chat/badges/global', `/chat/badges?broadcaster_id=${channelId}`]) {
    try {
      for (const s of (await helix(path)).data)
        for (const v of s.versions) badgeMap.set(`${s.set_id}/${v.id}`, { url: v.image_url_1x, title: v.title });
    } catch {
      /* no badges is fine */
    }
  }
}

/** Twitch emote positions are in code points, not UTF-16 units, hence Array.from. */
export function tokenize(text: string, emotesTag = ''): Part[] {
  const chars = Array.from(text);
  const ranges: [number, number, string][] = [];
  for (const e of emotesTag.split('/').filter(Boolean)) {
    const [id, pos] = e.split(':');
    for (const r of pos.split(',')) {
      const [a, b] = r.split('-').map(Number);
      ranges.push([a, b, id]);
    }
  }
  ranges.sort((x, y) => x[0] - y[0]);
  const out: Part[] = [];
  let i = 0;
  for (const [a, b, id] of ranges) {
    if (a < i) continue;
    words(chars.slice(i, a).join(''), out);
    out.push({ t: 'emote', v: chars.slice(a, b + 1).join(''), url: `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/1.0` });
    i = b + 1;
  }
  words(chars.slice(i).join(''), out);
  return out;
}

function words(s: string, out: Part[]) {
  for (const w of s.split(/(\s+)/)) {
    if (!w) continue;
    const url = emoteMap.get(w);
    if (url) out.push({ t: 'emote', v: w, url });
    else if (/^https?:\/\/\S+$/i.test(w)) out.push({ t: 'link', v: w });
    else if (/^@\w+/.test(w)) out.push({ t: 'mention', v: w });
    else {
      const last = out[out.length - 1];
      if (last?.t === 'text') last.v += w;
      else out.push({ t: 'text', v: w });
    }
  }
}

/**
 * Bits messages: drops cheermote words (Cheer100, Kappa50, custom ones). Words like that are only all removed when
 * they add up to the bits sent; otherwise just "cheerN" words go, so normal words with digits survive.
 */
export function stripCheers(parts: Part[], text: string, bits: number): Part[] {
  const words = text.match(/(?<!\S)[a-z]+\d+(?!\S)/gi) ?? [];
  const sum = words.reduce((n, w) => n + Number(/\d+$/.exec(w)![0]), 0);
  const re = sum === bits ? /(?<!\S)[a-z]+\d+(?!\S)\s*/gi : /(?<!\S)cheer\d+(?!\S)\s*/gi;
  return parts.map((p) => (p.t === 'text' ? { ...p, v: p.v.replace(re, '') } : p)).filter((p) => p.t !== 'text' || p.v);
}
