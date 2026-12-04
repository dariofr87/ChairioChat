// 7TV name paints (custom name colors/gradients) and badges: live from 7TV's EventAPI for this channel, keyed by Twitch user id.
import { create } from 'zustand';
import type { CSSProperties } from 'react';
import { useSettings } from '../../settings';

export const usePaints = create<Record<string, CSSProperties>>(() => ({}));
export type Badge7 = { url: string; title: string };
export const useBadges7 = create<Record<string, Badge7>>(() => ({}));
const defs = new Map<string, CSSProperties | null>(); // paint id -> style
const wear = new Map<string, string>(); // twitch user id -> paint id
const badgeDefs = new Map<string, Badge7 | null>(); // badge id -> image
const badgeWear = new Map<string, string>(); // twitch user id -> badge id

/** 7TV badge data -> image URL (7TV CDN only) + tooltip. */
export function badgeOf(d: any): Badge7 | null {
  const files = d.host?.files ?? [];
  const f = files.find((x: any) => x.name === '2x.webp') ?? files[files.length - 1];
  const url = f && `https:${String(d.host.url).replace(/^https?:/, '')}/${f.name}`;
  return url && /^https:\/\/cdn\.7tv\.app\//.test(url) ? { url, title: d.tooltip || d.name || '7TV' } : null;
}

const rgba = (c: number) => {
  const v = c >>> 0;
  return `rgba(${(v >>> 24) & 255},${(v >>> 16) & 255},${(v >>> 8) & 255},${(v & 255) / 255})`;
};

function layer(d: any): string | undefined {
  if (d.function === 'URL') return /^https:\/\/cdn\.7tv\.app\//.test(d.image_url ?? '') ? `url("${d.image_url}")` : undefined;
  if (!d.stops?.length) return;
  const stops = d.stops.map((s: any) => `${rgba(s.color)} ${s.at * 100}%`).join(', ');
  const rep = d.repeat ? 'repeating-' : '';
  return d.function === 'RADIAL_GRADIENT'
    ? `${rep}radial-gradient(${String(d.shape || 'circle').toLowerCase()}, ${stops})`
    : `${rep}linear-gradient(${d.angle ?? 0}deg, ${stops})`;
}

/** 7TV paint data -> CSS for a name. null = nothing usable. */
export function paintStyle(d: any): CSSProperties | null {
  const imgs = (d.gradients?.length ? d.gradients : [d]).map(layer).filter(Boolean);
  const st: CSSProperties = imgs.length
    ? { backgroundImage: imgs.join(', '), backgroundSize: 'cover', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }
    : d.color != null ? { color: rgba(d.color) } : {};
  if (!imgs.length && d.color == null) return null;
  if (d.shadows?.length) st.filter = d.shadows.map((s: any) => `drop-shadow(${s.x_offset}px ${s.y_offset}px ${s.radius}px ${rgba(s.color)})`).join(' ');
  return st;
}

function applyBadge(uid: string) {
  const b = badgeDefs.get(badgeWear.get(uid) ?? '');
  useBadges7.setState((p) => {
    const { [uid]: _, ...rest } = p;
    return b ? { ...rest, [uid]: b } : rest;
  }, true);
}

function apply(uid: string) {
  const st = defs.get(wear.get(uid) ?? '');
  usePaints.setState((p) => {
    const { [uid]: _, ...rest } = p;
    return st ? { ...rest, [uid]: st } : rest;
  }, true);
}

/** One EventAPI dispatch (op 0 `d`). */
export function onDispatch(d: any) {
  const o = d?.body?.object;
  if (!o || (o.kind !== 'PAINT' && o.kind !== 'BADGE')) return;
  const paint = o.kind === 'PAINT';
  const [ds, worn, set] = paint ? [defs, wear, apply] : [badgeDefs, badgeWear, applyBadge];
  if (d.type === 'cosmetic.create') {
    (ds as Map<string, unknown>).set(o.id, paint ? paintStyle(o.data ?? {}) : badgeOf(o.data ?? {}));
    for (const [uid, id] of worn) if (id === o.id) set(uid);
    return;
  }
  const ids = (o.user?.connections ?? []).filter((c: any) => c.platform === 'TWITCH').map((c: any) => String(c.id));
  for (const uid of ids) {
    if (d.type === 'entitlement.create') worn.set(uid, o.ref_id);
    else if (d.type === 'entitlement.delete' && worn.get(uid) === o.ref_id) worn.delete(uid);
    else continue;
    set(uid);
  }
}

/** Listen for paints of chatters in this channel. Returns stop. */
export function startPaints(channelId: string) {
  let ws: WebSocket | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout>;
  const connect = () => {
    ws = new WebSocket('wss://events.7tv.io/v3');
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.op === 1)
        for (const type of ['cosmetic.*', 'entitlement.*'])
          ws?.send(JSON.stringify({ op: 35, d: { type, condition: { ctx: 'channel', platform: 'TWITCH', id: channelId } } }));
      else if (m.op === 0) onDispatch(m.d);
      else if (m.op === 4) ws?.close();
    };
    ws.onclose = () => { if (!stopped) retry = setTimeout(connect, 5000); };
  };
  connect();
  return () => { stopped = true; clearTimeout(retry); ws?.close(); };
}

/** Name style: 7TV paint if any (setting `paints`), else the Twitch color; nothing when name colors are off. */
export function useNameStyle(userId?: string, color?: string): CSSProperties | undefined {
  const on = useSettings((s) => s.nameColors);
  const paints = useSettings((s) => s.paints);
  const paint = usePaints((p) => (userId ? p[userId] : undefined));
  if (!on) return;
  return (paints && paint) || (color ? { color } : undefined);
}
