// Polls and predictions: live state from EventSub, create/end/lock/resolve via Helix (broadcaster only),
// a live card in the events column, and bot announcements in chat.
import { create } from 'zustand';
import { on } from '../../twitch/events';
import { helix } from '../../twitch/helix';
import { useSession } from '../../session';
import { useChat } from '../chat/store';
import { say, useBot } from '../bot/bot';
import { useSettings } from '../../settings';

export type Poll = { id: string; title: string; status: string; choices: { id: string; title: string; votes: number }[] };
export type Prediction = {
  id: string;
  title: string;
  status: string;
  winner?: string;
  locksAt?: number; // ms timestamp when betting closes (countdown)
  outcomes: { id: string; title: string; users: number; points: number }[];
};

type Polls = { poll: Poll | null; prediction: Prediction | null; byId: Record<string, Poll | Prediction> };
export const usePolls = create<Polls>(() => ({ poll: null, prediction: null, byId: {} }));

const said = new Set<string>(); // "id:phase" already shown/announced (Twitch can repeat events; ChairioChat's own create also comes back as an event)
const once = (key: string) => !said.has(key) && !!said.add(key);
/** Bot announcements: editable in the Bot panel (`voteTexts` overrides; empty = don't post that one). */
export const VOTE_TEXTS: Record<string, { label: string; text: string }> = {
  pollStart: { label: 'Poll started', text: '📊 Poll: {title} → {options}. Vote now!' },
  pollWin: { label: 'Poll result', text: '📊 Poll ended: {title} → {winner} wins with {votes} votes ({percent})' },
  pollTie: { label: 'Poll tie', text: '📊 Poll ended: {title} → tie between {winner} ({votes} votes each)' },
  pollNone: { label: 'Poll, nobody voted', text: '📊 Poll ended: {title}. Nobody voted.' },
  predStart: { label: 'Prediction started', text: '🔮 Prediction: {title} → {options}. Place your channel points!' },
  predLock: { label: 'Prediction locked', text: '🔮 Predictions are locked: {title}' },
  predWin: { label: 'Prediction result', text: '🔮 {title} → "{winner}" won! {people} {points} points.' },
  predEnd: { label: 'Prediction ended, no winner', text: '🔮 Prediction ended: {title}' },
  predCancel: { label: 'Prediction canceled', text: '🔮 Prediction canceled: {title}. Everyone got their points back.' },
};
export const VOTE_VARS = '{title} {options} {winner} {votes} {percent} {users} {people} {points}';
const announce = (key: string, v: Record<string, string | number>) => {
  const { enabled, announceVotes, voteTexts } = useBot.getState();
  const t = voteTexts?.[key] ?? VOTE_TEXTS[key].text;
  if (enabled && announceVotes && t.trim()) say(t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m)));
};
const pct = (n: number, total: number) => `${total ? Math.round((n / total) * 100) : 0}%`;

/** Every poll update goes through here: store, events-column card on start, bot announcement on start and end. */
/** Prediction badge -> chip: outcome title from badge-info (commas come as ⸝), else from the live prediction. */
export function predictionOf(badges = '', info = '') {
  const b = /(?:^|,)predictions\/([a-z]+)-(\d+)/.exec(badges);
  if (!b) return;
  const title = /(?:^|,)predictions\/([^,]+)/.exec(info)?.[1]?.replace(/⸝/g, ',')
    || usePolls.getState().prediction?.outcomes[Number(b[2]) - 1]?.title || 'Predicted';
  return { title, color: b[1], n: Number(b[2]) };
}

export function showPoll(p: Poll) {
  usePolls.setState((s) => ({ poll: p, byId: { ...s.byId, [p.id]: p } }));
  if (p.status === 'ACTIVE' && once(`${p.id}:begin`)) {
    useChat.getState().add({ kind: 'alert', icon: 'poll', text: `Poll: ${p.title}`, vote: { type: 'poll', id: p.id } });
    announce('pollStart', { title: p.title, options: p.choices.map((c) => c.title).join(' / ') });
  }
  if ((p.status === 'COMPLETED' || p.status === 'TERMINATED') && once(`${p.id}:end`)) {
    const total = p.choices.reduce((a, c) => a + c.votes, 0);
    const top = Math.max(...p.choices.map((c) => c.votes));
    const winners = p.choices.filter((c) => c.votes === top);
    const v = { title: p.title, winner: winners.map((w) => w.title).join(' and '), votes: top, percent: pct(top, total) };
    announce(!total ? 'pollNone' : winners.length > 1 ? 'pollTie' : 'pollWin', v);
  }
}

/** Short two-note chime (no sound file needed). */
function chime() {
  try {
    const ac = new AudioContext();
    [880, 1320].forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.15;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.connect(g).connect(ac.destination);
      o.start(t); o.stop(t + 0.6);
    });
    setTimeout(() => ac.close(), 1200);
  } catch { /* no audio */ }
}

