// cRating in action (your own channel only): watch-time ticks, sub/gift rewards, chat commands, and race rounds
// driven by iRacing (open at gridding, lock at green, settle when you take the flag or retire).
import { useCRating, viewer, change, changeMany, fmt, ranking, rankOf, balance, ignored } from './crating';
import { openRound, repriceRound, lockRound, placeBet, settleRound, voidRound, finishOutcome, incidentOutcome, markets, pools, FINISH, type Settled } from './bets';
import { price, oddsText, type Entrant, type RaceRecord } from './odds';
import { useIracing, type Sim } from '../iracing/iracing';
import { STATE } from '../iracing/irsdk';
import { useSession } from '../../session';
import { useStats } from '../stream/stats';
import { useChat } from '../chat/store';
import { helix } from '../../twitch/helix';
import { say, rank } from '../bot/bot';
import { botLogin } from '../bot/account';
import { fire, onFire } from '../triggers/triggers';

const mine = () => {
  const { auth, roomId, demo } = useSession.getState();
  return demo || (!!auth && auth.userId === roomId);
};
const on = () => useCRating.getState().config.enabled && mine();
const me = () => useSession.getState().auth?.login ?? useSession.getState().channel;

/** Events-column line + (optionally) a chat message from the bot. */
function announce(text: string, chat?: string) {
  useChat.getState().add({ kind: 'alert', icon: 'race', text });
  if (chat) say(chat);
}

// ---- earning: chatting/watching ----

const lastChat = new Map<string, { name: string; at: number }>();

/** Every chat message: viewer record (start balance on first sight) + activity for the chat bonus. */
export function seen(login: string, name: string) {
  if (!on() || ignored(login, [me(), botLogin() ?? ''])) return;
  viewer(login, name);
  lastChat.set(login.toLowerCase(), { name, at: Date.now() });
}

/** Who is watching: Twitch's chatter list (needs moderator:read:chatters, log in again once), else recent chatters. */
async function watchers(withinMs: number): Promise<{ login: string; name: string }[]> {
  const { auth, roomId, demo } = useSession.getState();
  if (!demo && auth && roomId && auth.scopes?.includes('moderator:read:chatters')) {
    try {
      const out: { login: string; name: string }[] = [];
      let after = '';
      do {
        const d = await helix(`/chat/chatters?broadcaster_id=${roomId}&moderator_id=${auth.userId}&first=1000${after ? `&after=${after}` : ''}`);
        out.push(...d.data.map((c: any) => ({ login: c.user_login, name: c.user_name })));
        after = d.pagination?.cursor ?? '';
      } while (after && out.length < 20000);
      return out;
    } catch {
      /* fall back to chatters */
    }
  }
  const now = Date.now();
  return [...lastChat].filter(([, v]) => now - v.at < withinMs).map(([login, v]) => ({ login, name: v.name }));
}

let lastTick = Date.now();
async function watchTick() {
  const { config } = useCRating.getState();
  if (!on() || !useStats.getState().live || Date.now() - lastTick < config.watchEvery * 60_000) return;
  const span = Date.now() - lastTick;
  lastTick = Date.now();
  const skip = [me(), botLogin() ?? ''];
  const list = (await watchers(30 * 60_000)).filter((w) => !ignored(w.login, skip));
  changeMany(
    list.map((w) => {
      const chatted = (lastChat.get(w.login.toLowerCase())?.at ?? 0) > Date.now() - span;
      return { login: w.login, name: w.name, delta: config.watchAmount + (chatted ? config.chatBonus : 0), why: 'watching', mins: config.watchEvery };
    }),
    true,
  );
}

// ---- earning: subs and gifts (same events that run triggers) ----

const TIER: Record<string, number> = { 'Tier 1': 1, 'Tier 2': 2, 'Tier 3': 5, Prime: 1 };
onFire((type, v) => {
  if (!on() || !v.login || v.anonymous === 'yes') return;
  const { config } = useCRating.getState();
  const mult = TIER[String(v.tier)] ?? 1;
  if (type === 'sub' || type === 'prime') change(String(v.login), String(v.user), config.sub * mult, `sub (${v.tier ?? 'Tier 1'})`);
  if (type === 'gift') change(String(v.login), String(v.user), config.gift * mult * (Number(v.gifts) || 1), `gifted ${v.gifts} sub${Number(v.gifts) > 1 ? 's' : ''}`);
});

