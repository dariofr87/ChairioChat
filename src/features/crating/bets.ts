// Race bets: one round per race with three markets (finish position, crash, incidents over/under). Fixed odds set when
// bets open (odds.ts: grid slot + iRating against the field, your crash/incident history); a bet is final once placed
// and keeps its odds. Winners get stake × odds, losers' stakes are removed. The house margin, maxOdds and maxBet keep
// it from inflating.
import { useCRating, change, changeMany, balance, viewer } from './crating';
import type { OddsInfo, RaceRecord } from './odds';
import { msg } from './texts';

export type Outcome = { code: string; label: string };
export type Market = { id: 'finish' | 'crash' | 'incidents'; title: string; outcomes: Outcome[] };
export type Bet = { login: string; name: string; market: Market['id']; outcome: string; amount: number; odds: number };
export type Round = {
  key: string; state: 'open' | 'locked'; opened: number; locked?: number; line: number; bets: Bet[]; odds: Record<string, number>; info?: OddsInfo;
  green?: number; // when the race went green (bets stay open closeAfter minutes past it)
  dist?: number[]; // expected finish spread when bets opened, to learn your form from the result
  restored?: boolean; // brought back by undoing its result: only settled by hand
  pending?: { result: Partial<Record<Market['id'], string>>; text: string; why: string; race?: RaceRecord }; // result unsure: waits for you (or official results)
  boost?: boolean; // boosted odds (+earlyBonus): from the start of qualifying until your first flying lap
  inQualy?: boolean; // opened in qualifying (else when you loaded in, with no qualifying)
};
export type Winner = { login: string; name: string; market: Market['id']; amount: number; payout: number };
export type Settled = {
  at: number; result: Partial<Record<Market['id'], string>>; text: string; winners: Winner[]; burned: number; minted: number; voided?: boolean;
  round?: Round; // the round as it was, so the result can be undone
  paid?: { login: string; name: string; delta: number }[]; // every payout and refund it made
  race?: RaceRecord; // the race it saved for the odds, removed on undo
  undone?: boolean; // undone: the round is back (locked) and redo puts the result back
};

export const FINISH: Outcome[] = [
  { code: 'win', label: 'Win' },
  { code: 'top5', label: 'P2–P5' },
  { code: 'top10', label: 'P6–P10' },
  { code: 'top20', label: 'P11–P20' },
  { code: 'top30', label: 'P21–P30' },
];
export const CRASH: Outcome[] = [{ code: 'crash', label: 'Meatball flag or does not finish' }];
export const markets = (line: number): Market[] => [
  { id: 'finish', title: 'Finish (class position)', outcomes: FINISH },
  { id: 'crash', title: 'Crash', outcomes: CRASH },
  { id: 'incidents', title: `Incidents (line ${line}x)`, outcomes: [{ code: 'under', label: `${Math.floor(line)}x or fewer` }, { code: 'over', label: `${Math.ceil(line)}x or more` }] },
];

/** The winning finish pick; not finishing ('none') or P31 or worse ('p31+') wins no finish pick. */
export const finishOutcome = (position: number, out: boolean) =>
  out || position < 1 ? 'none' : position === 1 ? 'win' : position <= 5 ? 'top5' : position <= 10 ? 'top10' : position <= 20 ? 'top20' : position <= 30 ? 'top30' : 'p31+';
/** Crash wins with a meatball (repair) flag in the race or when you don't finish it. */
export const crashOutcome = (crashed: boolean) => (crashed ? 'crash' : 'none');
/** The winning picks, for messages ('none' = nothing won in that market). */
export const winsText = (result: Partial<Record<Market['id'], string>>) => Object.values(result).filter((v) => v && v !== 'none').join(' + ');
export const incidentOutcome = (incidents: number, line: number) => (incidents < line ? 'under' : 'over');

