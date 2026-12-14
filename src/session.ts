// Runtime state shared across features. Only `auth` is saved between launches.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Auth = { token: string; refresh: string; login: string; userId: string; scopes?: string };

/** Chat modes. followers: -1 off, else minutes; slow: seconds, 0 off. */
export type Room = { emote: boolean; followers: number; slow: number; subs: boolean; unique: boolean; shield: boolean };
export const ROOM_OFF: Room = { emote: false, followers: -1, slow: 0, subs: false, unique: false, shield: false };

type Session = {
  auth: Auth | null;
  channel: string;
  roomId: string | null;
  isMod: boolean;
  demo: boolean;
  modLog: boolean; // EventSub mod log active, so IRC skips its own (nameless) mod lines
  liveEvents: string[]; // EventSub types subscribed right now
  status: string;
  replyTo: { id: string; name: string } | null;
  panel: 'settings' | 'stream' | 'polls' | 'timers' | 'obs' | 'overlays' | 'raid' | 'bot' | 'triggers' | 'logs' | 'crating' | null;
  room: Room; // chat modes
  userCard: { login: string; name: string } | null; // open user card
};

export const useSession = create<Session>()(
  persist(
    (): Session => ({
      auth: null,
      channel: '',
      roomId: null,
      isMod: false,
      demo: false,
      modLog: false,
      liveEvents: [],
      status: 'idle',
      replyTo: null,
      panel: null,
      room: ROOM_OFF,
      userCard: null,
    }),
    { name: 'session', partialize: (s) => ({ auth: s.auth }) },
  ),
);
