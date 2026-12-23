// cRating in action (your own channel only): watch-time ticks, sub/gift rewards, chat commands, and race rounds
// driven by iRacing (open when qualifying starts, with boosted odds until your first flying lap, or once loaded in; close 5 min after the green with live odds meanwhile, settle when you take the flag or retire).
import './betlog'; // bets log file
import { useCRating, viewer, change, changeMany, fmt, ranking, rankOf, balance, ignored } from './crating';
import { openRound, repriceRound, lockRound, placeBet, settleRound, voidRound, undoResult, redoResult, finishOutcome, crashOutcome, incidentOutcome, winsText, markets, pools, openPicks, FINISH, type Settled } from './bets';
import { price, oddsText, surprise, incidentLine, type Entrant, type RaceRecord } from './odds';
import { useIracing, type Sim } from '../iracing/iracing';
import { STATE } from '../iracing/irsdk';
import { useSession } from '../../session';
import { useStats } from '../stream/stats';
import { useChat } from '../chat/store';
import { helix } from '../../twitch/helix';
import { say } from '../bot/bot';
import { botLogin } from '../bot/account';
import { fire, onFire } from '../triggers/triggers';
import { overlaySend } from '../overlays/bridge';
import { betsView, demoView, RESULT_MS, type DemoStage } from './betsOverlay';
import { create } from 'zustand';
import { msg } from './texts';
import { startWebsiteUpload } from './website';

const mine = () => {
  const { auth, roomId, demo } = useSession.getState();
  return demo || (!!auth && auth.userId === roomId);
};
const on = () => useCRating.getState().config.enabled && mine();
const me = () => useSession.getState().auth?.login ?? useSession.getState().channel;

/** Events-column line + (optionally) a chat message from the bot. */
function announce(text: string, chat?: string) {
  useChat.getState().add({ kind: 'alert', icon: 'race', text });
  if (chat) post(chat);
}
/** A cRating bot post: viewers see it in Twitch chat; your own chat column skips it unless `showPosts` is on. */
const post = (text: string, replyTo?: string) => say(text, replyTo, { hide: !useCRating.getState().config.showPosts });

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

/** Handles cRating commands; true when the message was one. `self` = you, from ChairioChat's own chat box. */
export function handleCRating(m: { login: string; name: string; text: string; badges?: string; id?: string; self?: boolean }): boolean {
  if (!on() || m.text[0] !== '!') return false;
  const { config, rewards } = useCRating.getState();
  const [first, ...args] = m.text.slice(1).trim().split(/\s+/);
  const t = first?.toLowerCase();
  const reply = (s: string) => void (s && post(`@${m.name} ${s}`, m.id)); // '' = that message is switched off
  const c = config.cmd;
  // !cr [name]: a balance
  if (t === c.balance) {
    const who = (args[0] ?? m.login).replace(/^@/, '').toLowerCase();
    const v = useCRating.getState().viewers[who];
    if (who === m.login.toLowerCase() && !ignored(who)) viewer(m.login, m.name);
    const cr = balance(who);
    const n = { cr: fmt(cr), rank: rankOf(who), count: ranking().length, name: v?.name ?? who };
    reply(who === m.login.toLowerCase() ? msg('cr', n) : v ? msg('cr_other', n) : msg('cr_none', n));
    return true;
  }
  if (t === c.top) {
    // one answer every 2 minutes for the whole chat; asking again sooner is ignored
    if (!m.self && Date.now() - lastTop < TOP_COOLDOWN) return true;
    lastTop = Date.now();
    const top = ranking().slice(0, 5);
    const text = top.length ? msg('crtop', { top: top.map((v, i) => `${i + 1}. ${v.name} ${Math.round(v.cr).toLocaleString('en-US')}`).join(' · ') }) : msg('crtop_none');
    if (text) post(text, m.id);
    return true;
  }
  // race bets off: leave !bet to other bots
  if (t === c.bet && config.bets) {
    const round = useCRating.getState().round;
    if (!args.length) {
      reply(betHelp()); // how to bet + the picks, one tiny message (odds and rules are on the overlay)
      return true;
    }
    // one or more "<pick> <amount>" pairs: !bet win 100 under 50 (one reply for all of them)
    const tries = [];
    for (let i = 0; i < args.length; i += 2) tries.push(placeBet(m.login, m.name, args[i], args[i + 1] ?? '', useSession.getState().channel));
    const oks = tries.filter((r) => r.ok);
    const fails = [...new Set(tries.filter((r) => !r.ok && r.text).map((r) => r.text))];
    const ok = oks.length < 2 ? oks[0]?.text ?? ''
      : msg('bet_ok', { amount: oks[0].amount!, pick: [oks[0].pick, ...oks.slice(1).map((r) => `${r.amount} on ${r.pick}`)].join(', '), balance: balance(m.login) });
    reply([config.confirmBets ? ok : '', ...fails].filter(Boolean).join(' · '));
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
    post(r.reply.trim() ? r.reply.replace(/\$\{user\}|\{user\}/g, m.name).replace(/\$\{message\}/g, message) : `@${m.name} redeemed ${r.name}!`, m.id);
    return true;
  }
  return false;
}

