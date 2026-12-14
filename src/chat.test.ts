// Parser + rendering logic checks. Run: npm test
import { describe, expect, it } from 'vitest';
import { parseLine } from './twitch/irc';
import { tokenize, emoteMap } from './features/chat/emotes';
import { modEvent, clearchatEvent } from './features/chat/modlog';
import { duration } from './clock';
import { highlight } from './features/chat/Message';
import { FIELDS, type Settings } from './settings';
import { paintStyle, onDispatch, usePaints, useBadges7, badgeOf } from './features/chat/seventv';
import { predictionOf, usePolls as usePollsP } from './features/polls/polls';

describe('parseLine', () => {
  it('reads tags, prefix, command and trailing text', () => {
    const m = parseLine('@badges=moderator/1;display-name=Mod\\sMarta;emotes= :modmarta!modmarta@x.tmi.twitch.tv PRIVMSG #chan :hi there :)');
    expect(m.tags['display-name']).toBe('Mod Marta');
    expect(m.tags.emotes).toBe('');
    expect(m.prefix).toBe('modmarta!modmarta@x.tmi.twitch.tv');
    expect(m.command).toBe('PRIVMSG');
    expect(m.params).toEqual(['#chan', 'hi there :)']);
  });
  it('handles lines without tags or prefix', () => {
    expect(parseLine('PING :tmi.twitch.tv')).toMatchObject({ command: 'PING', params: ['tmi.twitch.tv'] });
  });
  it('handles CLEARCHAT without a user', () => {
    expect(parseLine('@room-id=1 :tmi.twitch.tv CLEARCHAT #chan').params).toEqual(['#chan']);
  });
});

describe('tokenize', () => {
  it('places Twitch emotes by code point, after an emoji', () => {
    const parts = tokenize('💜 hi Kappa', '25:5-9');
    expect(parts.map((p) => [p.t, p.v])).toEqual([['text', '💜 hi '], ['emote', 'Kappa']]);
  });
  it('finds third-party emotes, links and mentions', () => {
    emoteMap.set('catJAM', 'u');
    const parts = tokenize('catJAM @bob see https://x.io now');
    expect(parts.filter((p) => p.t !== 'text').map((p) => p.t)).toEqual(['emote', 'mention', 'link']);
  });
});

describe('highlight', () => {
  const s = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.def])), keywords: 'giveaway' } as Settings;
  const msg = (text: string, extra = {}) => ({ seq: 1, id: '1', kind: 'msg' as const, ts: 0, text, ...extra });
  it('ranks mention over keyword over first-time', () => {
    expect(highlight(msg('hey @me giveaway', { first: true }), s, 'me')).toBe('hl-mention');
    expect(highlight(msg('giveaway?', { first: true }), s, 'me')).toBe('hl-keyword');
    expect(highlight(msg('hello', { first: true }), s, 'me')).toBe('hl-first');
    expect(highlight(msg('someone said meow'), s, 'me')).toBe('');
  });
});

describe('mod events', () => {
  it('says who banned or timed out whom, with an Unban target', () => {
    expect(modEvent({ moderator_user_name: 'Marta', action: 'ban', ban: { user_name: 'Spam_Bot', user_login: 'spam_bot', reason: 'spam' } }, '#f00'))
      .toMatchObject({ icon: 'ban', text: 'Spam_Bot was banned by Marta', say: 'spam', unban: 'spam_bot', names: [{ name: 'Marta', color: '#f00' }, { name: 'Spam_Bot' }] });
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(modEvent({ moderator_user_name: 'Marta', action: 'timeout', timeout: { user_name: 'x', user_login: 'x', expires_at: '2026-01-01T00:01:30Z' } }, undefined, undefined, now).text)
      .toBe('x was timed out for 01:30 by Marta');
    expect(clearchatEvent('y', '45')).toMatchObject({ icon: 'timeout', text: 'y was timed out for 45s', unban: 'y' });
  });
  it('formats durations: s, mm:ss, hh:mm, days, weeks', () => {
    expect([59, 60, 3599, 3600, 86399, 86400, 6 * 86400, 7 * 86400, 10 * 86400].map(duration))
      .toEqual(['59s', '01:00', '59:59', '01:00', '23:59', '1d', '6d', '1w', '1w 3d']);
  });
});

import { usernoticeToAlert } from './features/alerts/alerts';
import { toPoll, toPrediction } from './features/polls/polls';
import { topChatters } from './features/stream/stats';

describe('alerts', () => {
  const s = Object.fromEntries(FIELDS.map((f) => [f.key, f.def])) as Settings;
  it('uses system-msg, appends the user message, marks raids', () => {
    const raid = parseLine('@login=neon;display-name=Neon;msg-id=raid;system-msg=5\\sraiders\\sfrom\\sNeon\\shave\\sjoined! :tmi.twitch.tv USERNOTICE #c');
    expect(usernoticeToAlert(raid, s)).toMatchObject({ text: '5 raiders from Neon have joined!', raid: 'neon' });
    const resub = parseLine('@msg-id=resub;system-msg=a\\ssubscribed :tmi.twitch.tv USERNOTICE #c :hi');
    expect(usernoticeToAlert(resub, s)).toMatchObject({ text: 'a subscribed', say: 'hi', icon: 'sub' });
    const prime = parseLine('@msg-id=sub;msg-param-sub-plan=Prime;system-msg=a\\ssubscribed :tmi.twitch.tv USERNOTICE #c');
    expect(usernoticeToAlert(prime, s)?.icon).toBe('prime');
  });
  it('skips gifts that belong to a mystery gift, and respects settings', () => {
    expect(usernoticeToAlert(parseLine('@msg-id=subgift;msg-param-community-gift-id=9;system-msg=x :t USERNOTICE #c'), s)).toBeNull();
    expect(usernoticeToAlert(parseLine('@msg-id=sub;system-msg=x :t USERNOTICE #c'), { ...s, alertSubs: false })).toBeNull();
  });
});

