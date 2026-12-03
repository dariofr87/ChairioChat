// "First message today" per chatter and channel, remembered across restarts (resets at local midnight).
type Saved = { day: string; seen: Record<string, 1> };
const KEY = 'hello';

let saved: Saved = { day: '', seen: {} };
try {
  saved = JSON.parse(localStorage.getItem(KEY) ?? '') as Saved;
} catch {
  /* first run or storage blocked */
}

export function isFirstToday(channel: string, login: string, day = new Date().toDateString()): boolean {
  if (saved.day !== day) saved = { day, seen: {} };
  const k = `${channel}/${login}`;
  if (saved.seen[k]) return false;
  saved.seen[k] = 1;
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* ignore */
  }
  return true;
}

/** Forgets who said hello in a channel today (the demo starts fresh each time). */
export function forget(channel: string) {
  for (const k of Object.keys(saved.seen)) if (k.startsWith(`${channel}/`)) delete saved.seen[k];
}
