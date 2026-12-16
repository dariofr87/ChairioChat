// Turns parsed IRC messages into chat store updates and session state.
import type { IrcMsg } from '../../twitch/irc';
import { useSession } from '../../session';
import { useSettings } from '../../settings';
import { useChat } from './store';
import { addUsernotice } from '../alerts/alerts';
import { countChatter, credit } from '../stream/stats';
import { isFirstToday } from './hello';
import { rememberColor } from './colors';
import { predictionOf } from '../polls/polls';
import { clearchatEvent } from './modlog';
import { applyRoom } from '../modes/modes';
import { handle as botHandle, isEcho, isHidden } from '../bot/bot';
import { handleCRating, seen } from '../crating/run';
import { botLogin } from '../bot/account';
import { fire } from '../triggers/triggers';
import { noteConductor } from '../hype/HypeBanner';

export function ingest(m: IrcMsg) {
  const chat = useChat.getState();
  const t = m.tags;
  switch (m.command) {
    case 'PRIVMSG': {
      let text = m.params[1] ?? '';
      const me = text.match(/^\x01ACTION (.*)\x01$/);
      if (me) text = me[1];
      const login = m.prefix.split('!')[0];
      if (isHidden(login, text)) { isEcho(login, text); break; } // a cRating bot post: not shown in your own chat
      const fromBot = login === botLogin(); // the bot account: never greeted, never answered
      const source = t['source-room-id'] && t['room-id'] && t['source-room-id'] !== t['room-id'] ? t['source-room-id'] : undefined; // shared chat
      countChatter(login, t['display-name'] || login);
      rememberColor(login, t.color, t['user-id']);
      if (t.bits) {
        credit('Cheers', t['display-name'] || login);
        const name = t['display-name'] || login;
        fire('bits', { user: t['display-name'] || login, login, amount: Number(t.bits), bits: Number(t.bits), message: text, badges: t.badges });
        if (useSettings.getState().alertBits) chat.add({ kind: 'alert', icon: 'bits', text: `${name} cheered ${t.bits} bits`, names: [{ name, color: t.color }] });
      }
      chat.add({
        kind: 'msg',
        id: t.id,
        ts: Number(t['tmi-sent-ts']) || Date.now(),
        text,
        login,
        name: t['display-name'] || login,
        color: t.color,
        userId: t['user-id'],
        predicted: predictionOf(t.badges, t['badge-info']),
        badges: t.badges,
        subMonths: Number(/subscriber\/(\d+)/.exec(t['badge-info'] ?? '')?.[1]) || undefined,
        emotes: t.emotes,
        action: !!me,
        first: !source && !fromBot && t['first-msg'] === '1',
        returning: t['returning-chatter'] === '1',
        hello: !source && !fromBot && isFirstToday(m.params[0], login),
        source,
        bits: Number(t.bits) || undefined,
        reply: t['reply-parent-display-name'] ? { name: t['reply-parent-display-name'], text: t['reply-parent-msg-body'] } : undefined,
      });
      if (!source && !fromBot && !isEcho(login, text)) {
        const name = t['display-name'] || login;
        seen(login, name);
        noteConductor(name, t.badges);
        const msg = { id: t.id, login, name, text, badges: t.badges };
        if (!handleCRating(msg)) botHandle(msg);
        if (t['first-msg'] === '1') fire('first', { user: name, login, message: text, badges: t.badges });
        if (text[0] === '!') fire('command', { user: name, login, command: text.slice(1).split(/\s+/)[0], message: text.split(/\s+/).slice(1).join(' '), badges: t.badges });
      }
      break;
    }
    case 'USERNOTICE':
      addUsernotice(m);
      break;
    case 'CLEARMSG':
      chat.markDeleted(t['target-msg-id']);
      break;
    case 'CLEARCHAT': {
      const user = m.params[1];
      if (user) chat.deleteUser(user);
      else chat.deleteAll();
      if (useSession.getState().modLog) break; // EventSub reports it with the mod's name
      chat.add(clearchatEvent(user, t['ban-duration']));
      break;
    }
    case 'ROOMSTATE':
      if (t['room-id']) useSession.setState({ roomId: t['room-id'] });
      applyRoom(t);
      break;
    case 'USERSTATE':
      useSession.setState({ isMod: /(^|,)(moderator|broadcaster)\//.test(t.badges ?? '') });
      break;
    case 'NOTICE':
      chat.notice(m.params[1] ?? '');
      break;
  }
}
