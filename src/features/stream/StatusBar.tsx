// Bottom bar: panel buttons, live viewer count/uptime, and (your channel) the next-ad countdown with "Run 90s ad".
import { useEffect, useState } from 'react';
import { useSession } from '../../session';
import { clock } from '../../clock';
import { attempt } from '../../Panel';
import { useStats, runAd, snoozeAd } from './stats';

type PanelId = NonNullable<ReturnType<typeof useSession.getState>['panel']>;
const PANELS: [PanelId, string, string, boolean?][] = [
  ['stream', '📊', 'Stream'],
  ['polls', '🗳', 'Polls & predictions', true],
  ['timers', '⏱', 'Timers'],
  ['overlays', '🖼', 'Overlays'],
  ['obs', '🎬', 'OBS'],
  ['settings', '⚙', 'Settings'],
];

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
        📺 {scheduled ? `Ad in ${clock(ads.next - now)}` : 'No ad scheduled'}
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
        {PANELS.filter(([, , , own]) => !own || broadcaster).map(([id, icon, title]) => (
          <button key={id} aria-label={title} title={title} className={panel === id ? 'on' : ''}
            onClick={() => useSession.setState({ panel: panel === id ? null : id })}>{icon}</button>
        ))}
      </nav>
      {!auth ? <span className="muted">Log in to see viewers</span>
        : live ? <span><b className="live-dot">●</b> <b>{live.viewers.toLocaleString()}</b> viewers · live {duration(now - live.startedAt)}</span>
        : <span className="muted">Offline</span>}
      {broadcaster && <AdTimer roomId={roomId!} />}
    </footer>
  );
}