// ---- chat commands ----

const lastRedeem = new Map<string, number>();

/** Handles cRating commands; true when the message was one. `self` = you, from ChairioChat's own chat box. */
export function handleCRating(m: { login: string; name: string; text: string; badges?: string; id?: string; self?: boolean }): boolean {
  if (!on() || m.text[0] !== '!') return false;
  const { config, rewards } = useCRating.getState();
  const [first, ...args] = m.text.slice(1).trim().split(/\s+/);
  const t = first?.toLowerCase();
  const lvl = m.self ? 4 : rank(m.badges);
  const reply = (s: string) => void say(`@${m.name} ${s}`, m.id);
  const c = config.cmd;
  if (t === c.balance) {
    const sub = args[0]?.toLowerCase();
    if (lvl >= 3 && (sub === 'add' || sub === 'give' || sub === 'remove' || sub === 'take') && args[1] && Number(args[2])) {
      const who = args[1].replace(/^@/, '');
      const n = Math.abs(Math.floor(Number(args[2]))) * (sub === 'add' || sub === 'give' ? 1 : -1);
      const cr = change(who, who, n, `${n > 0 ? 'given' : 'taken'} by ${m.name}`);
      reply(`${who} now has ${fmt(cr)}.`);
      return true;
    }
    const who = (args[0] ?? m.login).replace(/^@/, '').toLowerCase();
    const v = useCRating.getState().viewers[who];
    if (who === m.login.toLowerCase() && !ignored(who)) viewer(m.login, m.name);
    const cr = balance(who);
    reply(v || who === m.login.toLowerCase() ? `${who === m.login.toLowerCase() ? 'you have' : `${v?.name ?? who} has`} ${fmt(cr)} (#${rankOf(who)} of ${ranking().length}).` : `${who} has no cRating yet.`);
    return true;
  }
  if (t === c.top) {
    const top = ranking().slice(0, 5);
    say(top.length ? `🏆 Top cRating: ${top.map((v, i) => `${i + 1}. ${v.name} ${fmt(v.cr)}`).join(' · ')}` : 'Nobody has cRating yet.', m.id);
    return true;
  }
  if (t === c.bet) {
    const round = useCRating.getState().round;
    if (!args.length) {
      reply(round?.state === 'open' ? betHelp() : round ? 'bets are locked: the race is on.' : 'no bets are open right now.');
      return true;
    }
    const r = placeBet(m.login, m.name, args[0], args[1] ?? '', useSession.getState().channel);
    if (!r.ok || config.confirmBets) reply(r.text);
    return true;
  }
  if (t === c.odds) {
    const round = useCRating.getState().round;
    reply(round ? oddsLine() : 'no bets are open right now.');
    return true;
  }
  if (t === c.rewards) {
    const list = rewards.filter((r) => r.enabled);
    reply(list.length ? `spend cRating with !${c.redeem} <name>: ${list.map((r) => `${r.name} (${r.cost})`).join(' · ')}` : 'no rewards yet.');
    return true;
  }
  if (t === c.redeem) {
    const name = args.join(' ').toLowerCase();
    const r = rewards.find((x) => x.enabled && (name === x.name.toLowerCase() || name.startsWith(`${x.name.toLowerCase()} `)));
    if (!r) return reply(`unknown reward. !${c.rewards} lists them.`), true;
    const message = args.join(' ').slice(r.name.length).trim();
    const wait = r.cooldown * 1000 - (Date.now() - (lastRedeem.get(r.name) ?? 0));
    if (wait > 0) return reply(`${r.name} is on cooldown for ${Math.ceil(wait / 1000)}s.`), true;
    viewer(m.login, m.name);
    if (balance(m.login) < r.cost) return reply(`${r.name} costs ${fmt(r.cost)}; you have ${fmt(balance(m.login))}.`), true;
    lastRedeem.set(r.name, Date.now());
    change(m.login, m.name, -r.cost, `redeemed ${r.name}`);
    useChat.getState().add({ kind: 'alert', icon: 'redeem', text: `${m.name} redeemed ${r.name} (${fmt(r.cost)})`, names: [{ name: m.name }], say: message || undefined });
    fire('redeem', { user: m.name, login: m.login, reward: r.name, cost: r.cost, amount: r.cost, message });
    say(r.reply.trim() ? r.reply.replace(/\$\{user\}|\{user\}/g, m.name).replace(/\$\{message\}/g, message) : `@${m.name} redeemed ${r.name}!`, m.id);
    return true;
  }
  return false;
}

