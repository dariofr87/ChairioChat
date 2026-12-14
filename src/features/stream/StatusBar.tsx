// Bottom bar: panel buttons, live viewer count/uptime, and (your channel) the next-ad countdown with "Run 90s ad". Items can be dragged into any order.
import { useEffect, useState } from 'react';
import { useChat } from '../chat/store';
import { useSession } from '../../session';
import { clock } from '../../clock';
import { attempt } from '../../Panel';
import { useStats, runAd, snoozeAd } from './stats';
import { LineIcon } from '../../LineIcon';
import { useSettings } from '../../settings';
import { ModesButton } from '../modes/ModesButton';
import { useOutside } from '../../useOutside';

type PanelId = NonNullable<ReturnType<typeof useSession.getState>['panel']>;
// [panel, icon path (24x24 line icon), color, title, broadcaster only]
const PANELS: [PanelId, string, string, string, boolean?][] = [
  ['stream', 'M4 20V11M10 20V5M16 20v-6M21 20H3', '#22d3ee', 'Stream'],
  ['polls', 'M9 6h11M9 12h11M9 18h11M4.5 6h0M4.5 12h0M4.5 18h0', '#a78bfa', 'Polls & predictions', true],
  ['raid', 'M3 11a9 7 0 0 1 18 0M3 11l7 7M21 11l-7 7M12 11v7M10 18h4v3h-4z', '#fb7185', 'Raid', true],
  ['bot', 'M5 8h14v11H5zM12 4v4M9.5 12.5h0M14.5 12.5h0M9 16h6M2 13v2M22 13v2', '#c084fc', 'Bot commands & timers'],
  ['crating', 'M5 21V4M5 4h14l-3 4.5 3 4.5H5M9 4v9M13 4v9M5 8.5h14', '#a78bfa', 'cRating & race bets', true],
  ['triggers', 'M13 2 4 14h7l-1 8 9-12h-7z', '#f97316', 'Triggers'],
  ['timers', 'M12 5.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 1 0 0-15zM12 9.5V13l2.5 1.5M10 2.5h4', '#facc15', 'Timers'],
  ['logs', 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7', '#94a3b8', 'Chat logs'],
  ['overlays', 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', '#f472b6', 'Overlays'],
  ['obs', 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5z', '#3fb950', 'OBS'],
  ['settings', 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4', '#60a5fa', 'Settings'],
];

const TV = 'M3 6h18v12H3zM8 21h8M10 9.5v5l4-2.5z';

const duration = (ms: number) => `${Math.floor(ms / 3.6e6)}h ${String(Math.floor(ms / 6e4) % 60).padStart(2, '0')}m`;

function useNow(every: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}

function AdTimer({ roomId }: { roomId: string }) {
  const ads = useStats((s) => s.ads);
  const now = useNow(1000);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const ref = useOutside<HTMLSpanElement>(open, () => setOpen(false));
  const act = (f: () => Promise<unknown>) => attempt(f).then((e) => (setMsg(e), !e && setOpen(false)));
  const scheduled = ads && ads.next > now;
  const run = useStats((s) => s.adRun);
  const running = run && run.start <= now && now < run.end;
  // Red for 10 min after an ad ends (another one now annoys viewers / Twitch may hold it back), green after that.
  const lastEnd = Math.max(ads?.last ?? 0, run && !running && run.end <= now ? run.end : 0);
  const zone = running || !ads ? '' : lastEnd && now - lastEnd < 10 * 60_000 ? 'recent' : 'clear';
  return (
    <span className={`ad-timer ${zone}`} ref={ref}>
      <button className="link" onClick={() => (setOpen(!open), setMsg(''))} title="Ads">
        <LineIcon d={TV} color="#fb923c" /> {running ? `Ad in progress (${clock(run.end - now)} left)` : scheduled ? `Ad in ${clock(ads.next - now)}` : 'No ad scheduled'}
      </button>
      {open && (
        <div className="popover">
          <button className="primary" onClick={() => act(async () => useChat.getState().notice(await runAd(roomId)))}>Run 90s ad now</button>
          {ads && <button disabled={!ads.snoozes} onClick={() => act(() => snoozeAd(roomId))}>Snooze 5 min ({ads.snoozes} left)</button>}
          {msg && <small>{msg}</small>}
        </div>
      )}
    </span>
  );
}

const EYE = 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6z';

function Viewers() {
  const live = useStats((s) => s.live);
  const auth = useSession((s) => s.auth);
  const demo = useSession((s) => s.demo);
  const now = useNow(30_000);
  if (!auth && !demo) return <span className="pill muted"><LineIcon d={EYE} color="#8b8fa3" /> Log in to see viewers</span>;
  if (!live) return <span className="pill muted"><LineIcon d={EYE} color="#8b8fa3" /> Offline</span>;
  return (
    <span className="pill live" title={`Live for ${duration(now - live.startedAt)}`}>
      <i className="live-dot" aria-hidden="true" />
      <LineIcon d={EYE} color="#ef4444" /> <b>{live.viewers.toLocaleString()}</b>
      <span className="muted">· {duration(now - live.startedAt)}</span>
    </span>
  );
}

// Footer items in the user's order (hidden setting footerOrder). Drag to reorder, or Alt+arrow keys on a focused item.
const ITEMS = [...PANELS.map((p) => p[0] as string), 'viewers', 'ads', 'modes'];
const order = (saved: string) => {
  const o = saved.split(',').filter((x) => ITEMS.includes(x));
  return [...o, ...ITEMS.filter((x) => !o.includes(x))];
};

export function StatusBar() {
  const { auth, roomId, panel, demo, isMod } = useSession();
  const footerOrder = useSettings((s) => s.footerOrder);
  const [dragging, setDragging] = useState<string | null>(null);
  const broadcaster = !!auth && auth.userId === roomId;
  const items = order(footerOrder);
  const move = (id: string, to: number) => {
    const next = items.filter((x) => x !== id);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, id);
    useSettings.setState({ footerOrder: next.join(',') });
  };

  const render = (id: string) => {
    if (id === 'viewers') return <Viewers />;
    if (id === 'modes') return isMod ? <ModesButton /> : null;
    if (id === 'ads') return broadcaster || demo ? <AdTimer roomId={roomId ?? 'demo'} /> : null;
    const p = PANELS.find((x) => x[0] === id)!;
    const [, d, color, title, own] = p;
    if (own && !broadcaster && !(demo && (id === 'raid' || id === 'polls' || id === 'crating'))) return null;
    return (
      <button aria-label={title} title={title} className={`panel-btn ${panel === id ? 'on' : ''}`} style={{ '--c': color } as React.CSSProperties}
        onClick={() => useSession.setState({ panel: panel === id ? null : (id as PanelId) })}>
        <LineIcon d={d} color={color} />
      </button>
    );
  };

  const shown = items.filter((id) => render(id));
  return (
    <footer className="statusbar">
      {items.map((id) => {
        const el = render(id);
        return el && (
          <span
            key={id}
            className={`fitem ${dragging === id ? 'dragging' : ''}`}
            draggable
            onDragStart={(e) => (setDragging(id), e.dataTransfer.setData('text/plain', id), (e.dataTransfer.effectAllowed = 'move'))}
            onDragOver={(e) => {
              e.preventDefault();
              if (dragging && dragging !== id) move(dragging, items.indexOf(id));
            }}
            onDragEnd={() => setDragging(null)}
            onKeyDown={(e) => {
              if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
              e.preventDefault();
              const next = shown[shown.indexOf(id) + (e.key === 'ArrowLeft' ? -1 : 1)]; // skip hidden items
              if (next) move(id, items.indexOf(next));
            }}
          >
            {el}
          </span>
        );
      })}
    </footer>
  );
}