describe('polls', () => {
  it('normalizes EventSub and Helix shapes', () => {
    expect(toPoll({ id: '1', title: 'q', choices: [{ id: 'a', title: 'A' }] }).status).toBe('ACTIVE');
    expect(toPoll({ id: '1', title: 'q', status: 'completed', choices: [{ id: 'a', title: 'A', votes: 3 }] })).toMatchObject({ status: 'COMPLETED', choices: [{ votes: 3 }] });
    const p = toPrediction({ id: '1', title: 'q', winning_outcome_id: 'b', outcomes: [{ id: 'b', title: 'B', users: 2, channel_points: 50 }] }, 'LOCKED');
    expect(p).toMatchObject({ status: 'LOCKED', winner: 'b', outcomes: [{ users: 2, points: 50 }] });
  });
});

describe('topChatters', () => {
  it('sorts by message count', () => {
    expect(topChatters({ a: { name: 'A', n: 1 }, b: { name: 'B', n: 5 } }).map((c) => c.name)).toEqual(['B', 'A']);
  });
});

import { kickParts } from './features/kick/kick';
import { videoIdFrom } from './features/youtube/youtube';
import { obsAuth } from './features/obs/obs';
import { clock } from './clock';
import { createHash } from 'node:crypto';

describe('phase 3-4 helpers', () => {
  it('splits Kick emotes', () => {
    expect(kickParts('hi [emote:37226:KEKW] lol').map((p) => [p.t, p.v])).toEqual([['text', 'hi '], ['emote', 'KEKW'], ['text', ' lol']]);
  });
  it('finds YouTube video ids, else null', () => {
    expect(videoIdFrom('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1')).toBe('dQw4w9WgXcQ');
    expect(videoIdFrom('https://youtube.com/live/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(videoIdFrom('@somechannel')).toBeNull();
  });
  it('computes the obs-websocket auth string', async () => {
    const b64 = (s: string) => createHash('sha256').update(s).digest('base64');
    expect(await obsAuth('pw', 'salt', 'chal')).toBe(b64(b64('pwsalt') + 'chal'));
  });
  it('formats clocks', () => {
    expect(clock(65_000)).toBe('01:05');
    expect(clock(3_725_000)).toBe('1:02:05');
  });
});

import { isFirstToday } from './features/chat/hello';
describe('first message of the day', () => {
  it('is true once per chatter per channel per day', () => {
    expect(isFirstToday('#a', 'bob', 'day1')).toBe(true);
    expect(isFirstToday('#a', 'bob', 'day1')).toBe(false);
    expect(isFirstToday('#b', 'bob', 'day1')).toBe(true);
    expect(isFirstToday('#a', 'bob', 'day2')).toBe(true);
  });
});

import { watchStreak } from './features/alerts/alerts';
import { adTime } from './features/stream/stats';
describe('watch streaks and ads', () => {
  it('turns a watch-streak USERNOTICE into a chat message', () => {
    const m = parseLine('@login=tea;display-name=Tea;msg-id=viewermilestone;msg-param-category=watch-streak;msg-param-value=7 :tmi.twitch.tv USERNOTICE #c :7 in a row');
    expect(watchStreak(m)).toMatchObject({ kind: 'msg', name: 'Tea', text: '7 in a row', streak: 7 });
    expect(watchStreak(parseLine('@msg-id=sub :tmi.twitch.tv USERNOTICE #c'))).toBeNull();
  });
  it('reads next_ad_at as unix seconds or ISO', () => {
    expect(adTime('1700000000')).toBe(1700000000000);
    expect(adTime('2023-11-14T22:13:20Z')).toBe(1700000000000);
    expect(adTime('')).toBe(0);
  });
});

import { addUsernotice } from './features/alerts/alerts';
import { useChat } from './features/chat/store';

describe('say hello', () => {
  it('a watch streak is the first message today only if the user had not chatted yet', () => {
    const streak = (login: string) =>
      parseLine(`@login=${login};display-name=${login};msg-id=viewermilestone;msg-param-category=watch-streak;msg-param-value=3 :tmi.twitch.tv USERNOTICE #hellochan :hi`);
    addUsernotice(streak('newbie'));
    addUsernotice(streak('newbie'));
    const got = useChat.getState().messages.filter((m) => m.login === 'newbie' && m.kind === 'msg').map((m) => m.hello);
    expect(got).toEqual([true, false]);
  });

  it('a watch streak always adds an events line; a chat line only when they wrote something', () => {
    useChat.setState({ messages: [] });
    addUsernotice(parseLine(`@login=quiet;display-name=Quiet;msg-id=viewermilestone;msg-param-category=watch-streak;msg-param-value=5 :tmi.twitch.tv USERNOTICE #hellochan`));
    addUsernotice(parseLine(`@login=loud;display-name=Loud;msg-id=viewermilestone;msg-param-category=watch-streak;msg-param-value=9 :tmi.twitch.tv USERNOTICE #hellochan :lets go`));
    const got = useChat.getState().messages.map((m) => [m.kind, m.icon ?? m.streak, m.text]);
    expect(got).toEqual([
      ['alert', 'streak', 'Quiet is on a 5-stream watch streak'],
      ['alert', 'streak', 'Loud is on a 9-stream watch streak'],
      ['msg', 9, 'lets go'],
    ]);
  });
});

import { stripCheers } from './features/chat/emotes';
describe('cheers', () => {
  const run = (text: string, bits: number) => stripCheers(tokenize(text), text, bits).map((p) => p.v).join('');
  it('drops cheermotes that add up to the bits, keeps other words', () => {
    expect(run('Cheer100 great stream', 100)).toBe('great stream');
    expect(run('Kappa50 hi Cheer50', 100)).toBe('hi ');
    expect(run('Cheer100 see you at 9pm2', 100)).toBe('see you at 9pm2');
  });
});

import { roomFromTags, activeModes } from './features/modes/modes';
import { heldEvent } from './features/automod/automod';
import { ROOM_OFF } from './session';
describe('chat modes and automod', () => {
  it('reads ROOMSTATE and labels active modes', () => {
    const r = { ...ROOM_OFF, ...roomFromTags({ 'emote-only': '1', 'followers-only': '10', slow: '30', 'subs-only': '0', r9k: '0' }) };
    expect(activeModes(r)).toEqual(['Emote only', 'Followers 10m', 'Slow 30s']);
    expect(roomFromTags({ slow: '0' })).toEqual({ slow: 0 }); // partial updates only touch what changed
  });
  it('turns a held message into an event with its text and reason', () => {
    expect(heldEvent({ user_name: 'Tom', user_login: 'tom', message_id: 'x1', reason: 'automod', automod: { category: 'swearing' }, message: { text: 'bad' } }))
      .toMatchObject({ id: 'automod-x1', text: 'AutoMod held a message from Tom (swearing)', held: { msgId: 'x1', text: 'bad' } });
  });
});

import { fill, fromSE, rank, unsupported } from './features/bot/bot';
import { suspect } from './features/suspicious/suspicious';
import { matches } from './features/chat/ChatView';
describe('bot, suspicious users, search', () => {
  const ctx = { user: 'Ann', args: ['@Bob', 'x'], count: 3, channel: 'me' };
  it('fills StreamElements-style variables', () => {
    expect(fill('${user} hugs ${touser} (${count})', ctx)).toBe('Ann hugs Bob (3)');
    expect(fill('hi ${touser}', { ...ctx, args: [] })).toBe('hi Ann');
    expect(fill('${random.5-5}', ctx)).toBe('5');
    expect(fill("${random.pick 'a b'}", ctx)).toBe('a b');
  });
  it('never lets viewer input start a /command', () => {
    expect(fill('${1} hello', { ...ctx, args: ['/ban'] })).toBe('ban hello');
    expect(fill('${touser}', { ...ctx, args: ['/timeout;x'] })).toBe('timeoutx');
    expect(fill('/me waves at ${touser}', ctx)).toBe('/me waves at Bob');
  });
  it('imports SE commands and flags unknown variables', () => {
    const c = fromSE({ command: '!so', aliases: ['!shout'], reply: 'go ${touser} ${user.time_following}', accessLevel: 500, cooldown: { global: 3, user: 9 } });
    expect(c).toMatchObject({ trigger: 'so', aliases: ['shout'], level: 'mod', cooldown: 3, userCooldown: 9, enabled: true });
    expect(unsupported(c.reply)).toEqual(['${user.time_following}']);
    expect(unsupported('${user} ${count}')).toEqual([]);
  });
  it('ranks badges', () => {
    expect(rank('broadcaster/1')).toBe(4);
    expect(rank('vip/1,subscriber/3')).toBe(2);
    expect(rank('')).toBe(0);
  });
  it('maps suspicious user status', () => {
    expect(suspect({ low_trust_status: 'restricted', ban_evasion_evaluation: 'likely', types: ['ban_evader_detector'] })).toEqual({ status: 'restricted', why: 'likely ban evader, ban evader detector' });
    expect(suspect({ low_trust_status: 'none' })).toBeNull();
  });
  it('searches names and text, and mentions', () => {
    const m = { seq: 1, id: '1', ts: 0, kind: 'msg' as const, text: 'hey @me nice', login: 'ann', name: 'Ann' };
    expect(matches(m, 'ann nice', false)).toBe(true);
    expect(matches(m, 'bob', false)).toBe(false);
    expect(matches(m, '', true, 'me')).toBe(true);
    expect(matches({ ...m, text: 'hello' }, '', true, 'me')).toBe(false);
  });
});

import { matchesTrigger, fillVars, soundUrl, newTrigger } from './features/triggers/triggers';
describe('triggers', () => {
  it('matches events with filters', () => {
    const t = { ...newTrigger(), on: 'bits' as const, filter: '500' };
    expect(matchesTrigger(t, 'bits', { user: 'a', amount: 100 })).toBe(false);
    expect(matchesTrigger(t, 'bits', { user: 'a', amount: 500 })).toBe(true);
    expect(matchesTrigger(t, 'raid', { user: 'a', amount: 500 })).toBe(false);
    const r = { ...newTrigger(), on: 'redeem' as const, filter: 'hydrate' };
    expect(matchesTrigger(r, 'redeem', { user: 'a', reward: 'Hydrate!' })).toBe(true);
    const c = { ...newTrigger(), on: 'command' as const, filter: '!scene', level: 'mod' as const };
    expect(matchesTrigger(c, 'command', { user: 'a', command: 'scene', badges: 'subscriber/1' })).toBe(false);
    expect(matchesTrigger(c, 'command', { user: 'a', command: 'Scene', badges: 'moderator/1' })).toBe(true);
    expect(matchesTrigger({ ...c, enabled: false }, 'command', { user: 'a', command: 'scene', badges: 'moderator/1' })).toBe(false);
  });
  it('fills variables without letting viewer text start a command', () => {
    expect(fillVars('Thanks ${user} for ${amount} bits: ${message}', { user: 'Ann', amount: 100, message: 'hi' })).toBe('Thanks Ann for 100 bits: hi');
    expect(fillVars('${message}', { user: 'x', message: '/ban me' })).toBe('ban me');
  });
  it('turns paths into sound URLs', () => {
    expect(soundUrl('C:\\sounds\\horn.mp3')).toBe('file:///C:/sounds/horn.mp3');
    expect(soundUrl('https://x.com/a.mp3')).toBe('https://x.com/a.mp3');
  });
});

import { vi } from 'vitest';
import { refreshToken } from './twitch/auth';
import { useChat as chatStore } from './features/chat/store';
import { markSent, isEcho } from './features/bot/bot';
import { useSession as sess } from './session';
describe('review fixes', () => {
  it('shares one token refresh between parallel callers (refresh tokens work once)', async () => {
    sess.setState({ auth: { token: 'old', refresh: 'r1', login: 'me', userId: '1' } });
    const fetchMock = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return new Response(JSON.stringify({ access_token: 'new', refresh_token: 'r2' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const results = await Promise.all([refreshToken(), refreshToken(), refreshToken(), refreshToken()]);
    expect(results).toEqual([true, true, true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sess.getState().auth?.token).toBe('new');
    vi.unstubAllGlobals();
  });
  it('keeps events when chat is busy (separate limits)', () => {
    chatStore.getState().reset();
    for (let i = 0; i < 10; i++) chatStore.getState().add({ kind: 'alert', text: `ev${i}` });
    for (let i = 0; i < 700; i++) chatStore.getState().add({ kind: 'msg', text: `m${i}` });
    const ms = chatStore.getState().messages;
    expect(ms.filter((m) => m.kind === 'alert')).toHaveLength(10);
    expect(ms.filter((m) => m.kind === 'msg')).toHaveLength(500);
    expect(ms.at(-1)!.text).toBe('m699');
  });
  it('gives messages without an id their own id', () => {
    chatStore.getState().reset();
    chatStore.getState().add({ kind: 'msg', text: 'a', id: undefined });
    chatStore.getState().add({ kind: 'msg', text: 'b', id: undefined });
    const [a, b] = chatStore.getState().messages;
    expect(a.id && b.id && a.id !== b.id).toBe(true);
  });
  it('a Twitch ban does not grey out a Kick user with the same name', () => {
    chatStore.getState().reset();
    chatStore.getState().add({ kind: 'msg', text: 'x', login: 'sam' });
    chatStore.getState().add({ kind: 'msg', text: 'y', login: 'sam', platform: 'kick' });
    chatStore.getState().deleteUser('@Sam');
    expect(chatStore.getState().messages.map((m) => !!m.deleted)).toEqual([true, false]);
  });
  it('skips the IRC copy of your own command once', () => {
    sess.setState({ auth: { token: 't', refresh: 'r', login: 'me', userId: '1' } });
    markSent('!hi');
    expect(isEcho('someone', '!hi')).toBe(false);
    expect(isEcho('me', '!hi')).toBe(true);
    expect(isEcho('me', '!hi')).toBe(false); // a second, real !hi is handled
  });
});

import { useBotAccount, sendAsBot } from './features/bot/account';
import { ingest } from './features/chat/ingest';
describe('bot account', () => {
  it('sends as the bot account and refreshes its token once on 401', async () => {
    useBotAccount.setState({ account: { token: 'old', refresh: 'r1', login: 'mybot', userId: '42' } });
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      calls.push(`${url.includes('oauth2') ? 'refresh' : 'send'} ${init?.headers?.Authorization ?? ''}`);
      if (url.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'new', refresh_token: 'r2' }));
      if (init.headers.Authorization === 'Bearer old') return new Response('{}', { status: 401 });
      expect(JSON.parse(init.body)).toMatchObject({ broadcaster_id: '7', sender_id: '42', message: 'hi' });
      return new Response(JSON.stringify({ data: [{ is_sent: true }] }));
    }));
    await sendAsBot('7', 'hi');
    expect(calls).toEqual(['send Bearer old', 'refresh ', 'send Bearer new']);
    expect(useBotAccount.getState().account?.refresh).toBe('r2');
    vi.unstubAllGlobals();
  });
  it('whispers from the bot account when it may, else from your account', async () => {
    const { whisper } = await import('./features/bot/whisper');
    const { useSession } = await import('./session');
    const { rememberColor } = await import('./features/chat/colors');
    rememberColor('ann', undefined, '900');
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      urls.push(`${url} ${init.headers.Authorization} ${init.body}`);
      return new Response(null, { status: 204 });
    }));
    useBotAccount.setState({ account: { token: 'b', refresh: 'r', login: 'mybot', userId: '42', scopes: 'user:write:chat user:manage:whispers' } });
    await whisper('ann', 'You have 100 cR');
    useBotAccount.setState({ account: { token: 'b', refresh: 'r', login: 'mybot', userId: '42', scopes: 'user:write:chat' } }); // old bot login: can't whisper
    useSession.setState({ auth: { token: 'me', refresh: 'r', login: 'chairio', userId: '7', scopes: 'chat:read user:manage:whispers' } });
    await whisper('ann', 'hi');
    expect(urls).toEqual([
      'https://api.twitch.tv/helix/whispers?from_user_id=42&to_user_id=900 Bearer b {"message":"You have 100 cR"}',
      'https://api.twitch.tv/helix/whispers?from_user_id=7&to_user_id=900 Bearer me {"message":"hi"}',
    ]);
    useSession.setState({ auth: { token: 'me', refresh: 'r', login: 'chairio', userId: '7', scopes: 'chat:read' } });
    await expect(whisper('ann', 'x')).rejects.toThrow(/log out and in again/);
    vi.unstubAllGlobals();
    useBotAccount.setState({ account: null });
    useSession.setState({ auth: null });
  });
  it('never greets or answers the bot account itself', () => {
    useBotAccount.setState({ account: { token: 't', refresh: 'r', login: 'mybot', userId: '42' } });
    chatStore.getState().reset();
    ingest(parseLine('@display-name=MyBot;first-msg=1;id=b1 :mybot!mybot@tmi.twitch.tv PRIVMSG #chan :hello everyone'));
    const m = chatStore.getState().messages[0];
    expect(m).toMatchObject({ login: 'mybot', first: false, hello: false });
    useBotAccount.setState({ account: null });
  });
});

