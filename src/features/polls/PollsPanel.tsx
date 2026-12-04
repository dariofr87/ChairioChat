// Polls & predictions panel: live results, create, end, lock, resolve, cancel.
import { useEffect, useState } from 'react';
import { Panel, attempt } from '../../Panel';
import { Bars } from './VoteCard';
import { usePolls, loadCurrent, createPoll, endPoll, createPrediction, updatePrediction } from './polls';

function CreateForm({ kind, onCreate }: { kind: 'poll' | 'prediction'; onCreate: (title: string, options: string[], secs: number) => void }) {
  const [title, setTitle] = useState('');
  const [options, setOptions] = useState('');
  const [secs, setSecs] = useState(120);
  return (
    <form
      className="create"
      onSubmit={(e) => {
        e.preventDefault();
        onCreate(title, options.split('\n').map((o) => o.trim()).filter(Boolean), secs);
      }}
    >
      <label htmlFor={`${kind}-title`}>Question</label>
      <input id={`${kind}-title`} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={kind === 'poll' ? 60 : 45} />
      <label htmlFor={`${kind}-options`}>{kind === 'poll' ? 'Choices (2–5, one per line)' : 'Outcomes (2–10, one per line)'}</label>
      <textarea id={`${kind}-options`} rows={3} value={options} onChange={(e) => setOptions(e.target.value)} required />
      <label htmlFor={`${kind}-secs`}>{kind === 'poll' ? 'Duration (seconds)' : 'Voting window (seconds)'}</label>
      <input id={`${kind}-secs`} type="number" min={kind === 'poll' ? 15 : 30} max={1800} value={secs} onChange={(e) => setSecs(Number(e.target.value))} />
      <button className="primary">Start {kind}</button>
    </form>
  );
}

export function PollsPanel() {
  const { poll, prediction } = usePolls();
  const [err, setErr] = useState('');
  const act = (f: () => Promise<unknown>) => attempt(f).then(setErr);
  useEffect(() => void act(loadCurrent), []);

  const predOpen = prediction && (prediction.status === 'ACTIVE' || prediction.status === 'LOCKED');
  return (
    <Panel title="Polls & predictions">
      {err && <p className="error">{err}</p>}
      <fieldset>
        <legend>Poll</legend>
        {poll && <Bars title={poll.title} status={poll.status} rows={poll.choices.map((c) => ({ id: c.id, label: c.title, value: c.votes }))} />}
        {poll?.status === 'ACTIVE' ? (
          <button onClick={() => act(() => endPoll(poll.id))}>End poll now</button>
        ) : (
          <CreateForm kind="poll" onCreate={(t, o, s) => act(() => createPoll(t, o, s))} />
        )}
      </fieldset>
      <fieldset>
        <legend>Prediction</legend>
        {prediction && (
          <Bars
            title={prediction.title}
            status={prediction.status}
            winner={prediction.winner}
            locksAt={prediction.locksAt}
            rows={prediction.outcomes.map((o) => ({ id: o.id, label: o.title, value: o.points, note: ` pts · ${o.users} users` }))}
          />
        )}
        {prediction?.status === 'ACTIVE' && <button onClick={() => act(() => updatePrediction(prediction.id, 'LOCKED'))}>Lock voting</button>}
        {prediction?.status === 'LOCKED' &&
          prediction.outcomes.map((o) => (
            <button key={o.id} onClick={() => act(() => updatePrediction(prediction.id, 'RESOLVED', o.id))}>“{o.title}” won</button>
          ))}
        {predOpen && <button onClick={() => act(() => updatePrediction(prediction.id, 'CANCELED'))}>Cancel and refund</button>}
        {!predOpen && <CreateForm kind="prediction" onCreate={(t, o, s) => act(() => createPrediction(t, o, s))} />}
      </fieldset>
    </Panel>
  );
}
