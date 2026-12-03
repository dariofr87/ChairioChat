// Joins a channel: IRC chat (or the demo feed), plus EventSub events when you moderate there.
import { connectIrc, parseLine } from '../../twitch/irc';
import { on, startEvents, stopEvents } from '../../twitch/events';
import { useSession } from '../../session';
import { useChat } from './store';
import { ingest } from './ingest';
import { startDemo } from './demo';
import { useStats } from '../stream/stats';

let irc: ReturnType<typeof connectIrc> | null = null;
let stopDemo: (() => void) | null = null;

export function join(channel: string) {
  leave();
  channel = channel.trim().replace(/^#/, '').toLowerCase();
  const demo = channel === 'demo';
  useChat.getState().reset();
  useStats.setState({ counts: {}, live: null, credits: {}, ads: null, adRun: null });
  useSession.setState({ channel, demo, isMod: demo, roomId: null, modLog: false, replyTo: null });
  if (demo) {
    useSession.setState({ status: 'demo' });
    stopDemo = startDemo((line) => ingest(parseLine(line)));
    return;
  }
  const auth = useSession.getState().auth;
  irc = connectIrc({ channel, login: auth?.login, token: auth?.token, onMsg: ingest, onState: (status) => useSession.setState({ status }) });
}

function leave() {
  irc?.close();
  stopDemo?.();
  stopEvents();
  irc = stopDemo = null;
}

export const ircSend = (raw: string) => irc?.send(raw);

/** Called once we know the room id and that you are a mod (or the broadcaster) there. */
export function startChannelEvents() {
  const { auth, roomId } = useSession.getState();
  if (!auth || !roomId) return;
  startEvents(roomId, auth.userId, (ok, failed) => {
    useSession.setState({ modLog: ok.includes('channel.moderate') });
    if (failed.length) useChat.getState().notice(`Some live events are off (${failed.join(', ')}). Log out and in again to grant access.`);
  });
}

on('channel.moderate', '2', 'mod', (ev) => useChat.getState().notice(modLine(ev), 'mod'));

export function modLine(ev: any): string {
  const a: string = ev.action;
  const info = ev[a] ?? {};
  const target = info.user_name ? ` ${info.user_name}` : '';
  const extra =
    a === 'timeout' ? ` until ${new Date(info.expires_at).toLocaleTimeString()}` : a === 'delete' ? `: “${info.message_body}”` : '';
  const reason = info.reason ? ` (${info.reason})` : '';
  return `${ev.moderator_user_name} ${a.replace(/_/g, ' ')}${target}${extra}${reason}`;
}
