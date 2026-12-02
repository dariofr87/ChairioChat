// Keeps a background connection open while its settings are filled in; reconnects 1s after they change.
import { useEffect } from 'react';

export function useConnection(start: (() => () => void) | null, deps: unknown[]) {
  useEffect(() => {
    if (!start) return;
    let stop: (() => void) | undefined;
    const t = setTimeout(() => (stop = start()), 1000);
    return () => (clearTimeout(t), stop?.());
  }, deps);
}
