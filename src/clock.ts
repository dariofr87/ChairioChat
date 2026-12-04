// Formats milliseconds as m:ss / h:mm:ss. Shared by the app and the overlay page.
export function clock(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor(s / 60) % 60).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Timeout/ban lengths: 45s, then mm:ss up to 59:59, hh:mm up to 23:59, then 3d, 2w, 1w 3d. */
export function duration(secs: number) {
  const s = Math.max(0, Math.round(secs));
  const p = (n: number) => String(n).padStart(2, '0');
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${p(Math.floor(s / 60))}:${p(s % 60)}`;
  if (s < 86400) return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}`;
  const d = Math.floor(s / 86400);
  if (d < 7) return `${d}d`;
  return d % 7 ? `${Math.floor(d / 7)}w ${d % 7}d` : `${d / 7}w`;
}

/** Chat line time, e.g. 14:05. */
export const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
