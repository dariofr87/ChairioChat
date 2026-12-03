// Triggers: when an event happens in your channel (follow, sub, raid, redeem, !command...), run actions in order:
// OBS scene / source, sound, chat message, overlay alert, wait. Saved on this computer; your own channel only.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useSession } from '../../session';
import { obsCall } from '../obs/obs';
import { overlaySend } from '../overlays/bridge';
import { say, rank, type Level } from '../bot/bot';
import { useChat } from '../chat/store';

export const EVENTS = {
  follow: 'Follow',
  sub: 'Sub / resub',
  gift: 'Gifted subs',
  bits: 'Bits',
  raid: 'Raid',
  redeem: 'Channel points redeem',
  donation: 'Donation',
  first: 'First-time chatter',
  command: 'Chat command',
  ad: 'Ad break starts',
} as const;
export type EventType = keyof typeof EVENTS;
/** What the filter field means per event (none = no filter). */
export const FILTER: Partial<Record<EventType, string>> = { bits: 'At least (bits)', raid: 'At least (raiders)', gift: 'At least (subs)', redeem: 'Reward name contains', command: 'Command (without !)' };

export type Action =
  | { type: 'scene'; scene: string }
  | { type: 'source'; scene: string; source: string; show: boolean; revert: number }
  | { type: 'sound'; file: string; volume: number }
  | { type: 'chat'; text: string }
  | { type: 'overlay'; text: string }
  | { type: 'wait'; secs: number };
export const ACTIONS: Record<Action['type'], string> = { scene: 'Switch OBS scene', source: 'Show / hide OBS source', sound: 'Play sound', chat: 'Send chat message', overlay: 'Show overlay alert', wait: 'Wait' };
export const newAction = (type: Action['type']): Action =>
  type === 'scene' ? { type, scene: '' } : type === 'source' ? { type, scene: '', source: '', show: true, revert: 0 } : type === 'sound' ? { type, file: '', volume: 80 }
  : type === 'wait' ? { type, secs: 2 } : { type, text: '' };

export type Trigger = { name: string; on: EventType; filter: string; level: Level; cooldown: number; enabled: boolean; actions: Action[] };
export const newTrigger = (): Trigger => ({ name: '', on: 'follow', filter: '', level: 'everyone', cooldown: 0, enabled: true, actions: [] });

export const useTriggers = create<{ triggers: Trigger[] }>()(persist(() => ({ triggers: [] as Trigger[] }), { name: 'triggers' }));

export type Vars = { user: string; amount?: number | string; message?: string; reward?: string; tier?: string; command?: string; badges?: string };
export const VARS = ['${user}', '${amount}', '${message}', '${reward}', '${tier}'];

/** Event variables into text. Viewer text can't turn the result into a /command. */
export function fillVars(text: string, v: Vars) {
  const out = text.replace(/\$\{(user|amount|message|reward|tier)\}/g, (_, k: keyof Vars) => String(v[k] ?? ''));
  return text.startsWith('/') ? out : out.replace(/^\/+/, '');
}

const LEVELS: Record<Level, number> = { everyone: 0, sub: 1, vip: 2, mod: 3, broadcaster: 4 };

/** Does this trigger fire for this event? */
export function matchesTrigger(t: Trigger, type: EventType, v: Vars) {
  if (!t.enabled || t.on !== type) return false;
  const f = t.filter.trim().toLowerCase();
  if (type === 'command') return !!f && v.command?.toLowerCase() === f.replace(/^!/, '') && rank(v.badges) >= LEVELS[t.level];
  if (type === 'redeem') return !f || !!v.reward?.toLowerCase().includes(f);
  if (type === 'bits' || type === 'raid' || type === 'gift') return !f || Number(v.amount) >= Number(f);
  return true;
}

/** Windows/local paths become file:// URLs (the app page itself is a file in the installed app). */
export const soundUrl = (f: string) => (/^(https?|file|data):/i.test(f) ? f : `file:///${f.trim().replace(/\\/g, '/').replace(/^\/+/, '')}`);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sourceToggle(a: Extract<Action, { type: 'source' }>) {
  const sceneName = a.scene || (await obsCall('GetCurrentProgramScene')).currentProgramSceneName;
  const { sceneItemId } = await obsCall('GetSceneItemId', { sceneName, sourceName: a.source });
  await obsCall('SetSceneItemEnabled', { sceneName, sceneItemId, sceneItemEnabled: a.show });
  if (a.revert > 0) setTimeout(() => obsCall('SetSceneItemEnabled', { sceneName, sceneItemId, sceneItemEnabled: !a.show }).catch(() => {}), a.revert * 1000);
}

export async function runActions(t: Trigger, v: Vars) {
  for (const a of t.actions) {
    if (a.type === 'scene') await obsCall('SetCurrentProgramScene', { sceneName: a.scene });
    else if (a.type === 'source') await sourceToggle(a);
    else if (a.type === 'sound') {
      const audio = new Audio(soundUrl(a.file));
      audio.volume = Math.min(1, Math.max(0, a.volume / 100));
      await audio.play();
    } else if (a.type === 'chat') await say(fillVars(a.text, v));
    else if (a.type === 'overlay') overlaySend('alerts', { text: fillVars(a.text, v) });
    else if (a.type === 'wait') await wait(a.secs * 1000);
  }
}

const lastRun = new Map<Trigger, number>();

/** Your own channel only: never switch your OBS because of someone else's chat. */
const mine = () => {
  const { auth, roomId, demo } = useSession.getState();
  return demo || (!!auth && auth.userId === roomId);
};

/** Features call this when something happens. */
export function fire(type: EventType, v: Vars) {
  if (!mine()) return;
  for (const t of useTriggers.getState().triggers) {
    if (!matchesTrigger(t, type, v)) continue;
    const now = Date.now();
    if (now - (lastRun.get(t) ?? 0) < t.cooldown * 1000) continue;
    lastRun.set(t, now);
    runActions(t, v).catch((e) => useChat.getState().notice(`Trigger "${t.name || EVENTS[t.on]}" failed: ${e.message}`));
  }
}
