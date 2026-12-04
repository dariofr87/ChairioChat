// Chat message list (capped). Messages are replaced, never mutated, so React re-renders them.
import { create } from 'zustand';
import type { Part } from './emotes';
import type { IconName } from './EventIcon';

export type ChatMsg = {
  seq: number; // increasing per message, used for pause-on-hover
  id: string;
  kind: 'msg' | 'notice' | 'mod' | 'alert';
  ts: number;
  text: string;
  login?: string;
  name?: string;
  color?: string;
  userId?: string; // Twitch user id (7TV paints)
  predicted?: { title: string; color: string; n: number }; // channel points prediction this chatter is in (badge); n = outcome number
  badges?: string; // raw IRC tag, e.g. "moderator/1,subscriber/12"
  emotes?: string; // raw IRC tag, e.g. "25:0-4"
  action?: boolean;
  first?: boolean;
  returning?: boolean;
  hello?: boolean; // first message today (see hello.ts)
  streak?: number; // watch streak length, shown as a chip
  reply?: { name: string; text: string };
  deleted?: boolean;
  bits?: number;
  raid?: string; // raider login, for the shoutout button
  platform?: 'kick' | 'youtube'; // unset = Twitch
  parts?: Part[]; // pre-split text (other platforms); Twitch messages are split at render
  icon?: IconName; // event lines: icon, and ban/timeout coloring
  names?: { name: string; color?: string }[]; // event lines: names to bold (and color) in text
  say?: string; // event lines: the user's own message or a reason, shown after the text in normal weight
  unban?: string; // ban/timeout lines: login for the Unban button
  target?: string; // mod/AutoMod lines: login of the user it was about, for the user card
  held?: { msgId: string; text: string; why?: string; status?: string };
  vote?: { type: 'poll' | 'prediction'; id: string }; // events column: live poll/prediction card // AutoMod: held message; status approved/denied/expired once decided
  source?: string; // shared chat: room id of the channel the message came from (unset = this channel)
  subMonths?: number; // from badge-info, for the user card
  restored?: boolean; // loaded from the saved history (history.ts): never re-sent to OBS overlays
  modOnly?: boolean; // only mods can see it on Twitch (restricted users): never sent to OBS overlays
};

const MAX = 500; // chat lines kept
const MAX_EVENTS = 200; // events column lines kept, counted apart so busy chat doesn't push events out
let seq = 0;

/** Lines for the events column (AutoMod-held messages stay in chat). */
export const isEvent = (m: Pick<ChatMsg, 'kind' | 'held'>) => (m.kind === 'alert' || m.kind === 'mod') && !m.held;

type Chat = {
  messages: ChatMsg[];
  add: (m: Omit<ChatMsg, 'seq' | 'id' | 'ts'> & Partial<Pick<ChatMsg, 'id' | 'ts'>>) => void;
  notice: (text: string, kind?: 'notice' | 'mod') => void;
  markDeleted: (id: string) => void;
  patch: (id: string, p: Partial<ChatMsg>) => void;
  deleteUser: (login: string) => void;
  deleteAll: () => void;
  reset: () => void;
  restore: (msgs: ChatMsg[]) => void;
};

const mark = (list: ChatMsg[], hit: (m: ChatMsg) => boolean) =>
  list.map((m) => (m.kind === 'msg' && hit(m) ? { ...m, deleted: true } : m));

export const useChat = create<Chat>((set, get) => ({
  messages: [],
  add: (m) =>
    set((s) => {
      const msg = { ...m, id: m.id || crypto.randomUUID(), ts: m.ts || Date.now(), seq: ++seq };
      const list = [...s.messages, msg];
      const ev = isEvent(msg);
      if (list.filter((x) => isEvent(x) === ev).length > (ev ? MAX_EVENTS : MAX)) list.splice(list.findIndex((x) => isEvent(x) === ev), 1);
      return { messages: list };
    }),
  notice: (text, kind = 'notice') => get().add({ kind, text }),
  markDeleted: (id) => set((s) => ({ messages: mark(s.messages, (m) => m.id === id) })),
  patch: (id, p) => set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...p } : m)) })),
  deleteUser: (login) => set((s) => ({ messages: mark(s.messages, (m) => !m.platform && m.login === login.replace(/^@/, '').toLowerCase()) })),
  deleteAll: () => set((s) => ({ messages: mark(s.messages, (m) => !m.platform) })),
  reset: () => set({ messages: [] }),
  restore: (msgs) => {
    seq = Math.max(seq, ...msgs.map((m) => m.seq));
    set((s) => ({ messages: [...msgs, ...s.messages] }));
  },
}));
