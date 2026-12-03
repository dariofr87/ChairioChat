// Chat bot: custom !commands and timed messages, sent from your account in your own channel only.
// Replies use StreamElements-style variables (${user}, ${touser}, ${1}, ${count}...) so SE commands import as-is.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useSession } from '../../session';
import { helix } from '../../twitch/helix';
import { useChat } from '../chat/store';
import { useStats } from '../stream/stats';
import { run } from '../chat/commands';
import { duration } from '../../clock';
import { useBotAccount, sendAsBot, botLogin } from './account';
import { useQuotes, quoteCommand, importQuotes, QUOTE_COMMANDS } from './quotes';

export type Level = 'everyone' | 'sub' | 'vip' | 'mod' | 'broadcaster';
export type Cmd = { trigger: string; aliases: string[]; reply: string; level: Level; cooldown: number; userCooldown: number; enabled: boolean; warn?: string };
export type Timer = { messages: string[]; every: number; lines: number; enabled: boolean };
type Bot = { enabled: boolean; onlyLive: boolean; modsEdit: boolean; commands: Cmd[]; timers: Timer[]; counts: Record<string, number> };

export const useBot = create<Bot>()(persist((): Bot => ({ enabled: true, onlyLive: true, modsEdit: true, commands: [], timers: [], counts: {} }), { name: 'bot' }));

export const newCmd = (): Cmd => ({ trigger: '', aliases: [], reply: '', level: 'everyone', cooldown: 10, userCooldown: 0, enabled: true });
export const newTimer = (): Timer => ({ messages: [''], every: 20, lines: 5, enabled: true });

export const VARIABLES = ['${user}', '${touser}', '${1}', '${count}', '${uptime}', '${game}', '${channel}', '${random.1-100}', "${random.pick 'a' 'b'}"];
const SUPPORTED = /^(user|sender|user\.name|touser|[1-9]|count|uptime|game|channel|random\.\d+-\d+|random\.pick .+)$/;
/** Variables in a reply the bot can't fill (left as typed). */
export const unsupported = (reply: string) => [...reply.matchAll(/\$\{([^}]+)\}/g)].map((m) => m[1]).filter((v) => !SUPPORTED.test(v));

const word = (s = '') => s.replace(/^@/, '').replace(/[^\w]/g, ''); // viewer input can only become a plain word

/** Fills a reply. ctx.args are the words after the command. */
export function fill(reply: string, ctx: { user: string; args: string[]; count: number; channel: string; uptime?: string; game?: string }) {
  const out = reply.replace(/\$\{([^}]+)\}/g, (all, v: string) => {
    if (v === 'user' || v === 'sender' || v === 'user.name') return ctx.user;
    if (v === 'touser') return word(ctx.args[0]) || ctx.user;
    if (/^[1-9]$/.test(v)) return word(ctx.args[Number(v) - 1]);
    if (v === 'count') return String(ctx.count);
    if (v === 'uptime') return ctx.uptime ?? 'offline';
    if (v === 'game') return ctx.game ?? '';
    if (v === 'channel') return ctx.channel;
    const r = v.match(/^random\.(\d+)-(\d+)$/);
    if (r) return String(Number(r[1]) + Math.floor(Math.random() * (Number(r[2]) - Number(r[1]) + 1)));
    const p = v.match(/^random\.pick (.+)$/);
    if (p) {
      const opts = [...p[1].matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
      return opts[Math.floor(Math.random() * opts.length)] ?? '';
    }
    return all;
  });
  // Only a reply you wrote starting with "/" may run a command; viewer input can't create one.
  return reply.startsWith('/') ? out : out.replace(/^\/+/, '');
}