import { useQuotes, quoteCommand, importQuotes } from './features/bot/quotes';
import { manageCommand, useBot as botStore } from './features/bot/bot';
describe('quotes', () => {
  it('reads, adds, removes, mods only for changes', () => {
    useQuotes.setState({ enabled: true, quotes: [] });
    expect(quoteCommand('quote', [], { user: 'v', lvl: 0 })).toBe('There are no quotes yet.');
    expect(quoteCommand('quote', ['add', 'hi'], { user: 'v', lvl: 0 })).toBeNull();
    expect(quoteCommand('quote', ['add', 'hello', 'world'], { user: 'm', lvl: 3, game: 'Chess' })).toBe('Quote #1 added.');
    expect(quoteCommand('addquote', ['second'], { user: 'm', lvl: 3 })).toBe('Quote #2 added.');
    expect(quoteCommand('quote', ['1'], { user: 'v', lvl: 0 })).toMatch(/^#1: hello world \(Chess, /);
    expect(quoteCommand('quote', ['world'], { user: 'v', lvl: 0 })).toMatch(/^#1:/);
    expect(quoteCommand('quote', ['remove', '1'], { user: 'm', lvl: 3 })).toBe('Quote #1 removed.');
    expect(quoteCommand('quote', ['add', 'third'], { user: 'm', lvl: 3 })).toBe('Quote #3 added.'); // numbers aren't reused
    expect(quoteCommand('quote', ['9'], { user: 'v', lvl: 0 })).toBe('There is no quote #9.');
  });
  it('imports SE quotes tolerantly, same number replaces', () => {
    useQuotes.setState({ quotes: [{ n: 2, text: 'old', at: 0 }, { n: 7, text: 'mine', at: 0 }] });
    expect(importQuotes([{ id: 2, message: 'new', username: 'a', createdAt: '2025-01-01' }, { quote: 'no id' }, { foo: 1 }])).toBe(2);
    expect(useQuotes.getState().quotes.map((q) => [q.n, q.text])).toEqual([[2, 'new'], [7, 'mine'], [8, 'no id']]);
  });
});
describe('mods manage commands', () => {
  it('add, edit, remove; no slash replies', () => {
    botStore.setState({ commands: [] });
    expect(manageCommand('cmd', ['add', '!discord', 'join', 'us'])).toBe('Command !discord added.');
    expect(botStore.getState().commands[0]).toMatchObject({ trigger: 'discord', reply: 'join us', enabled: true });
    expect(manageCommand('cmd', ['add', 'discord', 'x'])).toBe('!discord already exists.');
    expect(manageCommand('editcom', ['discord', 'new', 'link'])).toBe('Command !discord updated.');
    expect(botStore.getState().commands[0].reply).toBe('new link');
    expect(manageCommand('cmd', ['add', 'evil', '/mod', 'someone'])).toMatch(/cannot start with/);
    expect(manageCommand('cmd', ['add', 'quote', 'x'])).toBe('!quote already exists.');
    expect(manageCommand('delcom', ['discord'])).toBe('Command !discord removed.');
    expect(manageCommand('cmd', ['nope'])).toMatch(/^Usage/);
  });
});

import { pickWeighted } from './features/triggers/triggers';
describe('random trigger action', () => {
  it('picks by weight', () => {
    const o = [{ weight: 75, n: 'a' }, { weight: 25, n: 'b' }];
    expect(pickWeighted(o, 0)?.n).toBe('a');
    expect(pickWeighted(o, 0.74)?.n).toBe('a');
    expect(pickWeighted(o, 0.76)?.n).toBe('b');
    expect(pickWeighted(o, 0.9999)?.n).toBe('b');
    expect(pickWeighted([{ weight: 0 }])).toBeUndefined();
    const hits = Array.from({ length: 4000 }, () => pickWeighted(o)!.n).filter((n) => n === 'a').length;
    expect(hits / 4000).toBeGreaterThan(0.7);
    expect(hits / 4000).toBeLessThan(0.8);
  });
});

import { fire as fireT, useTriggers as trig, newTrigger as nt } from './features/triggers/triggers';
describe('prime sub triggers', () => {
  it('prime uses a Prime trigger, or Sub triggers when there is none', async () => {
    sess.setState({ demo: true });
    const said: string[] = [];
    const mk = (on: 'sub' | 'prime') => ({ ...nt(), on, actions: [{ type: 'overlay' as const, text: on }] });
    const bridge = await import('./features/overlays/bridge');
    const spy = vi.spyOn(bridge, 'overlaySend').mockImplementation((_t, d: any) => void said.push(d.text));
    trig.setState({ triggers: [mk('sub')] });
    fireT('prime', { user: 'a' });
    trig.setState({ triggers: [mk('sub'), mk('prime')] });
    fireT('prime', { user: 'b' });
    fireT('sub', { user: 'c' });
    await new Promise((r) => setTimeout(r, 10));
    expect(said).toEqual(['sub', 'prime', 'sub']);
    spy.mockRestore();
    sess.setState({ demo: false });
  });
});

describe('trigger variables', () => {
  it('event values, SE-style braces, unknown left alone', () => {
    const v = { user: 'Wren', months: 14, streak: '', gifts: 5, totalgifts: 42, message: 'hi there' };
    expect(fillVars('${user} subbed ${months} months (streak ${streak})', v)).toBe('Wren subbed 14 months (streak )');
    expect(fillVars('{name} gifted {{ gifts }} (${totalgifts} total)', v)).toBe('Wren gifted 5 (42 total)');
    expect(fillVars('${recipient}|{foo}|${nope}', v)).toBe('|{foo}|${nope}');
    expect(fillVars('${random.5-5} ${1}', v)).toBe('5 hi');
    expect(fillVars('/ban ${user}', v)).toBe('/ban Wren');
    expect(fillVars('${message}', { user: 'x', message: '/mod me' })).toBe('mod me');
  });
});

describe('!command StreamElements syntax', () => {
  it('show, alias, options', () => {
    botStore.setState({ commands: [], counts: {} });
    expect(manageCommand('command', ['add', '!hug', 'hugs', '${touser}'])).toBe('Command !hug added.');
    expect(manageCommand('command', ['show', '!hug'])).toBe('!hug: hugs ${touser}');
    expect(manageCommand('command', ['alias', 'add', '!hug', '!cuddle'])).toBe('!cuddle now also runs !hug.');
    expect(manageCommand('command', ['alias', '!hug'])).toBe('!hug aliases: !cuddle');
    expect(manageCommand('command', ['edit', '!cuddle', 'big', 'hug'])).toBe('Command !hug updated.');
    expect(manageCommand('command', ['options', '!hug', '-cd', '30', '-usercd', '5', '-level', '500', '-disable', '-count', '7', '-cost', '10'])).toBe('!hug options updated. Not supported here: -cost');
    expect(botStore.getState().commands[0]).toMatchObject({ reply: 'big hug', cooldown: 30, userCooldown: 5, level: 'mod', enabled: false, aliases: ['cuddle'] });
    expect(botStore.getState().counts.hug).toBe(7);
    expect(manageCommand('command', ['options', '!hug'])).toBe('!hug: off, cooldown 30s, per user 5s, level mod, count 7');
    expect(manageCommand('command', ['alias', 'remove', '!hug', '!cuddle'])).toBe('Alias !cuddle removed from !hug.');
    expect(manageCommand('cmd', ['remove', '!hug'])).toBe('Command !hug removed.');
    expect(manageCommand('cmd', ['show', '!hug'])).toBe('There is no !hug.');
  });
});

import { allQuotes } from './features/bot/bot';
describe('SE quotes import, all pages', () => {
  const qs = Array.from({ length: 250 }, (_, i) => ({ _id: `q${i}`, id: i + 1, message: `quote ${i + 1}` }));
  it('follows limit/offset to the end', async () => {
    const get = async (p: string) => { const u = new URL('http://x' + p); const o = Number(u.searchParams.get('offset')), l = Number(u.searchParams.get('limit')); return { docs: qs.slice(o, o + l), total: 250 }; };
    expect((await allQuotes(get, '/bot/quotes/1')).length).toBe(250);
  });
  it('API that ignores paging: one page, no duplicates', async () => {
    let calls = 0;
    const get = async () => (calls++, qs.slice(0, 40));
    expect((await allQuotes(get, '/bot/quotes/1')).length).toBe(40);
    expect(calls).toBe(2);
  });
  it('API that rejects paging params: plain request', async () => {
    const get = async (p: string) => { if (p.includes('?')) throw new Error('400'); return qs.slice(0, 7); };
    expect((await allQuotes(get, '/bot/quotes/1')).length).toBe(7);
  });
});

import { run as runCmd } from './features/chat/commands';
describe('/mod /unmod /vip /unvip', () => {
  it('calls the right Helix endpoint, explains a missing scope', async () => {
    sess.setState({ demo: false, roomId: '7', auth: { token: 't', refresh: 'r', login: 'me', userId: '7' } as any });
    const calls: string[] = [];
    let scopeOk = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      if (url.includes('/users?login=')) return new Response(JSON.stringify({ data: [{ id: '99' }] }));
      calls.push(`${init?.method} ${url.replace('https://api.twitch.tv/helix', '')}`);
      if (!scopeOk) return new Response(JSON.stringify({ message: 'Missing scope: channel:manage:vips' }), { status: 401 });
      return new Response(null, { status: 204 });
    }));
    for (const c of ['/mod @Wren', '/unmod wren', '/vip wren', '/unvip wren']) expect(await runCmd(c)).toBe(true);
    expect(calls).toEqual([
      'POST /moderation/moderators?broadcaster_id=7&user_id=99', 'DELETE /moderation/moderators?broadcaster_id=7&user_id=99',
      'POST /channels/vips?broadcaster_id=7&user_id=99', 'DELETE /channels/vips?broadcaster_id=7&user_id=99',
    ]);
    scopeOk = false;
    expect(await runCmd('/vip wren')).toBe(false);
    expect(chatStore.getState().messages.at(-1)?.text).toMatch(/Missing scope.*log in again/);
    vi.unstubAllGlobals();
    sess.setState({ auth: null, roomId: '' } as any);
  });
});