const ALIASES: Record<string, string> = {
  win: 'win', p1: 'win', top5: 'top5', t5: 'top5', top10: 'top10', t10: 'top10', top20: 'top20', t20: 'top20', top30: 'top30', t30: 'top30',
  crash: 'crash', dnf: 'crash', meatball: 'crash', under: 'under', over: 'over',
};
export const marketOf = (code: string): Market['id'] | undefined =>
  FINISH.some((o) => o.code === code) ? 'finish' : code === 'crash' ? 'crash' : code === 'under' || code === 'over' ? 'incidents' : undefined;

/** Pure payout math for one market: winners get stake × the odds they bet at, losing stakes are removed. */
export function payouts(bets: Bet[], winning: string | undefined) {
  const winners: Winner[] = bets
    .filter((b) => b.outcome === winning)
    .map((b) => ({ login: b.login, name: b.name, market: b.market, amount: b.amount, payout: Math.floor(b.amount * (b.odds || 1)) }));
  const lost = bets.filter((b) => b.outcome !== winning).reduce((a, b) => a + b.amount, 0);
  return { winners, burned: lost, minted: winners.reduce((a, w) => a + w.payout - w.amount, 0) };
}

const st = () => useCRating.getState();

export function openRound(key: string, line: number, odds: Record<string, number>, info?: OddsInfo, dist?: number[], extra: Partial<Round> = {}) {
  const { round } = st();
  if (round) return null;
  const r: Round = { key, state: 'open', opened: Date.now(), line, bets: [], odds, info, dist, ...extra };
  useCRating.setState({ round: r });
  return r;
}

/** New odds while bets are open (corrected grid slot, live position). Bets already placed keep theirs. */
export function repriceRound(odds: Record<string, number>, info?: OddsInfo, extra: Partial<Round> = {}) {
  const { round } = st();
  if (round?.state !== 'open') return null;
  const r = { ...round, odds, info, ...extra };
  useCRating.setState({ round: r });
  return r;
}

export function lockRound() {
  const { round } = st();
  if (round?.state !== 'open') return null;
  const r = { ...round, state: 'locked' as const, locked: Date.now() };
  useCRating.setState({ round: r });
  return r;
}

/** Picks that can be bet on right now (closed ones left out). */
export const openPicks = (round: Round) => markets(round.line).flatMap((m) => m.outcomes.map((o) => o.code)).filter((c) => round.odds?.[c]);

/** Why a pick has no odds, for the chat reply. */
export function closedWhy(round: Round, code: string) {
  const field = round.info?.field ?? 0;
  const top = /^top(\d+)$/.exec(code);
  if (top && field && field < Number(top[1])) return `${code} needs at least ${top[1]} cars in the class; this race has ${field}.`;
  const inc = round.info?.incidents ?? 0;
  if ((code === 'under' || code === 'over') && inc > round.line) return `incidents are already at ${inc}x, over the ${round.line}x line.`;
  return `${code} isn't offered for this race.`;
}

/** Places a viewer's bet: one per market, final once placed. Returns an error message, or the confirmation. */
export function placeBet(login: string, name: string, code: string, amountArg: string, broadcaster: string): { ok: boolean; text: string } {
  const { round, config } = st();
  const c = ALIASES[code.toLowerCase()];
  const market = c && marketOf(c);
  if (!round || round.state !== 'open') return { ok: false, text: msg(round ? 'bet_locked' : 'bet_none') };
  if (!market) return { ok: false, text: msg('bet_unknown', { pick: code, picks: openPicks(round).join(' ') }) };
  if (login.toLowerCase() === broadcaster.toLowerCase()) return { ok: false, text: msg('bet_driver') };
  const prev = round.bets.find((b) => b.login === login.toLowerCase() && b.market === market);
  if (prev) return { ok: false, text: msg('bet_final', { market, amount: prev.amount, pick: prev.outcome, x: prev.odds }) };
  const odds = round.odds?.[c] ?? 0;
  if (!odds) return { ok: false, text: closedWhy(round, c) };
  viewer(login, name);
  const available = balance(login);
  const amount = /^(all|max)$/i.test(amountArg) ? Math.min(available, config.maxBet) : Math.floor(Number(amountArg.replace(/[,_]/g, '')));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, text: msg('bet_usage', { bet: `!${config.cmd.bet}` }) };
  if (amount < config.minBet) return { ok: false, text: msg('bet_min', { min: config.minBet }) };
  if (amount > config.maxBet) return { ok: false, text: msg('bet_max', { max: config.maxBet }) };
  if (amount > available) return { ok: false, text: msg('bet_broke', { balance: available }) };
  change(login, name, -amount, `bet ${amount} on ${c}`);
  const bet: Bet = { login: login.toLowerCase(), name, market, outcome: c, amount, odds };
  useCRating.setState((s) => ({ round: s.round && { ...s.round, bets: [...s.round.bets, bet] } }));
  return { ok: true, text: msg('bet_ok', { amount, pick: c, x: odds, pays: Math.floor(amount * odds), balance: balance(login) }) };
}

