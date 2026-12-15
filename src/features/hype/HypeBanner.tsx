// Hype train: banner above chat + events-column lines (started, each new level, ended with top contributors), fed by
// EventSub (broadcaster only). Setting alertHype turns the lines off. Twitch's events don't say who the conductor is,
// so the end line gets "conductor: X" once someone chats with the current-conductor badge (hype-train/1).
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { on } from '../../twitch/events';
import { useChat } from '../chat/store';
import { useSettings } from '../../settings';

type Train = { level: number; progress: number; goal: number; endsAt: number };
const useHype = create<{ train: Train | null }>(() => ({ train: null }));

const update = (ev: any) =>
  useHype.setState({ train: { level: ev.level, progress: ev.progress, goal: ev.goal, endsAt: Date.parse(ev.expires_at ?? ev.ends_at) } });

/** Events-column line for the train. */
function line(text: string, names: string[] = [], id?: string) {
  if (!useSettings.getState().alertHype) return false;
  useChat.getState().add({ kind: 'alert', icon: 'hype', text, names: names.map((name) => ({ name })), id });
  return true;
}

// The last train's end line, until its conductor(s) show up in chat.
let ended: { id: string; text: string; names: string[]; conductors: string[] } | null = null;

/** A chat message: someone with the current-conductor badge gets named on the last end line. */
export function noteConductor(name: string, badges?: string) {
  if (!ended || !/(^|,)hype-train\/1(,|$)/.test(badges ?? '') || ended.conductors.includes(name)) return;
  ended.conductors.push(name);
  const c = ended.conductors;
  useChat.getState().patch(ended.id, {
    text: `${ended.text} · conductor${c.length > 1 ? 's' : ''}: ${c.join(', ')}`,
    names: [...new Set([...ended.names, ...c])].map((n) => ({ name: n })),
  });
}
const kind = (ev: any) => (ev.type === 'golden_kappa' ? 'Golden Kappa train' : ev.type === 'treasure' ? 'Treasure train' : 'Hype train') + (ev.is_shared_train ? ' (shared)' : '');
/** "X (1,000 bits), Y (subs)" from Twitch's top contributors. */
export function topText(ev: any) {
  const top: any[] = ev.top_contributions ?? [];
  return top.map((c) => `${c.user_name} (${c.type === 'bits' ? `${Number(c.total).toLocaleString('en-US')} bits` : c.type === 'subscription' ? 'subs' : 'other'})`).join(', ');
}

let level = 0; // the level the last line was for
on('channel.hype_train.begin', '2', 'broadcaster', (ev) => {
  update(ev);
  level = ev.level ?? 1;
  line(`${kind(ev)} started! Level ${level}`);
});
on('channel.hype_train.progress', '2', 'broadcaster', (ev) => {
  update(ev);
  if ((ev.level ?? 0) <= level) return;
  level = ev.level;
  line(`${kind(ev)} reached level ${level}!`);
});
on('channel.hype_train.end', '2', 'broadcaster', (ev) => {
  useHype.setState({ train: null });
  level = 0;
  const top = topText(ev);
  const text = `${kind(ev)} ended at level ${ev.level}${top ? ` · top: ${top}` : ''}`;
  const names = (ev.top_contributions ?? []).map((c: any) => c.user_name);
  const id = crypto.randomUUID();
  ended = line(text, names, id) ? { id, text, names, conductors: [] } : null;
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
