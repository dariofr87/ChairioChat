// Raid panel: live channels you follow with one-click raid, and the running raid with Cancel.
import { useEffect, useState } from 'react';
import { Panel, attempt } from '../../Panel';
import { liveFollowed, startRaid, cancelRaid, raidNow, useRaid, type LiveChannel } from './raid';

const RAID_SECS = 90; // Twitch's raid countdown

export function RaidPanel() {
  const [list, setList] = useState<LiveChannel[] | null>(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('');
  const raiding = useRaid((s) => s.raiding);
  const [, tick] = useState(0);
  const load = () => (setErr(''), liveFollowed().then((l) => setList(l.sort((a, b) => b.viewers - a.viewers)), (e) => setErr(e.message)));
  useEffect(() => void load(), []);
  useEffect(() => {
    if (!raiding) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [raiding]);

  const left = raiding ? Math.max(0, RAID_SECS - Math.floor((Date.now() - raiding.at) / 1000)) : 0;
  const shown = (list ?? []).filter((c) => `${c.name} ${c.game} ${c.title}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Panel title="Raid">
      {raiding && (
        <fieldset className="raiding">
          <legend>Raiding</legend>
          <p><b>{raiding.name}</b> {left ? `· goes in about ${left}s` : '· should be on its way'}</p>
          <div className="row-buttons">
            <button className="primary raid-now" title="Opens your Twitch chat, where Twitch shows its Raid Now button" onClick={() => attempt(raidNow).then(setErr)}>RAID NOW</button>
            <button onClick={() => attempt(cancelRaid).then(setErr)}>Cancel raid</button>
          </div>
          <small className="muted">The raided channel opens in your browser once the raid goes out.</small>
        </fieldset>
      )}
      <div className="row-buttons">
        <input value={filter} placeholder="Filter by name, game, title" aria-label="Filter channels" onChange={(e) => setFilter(e.target.value)} />
        <button onClick={load} title="Reload">↻</button>
      </div>
      {err && <p className="error">{err}</p>}
      {list === null && !err && <p className="muted">Loading live channels…</p>}
      {list?.length === 0 && <p className="muted">Nobody you follow is live.</p>}
      <ul className="raid-list">
        {shown.map((c) => (
          <li key={c.id}>
            {c.thumb ? <img src={c.thumb} alt="" /> : <span className="raid-thumb">{c.name[0].toUpperCase()}</span>}
            <div>
              <b>{c.name}</b> <span className="viewers">● {c.viewers.toLocaleString()}</span>
              <small>{c.game}</small>
              <small className="muted" title={c.title}>{c.title}</small>
            </div>
            <button className="primary" disabled={!!raiding} onClick={() => attempt(() => startRaid(c)).then(setErr)}>Raid</button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
