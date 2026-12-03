// Bottom bar: panel buttons, live viewer count/uptime, and (your channel) the next-ad countdown with "Run 90s ad".
import { useEffect, useState } from 'react';
import { useSession } from '../../session';
import { clock } from '../../clock';
import { attempt } from '../../Panel';
import { useStats, runAd, snoozeAd } from './stats';

type PanelId = NonNullable<ReturnType<typeof useSession.getState>['panel']>;
// [panel, icon path (24x24 line icon), color, title, broadcaster only]
const PANELS: [PanelId, string, string, string, boolean?][] = [
  ['stream', 'M4 20V11M10 20V5M16 20v-6M21 20H3', '#22d3ee', 'Stream'],
  ['polls', 'M9 6h11M9 12h11M9 18h11M4.5 6h0M4.5 12h0M4.5 18h0', '#a78bfa', 'Polls & predictions', true],
  ['timers', 'M12 5.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 1 0 0-15zM12 9.5V13l2.5 1.5M10 2.5h4', '#facc15', 'Timers'],
  ['overlays', 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', '#f472b6', 'Overlays'],
  ['obs', 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5z', '#3fb950', 'OBS'],
  ['settings', 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4', '#60a5fa', 'Settings'],
];

/** Minimal line icon in the given color (footer). */
export const LineIcon = ({ d, color }: { d: string; color: string }) => (
  <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true" style={{ '--c': color } as React.CSSProperties}>
    <path d={d} />
  </svg>
);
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
  const act = (f: () => Promise<unknown>) => attempt(f).then((e) => (setMsg(e), !e && setOpen(false)));
  const scheduled = ads && ads.next > now;
  return (
    <span className="ad-timer">
      <button className="link" onClick={() => (setOpen(!open), setMsg(''))} title="Ads">
        <LineIcon d={TV} color="#fb923c" /> {scheduled ? `Ad in ${clock(ads.next - now)}` : 'No ad scheduled'}
      </button>
      {open && (
        <div className="popover">
          <button className="primary" onClick={() => attempt(async () => setMsg(await runAd(roomId))).then((e) => e && setMsg(e))}>Run 90s ad now</button>
          {ads && <button disabled={!ads.snoozes} onClick={() => act(() => snoozeAd(roomId))}>Snooze 5 min ({ads.snoozes} left)</button>}
          {msg && <small>{msg}</small>}
        </div>
      )}
    </span>
  );
}

export function StatusBar() {
  const live = useStats((s) => s.live);
  const { auth, roomId, panel } = useSession();
  const now = useNow(30_000);
  const broadcaster = !!auth && auth.userId === roomId;
  return (
    <footer className="statusbar">
      <nav className="panel-buttons">
        {PANELS.filter(([, , , , own]) => !own || broadcaster).map(([id, d, color, title]) => (
          <button key={id} aria-label={title} title={title} className={panel === id ? 'on' : ''} style={{ '--c': color } as React.CSSProperties}
            onClick={() => useSession.setState({ panel: panel === id ? null : id })}><LineIcon d={d} color={color} /></button>
        ))}
      </nav>
      {!auth ? <span className="muted">Log in to see viewers</span>
        : live ? <span><b className="live-dot">●</b> <b>{live.viewers.toLocaleString()}</b> viewers · live {duration(now - live.startedAt)}</span>
        : <span className="muted">Offline</span>}
      {broadcaster && <AdTimer roomId={roomId!} />}
    </footer>
  );
}
