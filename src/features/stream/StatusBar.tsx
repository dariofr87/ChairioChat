// Bottom status bar: live viewer count and uptime for the joined channel.
import { useEffect, useState } from 'react';
import { useSession } from '../../session';
import { useStats } from './stats';

const duration = (ms: number) => `${Math.floor(ms / 3.6e6)}h ${String(Math.floor(ms / 6e4) % 60).padStart(2, '0')}m`;

export function StatusBar() {
  const live = useStats((s) => s.live);
  const auth = useSession((s) => s.auth);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <footer className="statusbar">
      {!auth ? <span className="muted">Log in to see viewers</span>
        : live ? <span><b className="live-dot">●</b> <b>{live.viewers.toLocaleString()}</b> viewers · live {duration(now - live.startedAt)}</span>
        : <span className="muted">Offline</span>}
    </footer>
  );
}