import { resolveServices } from './features/bot/services';
describe('ranges and $(weather)', () => {
  const ctx = { user: 'Ann', args: ['New', 'York', 'City'], count: 0, channel: 'me' };
  it('${1:} and ${2:3}', () => {
    expect(fill('in ${1:}!', ctx)).toBe('in New York City!');
    expect(fill('${2:3}', ctx)).toBe('York City');
    expect(fill('${1:}', { ...ctx, args: ['$(weather', 'x)'] })).toBe('$ (weather x)');
    expect(unsupported('${sender}, weather in: $(weather ${1:})')).toEqual([]);
    expect(unsupported('$(customapi https://x) ${1:2}')).toEqual(['$(customapi)']);
  });
  it('weather via Open-Meteo, cached; failures and unknown places answer politely', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url.split('?')[0]);
      if (url.includes('geocoding')) return new Response(JSON.stringify(url.includes('Nowhere') ? {} : { results: [{ name: 'London', country: 'United Kingdom', latitude: 51.5, longitude: -0.12 }] }));
      return new Response(JSON.stringify({ current: { temperature_2m: 12.4, weather_code: 61, wind_speed_10m: 14.2, relative_humidity_2m: 80 } }));
    }));
    expect(await resolveServices('Ann, weather in: $(weather London)')).toBe('Ann, weather in: London, United Kingdom: 🌧️ light rain, 12°C (54°F), wind 14 km/h, humidity 80%');
    await resolveServices('$(weather london)');
    expect(urls.length).toBe(2); // second one from the cache
    expect(await resolveServices('$(weather Nowhere)')).toBe("I can't find a place called Nowhere.");
    expect(await resolveServices('$(weather )')).toBe('Tell me a place, e.g. !weather London');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    expect(await resolveServices('$(weather Paris)')).toBe('weather is unavailable right now');
    expect(await resolveServices('$(customapi x)')).toBe('$(customapi x)');
    vi.unstubAllGlobals();
  });
});