const betHelp = () => {
  const { config, round } = useCRating.getState();
  // the picks on offer now, else all of them
  const open = round?.state === 'open' ? openPicks(round) : [];
  const picks = open.length ? open.join(' ') : markets(round?.line ?? 3.5).flatMap((m) => m.outcomes.map((o) => o.code)).join(' ');
  return msg('bet_help', { bet: `!${config.cmd.bet}`, picks, min: config.minBet, max: config.maxBet, close: config.closeAfter });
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

/** Short grid line for the one-row overlay: "P9/16 · SOF 1,744" (live, qualifying or grid slot). */
export const gridShort = () => {
  const i = useCRating.getState().round?.info;
  if (!i) return '';
  const pos = i.pos || i.start;
  return [pos ? `P${pos}/${i.field}` : `${i.field} cars`, `SOF ${i.sof.toLocaleString('en-US')}`].join(' · ');
};

/** "win ×6.5 · top5 ×3.1 … · under 3.5x ×1.8 · over ×1.8": only picks that can be bet on. */
export const oddsLine = () => {
  const r = useCRating.getState().round;
  if (!r) return '';
  return [...FINISH.map((x) => x.code), 'crash', 'under', 'over']
    .filter((c) => r.odds?.[c])
    .map((c) => `${c === 'under' ? `under ${r.line}x` : c} ${oddsText(r.odds[c])}`)
    .join(' · ');
};

/** Odds from the sim's field (or a guessed one), your race history and the settings. Before the green: grid slots
 * (`start` overrides yours). After it: the live order, your incidents so far and the late cut. */
function priced(start?: number, boost = !!useCRating.getState().round?.boost) {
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
  // boosted odds: +earlyBonus on every open pick from the start of qualifying until your first flying lap
  if (boost) for (const k in p.odds) if (p.odds[k]) p.odds[k] = Math.round((p.odds[k] + config.earlyBonus) * 100) / 100;
  if (sim.key !== sim.raceKey) {
    // opened before the race session: qualifying (early odds) or practice (no qualifying in this event)
    if (/qualify/i.test(sim.sessionType)) p.info.qualy = true;
    else p.info.practice = true;
  }
  return { line, ...p };
}

// ---- race rounds ----

/** Opens bets. `boost` = boosted odds until your first flying lap (opened at the start of qualifying). */
export function startRound(key = `manual:${Date.now()}`, boost = false) {
  const { config } = useCRating.getState();
  boost &&= config.earlyBonus > 0;
  const p = priced(undefined, boost);
  if (!openRound(key, p.line, p.odds, p.info, p.dist, { ...(boost ? { boost } : {}), ...(p.info.qualy ? { inQualy: true } : {}) })) return;
  const vars = { grid: gridLine(), odds: oddsLine(), bet: `!${config.cmd.bet}`, close: config.closeAfter, bonus: config.earlyBonus };
  announce(
    `Bets open for this race${p.info.qualy ? ' (qualifying)' : p.info.practice ? ' (no qualifying)' : ''}${boost ? `, boosted odds +${config.earlyBonus} until your first flying lap` : ''} · ${gridLine()}`,
    msg(boost ? 'open_boost' : p.info.practice ? 'open_noqualy' : 'open', vars),
  );
}

/** Your first flying lap in qualifying: boosted odds end. */
export function endBoost(laptime = '') {
  if (!useCRating.getState().round?.boost) return;
  repriceRound(useCRating.getState().round!.odds, useCRating.getState().round!.info, { boost: false });
  repriceNow(undefined, true);
  announce(`First flying lap done${laptime ? ` (${laptime})` : ''}: boosted odds are over`, msg('boost_over', { laptime: laptime || 'no time', grid: gridLine(), odds: oddsLine() }));
}

/** 92.418 → "1:32.418" */
export const lapText = (s: number) => (s > 0 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, '0')}` : '');

/** Recalculates the odds (fixed grid slot, live position). Bets already placed keep theirs. `quiet` = no chat. */
export function repriceNow(start?: number, quiet = false) {
  const p = priced(start);
  // before the green, a corrected slot also becomes the baseline your form is learned against
  if (!repriceRound(p.odds, p.info, useCRating.getState().round?.green ? {} : { dist: p.dist })) return;
  if (!quiet) announce(`New odds · ${gridLine()}`, msg('new_odds', { grid: gridLine(), odds: oddsLine() }));
}

/** Your race, for the DNF, incident and form learning next time (saved when its bets are paid). */
function record(r: { dist?: number[]; info?: { start: number; series?: number } }, s: Sim, dnf: boolean, pos = s.position): RaceRecord {
  const crash = dnf || s.meatball;
  const z = dnf ? undefined : surprise(r.dist ?? [], pos);
  const series = r.info?.series || s.series;
  return { at: Date.now(), pos, field: s.field.length || s.fieldSize, start: r.info?.start ?? 0, inc: s.incidents, dnf, crash, ...(z !== undefined && { z }), ...(series && { series }) };
}

export function lockNow() {
  const r = lockRound();
  if (!r) return;
  const total = r.bets.reduce((a, b) => a + b.amount, 0);
  announce(`Bets closed: ${fmt(total)} from ${new Set(r.bets.map((b) => b.login)).size} viewers`, r.bets.length ? msg('closed', { total: fmt(total), people: new Set(r.bets.map((b) => b.login)).size }) : undefined);
}

let closedKey = ''; // the event whose bets were settled or voided: never reopened

/** `race` = the race record saved for this result (undo removes it again). */
export function settleNow(result: Parameters<typeof settleRound>[0], text: string, race?: RaceRecord) {
  closedKey = useCRating.getState().round?.key ?? closedKey;
  const s = settleRound(result, text);
  if (!s) return;
  // kept long enough to have a few races per series
  if (race) useCRating.setState((st) => ({ last: { ...s, race }, races: [...st.races, race].slice(-300) }));
  report(s);
}

/** Undo the last bet result: payouts/refunds taken back, its round back (locked) to settle again by hand. */
export function undoNow() {
  const s = undoResult();
  if (!s) return;
  announce(
    `Bet result undone (${s.voided ? 'refund' : s.text}): payouts taken back, bets back to settle`,
    s.voided ? msg('undo_refund') : msg('undo', { result: s.text }),
  );
}

/** Redo the undone result: the same payouts again. */
export function redoNow() {
  const s = redoResult();
  if (!s) return;
  if (s.voided) announce(`Bet refund restored (${s.text})`, msg('voided', { why: s.text }));
  else report(s);
}

export function voidNow(why: string) {
  closedKey = useCRating.getState().round?.key ?? closedKey;
  const s = voidRound(why);
  if (s) announce(`Bets voided (${why}): everyone refunded`, msg('voided', { why }));
}

function report(s: Settled) {
  const wins = winsText(s.result);
  const best = new Map<string, { name: string; profit: number }>();
  for (const w of s.winners) {
    const b = best.get(w.login) ?? { name: w.name, profit: 0 };
    b.profit += w.payout - w.amount;
    best.set(w.login, b);
  }
  const top = [...best.values()].sort((a, b) => b.profit - a.profit).slice(0, 3);
  announce(
    `Bets settled: ${s.text} → ${wins || 'no result'} · ${best.size} winner${best.size === 1 ? '' : 's'}`,
    top.length ? msg('result', { result: s.text, wins, winners: top.map((t) => `${t.name} +${t.profit}`).join(', ') }) : msg('result_none', { result: s.text, wins }),
  );
}

let doneFor = ''; // round key you were seen finished/out in
let doneAt = 0; // when
let doneLap = 0; // your lap count at the flag: iRacing's results must reach it
let livePos = 0; // live timing's class position at the flag (can be wrong right after it)

/** Unsure about the result: bets wait, the panel opens with the suggestion, you settle (or official results do). */
function askToSettle(result: Parameters<typeof settleRound>[0], text: string, why: string, race?: RaceRecord) {
  const r = useCRating.getState().round;
  if (!r || r.pending) return;
  useCRating.setState({ round: { ...r, pending: { result, text, why, race } } });
  announce(`⚠️ Check the race result before bets pay out: ${why}. Suggested: ${text} → ${winsText(result) || 'nothing'}. Settle it in the cRating panel.`, msg('result_wait'));
  useSession.setState({ panel: 'crating' });
}

/** Pays from iRacing's results once they count your finish and agree with live timing; official results always win.
 * Results missing or disagreeing: asks you. `gone` = you left the session (no newer readings coming). */
function settleFinish(round: NonNullable<ReturnType<typeof useCRating.getState>['round']>, s: Sim, gone: boolean) {
  if (doneFor !== round.key) (doneFor = round.key), (doneAt = Date.now()), (doneLap = s.lap), (livePos = s.position);
  const out = s.out && !s.finished;
  const r = s.result;
  const counted = !!r && r.pos > 0 && (out ? r.out : r.laps >= doneLap);
  const outcome = (pos: number) => ({ finish: finishOutcome(pos, out), crash: crashOutcome(out || s.meatball), incidents: incidentOutcome(s.incidents, round.line) });
  const text = (pos: number) => (out ? `Retired (${s.outReason || 'out'}) with ${s.incidents}x` : `Finished P${pos} with ${s.incidents}x`) + (s.meatball ? ' after a meatball flag' : '');
  const pay = (pos: number) => settleNow(outcome(pos), text(pos), record(round, s, out, pos));
  if (counted && s.official) return pay(r!.pos);
  if (round.pending) return;
  // agreeing results still wait 10 s after you cross the line (1 s in demo), in case iRacing corrects them
  if (counted && finishOutcome(r!.pos, out) === finishOutcome(livePos, out)) return void ((gone || Date.now() - doneAt >= minute() / 6) && pay(r!.pos));
  if (counted) return askToSettle(outcome(r!.pos), text(r!.pos), `iRacing's results say P${r!.pos} but live timing said P${livePos}`, record(round, s, out, r!.pos));
  if (gone || Date.now() - doneAt > minute())
    askToSettle(outcome(livePos), text(livePos), gone ? `you left before iRacing posted your result (live timing said P${livePos})` : `iRacing hasn't posted your result yet (live timing says P${livePos})`, record(round, s, out, livePos));
}
let lastOfRound: Sim | null = null; // last telemetry seen for the round's race
let goneSince = 0; // the round's race has been missing since (ignores a dropped reading or two)
let priceAt = 0; // last live reprice
let pricedOn = ''; // position:incidents it was for
let warned = ''; // round key the "closing in 1 minute" message went out for
let gridSet = ''; // round key the "grid is set" message went out for
let startSeen = 0; // your grid slot the odds were last made for (qualifying results move it)

