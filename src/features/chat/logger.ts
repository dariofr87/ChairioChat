// Chat log files (desktop app): new chat and event lines go to logs/<channel>/<day>.log via the main process, every 2 s.
import { useChat, type ChatMsg } from './store';
import { useSession } from '../../session';
import { useSettings } from '../../settings';

type Line = { channel: string; day: string; text: string };
export type LogApi = {
  append: (b: Line[]) => void;
  list: () => Promise<Record<string, string[]>>;
  read: (channel: string, day: string, before?: number) => Promise<{ lines: string[]; offset: number }>;
  search: (channel: string, q: string) => Promise<{ day: string; line: string }[]>;
  open: () => Promise<string>;
};
export const logApi = () => (globalThis as any).window?.chairiochat?.logs as LogApi | undefined;

const p2 = (n: number) => String(n).padStart(2, '0');
export const logDay = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };

/** One log line, e.g. "[18:32:05] pixel_wren: hi" or "[18:32:07] -- pixel_wren subscribed · still here!". */
export function logLine(m: ChatMsg): string | null {
  const d = new Date(m.ts);
  const t = `[${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}]`;
  const plat = m.platform ? `[${m.platform}] ` : '';
  if (m.held) return `${t} (AutoMod held) ${m.names?.[0]?.name ?? ''}: ${m.held.text}`;
  if (m.kind === 'msg') return m.action ? `${t} ${plat}* ${m.name} ${m.text}` : `${t} ${plat}${m.name}: ${m.text}`;
  if (m.kind === 'alert' || m.kind === 'mod') return `${t} -- ${m.text}${m.say ? ` · ${m.say}` : ''}`;
  return null; // app notices stay out of the log
}

let last = 0;
let queue: Line[] = [];
useChat.subscribe((s) => {
  const channel = useSession.getState().channel;
  const on = useSettings.getState().chatLogs && logApi();
  for (const m of s.messages) {
    if (m.seq <= last) continue;
    const text = on && !m.restored && channel ? logLine(m) : null;
    if (text) queue.push({ channel, day: logDay(m.ts), text });
  }
  last = s.messages.at(-1)?.seq ?? last;
});
const flush = () => { if (queue.length) logApi()?.append(queue); queue = []; };
setInterval(flush, 2000);
if (typeof window !== 'undefined') window.addEventListener('beforeunload', flush);