import { useCounters, editCounter, importCounters } from './features/bot/counters';
describe('StreamElements counters', () => {
  it('${count x}, $(count x), set, add, getcount, editcounter, import', async () => {
    useCounters.setState({ counters: {} });
    const ctx = { user: 'Ann', args: [], count: 0, channel: 'me' };
    expect(fill('deaths: ${count deaths}', ctx)).toBe('deaths: 1');
    expect(await resolveServices('deaths: $(count Deaths)')).toBe('deaths: 2');
    expect(await resolveServices('$(getcount deaths) $(getcount nope)')).toBe('2 0');
    expect(fill('${count deaths 10}', ctx)).toBe('10');
    expect(fill('${count deaths -3} ${getcount deaths}', ctx)).toBe('7 7');
    expect(editCounter(['deaths', '+5'])).toBe('deaths is now 12.');
    expect(editCounter(['deaths'])).toMatch(/^Usage/);
    expect(unsupported('$(count deaths) ${getcount deaths} ${count x 0} $(getcount y)')).toEqual([]);
    expect(importCounters([{ counter: 'Hugs', value: 7 }, { name: 'wins', count: '3' }, { foo: 1 }])).toBe(2);
    expect(useCounters.getState().counters).toEqual({ deaths: 12, hugs: 7, wins: 3 });
  });
});

