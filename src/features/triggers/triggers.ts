// Triggers: when an event happens in your channel (follow, sub, raid, redeem, !command...), run actions in order:
// OBS scene / source / text, sound, TTS Monster voice, chat message, overlay alert, wait, or pick one weighted random option. Saved on this computer; your own channel only.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useSession } from '../../session';
import { obsCall } from '../obs/obs';
import { overlaySend } from '../overlays/bridge';
import { say, rank, fill, type Level } from '../bot/bot';
import { useStats } from '../stream/stats';
import { duration } from '../../clock';
import { useChat } from '../chat/store';
import { speak } from '../tts/ttsmonster';

export const EVENTS = {
  follow: 'Follow',
  sub: 'Sub / resub',
  prime: 'Prime sub / resub',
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
  | { type: 'wait'; secs: number }
  | { type: 'random'; options: Option[] }
  | { type: 'text'; source: string; text: string }
  | { type: 'tts'; text: string; voice: string; volume: number }
  | { type: 'obsAlert'; scene: string; textSource: string; text: string; show: string[]; secs: number };
/** One choice of a random action: weight 1-100 (chance = weight / sum of weights), runs its own actions. */
export type Option = { name: string; weight: number; actions: Action[] };
export const newOption = (): Option => ({ name: '', weight: 50, actions: [] });
export const ACTIONS: Record<Action['type'], string> = { scene: 'Switch OBS scene', source: 'Show / hide OBS source', sound: 'Play sound', chat: 'Send chat message', overlay: 'Show overlay alert', wait: 'Wait', random: 'Random (pick one)', text: 'Set OBS text', tts: 'TTS Monster (speak)', obsAlert: 'OBS alert (text + show, wait, hide)' };
export const newAction = (type: Action['type']): Action =>
  type === 'obsAlert' ? { type, ...lastAlert(), text: '' } : type === 'text' ? { type, source: '', text: '' } : type === 'tts' ? { type, text: '${user} says ${message}', voice: lastVoice(), volume: 100 }
  : type === 'scene' ? { type, scene: '' } : type === 'source' ? { type, scene: '', source: '', show: true, revert: 0 } : type === 'sound' ? { type, file: '', volume: 80 }
  : type === 'wait' ? { type, secs: 2 } : type === 'random' ? { type, options: [newOption(), newOption()] } : { type, text: '' };

/** queue: waits for other queued triggers to finish first, so alerts play one after another instead of on top of each other. */
export type Trigger = { name: string; on: EventType; filter: string; level: Level; cooldown: number; enabled: boolean; queue?: boolean; actions: Action[] };
export const newTrigger = (): Trigger => ({ name: '', on: 'follow', filter: '', level: 'everyone', cooldown: 0, enabled: true, actions: [] });

/** A new OBS alert starts with the scene / sources / time of your last one, so only the text needs changing. */
function lastAlert() {
  const all = (as: Action[]): Action[] => as.flatMap((a) => (a.type === 'random' ? [a, ...a.options.flatMap((o) => all(o.actions))] : [a]));
  const last = useTriggers.getState().triggers.flatMap((t) => all(t.actions)).filter((a) => a.type === 'obsAlert').at(-1) as Extract<Action, { type: 'obsAlert' }> | undefined;
  return { scene: last?.scene ?? '', textSource: last?.textSource ?? '', show: [...(last?.show ?? [])], secs: last?.secs ?? 8 };
}
/** New TTS actions start with the voice you used last. */
function lastVoice() {
  const all = (as: Action[]): Action[] => as.flatMap((a) => (a.type === 'random' ? a.options.flatMap((o) => all(o.actions)) : [a]));
  const last = useTriggers.getState().triggers.flatMap((t) => all(t.actions)).filter((a) => a.type === 'tts').at(-1);
  return last?.type === 'tts' ? last.voice : '';
}
const ALERT_TEXT: Partial<Record<EventType, string>> = {
  follow: '${user} just followed!', sub: '${user} subscribed for ${months} months!', prime: '${user} subscribed with Prime for ${months} months!', gift: '${user} gifted ${gifts} subs! (${totalgifts} total)', bits: '${user} cheered ${bits} bits!',
  raid: '${user} is raiding with ${raiders} viewers!', redeem: '${user} redeemed ${reward}', donation: '${user} donated ${amount}!',
};
/** Ready-made alert trigger: one OBS alert action, queued. */
export const alertTrigger = (on: EventType): Trigger => ({ ...newTrigger(), name: `${EVENTS[on]} alert`, on, queue: true, actions: [{ type: 'obsAlert', ...lastAlert(), text: ALERT_TEXT[on] ?? '${user}' }] });

export const useTriggers = create<{ triggers: Trigger[] }>()(persist(() => ({ triggers: [] as Trigger[] }), { name: 'triggers' }));

/** Event values. Every key is usable in text as ${key}; `badges` is only for the "who" check. */
export type Vars = { user: string; badges?: string; [key: string]: string | number | undefined };

/** What each variable means, for the panel. */
export const VAR_HELP: Record<string, string> = {
  user: 'display name', login: 'login name', amount: 'the main number of the event (months, gifts, bits, raiders, points, donation)',
  message: 'their message', months: 'total months subscribed', streak: 'streak months (empty if they hid it)', tier: 'Tier 1/2/3 or Prime',
  multimonth: 'months bought at once', gifts: 'subs gifted this time', totalgifts: 'all subs they ever gifted here (empty if anonymous)',
  recipient: 'who got the gifted sub', recipientmonths: 'gift receiver total months', giftmonths: 'months in the gift', anonymous: 'yes if anonymous gift',
  bits: 'bits cheered', raiders: 'raiders', reward: 'reward name', cost: 'points spent', command: 'command without !', seconds: 'ad length',
  '1': 'first word after the command (also ${2}… and ${touser})', touser: 'first word after the command, or the user',
  channel: 'your channel', game: 'current category', uptime: 'time live', viewers: 'current viewers', date: "today's date", time: 'time now',
  'random.1-100': 'random number', "random.pick 'a' 'b'": 'random choice',
};
const COMMON = ['user', 'login', 'channel', 'game', 'uptime', 'viewers', 'date', 'time', 'random.1-100', "random.pick 'a' 'b'"];
/** Variables per event, shown under each trigger. */
export const EVENT_VARS: Record<EventType, string[]> = {
  follow: [], sub: ['months', 'streak', 'tier', 'multimonth', 'message', 'amount'], prime: ['months', 'streak', 'tier', 'message', 'amount'],
  gift: ['gifts', 'totalgifts', 'recipient', 'recipientmonths', 'giftmonths', 'tier', 'anonymous', 'amount'], bits: ['bits', 'message', 'amount'],
  raid: ['raiders', 'amount'], redeem: ['reward', 'cost', 'message', 'amount'], donation: ['amount', 'message'], first: ['message'],
  command: ['command', 'message', '1', 'touser'], ad: ['seconds', 'amount'],
};
export const varsFor = (type: EventType) => [...EVENT_VARS[type], ...COMMON];

// StreamElements alert names -> ours, so their texts paste in: {name}, {amount}, {{message}}, ${sender}...
const ALIAS: Record<string, string> = { name: 'user', sender: 'user', username: 'login', viewercount: 'viewers' };

/** Event variables into text: ${x}, and StreamElements-style {x} / {{x}} for known names. Viewer text can't turn the result into a /command. */
export function fillVars(text: string, v: Vars) {
  const live = useStats.getState().live;
  const now = new Date();
  const value = (raw: string): string | undefined => {
    const k = ALIAS[raw.toLowerCase()] ?? raw.toLowerCase();
    if (k !== 'badges' && v[k] !== undefined) return String(v[k]);
    if (k === 'viewers') return live ? String(live.viewers) : '0';
    if (k === 'date') return now.toLocaleDateString();
    if (k === 'time') return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (VAR_HELP[k] && !COMMON.includes(k) && !['1', 'touser'].includes(k)) return ''; // known but not sent by this event
  };
  // Command words, random, channel, game, uptime: same as bot replies.
  const words = String(v.message ?? '').split(/\s+/).filter(Boolean);
  const base = fill(text, { user: v.user, args: words, count: 0, channel: useSession.getState().channel, uptime: live ? duration((Date.now() - live.startedAt) / 1000) : undefined, game: live?.game });
  const out = base.replace(/\$\{([\w.]+)\}|\{\{\s*([\w.]+)\s*\}\}|\{([\w.]+)\}/g, (all, a, b, c) => value(a ?? b ?? c) ?? all);
  return text.startsWith('/') ? out : out.replace(/^\/+/, '');
}

const LEVELS: Record<Level, number> = { everyone: 0, sub: 1, vip: 2, mod: 3, broadcaster: 4 };

/** Does this trigger fire for this event? */
export function matchesTrigger(t: Trigger, type: EventType, v: Vars) {
  if (!t.enabled || t.on !== type) return false;
  const f = t.filter.trim().toLowerCase();
  if (type === 'command') return !!f && String(v.command ?? '').toLowerCase() === f.replace(/^!/, '') && rank(v.badges) >= LEVELS[t.level];
  if (type === 'redeem') return !f || String(v.reward ?? '').toLowerCase().includes(f);
  if (type === 'bits' || type === 'raid' || type === 'gift') return !f || Number(v.amount) >= Number(f);
  return true;
}

/** Windows/local paths become file:// URLs (the app page itself is a file in the installed app). */
export const soundUrl = (f: string) => (/^(https?|file|data):/i.test(f) ? f : `file:///${f.trim().replace(/\\/g, '/').replace(/^\/+/, '')}`);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const setText = (inputName: string, text: string) => obsCall('SetInputSettings', { inputName, inputSettings: { text } });

async function obsAlert(a: Extract<Action, { type: 'obsAlert' }>, v: Vars) {
  const sceneName = a.scene || (await obsCall('GetCurrentProgramScene')).currentProgramSceneName;
  const ids = await Promise.all(a.show.map((sourceName) => obsCall('GetSceneItemId', { sceneName, sourceName }).then((d) => d.sceneItemId as number)));
  const all = (on: boolean) => Promise.all(ids.map((sceneItemId) => obsCall('SetSceneItemEnabled', { sceneName, sceneItemId, sceneItemEnabled: on })));
  if (a.textSource) await setText(a.textSource, fillVars(a.text, v));
  await all(false); // restart from hidden, so media sources play from the start
  await all(true);
  await wait(a.secs * 1000);
  await all(false);
}

async function sourceToggle(a: Extract<Action, { type: 'source' }>) {
  const sceneName = a.scene || (await obsCall('GetCurrentProgramScene')).currentProgramSceneName;
  const { sceneItemId } = await obsCall('GetSceneItemId', { sceneName, sourceName: a.source });
  await obsCall('SetSceneItemEnabled', { sceneName, sceneItemId, sceneItemEnabled: a.show });
  if (a.revert > 0) setTimeout(() => obsCall('SetSceneItemEnabled', { sceneName, sceneItemId, sceneItemEnabled: !a.show }).catch(() => {}), a.revert * 1000);
}

/** Weighted pick: an option with weight 60 is 3x as likely as one with 20. r is for tests. */
export function pickWeighted<T extends { weight: number }>(options: T[], r = Math.random()): T | undefined {
  const w = (o: T) => Math.max(0, Number(o.weight) || 0);
  const total = options.reduce((s, o) => s + w(o), 0);
  let x = r * total;
  return total ? options.find((o) => (x -= w(o)) < 0) ?? options.at(-1) : undefined;
}

export const runActions = (t: Trigger, v: Vars) => runList(t.actions, v);

async function runList(actions: Action[], v: Vars): Promise<void> {
  for (const a of actions) {
    if (a.type === 'random') {
      const o = pickWeighted(a.options);
      if (o) await runList(o.actions, v);
      continue;
    }
    if (a.type === 'scene') await obsCall('SetCurrentProgramScene', { sceneName: a.scene });
    else if (a.type === 'source') await sourceToggle(a);
    else if (a.type === 'obsAlert') await obsAlert(a, v);
    else if (a.type === 'text') await setText(a.source, fillVars(a.text, v));
    else if (a.type === 'tts') await speak(fillVars(a.text, v), a.voice, a.volume);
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
let queue: Promise<unknown> = Promise.resolve(); // queued triggers run one at a time

/** Runs a trigger now, or after the other queued ones when it's queued. Rejects with its own error only. */
export function queueRun(t: Trigger, v: Vars): Promise<void> {
  if (!t.queue) return runActions(t, v);
  const run = queue.then(() => runActions(t, v));
  queue = run.catch(() => {});
  return run;
}

/** Your own channel only: never switch your OBS because of someone else's chat. */
const mine = () => {
  const { auth, roomId, demo } = useSession.getState();
  return demo || (!!auth && auth.userId === roomId);
};

/** Features call this when something happens. */
export function fire(type: EventType, v: Vars) {
  if (!mine()) return;
  // Prime subs use your Sub triggers until you make a Prime one.
  if (type === 'prime' && !useTriggers.getState().triggers.some((t) => t.enabled && t.on === 'prime')) type = 'sub';
  for (const t of useTriggers.getState().triggers) {
    if (!matchesTrigger(t, type, v)) continue;
    const now = Date.now();
    if (now - (lastRun.get(t) ?? 0) < t.cooldown * 1000) continue;
    lastRun.set(t, now);
    queueRun(t, v).catch((e) => useChat.getState().notice(`Trigger "${t.name || EVENTS[t.on]}" failed: ${e.message}`));
  }
}
