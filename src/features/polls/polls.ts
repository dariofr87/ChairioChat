// Polls and predictions: live state from EventSub, create/end/lock/resolve via Helix (broadcaster only).
import { create } from 'zustand';
import { on } from '../../twitch/events';
import { helix } from '../../twitch/helix';
import { useSession } from '../../session';

export type Poll = { id: string; title: string; status: string; choices: { id: string; title: string; votes: number }[] };
export type Prediction = {
  id: string;
  title: string;
  status: string;
  winner?: string;
  outcomes: { id: string; title: string; users: number; points: number }[];
};

export const usePolls = create<{ poll: Poll | null; prediction: Prediction | null }>(() => ({ poll: null, prediction: null }));

// EventSub begin/progress events have no status field; Helix and end events do.
export const toPoll = (p: any, status = 'ACTIVE'): Poll => ({
  id: p.id,
  title: p.title,
  status: (p.status ?? status).toUpperCase(),
  choices: p.choices.map((c: any) => ({ id: c.id, title: c.title, votes: c.votes ?? 0 })),
});
export const toPrediction = (p: any, status = 'ACTIVE'): Prediction => ({
  id: p.id,
  title: p.title,
  status: (p.status ?? status).toUpperCase(),
  winner: p.winning_outcome_id ?? undefined,
  outcomes: p.outcomes.map((o: any) => ({ id: o.id, title: o.title, users: o.users ?? 0, points: o.channel_points ?? 0 })),
});

const setPoll = (ev: any) => usePolls.setState({ poll: toPoll(ev) });
const setPred = (status?: string) => (ev: any) => usePolls.setState({ prediction: toPrediction(ev, status) });
on('channel.poll.begin', '1', 'broadcaster', setPoll);
on('channel.poll.progress', '1', 'broadcaster', setPoll);
on('channel.poll.end', '1', 'broadcaster', setPoll);
on('channel.prediction.begin', '1', 'broadcaster', setPred());
on('channel.prediction.progress', '1', 'broadcaster', setPred());
on('channel.prediction.lock', '1', 'broadcaster', setPred('LOCKED'));
on('channel.prediction.end', '1', 'broadcaster', setPred());

const bid = () => useSession.getState().roomId!;

export async function loadCurrent() {
  const [p, r] = await Promise.all([helix(`/polls?broadcaster_id=${bid()}&first=1`), helix(`/predictions?broadcaster_id=${bid()}&first=1`)]);
  usePolls.setState({ poll: p.data[0] ? toPoll(p.data[0]) : null, prediction: r.data[0] ? toPrediction(r.data[0]) : null });
}

export async function createPoll(title: string, choices: string[], duration: number) {
  const d = await helix('/polls', { method: 'POST', body: { broadcaster_id: bid(), title, choices: choices.map((title) => ({ title })), duration } });
  usePolls.setState({ poll: toPoll(d.data[0]) });
}

export async function endPoll(id: string) {
  const d = await helix('/polls', { method: 'PATCH', body: { broadcaster_id: bid(), id, status: 'TERMINATED' } });
  usePolls.setState({ poll: toPoll(d.data[0]) });
}

export async function createPrediction(title: string, outcomes: string[], window: number) {
  const d = await helix('/predictions', {
    method: 'POST',
    body: { broadcaster_id: bid(), title, outcomes: outcomes.map((title) => ({ title })), prediction_window: window },
  });
  usePolls.setState({ prediction: toPrediction(d.data[0]) });
}

/** status: LOCKED, CANCELED, or RESOLVED (with the winning outcome id). */
export async function updatePrediction(id: string, status: string, winning_outcome_id?: string) {
  const d = await helix('/predictions', { method: 'PATCH', body: { broadcaster_id: bid(), id, status, winning_outcome_id } });
  usePolls.setState({ prediction: toPrediction(d.data[0]) });
}