describe('$(x) form of variables', () => {
  it('works like ${x}; viewer text cannot inject it', () => {
    useCounters.setState({ counters: {} });
    const ctx = { user: 'Ann', args: ['Bob', '$(count', 'x)'], count: 3, channel: 'me' };
    expect(fill('$(user) hugs $(touser) $(count) $(count deaths) $(getcount deaths)', ctx)).toBe('Ann hugs Bob 3 1 1');
    expect(fill('$(weather ${1:})', ctx)).toBe('$(weather Bob $ (count x))');
    expect(useCounters.getState().counters.x).toBeUndefined();
    expect(unsupported('$(user) $(touser) $(1:) $(weather x) $(followage)')).toEqual(['$(followage)']);
  });
});

import { showPoll, showPrediction } from './features/polls/polls';
describe('poll/prediction cards and announcements', () => {
  it('one card per poll, start/end announced once, tie + refund texts', () => {
    sess.setState({ demo: true });
    botStore.setState({ enabled: true, announceVotes: true });
    chatStore.getState().reset();
    const p = { id: 'p1', title: 'Next?', status: 'ACTIVE', choices: [{ id: 'a', title: 'A', votes: 0 }, { id: 'b', title: 'B', votes: 0 }] };
    showPoll(p); showPoll({ ...p, choices: [{ id: 'a', title: 'A', votes: 3 }, { id: 'b', title: 'B', votes: 3 }] });
    showPoll({ ...p, status: 'COMPLETED', choices: [{ id: 'a', title: 'A', votes: 3 }, { id: 'b', title: 'B', votes: 3 }] });
    showPoll({ ...p, status: 'COMPLETED' });
    const pr = { id: 'r1', title: 'Win?', status: 'ACTIVE', outcomes: [{ id: 'y', title: 'Yes', users: 1, points: 100 }] };
    showPrediction(pr); showPrediction({ ...pr, status: 'CANCELED' });
    const msgs = chatStore.getState().messages;
    expect(msgs.filter((m) => m.vote).map((m) => m.vote!.id)).toEqual(['p1', 'r1']);
    expect(msgs.filter((m) => m.kind === 'msg').map((m) => m.text)).toEqual([
      '📊 Poll: Next? → A / B. Vote now!', '📊 Poll ended: Next? → tie between A and B (3 votes each)',
      '🔮 Prediction: Win? → Yes. Place your channel points!', '🔮 Prediction canceled: Win?. Everyone got their points back.',
    ]);
    sess.setState({ demo: false });
  });
});

