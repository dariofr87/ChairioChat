// Scrolling message list. Freezes while hovered (setting) and shows how many messages are waiting.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useChat } from './store';
import { useSettings } from '../../settings';
import { Message } from './Message';
import type { ChatMsg } from './store';

type Props = { show?: (m: ChatMsg) => boolean; empty?: string; className?: string };

export function ChatView({ show, empty = 'Waiting for messages…', className = '' }: Props) {
  const all = useChat((s) => s.messages);
  const messages = show ? all.filter(show) : all;
  const pauseOnHover = useSettings((s) => s.pauseOnHover);
  const [pausedAt, setPausedAt] = useState<number | null>(null); // last visible seq while paused
  const list = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const paused = useRef(false);
  paused.current = pausedAt !== null;

  // Filter instead of copying, so deletions still show on paused messages.
  const shown = pausedAt === null ? messages : messages.filter((m) => m.seq <= pausedAt);
  const waiting = messages.length - shown.length;

  useLayoutEffect(() => {
    if (pausedAt === null && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [shown, pausedAt]);

  // Lines can grow after they render (clip previews, emote images loading): stay at the bottom.
  useEffect(() => {
    const ro = new ResizeObserver(() => !paused.current && list.current && (list.current.scrollTop = list.current.scrollHeight));
    ro.observe(inner.current!);
    return () => ro.disconnect();
  }, []);

  return (
    <div className={`chat ${className}`}>
      <div
        className="list"
        ref={list}
        onMouseEnter={() => pauseOnHover && setPausedAt(messages.at(-1)?.seq ?? 0)}
        onMouseLeave={() => setPausedAt(null)}
      >
        <div ref={inner}>
          {shown.length === 0 && <div className="empty">{empty}</div>}
          {shown.map((m) => <Message key={m.seq} m={m} />)}
        </div>
      </div>
      {pausedAt !== null && (
        <div className="paused-bar">
          Chat paused{waiting > 0 && ` · ${waiting} new message${waiting > 1 ? 's' : ''}`} · move the mouse away to resume
        </div>
      )}
    </div>
  );
}
