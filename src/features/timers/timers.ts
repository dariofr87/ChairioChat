// Count-up timer and countdown. State is mirrored to the timer overlay; the countdown posts a chat notice when done.
import { create } from 'zustand';
import { overlaySend } from '../overlays/bridge';
import { useChat } from '../chat/store';
export { clock } from '../../clock';

type Timers = { timer: { start: number | null; acc: number }; countdown: { label: string; end: number | null } };
export const useTimers = create<Timers>(() => ({ timer: { start: null, acc: 0 }, countdown: { label: '', end: null } }));
useTimers.subscribe((s) => overlaySend('timer', s, true));

const set = (p: Partial<Timers>) => useTimers.setState(p);
const timer = () => useTimers.getState().timer;

export const elapsed = (t: Timers['timer'], now = Date.now()) => t.acc + (t.start ? now - t.start : 0);
export const timerStart = () => !timer().start && set({ timer: { ...timer(), start: Date.now() } });
export const timerPause = () => set({ timer: { start: null, acc: elapsed(timer()) } });
export const timerReset = () => set({ timer: { start: null, acc: 0 } });

let done: ReturnType<typeof setTimeout>;
export function startCountdown(minutes: number, label: string) {
  clearTimeout(done);
  set({ countdown: { label, end: Date.now() + minutes * 60_000 } });
  done = setTimeout(() => {
    useChat.getState().notice(`Countdown finished${label ? `: ${label}` : ''}`);
    stopCountdown();
  }, minutes * 60_000);
}
export function stopCountdown() {
  clearTimeout(done);
  set({ countdown: { label: '', end: null } });
}