const RANK: Record<Level, number> = { everyone: 0, sub: 1, vip: 2, mod: 3, broadcaster: 4 };
export function rank(badges = ''): number {
  if (/(^|,)broadcaster\//.test(badges)) return 4;
  if (/(^|,)moderator\//.test(badges)) return 3;
  if (/(^|,)vip\//.test(badges)) return 2;
  if (/(^|,)(subscriber|founder)\//.test(badges)) return 1;
  return 0;
}

/** The bot runs in your own channel only (never as you in someone else's chat). */
function active() {
  const { auth, roomId, demo, channel } = useSession.getState();
  return !!channel && useBot.getState().enabled && (demo || (!!auth && auth.userId === roomId));
}

// Messages you or the bot sent, so their copy coming back over IRC isn't handled again (no double answers, no loops).
const sent = new Map<string, number>();
export function markSent(text: string) {
  const now = Date.now();
  for (const [t, at] of sent) if (now - at > 15_000) sent.delete(t);
  sent.set(text.trim(), now);
}
/** True (once) for your own message coming back from Twitch after ChatDeck already handled it. */
export function isEcho(login: string, text: string) {
  const me = useSession.getState().auth?.login;
  const t = text.trim();
  if (!sent.has(t) || (login !== me && login !== botLogin())) return false;
  sent.delete(t);
  return true;
}

export async function say(text: string, replyTo?: string) {
  const { auth, roomId, demo } = useSession.getState();
  if (!text.trim()) return;
  markSent(text.slice(0, 500));
  const bot = useBotAccount.getState().account;
  if (text.startsWith('/')) return void run(text); // /commands always run as you (they need your permissions)
  if (demo) return useChat.getState().add({ kind: 'msg', text, login: bot?.login ?? 'you', name: bot?.login ?? 'you' });
  if (bot) return sendAsBot(roomId!, text.slice(0, 500), replyTo).catch((e) => useChat.getState().notice(`Bot could not send: ${e.message}`));
  await helix('/chat/messages', { method: 'POST', body: { broadcaster_id: roomId, sender_id: auth!.userId, message: text.slice(0, 500), reply_parent_message_id: replyTo } }).catch((e) =>
    useChat.getState().notice(`Bot could not send: ${e.message}`),
  );
}

const MANAGE = ['cmd', 'command', 'commands', 'addcom', 'editcom', 'delcom'];
/** Mods editing commands from chat, StreamElements style: !cmd add|edit|remove <name> <reply> (also !addcom/!editcom/!delcom). */
export function manageCommand(t: string, args: string[]): string {
  let [sub, name, ...rest] = t === 'addcom' ? ['add', ...args] : t === 'editcom' ? ['edit', ...args] : t === 'delcom' ? ['remove', ...args] : args;
  sub = sub?.toLowerCase();
  name = name?.replace(/^!/, '').toLowerCase();
  const usage = 'Usage: !cmd add|edit|remove <name> <reply>';
  if (!name || !['add', 'edit', 'remove', 'delete', 'del'].includes(sub)) return usage;
  const { commands } = useBot.getState();
  const i = commands.findIndex((c) => c.trigger.toLowerCase() === name || c.aliases.some((a) => a.toLowerCase() === name));
  if (sub === 'remove' || sub === 'delete' || sub === 'del') {
    if (i < 0) return `There is no !${name}.`;
    useBot.setState({ commands: commands.filter((_, j) => j !== i) });
    return `Command !${name} removed.`;
  }
  const reply = rest.join(' ').trim();
  if (!reply) return usage;
  // A reply starting with / would run as a Twitch command from the broadcaster's account (/mod, /ban...): not from chat.
  if (/^[/.]/.test(reply)) return 'Replies added from chat cannot start with / or .';
  if (sub === 'add') {
    if (i >= 0 || MANAGE.includes(name) || QUOTE_COMMANDS.includes(name)) return `!${name} already exists.`;
    useBot.setState({ commands: [...commands, { ...newCmd(), trigger: name, reply }] });
    return `Command !${name} added.`;
  }
  if (i < 0) return `There is no !${name}.`;
  useBot.setState({ commands: commands.map((c, j) => (j === i ? { ...c, reply, warn: undefined } : c)) });
  return `Command !${name} updated.`;
}

const lastUse = new Map<string, number>(); // "trigger" and "trigger:user" -> time
let linesSince: number[] = []; // per timer: chat lines since it last posted
let lastPost: number[] = [];
let turn: number[] = []; // per timer: which of its messages is next

/** Called for every chat message (and your own sent from ChatDeck). */
export function handle(m: { login: string; name: string; text: string; badges?: string; id?: string; self?: boolean }) {
  if (!active()) return;
  if (!m.self) linesSince = linesSince.map((n) => n + 1);
  if (m.text[0] !== '!') return;
  const [first, ...args] = m.text.slice(1).trim().split(/\s+/);
  const t = first?.toLowerCase();
  const bot = useBot.getState();
  const lvl = m.self ? 4 : rank(m.badges);
  if (MANAGE.includes(t) && lvl >= 3 && bot.modsEdit) return void say(manageCommand(t, args), m.id);
  const cmd = bot.commands.find((c) => c.enabled && (c.trigger.toLowerCase() === t || c.aliases.some((a) => a.toLowerCase() === t)));
  if (!cmd) {
    // Built-in quotes (a custom command with the same name wins). Reading has a 5s cooldown for viewers.
    if (!useQuotes.getState().enabled || !QUOTE_COMMANDS.includes(t)) return;
    const now = Date.now();
    if (lvl < 3 && now - (lastUse.get('quote') ?? 0) < 5000) return;
    const reply = quoteCommand(t, args, { user: m.name, lvl, game: useStats.getState().live?.game });
    if (!reply) return;
    lastUse.set('quote', now);
    return void say(reply, m.id);
  }
  if (lvl < RANK[cmd.level]) return;
  const now = Date.now();
  const key = cmd.trigger.toLowerCase();
  if (lvl < 3) {
    if (now - (lastUse.get(key) ?? 0) < cmd.cooldown * 1000) return;
    if (now - (lastUse.get(`${key}:${m.login}`) ?? 0) < cmd.userCooldown * 1000) return;
  }
  lastUse.set(key, now);
  lastUse.set(`${key}:${m.login}`, now);
  let count = bot.counts[key] ?? 0;
  if (cmd.reply.includes('${count}')) useBot.setState({ counts: { ...bot.counts, [key]: ++count } });
  const live = useStats.getState().live;
  say(fill(cmd.reply, { user: m.name, args, count, channel: useSession.getState().channel, uptime: live ? duration((now - live.startedAt) / 1000) : undefined, game: live?.game }), m.id);
}

/** Timed messages: each posts when its minutes have passed AND enough chat lines happened since its last post. */
setInterval(() => {
  const { timers, onlyLive } = useBot.getState();
  if (!active() || (onlyLive && !useStats.getState().live)) return;
  const now = Date.now();
  timers.forEach((t, i) => {
    lastPost[i] ??= now; // first run: start counting from now
    linesSince[i] ??= 0;
    const msgs = t.messages.filter((x) => x.trim());
    if (!t.enabled || !msgs.length || now - lastPost[i] < t.every * 60_000 || linesSince[i] < t.lines) return;
    lastPost[i] = now;
    linesSince[i] = 0;
    turn[i] = (turn[i] ?? -1) + 1;
    say(fill(msgs[turn[i] % msgs.length], { user: useSession.getState().channel, args: [], count: 0, channel: useSession.getState().channel }));
  });
}, 15_000);

// ---- StreamElements import ----

const SE = 'https://api.streamelements.com/kappa/v2';

/** SE accessLevel: 100 everyone, 250 subscriber, 300 regular, 400 VIP, 500 moderator, 1000+ super mod / broadcaster. */
const seLevel = (n = 100): Level => (n >= 1500 ? 'broadcaster' : n >= 500 ? 'mod' : n >= 400 ? 'vip' : n >= 250 ? 'sub' : 'everyone');

export function fromSE(c: any): Cmd {
  const reply = String(c.reply ?? '');
  const bad = unsupported(reply);
  const warns = [bad.length ? `unsupported: ${bad.map((b) => `\${${b}}`).join(' ')}` : '', c.type === 'whisper' ? 'was a whisper, now posts in chat' : ''].filter(Boolean);
  return {
    trigger: String(c.command ?? '').replace(/^!/, ''),
    aliases: (c.aliases ?? []).map((a: string) => String(a).replace(/^!/, '')),
    reply,
    level: seLevel(c.accessLevel),
    cooldown: Number(c.cooldown?.global ?? 5),
    userCooldown: Number(c.cooldown?.user ?? 0),
    enabled: c.enabled !== false,
    warn: warns.join('; ') || undefined,
  };
}

export function timerFromSE(t: any): Timer {
  return { messages: (t.messages ?? []).map(String), every: Number(t.online?.interval ?? t.interval ?? 15), lines: Number(t.chatLines ?? 0), enabled: t.enabled !== false && t.online?.enabled !== false };
}

const DEMO_SE = {
  commands: [
    { command: 'discord', reply: 'Join the Discord: https://discord.gg/example', accessLevel: 100, cooldown: { global: 5, user: 15 }, enabled: true },
    { command: 'lurk', aliases: ['brb'], reply: '${user} is now lurking, enjoy! 👀', accessLevel: 100, cooldown: { global: 0, user: 30 }, enabled: true },
    { command: 'so', reply: 'Go follow ${touser} at https://twitch.tv/${touser} 💜', accessLevel: 500, cooldown: { global: 0, user: 0 }, enabled: true },
    { command: 'hug', reply: '${user} hugs ${touser} (${count} hugs so far)', accessLevel: 100, cooldown: { global: 5, user: 0 }, enabled: true },
    { command: 'followage', reply: '${user} has followed for ${user.time_following}', accessLevel: 100, cooldown: { global: 5, user: 0 }, enabled: true },
  ],
  quotes: [
    { id: 1, message: 'I am NOT tilted', username: 'ModMarta', createdAt: '2025-03-12T20:00:00Z' },
    { id: 2, message: 'one more game then bed', username: 'pixel_wren', createdAt: '2025-06-01T23:10:00Z' },
    { id: 4, message: 'that was 100% intended', username: 'ModMarta', createdAt: '2025-11-20T19:30:00Z' },
  ],
  timers: [{ name: 'socials', enabled: true, chatLines: 3, messages: ['Follow on X: @example', 'Discord: !discord'], online: { enabled: true, interval: 20 } }],
};

/** Imports your custom StreamElements commands and timers (by trigger: existing ones with the same name are replaced). */
export async function importStreamElements(jwt: string) {
  let commands: any[], timers: any[], quotes: any[] | null;
  if (useSession.getState().demo && !jwt) ({ commands, timers, quotes } = DEMO_SE);
  else {
    if (!jwt) throw new Error('Paste your StreamElements JWT token in Settings → Donations first.');
    const get = async (path: string) => {
      const r = await fetch(SE + path, { headers: { Authorization: `Bearer ${jwt.trim()}`, Accept: 'application/json' } });
      if (!r.ok) throw new Error(r.status === 401 ? 'StreamElements rejected the token. Copy the JWT again.' : `StreamElements error ${r.status}`);
      return r.json();
    };
    const me = await get('/channels/me');
    commands = await get(`/bot/commands/${me._id}`);
    timers = await get(`/bot/timers/${me._id}`).catch(() => []);
    // Quotes: the response shape isn't documented, so accept a list or a list inside an object.
    quotes = await get(`/bot/quotes/${me._id}`).then((d) => (Array.isArray(d) ? d : d.quotes ?? d.docs ?? d.data ?? []), () => null);
  }
  const imported = commands.map(fromSE).filter((c) => c.trigger);
  const bot = useBot.getState();
  const names = new Set(imported.map((c) => c.trigger.toLowerCase()));
  useBot.setState({
    commands: [...bot.commands.filter((c) => !names.has(c.trigger.toLowerCase())), ...imported],
    timers: [...bot.timers, ...timers.map(timerFromSE).filter((t) => t.messages.some((m) => m.trim()))],
  });
  return { commands: imported.length, timers: timers.length, flagged: imported.filter((c) => c.warn).length, quotes: quotes ? importQuotes(quotes) : null };
}
