// Joins a channel: IRC chat (or the demo feed), plus EventSub events when you moderate there (mod log: modlog.ts).
import { loadHistory, saveHistory } from './history';
import './logger'; // log files (desktop app)
import { connectIrc, parseLine } from '../../twitch/irc';
import { startEvents, stopEvents } from '../../twitch/events';
import { useSession, ROOM_OFF } from '../../session';
import { useChat } from './store';
import { ingest } from './ingest';
import { startDemo } from './demo';
import { useStats } from '../stream/stats';
import './modlog'; // registers the mod log EventSub handler
import '../automod/automod'; // registers the AutoMod queue handlers
import '../stream/title'; // registers the title-change notice
import '../suspicious/suspicious'; // registers the suspicious user handlers
import { refreshToken } from '../../twitch/auth';
import { loadShield } from '../modes/modes';

let irc: ReturnType<typeof connectIrc> | null = null;
let stopDemo: (() => void) | null = null;

export function join(channel: string) {
  leave();
  channel = channel.trim().replace(/^#/, '').toLowerCase();
  const demo = channel === 'demo';
  saveHistory(); // the channel you leave, before reset() empties the store
  useChat.getState().reset();
  loadHistory(channel);
  useStats.setState({ counts: {}, live: null, credits: {}, ads: null, adRun: null });
  useSession.setState({ channel, demo, isMod: demo, roomId: null, modLog: false, liveEvents: [], replyTo: null, room: ROOM_OFF, userCard: null });
  if (demo) {
    useSession.setState({ status: 'demo' });
    stopDemo = startDemo((line) => ingest(parseLine(line)));
    return;
  }
  irc = connectIrc({
    channel,
    auth: () => useSession.getState().auth,
    onAuthFail: refreshToken,
    onMsg: ingest,
    onState: (status) => useSession.setState({ status }),
  });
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
  loadShield().catch(() => {});
  startEvents(roomId, auth.userId, (ok, failed) => {
    useSession.setState({ modLog: ok.includes('channel.moderate'), liveEvents: ok });
    if (failed.length) useChat.getState().notice(`Some live events are off (${failed.join(', ')}). Log out and in again to grant access.`);
  });
}