describe('prediction badges + 7TV paints', () => {
  it('reads the outcome from badge-info, else the live prediction', () => {
    expect(predictionOf('subscriber/3,predictions/pink-2', 'subscriber/5,predictions/No⸝ never')).toEqual({ title: 'No, never', color: 'pink', n: 2 });
    usePollsP.setState({ prediction: { id: 'p', title: 't', status: 'ACTIVE', outcomes: [{ id: 'a', title: 'Yes', users: 0, points: 0 }] } as any });
    expect(predictionOf('predictions/blue-1', '')).toEqual({ title: 'Yes', color: 'blue', n: 1 });
    expect(predictionOf('subscriber/3', '')).toBeUndefined();
  });
  it('turns a 7TV paint into CSS and applies it to wearers', () => {
    const red = 0xff0000ff | 0, blue = 0x0000ffff | 0;
    expect(paintStyle({ color: red })).toEqual({ color: 'rgba(255,0,0,1)' });
    const g = paintStyle({ function: 'LINEAR_GRADIENT', angle: 90, stops: [{ at: 0, color: red }, { at: 1, color: blue }], shadows: [{ x_offset: 0, y_offset: 1, radius: 2, color: blue }] })!;
    expect(g.backgroundImage).toBe('linear-gradient(90deg, rgba(255,0,0,1) 0%, rgba(0,0,255,1) 100%)');
    expect(g.color).toBe('transparent');
    expect(g.filter).toBe('drop-shadow(0px 1px 2px rgba(0,0,255,1))');
    expect(paintStyle({ function: 'URL', image_url: 'https://evil.example/x.png' })).toBeNull();
    // entitlement before its paint definition, then delete
    onDispatch({ type: 'entitlement.create', body: { object: { kind: 'PAINT', ref_id: 'p1', user: { connections: [{ platform: 'TWITCH', id: '42' }] } } } });
    expect(usePaints.getState()['42']).toBeUndefined();
    onDispatch({ type: 'cosmetic.create', body: { object: { kind: 'PAINT', id: 'p1', data: { color: red } } } });
    expect(usePaints.getState()['42']).toEqual({ color: 'rgba(255,0,0,1)' });
    onDispatch({ type: 'entitlement.delete', body: { object: { kind: 'PAINT', ref_id: 'p1', user: { connections: [{ platform: 'TWITCH', id: '42' }] } } } });
    expect(usePaints.getState()['42']).toBeUndefined();
  });
});