/** Pays out. A market without a result (undefined) is refunded. */
export function settleRound(result: Partial<Record<Market['id'], string>>, text: string): Settled | null {
  const { round } = st();
  if (!round) return null;
  const all: Winner[] = [];
  let burned = 0;
  let minted = 0;
  const refunds: Bet[] = [];
  for (const m of markets(round.line)) {
    const bets = round.bets.filter((b) => b.market === m.id);
    if (!result[m.id]) {
      refunds.push(...bets);
      continue;
    }
    const p = payouts(bets, result[m.id]);
    all.push(...p.winners);
    burned += p.burned;
    minted += p.minted;
  }
  const paid = [
    ...all.map((w) => ({ login: w.login, name: w.name, delta: w.payout, why: `won ${w.market} bet (${result[w.market]})` })),
    ...refunds.map((b) => ({ login: b.login, name: b.name, delta: b.amount, why: 'bet refunded' })),
  ];
  changeMany(paid);
  const s: Settled = { at: Date.now(), result, text, winners: all, burned, minted, round, paid: paid.map(({ login, name, delta }) => ({ login, name, delta })) };
  useCRating.setState({ round: null, last: s });
  return s;
}

export function voidRound(why: string): Settled | null {
  const { round } = st();
  if (!round) return null;
  const paid = round.bets.map((b) => ({ login: b.login, name: b.name, delta: b.amount }));
  changeMany(paid.map((p) => ({ ...p, why: `bet refunded (${why})` })));
  const s: Settled = { at: Date.now(), result: {}, text: why, winners: [], burned: 0, minted: 0, voided: true, round, paid };
  useCRating.setState({ round: null, last: s });
  return s;
}

/** Takes the last result's payouts and refunds back (never below 0 cR) and brings its round back, locked, to settle
 * again by hand. Its race is removed from your history. */
export function undoResult(): Settled | null {
  const { last, round } = st();
  if (!last?.round || !last.paid || last.undone || round) return null;
  changeMany(last.paid.map((p) => ({ ...p, delta: -p.delta, why: `undo: bet result (${last.voided ? 'refund' : last.text})` })));
  const s = { ...last, undone: true };
  useCRating.setState((st) => ({
    round: { ...last.round!, state: 'locked', locked: last.round!.locked ?? Date.now(), restored: true },
    last: s,
    races: last.race ? st.races.filter((r) => r.at !== last.race!.at) : st.races,
  }));
  return s;
}

/** Puts an undone result back: the same payouts again, its round closed. */
export function redoResult(): Settled | null {
  const { last, round } = st();
  if (!last?.undone || !last.paid || !round?.restored || round.key !== last.round?.key || round.bets.length !== last.round.bets.length) return null;
  changeMany(last.paid.map((p) => ({ ...p, why: `redo: bet result (${last.voided ? 'refund' : last.text})` })));
  const s = { ...last, undone: false };
  useCRating.setState((st) => ({ round: null, last: s, races: last.race ? [...st.races, last.race].sort((a, b) => a.at - b.at) : st.races }));
  return s;
}

/** Pool per outcome, for the panel and announcements. */
export const pools = (round: Round) => {
  const out: Record<string, { cr: number; n: number }> = {};
  for (const b of round.bets) {
    out[b.outcome] ??= { cr: 0, n: 0 };
    out[b.outcome].cr += b.amount;
    out[b.outcome].n++;
  }
  return out;
};
