// Hype train banner above chat, fed by EventSub (broadcaster only).
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { on } from '../../twitch/events';
import { useChat } from '../chat/store';

type Train = { level: number; progress: number; goal: number; endsAt: number };
const useHype = create<{ train: Train | null }>(() => ({ train: null }));

const update = (ev: any) =>
  useHype.setState({ train: { level: ev.level, progress: ev.progress, goal: ev.goal, endsAt: Date.parse(ev.expires_at ?? ev.ends_at) } });
on('channel.hype_train.begin', '2', 'broadcaster', update);
on('channel.hype_train.progress', '2', 'broadcaster', update);
on('channel.hype_train.end', '2', 'broadcaster', (ev) => {
  useHype.setState({ train: null });
  useChat.getState().add({ kind: 'alert', text: `Hype train ended at level ${ev.level}` });
});

export function HypeBanner() {
  const train = useHype((s) => s.train);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!train) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [train]);
  if (!train || train.endsAt < now) return null;
  const pct = Math.min(100, (train.progress / train.goal) * 100);
  return (
    <div className="hype">
      <b>Hype train level {train.level}</b>
      <span>{Math.ceil((train.endsAt - now) / 1000)}s left</span>
      <div className="bar"><i style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
