// Race bets: one round per race with two markets (finish position, incidents over/under). Pool betting: losers' cR is
// split among winners by stake, plus a small bonus; payouts are capped at maxWin × stake (the rest is removed), and
// stakes are capped at maxBet per market, so bets can't flood the economy. No winner = the pool is removed.
import { useCRating, change, changeMany, balance, viewer, type Config } from './crating';

export type Outcome = { code: string; label: string };
export type Market = { id: 'finish' | 'incidents'; title: string; outcomes: Outcome[] };
export type Bet = { login: string; name: string; market: Market['id']; outcome: string; amount: number };
export type Round = { key: string; state: 'open' | 'locked'; opened: number; locked?: number; line: number; bets: Bet[] };
export type Winner = { login: string; name: string; market: Market['id']; amount: number; payout: number };
export type Settled = { at: number; result: Partial<Record<Market['id'], string>>; text: string; winners: Winner[]; burned: number; minted: number; voided?: boolean };

export const FINISH: Outcome[] = [
  { code: 'p1', label: 'Win' },
  { code: 'p2-3', label: 'P2–P3' },
  { code: 'p4-5', label: 'P4–P5' },
  { code: 'p6-10', label: 'P6–P10' },
  { code: 'p11+', label: 'P11 or worse' },
  { code: 'dnf', label: 'Does not finish' },
];
export const markets = (line: number): Market[] => [
  { id: 'finish', title: 'Finish (class position)', outcomes: FINISH },
  { id: 'incidents', title: `Incidents (line ${line}x)`, outcomes: [{ code: 'under', label: `Under ${line}x` }, { code: 'over', label: `${line}x or more` }] },
];

export const finishOutcome = (position: number, out: boolean) =>
  out || position < 1 ? 'dnf' : position === 1 ? 'p1' : position <= 3 ? 'p2-3' : position <= 5 ? 'p4-5' : position <= 10 ? 'p6-10' : 'p11+';
export const incidentOutcome = (incidents: number, line: number) => (incidents < line ? 'under' : 'over');

const ALIASES: Record<string, string> = { win: 'p1', p1: 'p1', podium: 'p2-3', 'p2-3': 'p2-3', 'p4-5': 'p4-5', 'p6-10': 'p6-10', 'p11+': 'p11+', p11: 'p11+', dnf: 'dnf', under: 'under', over: 'over' };
export const marketOf = (code: string): Market['id'] | undefined =>
  FINISH.some((o) => o.code === code) ? 'finish' : code === 'under' || code === 'over' ? 'incidents' : undefined;

/** Pure payout math for one market. */
export function payouts(bets: Bet[], winning: string | undefined, cfg: Pick<Config, 'winBonus' | 'maxWin'>) {
  const pool = bets.reduce((a, b) => a + b.amount, 0);
  const win = bets.filter((b) => b.outcome === winning);
  const winStake = win.reduce((a, b) => a + b.amount, 0);
  const lose = pool - winStake;
  const winners: Winner[] = win.map((b) => {
    const share = Math.floor((lose * b.amount) / winStake);
    const capped = Math.min(share, Math.max(0, cfg.maxWin - 1) * b.amount);
    const bonus = Math.floor((b.amount * cfg.winBonus) / 100);
    return { login: b.login, name: b.name, market: b.market, amount: b.amount, payout: b.amount + capped + bonus };
  });
  const paid = winners.reduce((a, w) => a + w.payout, 0);
  const minted = winners.reduce((a, w) => a + Math.floor((w.amount * cfg.winBonus) / 100), 0);
  return { winners, burned: pool + minted - paid, minted };
}

const st = () => useCRating.getState();

export function openRound(key = `manual:${Date.now()}`) {
  const { round, config } = st();
  if (round) return null;
  const r: Round = { key, state: 'open', opened: Date.now(), line: config.incidentLine, bets: [] };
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

/** Places (or replaces) a viewer's bet in a market. Returns an error message, or the confirmation. */
export function placeBet(login: string, name: string, code: string, amountArg: string, broadcaster: string): { ok: boolean; text: string } {
  const { round, config } = st();
  const c = ALIASES[code.toLowerCase()];
  const market = c && marketOf(c);
  if (!round || round.state !== 'open') return { ok: false, text: round ? 'bets are locked for this race.' : 'no bets are open right now.' };
  if (!market) return { ok: false, text: `unknown pick "${code}". Finish: ${FINISH.map((o) => o.code).join(' ')} · Incidents: under over` };
  if (login.toLowerCase() === broadcaster.toLowerCase()) return { ok: false, text: "the driver can't bet on their own race." };
  viewer(login, name);
  const prev = round.bets.find((b) => b.login === login.toLowerCase() && b.market === market);
  const available = balance(login) + (prev?.amount ?? 0);
  const amount = /^(all|max)$/i.test(amountArg) ? Math.min(available, config.maxBet) : Math.floor(Number(amountArg.replace(/[,_]/g, '')));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, text: `usage: !${config.cmd.bet} <pick> <amount|all>` };
  if (amount < config.minBet) return { ok: false, text: `minimum bet is ${config.minBet} cR.` };
  if (amount > config.maxBet) return { ok: false, text: `maximum bet is ${config.maxBet} cR per pick.` };
  if (amount > available) return { ok: false, text: `you only have ${available} cR.` };
  if (prev) change(login, name, prev.amount, 'bet changed', true);
  change(login, name, -amount, `bet ${amount} on ${c}`);
  const bet: Bet = { login: login.toLowerCase(), name, market, outcome: c, amount };
  useCRating.setState((s) => ({ round: s.round && { ...s.round, bets: [...s.round.bets.filter((b) => b !== prev), bet] } }));
  return { ok: true, text: `${amount} cR on ${c}${prev ? ` (changed from ${prev.amount} on ${prev.outcome})` : ''}. Balance: ${balance(login)} cR` };
}

/** Pays out. A market without a result (undefined) is refunded. */
export function settleRound(result: Partial<Record<Market['id'], string>>, text: string): Settled | null {
  const { round, config } = st();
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
    const p = payouts(bets, result[m.id], config);
    all.push(...p.winners);
    burned += p.burned;
    minted += p.minted;
  }
  changeMany([
    ...all.map((w) => ({ login: w.login, name: w.name, delta: w.payout, why: `won ${w.market} bet (${result[w.market]})` })),
    ...refunds.map((b) => ({ login: b.login, name: b.name, delta: b.amount, why: 'bet refunded' })),
  ]);
  const s: Settled = { at: Date.now(), result, text, winners: all, burned, minted };
  useCRating.setState({ round: null, last: s });
  return s;
}

export function voidRound(why: string): Settled | null {
  const { round } = st();
  if (!round) return null;
  changeMany(round.bets.map((b) => ({ login: b.login, name: b.name, delta: b.amount, why: `bet refunded (${why})` })));
  const s: Settled = { at: Date.now(), result: {}, text: why, winners: [], burned: 0, minted: 0, voided: true };
  useCRating.setState({ round: null, last: s });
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
