// cRating in action (your own channel only): watch-time ticks, sub/gift rewards, chat commands, and race rounds
// driven by iRacing (open when qualifying starts, with early odds, or at gridding; close 5 min after the green with live odds meanwhile, settle when you take the flag or retire).
import { useCRating, viewer, change, changeMany, fmt, ranking, rankOf, balance, ignored } from './crating';
import { openRound, repriceRound, lockRound, placeBet, settleRound, voidRound, undoResult, redoResult, finishOutcome, incidentOutcome, markets, pools, FINISH, type Settled } from './bets';
import { price, oddsText, surprise, incidentLine, type Entrant, type RaceRecord } from './odds';
import { useIracing, type Sim } from '../iracing/iracing';
import { STATE } from '../iracing/irsdk';
import { useSession } from '../../session';
import { useStats } from '../stream/stats';
import { useChat } from '../chat/store';
import { helix } from '../../twitch/helix';
import { say } from '../bot/bot';
import { botLogin } from '../bot/account';
import { whisper } from '../bot/whisper';
import { fire, onFire } from '../triggers/triggers';
import { overlaySend } from '../overlays/bridge';
import { betsView, RESULT_MS } from './betsOverlay';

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

/** Someone got a gifted sub (every one of a gift bomb too), called from alerts.ts. */
export function giftReceived(login: string, name: string, tier = 'Tier 1') {
  if (!on() || !login || ignored(login, [me(), botLogin() ?? ''])) return;
  const { config } = useCRating.getState();
  change(login, name || login, config.giftee * (TIER[tier] ?? 1), `got a gifted sub (${tier})`);
}

// ---- chat commands ----

const lastRedeem = new Map<string, number>();
let lastTop = 0; // !crtop: one answer per TOP_COOLDOWN for the whole chat
export const TOP_COOLDOWN = 120_000;

/** Answers in a whisper (demo, or you from your own chat box: an events line). If Twitch refuses, it goes to chat. */
function tell(m: { login: string; name: string; id?: string; self?: boolean }, text: string) {
  const { demo } = useSession.getState();
  if (demo || m.self) return void useChat.getState().add({ kind: 'alert', icon: 'race', text: `🤫 Whisper to ${m.name}: ${text}` });
  whisper(m.login, text).catch((e) => {
    useChat.getState().add({ kind: 'alert', icon: 'race', text: `Whisper to ${m.name} failed (${e.message}): answered in chat instead` });
    say(`@${m.name} ${text}`, m.id);
  });
}

