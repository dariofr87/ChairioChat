// Live poll/prediction card in the events column: bars update as votes come in; End / Lock / pick winner / Cancel buttons.
import { useEffect, useState } from 'react';
import { attempt } from '../../Panel';
import { useSession } from '../../session';
import { EventIcon } from '../chat/EventIcon';
import { time } from '../../clock';
import { useSettings } from '../../settings';
import type { ChatMsg } from '../chat/store';
import { usePolls, endPoll, updatePrediction, type Poll, type Prediction } from './polls';

type Row = { id: string; label: string; value: number; note?: string };

/** "Locks in 1:23" under a prediction title while betting is open. */
function Countdown({ at }: { at: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.ceil((at - now) / 1000));
  return <div className={`countdown ${s <= 10 ? 'soon' : ''}`}>{s ? `Locks in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Locking…'}</div>;
}

export function Bars({ title, status, rows, winner, locksAt }: { title: string; status: string; rows: Row[]; winner?: string; locksAt?: number }) {
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  return (
    <div className="bars">
      <div><b>{title}</b> <small className="muted">{status.toLowerCase()}</small></div>
      {status === 'ACTIVE' && locksAt && <Countdown at={locksAt} />}
      {rows.map((r) => (
        <div key={r.id} className={`row ${r.id === winner ? 'win' : ''}`}>
          <div className="bar"><i style={{ width: `${(r.value / total) * 100}%` }} /></div>
          <span>{r.label}</span>
          <span className="muted">{r.value}{r.note}</span>
        </div>
      ))}
    </div>
  );
}

export function VoteCard({ m }: { m: ChatMsg }) {
  const item = usePolls((s) => s.byId[m.vote!.id]);
  const canAct = useSession((s) => s.demo || (!!s.auth && s.auth.userId === s.roomId));
  const [err, setErr] = useState('');
  const stamps = useSettings((s) => s.eventTimestamps);
  const act = (f: () => Promise<unknown>) => attempt(f).then(setErr);
  if (!item) return null;
  const poll = m.vote!.type === 'poll' ? (item as Poll) : null;
  const pred = poll ? null : (item as Prediction);
  return (
    <div className={`line alert vote ev-${m.vote!.type}`}>
      {stamps && <time>{time(m.ts)}</time>}
      <EventIcon m={m} />
      <div className="vote-body">
        {poll && <Bars title={`📊 ${poll.title}`} status={poll.status} rows={poll.choices.map((c) => ({ id: c.id, label: c.title, value: c.votes }))} />}
        {pred && (
          <Bars title={`🔮 ${pred.title}`} status={pred.status} winner={pred.winner} locksAt={pred.locksAt}
            rows={pred.outcomes.map((o) => ({ id: o.id, label: o.title, value: o.points, note: ` pts · ${o.users} users` }))} />
        )}
        {canAct && (
          <div className="row-buttons">
            {poll?.status === 'ACTIVE' && <button onClick={() => act(() => endPoll(poll.id))}>End poll</button>}
            {pred?.status === 'ACTIVE' && <button onClick={() => act(() => updatePrediction(pred.id, 'LOCKED'))}>Lock</button>}
            {pred?.status === 'LOCKED' && pred.outcomes.map((o) => <button key={o.id} onClick={() => act(() => updatePrediction(pred.id, 'RESOLVED', o.id))}>“{o.title}” won</button>)}
            {(pred?.status === 'ACTIVE' || pred?.status === 'LOCKED') && <button onClick={() => act(() => updatePrediction(pred.id, 'CANCELED'))}>Cancel and refund</button>}
          </div>
        )}
        {err && <small className="error">{err}</small>}
      </div>
    </div>
  );
}
