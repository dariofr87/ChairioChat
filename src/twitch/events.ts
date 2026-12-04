// One EventSub connection per channel. Features call on(type, ...) at import; startEvents subscribes to what your role allows.
import { connectEventSub } from './eventsub';
import { helix } from './helix';

type Role = 'mod' | 'broadcaster';
type Cond = (broadcasterId: string, userId: string) => Record<string, string>;
type Sub = { type: string; version: string; role: Role; handler: (ev: any) => void; cond?: Cond };
const subs: Sub[] = [];

/** role 'mod': mods and the broadcaster (condition has moderator_user_id). 'broadcaster': your own channel only. */
export function on(type: string, version: string, role: Role, handler: (ev: any) => void, cond?: Cond) {
  subs.push({ type, version, role, handler, cond });
}

/** Runs the handlers for an event. EventSub calls it; the demo calls it with fake events. */
export const emit = (type: string, ev: any) => subs.filter((s) => s.type === type).forEach((s) => s.handler(ev));

let conn: ReturnType<typeof connectEventSub> | null = null;

export function startEvents(broadcasterId: string, userId: string, onReady: (ok: string[], failed: string[]) => void) {
  stopEvents();
  const isBroadcaster = broadcasterId === userId;
  const wanted = [...new Map(subs.filter((s) => s.role === 'mod' || isBroadcaster).map((s) => [s.type, s])).values()];
  conn = connectEventSub(
    async (sessionId) => {
      const res = await Promise.allSettled(
        wanted.map((s) =>
          helix('/eventsub/subscriptions', {
            method: 'POST',
            body: {
              type: s.type,
              version: s.version,
              condition: s.cond ? s.cond(broadcasterId, userId) : s.role === 'mod' ? { broadcaster_user_id: broadcasterId, moderator_user_id: userId } : { broadcaster_user_id: broadcasterId },
              transport: { method: 'websocket', session_id: sessionId },
            },
          }),
        ),
      );
      const ok = wanted.filter((_, i) => res[i].status === 'fulfilled').map((s) => s.type);
      onReady(ok, wanted.map((s) => s.type).filter((t) => !ok.includes(t)));
    },
    emit,
  );
}

export function stopEvents() {
  conn?.close();
  conn = null;
}