/** Handles cRating commands; true when the message was one. `self` = you, from ChairioChat's own chat box. */
export function handleCRating(m: { login: string; name: string; text: string; badges?: string; id?: string; self?: boolean }): boolean {
  if (!on() || m.text[0] !== '!') return false;
  const { config, rewards } = useCRating.getState();
  const [first, ...args] = m.text.slice(1).trim().split(/\s+/);
  const t = first?.toLowerCase();
  const reply = (s: string) => void say(`@${m.name} ${s}`, m.id);
  const c = config.cmd;
  // !cr [name]: a balance, answered in a whisper
  if (t === c.balance) {
    const who = (args[0] ?? m.login).replace(/^@/, '').toLowerCase();
    const v = useCRating.getState().viewers[who];
    if (who === m.login.toLowerCase() && !ignored(who)) viewer(m.login, m.name);
    const cr = balance(who);
    tell(m, v || who === m.login.toLowerCase() ? `${who === m.login.toLowerCase() ? 'You have' : `${v?.name ?? who} has`} ${fmt(cr)} (#${rankOf(who)} of ${ranking().length}).` : `${who} has no cRating yet.`);
    return true;
  }
  if (t === c.top) {
    // one answer every 2 minutes for the whole chat; asking again sooner is ignored
    if (!m.self && Date.now() - lastTop < TOP_COOLDOWN) return true;
    lastTop = Date.now();
    const top = ranking().slice(0, 5);
    say(top.length ? `🏆 Top cRating: ${top.map((v, i) => `${i + 1}. ${v.name} ${fmt(v.cr)}`).join(' · ')}` : 'Nobody has cRating yet.', m.id);
    return true;
  }
  // race bets off: leave !bet and !odds to other bots
  if (t === c.bet && config.bets) {
    const round = useCRating.getState().round;
    if (!args.length) {
      reply(round?.state === 'open' ? betHelp() : round ? 'bets are closed for this race.' : 'no bets are open right now.');
      return true;
    }
    const r = placeBet(m.login, m.name, args[0], args[1] ?? '', useSession.getState().channel);
    if (!r.ok || config.confirmBets) reply(r.text);
    return true;
  }
  if (t === c.odds && config.bets) {
    const round = useCRating.getState().round;
    tell(m, round?.state === 'open' ? `${gridLine()} · ${oddsLine()}` : round ? 'Bets are closed for this race.' : 'No bets are open right now.');
    return true;
  }
  // rewards off: !rewards and !redeem are left to other bots
  if (!config.redeemOn && (t === c.rewards || t === c.redeem)) return false;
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

/** Race minutes run 10× faster in the demo race. */
const minute = () => (useIracing.getState().source === 'demo' ? 6_000 : 60_000);
/** Minutes since the green flag (0 before it). */
const raceMinutes = (r = useCRating.getState().round) => (r?.green ? (Date.now() - r.green) / minute() : 0);
const clockText = (min: number) => `${Math.floor(min)}:${String(Math.floor((min % 1) * 60)).padStart(2, '0')}`;

/** "Start P14/20 · SOF 1,450 · you 2,100", or "P9/20 at 2:10 · …" once the race is on. */
export const gridLine = () => {
  const r = useCRating.getState().round;
  const i = r?.info;
  if (!i) return '';
  const where = i.pos ? `P${i.pos}/${i.field} at ${clockText(i.minutes ?? 0)}` : i.qualy && i.start ? `Qualifying: P${i.start}/${i.field} so far` : i.start ? `Start P${i.start}/${i.field}` : `${i.field} cars`;
  return [where, `SOF ${i.sof.toLocaleString('en-US')}`, `you ${i.ir.toLocaleString('en-US')}`].join(' · ');
};

/** "win ×6.5 · top5 ×3.1 … · under 4x ×1.8 · over ×1.8" */
export const oddsLine = () => {
  const r = useCRating.getState().round;
  if (!r) return '';
  const o = (code: string) => `${code} ${oddsText(r.odds?.[code] ?? 0)}`;
  return [...FINISH.map((x) => o(x.code)), `under ${r.line}x ${oddsText(r.odds?.under ?? 0)}`, o('over')].join(' · ');
};

/** Odds from the sim's field (or a guessed one), your race history and the settings. Before the green: grid slots
 * (`start` overrides yours). After it: the live order, your incidents so far and the late cut. */
function priced(start?: number, early?: number) {
  const { config, races, round } = useCRating.getState();
  const sim = useIracing.getState();
  let field: Entrant[] = sim.field;
  if (start) {
    // put you in that slot; rivals keep their order (unknown slots: by iRating) around you
    const me = field.find((e) => e.me) ?? { ir: 0, start: 0, me: true };
    const rivals = (field.length ? field.filter((e) => !e.me) : Array.from({ length: 15 }, () => ({ ir: 0, start: 0 })))
      .sort((a, b) => (a.start || 999) - (b.start || 999) || b.ir - a.ir);
    rivals.splice(Math.min(start, rivals.length + 1) - 1, 0, me);
    field = rivals.map((e, i) => ({ ...e, start: i + 1 }));
  }
  // the incident line is set when bets open and kept for the race
  const series = round ? round.info?.series : sim.series;
  const line = round?.line ?? incidentLine(races, config.incidentLine, series);
  const live = round?.green && round.key === sim.key ? { minutes: raceMinutes(round), incidents: sim.incidents } : undefined;
  const p = price(field, races, line, config, live, series);
  // early odds: +earlyBonus on every open pick for the first minutes of qualifying
  if (Date.now() < (early ?? round?.early ?? 0)) for (const k in p.odds) if (p.odds[k]) p.odds[k] = Math.round((p.odds[k] + config.earlyBonus) * 100) / 100;
  if (sim.key !== sim.raceKey) {
    // opened before the race session: qualifying (early odds) or practice (no qualifying in this event)
    if (/qualify/i.test(sim.sessionType)) p.info.qualy = true;
    else p.info.practice = true;
  }
  return { line, ...p };
}

// ---- race rounds ----

/** Opens bets. `early` = when the early-odds bonus ends (opened at the start of qualifying). */
export function startRound(key = `manual:${Date.now()}`, early?: number) {
  const p = priced(undefined, early);
  if (!openRound(key, p.line, p.odds, p.info, p.dist, early ? { early } : {})) return;
  const { config } = useCRating.getState();
  const left = early ? Math.round((early - Date.now()) / minute()) : 0;
  announce(
    `Bets open for this race${p.info.qualy ? ' (qualifying)' : p.info.practice ? ' (no qualifying)' : ''} · ${gridLine()}`,
    p.info.qualy
      ? `🏁 Bets are open for the race! ${left > 0 ? `Early odds: +${config.earlyBonus} on every pick for the first ${left} min of qualifying. ` : ''}${gridLine()} · ${oddsLine()} · !${config.cmd.bet} <pick> <amount> · open until ${config.closeAfter} min into the race.`
      : p.info.practice
        ? `🏁 Bets are open for the race! No qualifying, so the grid goes by iRating: ${gridLine()} · ${oddsLine()} · !${config.cmd.bet} <pick> <amount> · open until ${config.closeAfter} min into the race.`
        : `🏁 Bets are open! ${gridLine()} · ${oddsLine()} · !${config.cmd.bet} <pick> <amount> · open until ${config.closeAfter} min into the race, odds drop as it goes.`,
  );
}

/** Recalculates the odds (fixed grid slot, live position). Bets already placed keep theirs. `quiet` = no chat. */
export function repriceNow(start?: number, quiet = false) {
  const p = priced(start);
  // before the green, a corrected slot also becomes the baseline your form is learned against
  if (!repriceRound(p.odds, p.info, useCRating.getState().round?.green ? {} : { dist: p.dist })) return;
  if (!quiet) announce(`New odds · ${gridLine()}`, `📊 New odds: ${gridLine()} · ${oddsLine()}`);
}

/** Your race, for the DNF, incident and form learning next time. */
function record(r: { dist?: number[]; info?: { start: number; series?: number } }, s: Sim, dnf: boolean): RaceRecord {
  const z = dnf ? undefined : surprise(r.dist ?? [], s.position);
  const series = r.info?.series || s.series;
  const rec: RaceRecord = { at: Date.now(), pos: s.position, field: s.field.length || s.fieldSize, start: r.info?.start ?? 0, inc: s.incidents, dnf, ...(z !== undefined && { z }), ...(series && { series }) };
  // kept long enough to have a few races per series
  useCRating.setState((st) => ({ races: [...st.races, rec].slice(-300) }));
  return rec;
}

export function lockNow() {
  const r = lockRound();
  if (!r) return;
  const total = r.bets.reduce((a, b) => a + b.amount, 0);
  announce(`Bets closed: ${fmt(total)} from ${new Set(r.bets.map((b) => b.login)).size} viewers`, r.bets.length ? `🔒 Bets closed: ${fmt(total)} on the line. Good luck!` : undefined);
}

let closedKey = ''; // the event whose bets were settled or voided: never reopened

/** `race` = the race record saved for this result (undo removes it again). */
export function settleNow(result: Parameters<typeof settleRound>[0], text: string, race?: RaceRecord) {
  closedKey = useCRating.getState().round?.key ?? closedKey;
  const s = settleRound(result, text);
  if (!s) return;
  if (race) useCRating.setState({ last: { ...s, race } });
  report(s);
}

/** Undo the last bet result: payouts/refunds taken back, its round back (locked) to settle again by hand. */
export function undoNow() {
  const s = undoResult();
  if (!s) return;
  announce(
    `Bet result undone (${s.voided ? 'refund' : s.text}): payouts taken back, bets back to settle`,
    s.voided ? `↩️ Correction: that refund is undone, the bets are back on and will be settled again.` : `↩️ Correction: the bet result (${s.text}) is undone and payouts were taken back. Bets will be settled again.`,
  );
}

/** Redo the undone result: the same payouts again. */
export function redoNow() {
  const s = redoResult();
  if (!s) return;
  if (s.voided) announce(`Bet refund restored (${s.text})`, `↩️ Bets voided (${s.text}). Everyone got their cR back.`);
  else report(s);
}

export function voidNow(why: string) {
  closedKey = useCRating.getState().round?.key ?? closedKey;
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
let priceAt = 0; // last live reprice
let pricedOn = ''; // position:incidents it was for
let warned = ''; // round key the "closing in 1 minute" message went out for
let earlyOver = ''; // round key the "early odds are over" message went out for
let gridSet = ''; // round key the "grid is set" message went out for
let startSeen = 0; // your grid slot the odds were last made for (qualifying results move it)

function onSim(s: Sim) {
  const { config, round } = useCRating.getState();
  // bets off, or a round brought back by undo (settled by hand only): nothing automatic
  if (!on() || !config.iracing || !config.bets || round?.restored) return;
  if (round && s.key === round.key) lastOfRound = s;
  if (round && s.raceKey === round.key) goneSince = 0;
  // The round's event is gone for 10s (left, or the sim closed). Before green: refund. After: settle from the last
  // reading (after the flag = finished where you were, before it = did not finish). Qualifying belongs to the race.
  if (round && !round.key.startsWith('manual') && s.raceKey !== round.key) {
    goneSince ||= Date.now();
    const last = lastOfRound;
    if (Date.now() - goneSince < 10_000 || settling) return;
    goneSince = 0;
    if (!round.green || !last) return voidNow('left the race before the start');
    const done = last.finished || last.state >= STATE.checkered;
    const rec = record(round, last, !done || last.out);
    return settleNow(
      { finish: finishOutcome(last.position, !done || last.out), incidents: incidentOutcome(last.incidents, round.line) },
      done ? `Finished P${last.position} with ${last.incidents}x` : `Left the race on lap ${last.lap} (${last.incidents}x)`,
      rec,
    );
  }
  if (!config.autoRounds) return;
  const qualy = /qualify/i.test(s.sessionType) && s.key !== s.raceKey;
  // Open when qualifying starts (early odds for its first minutes). An event without qualifying opens as soon as
  // you're loaded in (driver and field known): in practice before the race, or in the race session before the green.
  const loaded = !!s.driver && s.field.length > 0;
  const noQualy = !qualy && !s.qualyAhead && loaded && (s.key !== s.raceKey || (s.sessionType === 'Race' && s.state <= STATE.parade));
  if (!round && s.connected && s.raceKey !== closedKey && (qualy || noQualy)) {
    const early = qualy ? Date.now() - (s.sessionTime / 60) * minute() + config.earlyMinutes * minute() : 0;
    startSeen = s.field.find((e) => e.me)?.start ?? 0;
    return startRound(s.raceKey, early > Date.now() ? early : undefined);
  }
  // Before the green: early odds end, qualifying results move your slot, the race grid is set.
  if (round?.state === 'open' && !round.green && s.raceKey === round.key) {
    const slot = s.field.find((e) => e.me)?.start ?? 0;
    if (round.early && Date.now() >= round.early && earlyOver !== round.key) {
      earlyOver = round.key;
      startSeen = slot;
      repriceNow(undefined, true);
      return announce('Early odds are over', `⏱ Early odds are over. Odds now: ${gridLine()} · ${oddsLine()}`);
    }
    if (s.key === round.key && (round.info?.qualy || round.info?.practice) && gridSet !== round.key) {
      gridSet = round.key;
      startSeen = slot;
      repriceNow(undefined, true);
      return announce(`Grid set · ${gridLine()}`, `📋 Grid set: ${gridLine()} · ${oddsLine()}`);
    }
    if (slot !== startSeen && Date.now() - priceAt > 10_000) {
      startSeen = slot;
      priceAt = Date.now();
      repriceNow(undefined, true);
    }
  }
  if (round?.state === 'open' && round.key === s.key && s.state >= STATE.racing) {
    // The clock starts at the green flag: gridding and pace laps don't count.
    if (!round.green) {
      repriceRound(round.odds, round.info, { green: Date.now() });
      repriceNow(undefined, true);
      pricedOn = `${s.position}:${s.incidents}`;
      priceAt = Date.now();
      announce(
        `Green flag: bets close in ${config.closeAfter} min`,
        `🟢 Green flag! Bets stay open for ${config.closeAfter} more minutes. Odds now follow my position and drop the longer you wait: ${oddsLine()}`,
      );
      return;
    }
    const min = raceMinutes(round);
    if (min >= config.closeAfter || s.finished || s.out || s.state >= STATE.checkered) return lockNow();
    if (config.closeAfter > 1.5 && min >= config.closeAfter - 1 && warned !== round.key) {
      warned = round.key;
      announce('Bets close in 1 minute', `⏳ Bets close in 1 minute: ${gridLine()} · ${oddsLine()}`);
    }
    // New odds when the position or incidents change, and every 15s for the late cut.
    const now = `${s.position}:${s.incidents}`;
    if ((now !== pricedOn && Date.now() - priceAt > 2000) || Date.now() - priceAt > 15_000) {
      pricedOn = now;
      priceAt = Date.now();
      repriceNow(undefined, true);
    }
    return;
  }
  if (round?.state === 'locked' && round.key === s.key && (s.finished || s.out) && !settling) {
    // a few seconds for positions to settle after the line
    settling = setTimeout(() => {
      settling = null;
      const now = useIracing.getState();
      const r = useCRating.getState().round;
      if (!r || r.key !== now.key || r.restored) return;
      const out = now.out && !now.finished;
      const rec = record(r, now, out);
      settleNow(
        { finish: finishOutcome(now.position, out), incidents: incidentOutcome(now.incidents, r.line) },
        out ? `Retired (${now.outReason || 'out'}) with ${now.incidents}x` : `Finished P${now.position} with ${now.incidents}x`,
        rec,
      );
    }, 4000);
  }
}

// ---- OBS "bets" overlay ----

let hideResult: ReturnType<typeof setTimeout> | undefined;
function sendBets() {
  const { round, last, config } = useCRating.getState();
  const closesAt = round?.green ? round.green + config.closeAfter * minute() : null;
  overlaySend('bets', betsView(round, last, { grid: gridLine(), closesAt, command: `!${config.cmd.bet}`, bonus: config.earlyBonus }), true);
  clearTimeout(hideResult);
  if (!round && last && Date.now() - last.at < RESULT_MS) hideResult = setTimeout(sendBets, last.at + RESULT_MS - Date.now() + 100);
}

/** Starts watch ticks, the iRacing link and the bets overlay. Returns stop. */
export function startCRating(): () => void {
  lastTick = Date.now();
  const id = setInterval(watchTick, 30_000);
  const unsub = useIracing.subscribe((s) => onSim(s));
  const unsubBets = useCRating.subscribe((s, p) => void ((s.round !== p.round || s.last !== p.last) && sendBets()));
  sendBets();
  return () => (clearInterval(id), unsub(), unsubBets(), clearTimeout(hideResult), overlaySend('bets', { state: 'none' }, true));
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
