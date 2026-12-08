// Composer input: plain text is sent via Helix, /commands run moderation calls. Mod buttons reuse these.
import { modEvent } from './modlog';
import { helix, userId } from '../../twitch/helix';
import { emit } from '../../twitch/events';
import { useSession } from '../../session';
import { useChat } from './store';
import { ircSend } from './connection';
import { startRaid, cancelRaid } from '../raid/raid';

export const HELP = '/me text, /ban user [reason], /unban user, /timeout user [seconds] [reason], /untimeout user, /warn user reason, /delete messageId, /clear, /shoutout user, /clip, /raid user, /unraid, /mod user, /unmod user, /vip user, /unvip user';

const ROLES: Record<string, { path: string; method: string; done: string }> = {
  mod: { path: '/moderation/moderators', method: 'POST', done: 'is now a moderator' },
  unmod: { path: '/moderation/moderators', method: 'DELETE', done: 'is no longer a moderator' },
  vip: { path: '/channels/vips', method: 'POST', done: 'is now a VIP' },
  unvip: { path: '/channels/vips', method: 'DELETE', done: 'is no longer a VIP' },
};

/** Returns true when the input was handled and the composer can be cleared. */
export async function run(input: string): Promise<boolean> {
  const text = input.trim();
  if (!text) return false;
  const chat = useChat.getState();
  const { auth, roomId, demo, replyTo, channel } = useSession.getState();
  try {
    if (text[0] === '/' && !text.startsWith('/me ')) await command(text.slice(1).split(/\s+/));
    else if (demo) chat.add({ kind: 'msg', text: text.replace(/^\/me /, ''), login: 'you', name: 'you', action: text.startsWith('/me ') });
    else if (!auth || !roomId) throw new Error('Log in to send messages.');
    else if (text.startsWith('/me ')) {
      // Helix can't send /me, so it goes over IRC. IRC doesn't echo to the sender: add it locally.
      ircSend(`PRIVMSG #${channel} :\x01ACTION ${text.slice(4)}\x01`);
      chat.add({ kind: 'msg', text: text.slice(4), login: auth.login, name: auth.login, action: true });
    } else {
      const r = await helix('/chat/messages', {
        method: 'POST',
        body: { broadcaster_id: roomId, sender_id: auth.userId, message: text, reply_parent_message_id: replyTo?.id },
      });
      if (!r.data[0].is_sent) throw new Error(r.data[0].drop_reason?.message ?? 'Twitch did not send the message.');
    }
    useSession.setState({ replyTo: null });
    return true;
  } catch (e) {
    chat.notice((e as Error).message);
    return false;
  }
}

async function command([cmd, arg, ...rest]: string[]) {
  const chat = useChat.getState();
  const { auth, roomId, demo } = useSession.getState();
  const need = () => {
    if (!arg) throw new Error(`Usage: ${HELP}`);
  };
  if (demo) {
    // shortcut: demo applies moderation locally; real channels get it back from Twitch via IRC.
    if (cmd === 'delete') chat.markDeleted(arg);
    else if (['ban', 'timeout', 'unban', 'untimeout'].includes(cmd)) {
      if (cmd === 'ban' || cmd === 'timeout') chat.deleteUser(arg);
      const secs = Number(rest[0]) || 600;
      const reason = (cmd === 'timeout' && Number(rest[0]) ? rest.slice(1) : rest).join(' ');
      chat.add(modEvent({ action: cmd, moderator_user_name: 'you', [cmd]: { user_name: arg, user_login: arg, expires_at: new Date(Date.now() + secs * 1000).toISOString(), reason } }));
    } else if (cmd === 'warn') chat.add(modEvent({ action: 'warn', moderator_user_name: 'you', warn: { user_name: arg, user_login: arg, reason: rest.join(' ') } }));
    else if (cmd === 'clear') chat.deleteAll();
    else if (cmd === 'raid') await startRaid({ login: arg, name: arg });
    else if (cmd === 'unraid') await cancelRaid();
    else if (cmd === 'shoutout') emit('channel.shoutout.create', { moderator_user_name: 'you', moderator_user_login: 'you', to_broadcaster_user_name: arg, to_broadcaster_user_login: arg.toLowerCase() });
    else if (ROLES[cmd]) (need(), chat.notice(`${arg} ${ROLES[cmd].done} (demo)`, 'mod'));
    else chat.notice(`/${cmd} does nothing in demo mode.`);
    return;
  }
  if (!auth || !roomId) throw new Error('Log in to use commands.');
  const q = `broadcaster_id=${roomId}&moderator_id=${auth.userId}`;
  switch (cmd) {
    case 'ban':
    case 'timeout': {
      need();
      const secs = cmd === 'timeout' ? Number(rest[0]) || 600 : undefined;
      const reason = (cmd === 'timeout' && Number(rest[0]) ? rest.slice(1) : rest).join(' ');
      await helix(`/moderation/bans?${q}`, { method: 'POST', body: { data: { user_id: await userId(arg), duration: secs, reason } } });
      return;
    }
    case 'unban':
    case 'untimeout':
      need();
      await helix(`/moderation/bans?${q}&user_id=${await userId(arg)}`, { method: 'DELETE' });
      if (!useSession.getState().modLog) chat.add(modEvent({ action: cmd, moderator_user_name: auth.login, [cmd]: { user_name: arg, user_login: arg.toLowerCase() } })); // EventSub reports it otherwise
      return;
    case 'warn':
      need();
      if (!rest.length) throw new Error('A warning needs a reason: /warn user reason');
      await helix(`/moderation/warnings?${q}`, { method: 'POST', body: { data: { user_id: await userId(arg), reason: rest.join(' ') } } });
      return;
    case 'delete':
      need();
      await helix(`/moderation/chat?${q}&message_id=${encodeURIComponent(arg)}`, { method: 'DELETE' });
      return;
    case 'clear':
      await helix(`/moderation/chat?${q}`, { method: 'DELETE' });
      return;
    case 'shoutout':
      need();
      await helix(`/chat/shoutouts?from_broadcaster_id=${roomId}&to_broadcaster_id=${await userId(arg)}&moderator_id=${auth.userId}`, { method: 'POST' });
      if (!useSession.getState().liveEvents.includes('channel.shoutout.create')) chat.notice(`Shoutout sent to ${arg}.`, 'mod'); // EventSub reports it otherwise
      return;
    case 'raid':
      need();
      await startRaid({ login: arg, name: arg });
      chat.notice(`Raiding ${arg}: Twitch starts it in about 90s. /unraid to cancel.`, 'mod');
      return;
    case 'unraid':
      await cancelRaid();
      chat.notice('Raid cancelled.', 'mod');
      return;
    case 'mod':
    case 'unmod':
    case 'vip':
    case 'unvip': {
      // Broadcaster only (Twitch rule). Needs the newer scopes: an older login gets "Missing scope".
      need();
      const r = ROLES[cmd];
      await helix(`${r.path}?broadcaster_id=${roomId}&user_id=${await userId(arg)}`, { method: r.method }).catch((e: Error) => {
        throw new Error(/scope/i.test(e.message) ? `${e.message}. Log out and log in again so ChairioChat gets this permission.` : e.message);
      });
      chat.notice(`${arg} ${r.done}.`, 'mod');
      return;
    }
    case 'clip': {
      const d = await helix(`/clips?broadcaster_id=${roomId}`, { method: 'POST' });
      chat.notice(`Clip created: https://clips.twitch.tv/${d.data[0].id}`);
      return;
    }
    default:
      throw new Error(`Unknown command /${cmd}. Commands: ${HELP}`);
  }
}
