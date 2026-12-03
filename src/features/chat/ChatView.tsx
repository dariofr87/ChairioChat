// Scrolling message list. Freezes while hovered (setting) and shows how many messages are waiting. Ctrl+F searches (main chat).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useChat } from './store';
import { useSettings } from '../../settings';
import { Message } from './Message';
import { useSession } from '../../session';
import type { ChatMsg } from './store';

type Props = { show?: (m: ChatMsg) => boolean; empty?: string; className?: string; searchable?: boolean };

/** Search: words match the name or the text; mentionsOnly keeps messages that mention you. */
export function matches(m: ChatMsg, q: string, mentionsOnly: boolean, me?: string) {
  if (m.kind !== 'msg') return false;
  if (mentionsOnly && !(me && new RegExp(`(^|\\W)@?${me}(\\W|$)`, 'i').test(m.text))) return false;
  const hay = `${m.name ?? ''} ${m.login ?? ''} ${m.text}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

export function ChatView({ show, empty = 'Waiting for messages…', className = '', searchable }: Props) {
  const all = useChat((s) => s.messages);
  const me = useSession((s) => s.auth?.login);
  const [search, setSearch] = useState<string | null>(null);
  const [mentions, setMentions] = useState(false);
  const searching = search !== null && (search.trim() !== '' || mentions);
  const visible = show ? all.filter(show) : all;
  const messages = searching ? visible.filter((m) => matches(m, search!, mentions, me)) : visible;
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

  useEffect(() => {
    if (!searchable) return;
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearch((s) => s ?? '');
        setTimeout(() => document.getElementById('chat-search')?.focus());
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [searchable]);

  // Lines can grow after they render (clip previews, emote images loading): stay at the bottom.
  useEffect(() => {
    const ro = new ResizeObserver(() => !paused.current && list.current && (list.current.scrollTop = list.current.scrollHeight));
    ro.observe(inner.current!);
    return () => ro.disconnect();
  }, []);

  return (
    <div className={`chat ${className}`}>
      {search !== null && (
        <div className="searchbar">
          <input id="chat-search" value={search} placeholder="Search names and messages" aria-label="Search chat"
            onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (setSearch(null), setMentions(false))} />
          <label><input type="checkbox" checked={mentions} onChange={(e) => setMentions(e.target.checked)} /> Mentions of me</label>
          {searching && <span className="muted">{messages.length} found</span>}
          <button aria-label="Close search" onClick={() => (setSearch(null), setMentions(false))}>×</button>
        </div>
      )}
      <div
        className="list"
        ref={list}
        onMouseEnter={() => pauseOnHover && setPausedAt(messages.at(-1)?.seq ?? 0)}
        onMouseLeave={() => setPausedAt(null)}
      >
        <div ref={inner}>
          {shown.length === 0 && <div className="empty">{searching ? 'No messages match.' : empty}</div>}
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
