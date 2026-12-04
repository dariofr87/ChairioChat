// Named counters, StreamElements style: $(count deaths) adds 1 and shows it, $(count deaths 0) sets, $(count deaths +5) adds,
// $(getcount deaths) only reads (0 if new). ${...} works too. Mods: !editcounter deaths 5 / +1 / -1. Saved on this computer.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const useCounters = create<{ counters: Record<string, number> }>()(persist(() => ({ counters: {} as Record<string, number> }), { name: 'counters' }));

export const getCount = (name: string) => useCounters.getState().counters[name.toLowerCase()] ?? 0;

/** No change = +1; "+5"/"-2" adds; "7" sets. Returns the new value. */
export function count(name: string, change?: string): number {
  const k = name.toLowerCase();
  const cur = getCount(k);
  const v = !change ? cur + 1 : /^[+-]\d+$/.test(change) ? cur + Number(change) : /^\d+$/.test(change) ? Number(change) : cur + 1;
  useCounters.setState((s) => ({ counters: { ...s.counters, [k]: v } }));
  return v;
}

/** "count deaths", "count deaths 0", "getcount deaths" (the inside of ${...} or $(...)) -> value, or undefined if it isn't a counter. */
export function counterVar(v: string): string | undefined {
  const c = v.trim().match(/^count\s+(\S+)(?:\s+([+-]?\d+))?$/i);
  if (c) return String(count(c[1], c[2]));
  const g = v.trim().match(/^getcount\s+(\S+)$/i);
  if (g) return String(getCount(g[1]));
}

/** !editcounter name value (mods). */
export function editCounter(args: string[]): string {
  const [name, change] = args;
  if (!name || !change || !/^[+-]?\d+$/.test(change)) return 'Usage: !editcounter name 5 (or +1 / -1)';
  return `${name} is now ${count(name, change)}.`;
}

/** StreamElements counters -> ours (field names tried tolerantly). Returns how many. */
export function importCounters(list: any[]) {
  const got = list
    .map((c) => [String(c.counter ?? c.name ?? c._id ?? '').toLowerCase(), Number(c.value ?? c.count)] as const)
    .filter(([k, v]) => k && Number.isFinite(v));
  useCounters.setState((s) => ({ counters: { ...s.counters, ...Object.fromEntries(got) } }));
  return got.length;
}