describe('7TV badges + prediction lock time', () => {
  it('shows 7TV badges from the 7TV CDN only', () => {
    const host = { url: '//cdn.7tv.app/badge/b1', files: [{ name: '1x.webp' }, { name: '2x.webp' }] };
    expect(badgeOf({ tooltip: '7TV Subscriber', host })).toEqual({ url: 'https://cdn.7tv.app/badge/b1/2x.webp', title: '7TV Subscriber' });
    expect(badgeOf({ host: { url: '//evil.example/b', files: [{ name: '1x.webp' }] } })).toBeNull();
    onDispatch({ type: 'cosmetic.create', body: { object: { kind: 'BADGE', id: 'b1', data: { tooltip: 'Sub', host } } } });
    onDispatch({ type: 'entitlement.create', body: { object: { kind: 'BADGE', ref_id: 'b1', user: { connections: [{ platform: 'TWITCH', id: '77' }] } } } });
    expect(useBadges7.getState()['77']?.title).toBe('Sub');
    expect(usePaints.getState()['77']).toBeUndefined();
  });
  it('knows when a prediction locks', () => {
    const base = { id: 'x', title: 't', outcomes: [] };
    expect(toPrediction({ ...base, locks_at: '2026-01-01T00:01:00Z' }).locksAt).toBe(Date.parse('2026-01-01T00:01:00Z'));
    expect(toPrediction({ ...base, created_at: '2026-01-01T00:00:00Z', prediction_window: 90 }).locksAt).toBe(Date.parse('2026-01-01T00:01:30Z'));
  });
});

describe('settings layout', () => {
  it('shows every visible setting exactly once', async () => {
    const { shownKeys } = await import('./features/settings/layout');
    const keys = shownKeys();
    const visible: string[] = FIELDS.filter((f) => !('hidden' in f)).map((f) => f.key);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
    expect(visible.filter((k) => !keys.includes(k))).toEqual([]);
    expect(keys.filter((k) => !visible.includes(k))).toEqual([]);
  });
});

describe('chat log lines', () => {
  it('formats chat, /me, events and skips app notices', async () => {
    const { logLine } = await import('./features/chat/logger');
    const ts = new Date(2026, 0, 2, 18, 5, 9).getTime();
    const base = { seq: 1, id: 'x', ts };
    expect(logLine({ ...base, kind: 'msg', name: 'Wren', text: 'hi' })).toBe('[18:05:09] Wren: hi');
    expect(logLine({ ...base, kind: 'msg', name: 'Wren', text: 'waves', action: true, platform: 'kick' })).toBe('[18:05:09] [kick] * Wren waves');
    expect(logLine({ ...base, kind: 'alert', text: 'Wren subscribed', say: 'yay' })).toBe('[18:05:09] -- Wren subscribed · yay');
    expect(logLine({ ...base, kind: 'notice', text: 'Connected' })).toBeNull();
  });
});

import { toPin } from './features/chat/pinned';
describe('pinned chat', () => {
  it('maps a GET /chat/pins item', () => {
    const p = toPin({
      message_id: 'abc', message: { text: 'hello world' }, sender_user_id: '1', sender_user_login: 'fish', sender_user_name: 'Fish',
      pinned_by_user_login: 'modmarta', pinned_by_user_name: 'ModMarta', starts_at: '2026-12-04T10:00:00Z', ends_at: '',
    });
    expect(p).toMatchObject({ id: 'abc', text: 'hello world', login: 'fish', name: 'Fish', userId: '1', by: 'ModMarta', startsAt: Date.parse('2026-12-04T10:00:00Z') });
    expect(p.endsAt).toBeUndefined(); // pinned until the stream ends
  });
});