function onSim(s: Sim) {
  const { config, round } = useCRating.getState();
  // bets off, or a round brought back by undo (settled by hand only): nothing automatic
  if (!on() || !config.iracing || !config.bets || round?.restored) return;
  if (round && s.key === round.key) lastOfRound = s;
  if (round && s.raceKey === round.key) goneSince = 0;
  // The round's event is gone for 10s (left, or the sim closed). Before green: refund. Left before taking the flag:
  // did not finish. After the flag: iRacing's last results if they counted your finish, else you're asked.
  // Qualifying belongs to the race.
  if (round && !round.key.startsWith('manual') && s.raceKey !== round.key) {
    goneSince ||= Date.now();
    const last = lastOfRound;
    if (Date.now() - goneSince < 10_000 || round.pending) return;
    goneSince = 0;
    if (!round.green || !last) return voidNow('left the race before the start');
    if (last.finished || last.out) return settleFinish(round, last, true);
    return settleNow(
      { finish: finishOutcome(last.position, true), crash: crashOutcome(true), incidents: incidentOutcome(last.incidents, round.line) },
      `Left the race on lap ${last.lap} (${last.incidents}x)` + (last.meatball ? ' after a meatball flag' : ''),
      record(round, last, true),
    );
  }
  if (!config.autoRounds) return;
  const qualy = /qualify/i.test(s.sessionType) && s.key !== s.raceKey;
  // Open when qualifying starts (boosted odds until your first flying lap). An event without qualifying opens as soon as
  // you're loaded in (driver and field known): in practice before the race, or in the race session before the green.
  const loaded = !!s.driver && s.field.length > 0;
  const noQualy = !qualy && !s.qualyAhead && loaded && (s.key !== s.raceKey || (s.sessionType === 'Race' && s.state <= STATE.parade));
  if (!round && s.connected && s.raceKey !== closedKey && (qualy || noQualy)) {
    startSeen = s.field.find((e) => e.me)?.start ?? 0;
    // opened after your first flying lap (app started late): no boost
    return startRound(s.raceKey, qualy && !s.flying);
  }
  // Before the green: the first flying lap ends the boost, qualifying results move your slot, the race grid is set.
  if (round?.state === 'open' && !round.green && s.raceKey === round.key) {
    const slot = s.field.find((e) => e.me)?.start ?? 0;
    if (round.boost && s.key !== round.key && s.flying) {
      startSeen = slot;
      return endBoost(lapText(s.flying));
    }
    if (s.key === round.key && (round.info?.qualy || round.info?.practice) && gridSet !== round.key) {
      gridSet = round.key;
      startSeen = slot;
      // qualifying ended without a flying lap: the boost ends with it
      if (round.boost) repriceRound(round.odds, round.info, { boost: false });
      repriceNow(undefined, true);
      return announce(`Grid set · ${gridLine()}`, msg('grid_set', { grid: gridLine(), odds: oddsLine() }));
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
        msg('green', { close: config.closeAfter, odds: oddsLine() }),
      );
      return;
    }
    const min = raceMinutes(round);
    if (min >= config.closeAfter || s.finished || s.out || s.state >= STATE.checkered) return lockNow();
    if (config.closeAfter > 1.5 && min >= config.closeAfter - 1 && warned !== round.key) {
      warned = round.key;
      announce('Bets close in 1 minute', msg('closing', { grid: gridLine(), odds: oddsLine() }));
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
  if (round?.state === 'locked' && round.key === s.key && (s.finished || s.out)) settleFinish(round, s, false);
}

// ---- OBS "bets" overlay ----

let hideResult: ReturnType<typeof setTimeout> | undefined;
/** Overlay test: sample data sent to the real bets overlay instead of the round ('' = off; never saved). */
export const useOverlayDemo = create<{ stage: DemoStage | '' }>(() => ({ stage: '' }));
useOverlayDemo.subscribe(() => sendBets());
setInterval(() => useOverlayDemo.getState().stage && sendBets(), 30_000); // keeps the sample result (shown for a minute) up

function sendBets() {
  const { round, last, config } = useCRating.getState();
  const demo = useOverlayDemo.getState().stage;
  if (demo) return void overlaySend('bets', demoView(demo, `!${config.cmd.bet}`), true);
  const closesAt = round?.green ? round.green + config.closeAfter * minute() : null;
  overlaySend('bets', betsView(round, last, { grid: gridLine(), gridShort: gridShort(), closesAt, command: `!${config.cmd.bet}`, bonus: config.earlyBonus }), true);
  clearTimeout(hideResult);
  if (!round && last && Date.now() - last.at < RESULT_MS) hideResult = setTimeout(sendBets, last.at + RESULT_MS - Date.now() + 100);
}

/** Starts watch ticks, the iRacing link and the bets overlay. Returns stop. */
export function startCRating(): () => void {
  lastTick = Date.now();
  const id = setInterval(watchTick, 30_000);
  const unsub = useIracing.subscribe((s) => onSim(s));
  const unsubBets = useCRating.subscribe((s, p) => void ((s.round !== p.round || s.last !== p.last) && sendBets()));
  const stopUpload = startWebsiteUpload();
  sendBets();
  return () => (clearInterval(id), unsub(), unsubBets(), stopUpload(), clearTimeout(hideResult), overlaySend('bets', { state: 'none' }, true));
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