const betHelp = () => {
  const { config } = useCRating.getState();
  return `!${config.cmd.bet} <pick> <amount|all> · ${oddsLine()} · ${config.minBet}-${config.maxBet} cR per pick.`;
};

/** "Start P14/20 · SOF 1,450 · you 2,100" */
export const gridLine = () => {
  const i = useCRating.getState().round?.info;
  if (!i) return '';
  return [i.start ? `Start P${i.start}/${i.field}` : `${i.field} cars`, `SOF ${i.sof.toLocaleString('en-US')}`, `you ${i.ir.toLocaleString('en-US')}`].join(' · ');
};

/** "p1 ×6.5 · p2-3 ×3.1 … · under 4x ×1.8 · over ×1.8" */
export const oddsLine = () => {
  const r = useCRating.getState().round;
  if (!r) return '';
  const o = (code: string) => `${code} ${oddsText(r.odds?.[code] ?? 0)}`;
  return [...FINISH.map((x) => o(x.code)), `under ${r.line}x ${oddsText(r.odds?.under ?? 0)}`, o('over')].join(' · ');
};

/** Odds from the sim's field (or a guessed one), your race history and the settings. `start` overrides your grid slot. */
function priced(start?: number) {
  const { config, races } = useCRating.getState();
  let field: Entrant[] = useIracing.getState().field;
  if (start) {
    // put you in that slot; rivals keep their order (unknown slots: by iRating) around you
    const me = field.find((e) => e.me) ?? { ir: 0, start: 0, me: true };
    const rivals = (field.length ? field.filter((e) => !e.me) : Array.from({ length: 15 }, () => ({ ir: 0, start: 0 })))
      .sort((a, b) => (a.start || 999) - (b.start || 999) || b.ir - a.ir);
    rivals.splice(Math.min(start, rivals.length + 1) - 1, 0, me);
    field = rivals.map((e, i) => ({ ...e, start: i + 1 }));
  }
  return price(field, races, config.incidentLine, { margin: config.margin, maxOdds: config.maxOdds });
}

// ---- race rounds ----

export function startRound(key = `manual:${Date.now()}`) {
  const p = priced();
  if (!openRound(key, p.odds, p.info)) return;
  const { config } = useCRating.getState();
  announce(`Bets open for this race · ${gridLine()}`, `🏁 Bets are open! ${gridLine()} · ${oddsLine()} · !${config.cmd.bet} <pick> <amount> · locks at green.`);
}

/** Recalculates the odds (e.g. you fixed the grid slot). Bets already placed keep theirs. */
export function repriceNow(start?: number) {
  const p = priced(start);
  if (!repriceRound(p.odds, p.info)) return;
  announce(`New odds · ${gridLine()}`, `📊 New odds: ${gridLine()} · ${oddsLine()}`);
}

/** Your race, for the DNF and incident odds next time. */
function record(r: Omit<RaceRecord, 'at'>) {
  useCRating.setState((s) => ({ races: [...s.races, { at: Date.now(), ...r }].slice(-50) }));
}

export function lockNow() {
  const r = lockRound();
  if (!r) return;
  const total = r.bets.reduce((a, b) => a + b.amount, 0);
  announce(`Bets locked: ${fmt(total)} from ${new Set(r.bets.map((b) => b.login)).size} viewers`, r.bets.length ? `🔒 Bets locked: ${fmt(total)} on the line. Good luck!` : undefined);
}

export function settleNow(result: Parameters<typeof settleRound>[0], text: string) {
  const s = settleRound(result, text);
  if (s) report(s);
}

