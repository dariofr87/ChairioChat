// Remembers which collapsible items (<details>) are open, so editing one doesn't collapse it.
import { useState } from 'react';

export function useOpen() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const set = (id: string, on: boolean) => setOpen((s) => (s.has(id) === on ? s : (on ? new Set(s).add(id) : new Set([...s].filter((x) => x !== id)))));
  /** Spread onto <details>. */
  const props = (id: string) => ({ open: open.has(id), onToggle: (e: React.SyntheticEvent<HTMLDetailsElement>) => set(id, e.currentTarget.open) });
  return { props, openItem: (id: string) => set(id, true) };
}
