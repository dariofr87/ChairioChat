// Closes a popover when you click anywhere outside it (or press Esc).
import { useEffect, useRef } from 'react';

export function useOutside<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', esc);
    return () => (document.removeEventListener('mousedown', down), document.removeEventListener('keydown', esc));
  }, [open]);
  return ref;
}
