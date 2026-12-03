// Minimal colored line icons (24x24 paths) shared by the footer and chat message buttons.
import type { CSSProperties } from 'react';

export const ICONS = {
  ban: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM5.6 5.6l12.8 12.8',
  timeout: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 7v5l3 2',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  reply: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v5',
  pin: 'M9 3h6l-1 6 4 4H6l4-4zM12 13v8',
};

export const LineIcon = ({ d, color }: { d: string; color: string }) => (
  <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true" style={{ '--c': color } as CSSProperties}>
    <path d={d} />
  </svg>
);