export function voidNow(why: string) {
  const s = voidRound(why);
  if (s) announce(`Bets voided (${why}): everyone refunded`, `↩️ Bets voided (${why}). Everyone got their cR back.`);
}

function report(s: Settled) {
  const wins = Object.values(s.result).join(' + ');
  const best = new Map<string, { name: string; profit: number }>();
  for (const w of s.winners) {
    const b = best.get(w.login) ?? { name: w.name, profit: 0 };
    b.profit += w.payout - w.amount;
    best.set(w.login, b);
  }
  const top = [...best.values()].sort((a, b) => b.profit - a.profit).slice(0, 3);
  announce(
    `Bets settled: ${s.text} → ${wins || 'no result'} · ${best.size} winner${best.size === 1 ? '' : 's'}`,
    `🏆 ${s.text}: ${wins} win${top.length ? ` · ${top.map((t) => `${t.name} +${t.profit}`).join(', ')}` : ' · nobody called it'}`,
  );
}

let settling: ReturnType<typeof setTimeout> | null = null;
let lastOfRound: Sim | null = null; // last telemetry seen for the round's race
let goneSince = 0; // the round's race has been missing since (ignores a dropped reading or two)

function onSim(s: Sim) {
  const { config, round } = useCRating.getState();
  if (!on() || !config.iracing) return;
  if (round && s.key === round.key) (lastOfRound = s), (goneSince = 0);
  // The round's race is gone for 10s (left, or the sim closed). Before green: refund. Locked: settle from the last
  // reading (after the flag = finished where you were, before it = did not finish).
  if (round && !round.key.startsWith('manual') && s.key !== round.key) {
    goneSince ||= Date.now();
    const last = lastOfRound;
    if (Date.now() - goneSince < 10_000 || settling) return;
    goneSince = 0;
    if (round.state === 'open' || !last) return voidNow('left the race before the start');
    const done = last.finished || last.state >= STATE.checkered;
    record({ pos: last.position, field: last.field.length || last.fieldSize, start: round.info?.start ?? 0, inc: last.incidents, dnf: !done || last.out });
    return settleNow(
      { finish: finishOutcome(last.position, !done || last.out), incidents: incidentOutcome(last.incidents, round.line) },
      done ? `Finished P${last.position} with ${last.incidents}x` : `Left the race on lap ${last.lap} (${last.incidents}x)`,
    );
  }
  if (!config.autoRounds) return;
  if (!round && s.connected && s.sessionType === 'Race' && s.state >= STATE.getInCar && s.state <= STATE.parade) return startRound(s.key);
  if (round?.state === 'open' && round.key === s.key && s.state >= STATE.racing) return lockNow();
  if (round?.state === 'locked' && round.key === s.key && (s.finished || s.out) && !settling) {
    // a few seconds for positions to settle after the line
    settling = setTimeout(() => {
      settling = null;
      const now = useIracing.getState();
      const r = useCRating.getState().round;
      if (!r || r.key !== now.key) return;
      const out = now.out && !now.finished;
      record({ pos: now.position, field: now.field.length || now.fieldSize, start: r.info?.start ?? 0, inc: now.incidents, dnf: out });
      settleNow(
        { finish: finishOutcome(now.position, out), incidents: incidentOutcome(now.incidents, r.line) },
        out ? `Retired (${now.outReason || 'out'}) with ${now.incidents}x` : `Finished P${now.position} with ${now.incidents}x`,
      );
    }, 4000);
  }
}

/** Starts watch ticks and the iRacing link. Returns stop. */
export function startCRating(): () => void {
  lastTick = Date.now();
  const id = setInterval(watchTick, 30_000);
  const unsub = useIracing.subscribe((s) => onSim(s));
  return () => (clearInterval(id), unsub());
}

/** Pools as "p1 300 (2) · p2-3 1,200 (5)" for the panel. */
export const poolText = () => {
  const r = useCRating.getState().round;
  if (!r) return '';
  const p = pools(r);
  return markets(r.line)
    .map((m) => m.outcomes.filter((o) => p[o.code]).map((o) => `${o.code} ${fmt(p[o.code].cr)} (${p[o.code].n})`).join(' · '))
    .filter(Boolean)
    .join(' | ');
};
