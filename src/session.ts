// Runtime state shared across features. Only `auth` is saved between launches.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Auth = { token: string; refresh: string; login: string; userId: string; scopes?: string };

type Session = {
  auth: Auth | null;
  channel: string;
  roomId: string | null;
  isMod: boolean;
  demo: boolean;
  modLog: boolean; // EventSub mod log active, so IRC skips its own (nameless) mod lines
  status: string;
  replyTo: { id: string; name: string } | null;
  panel: 'settings' | 'stream' | 'polls' | 'timers' | 'obs' | 'overlays' | null;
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
      status: 'idle',
      replyTo: null,
      panel: null,
    }),
    { name: 'session', partialize: (s) => ({ auth: s.auth }) },
  ),
);