export function showPrediction(p: Prediction) {
  usePolls.setState((s) => {
    const q = { ...p, locksAt: p.locksAt ?? (s.byId[p.id] as Prediction | undefined)?.locksAt }; // lock events don't repeat the time
    return { prediction: q, byId: { ...s.byId, [p.id]: q } };
  });
  if (p.status === 'ACTIVE' && once(`${p.id}:begin`)) {
    if (useSettings.getState().predictionChime) chime();
    useChat.getState().add({ kind: 'alert', icon: 'prediction', text: `Prediction: ${p.title}`, vote: { type: 'prediction', id: p.id } });
    announce('predStart', { title: p.title, options: p.outcomes.map((o) => o.title).join(' / ') });
  }
  if (p.status === 'LOCKED' && once(`${p.id}:lock`)) announce('predLock', { title: p.title });
  if (p.status === 'RESOLVED' && once(`${p.id}:end`)) {
    const w = p.outcomes.find((o) => o.id === p.winner);
    const pot = p.outcomes.reduce((a, o) => a + o.points, 0);
    announce(w ? 'predWin' : 'predEnd', { title: p.title, winner: w?.title ?? '', users: w?.users ?? 0, people: `${w?.users ?? 0} ${w?.users === 1 ? 'person splits' : 'people split'}`, points: pot.toLocaleString() });
  }
  if (p.status === 'CANCELED' && once(`${p.id}:end`)) announce('predCancel', { title: p.title });
}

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
  locksAt: p.locks_at ? Date.parse(p.locks_at) : p.created_at && p.prediction_window ? Date.parse(p.created_at) + p.prediction_window * 1000 : undefined,
  outcomes: p.outcomes.map((o: any) => ({ id: o.id, title: o.title, users: o.users ?? 0, points: o.channel_points ?? 0 })),
});

const setPoll = (ev: any) => showPoll(toPoll(ev));
const setPred = (status?: string) => (ev: any) => showPrediction(toPrediction(ev, status));
on('channel.poll.begin', '1', 'broadcaster', setPoll);
on('channel.poll.progress', '1', 'broadcaster', setPoll);
on('channel.poll.end', '1', 'broadcaster', setPoll);
on('channel.prediction.begin', '1', 'broadcaster', setPred());
on('channel.prediction.progress', '1', 'broadcaster', setPred());
on('channel.prediction.lock', '1', 'broadcaster', setPred('LOCKED'));
on('channel.prediction.end', '1', 'broadcaster', setPred());

const bid = () => useSession.getState().roomId!;

export async function loadCurrent() {
  if (useSession.getState().demo) return;
  const [p, r] = await Promise.all([helix(`/polls?broadcaster_id=${bid()}&first=1`), helix(`/predictions?broadcaster_id=${bid()}&first=1`)]);
  usePolls.setState({ poll: p.data[0] ? toPoll(p.data[0]) : null, prediction: r.data[0] ? toPrediction(r.data[0]) : null });
}

const demo = () => useSession.getState().demo;
const fakeId = () => `demo-${Date.now()}`;
/** Demo: fake viewers vote every 2s while it's open. */
function demoVotes(id: string) {
  const t = setInterval(() => {
    const cur = usePolls.getState().byId[id];
    if (!cur || cur.status !== 'ACTIVE') return clearInterval(t);
    const r = () => Math.floor(Math.random() * 4);
    if ('outcomes' in cur && cur.locksAt && Date.now() >= cur.locksAt) return showPrediction({ ...cur, status: 'LOCKED' }); // Twitch locks it when time runs out
    if ('choices' in cur) showPoll({ ...cur, choices: cur.choices.map((c) => ({ ...c, votes: c.votes + r() })) });
    else showPrediction({ ...cur, outcomes: cur.outcomes.map((o) => { const n = r(); return { ...o, users: o.users + n, points: o.points + n * 250 }; }) });
  }, 2000);
}

export async function createPoll(title: string, choices: string[], duration: number) {
  if (demo()) {
    const id = fakeId();
    showPoll({ id, title, status: 'ACTIVE', choices: choices.map((t, i) => ({ id: String(i), title: t, votes: 0 })) });
    return demoVotes(id);
  }
  const d = await helix('/polls', { method: 'POST', body: { broadcaster_id: bid(), title, choices: choices.map((title) => ({ title })), duration } });
  showPoll(toPoll(d.data[0]));
}

export async function endPoll(id: string) {
  const cur = usePolls.getState().byId[id] as Poll | undefined;
  if (demo()) return cur && showPoll({ ...cur, status: 'TERMINATED' });
  const d = await helix('/polls', { method: 'PATCH', body: { broadcaster_id: bid(), id, status: 'TERMINATED' } });
  showPoll(toPoll(d.data[0]));
}

export async function createPrediction(title: string, outcomes: string[], window: number) {
  if (demo()) {
    const id = fakeId();
    showPrediction({ id, title, status: 'ACTIVE', locksAt: Date.now() + window * 1000, outcomes: outcomes.map((t, i) => ({ id: String(i), title: t, users: 0, points: 0 })) });
    return demoVotes(id);
  }
  const d = await helix('/predictions', {
    method: 'POST',
    body: { broadcaster_id: bid(), title, outcomes: outcomes.map((title) => ({ title })), prediction_window: window },
  });
  showPrediction(toPrediction(d.data[0]));
}

/** status: LOCKED, CANCELED, or RESOLVED (with the winning outcome id). */
export async function updatePrediction(id: string, status: string, winning_outcome_id?: string) {
  const cur = usePolls.getState().byId[id] as Prediction | undefined;
  if (demo()) return cur && showPrediction({ ...cur, status, winner: winning_outcome_id });
  const d = await helix('/predictions', { method: 'PATCH', body: { broadcaster_id: bid(), id, status, winning_outcome_id } });
  showPrediction(toPrediction(d.data[0]));
}
