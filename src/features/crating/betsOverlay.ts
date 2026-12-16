// OBS "bets" overlay data: open bets with odds and cR per pick (picks that can't be bet on left out), the closing time after the green flag, the latest
// bets, then the result for a minute. Pure: run.ts sends it (retained) whenever the round changes.
import { markets, pools, winsText, type Round, type Settled } from './bets';

/** What a pick means, short enough to sit under it on the overlay (chat's !bet points viewers here). */
export const hintOf = (code: string, line: number) =>
  ({ win: 'P1', top5: 'P2–5', top10: 'P6–10', top20: 'P11–20', top30: 'P21–30', crash: 'flag/DNF', under: `≤${Math.floor(line)}x`, over: `≥${Math.ceil(line)}x` })[code] ?? '';

export type BetsView =
  | { state: 'none' }
  | {
      state: 'open' | 'closed';
      grid: string;
      gridShort: string; // one-row layout: "P9/16 · SOF 1,744"
      closesAt: number | null; // epoch ms; the overlay counts down
      boost: { bonus: number } | null; // boosted odds: qualifying until your first flying lap
      qualy: boolean;
      checking: boolean; // bets closed, result waiting to be checked
      markets: { title: string; picks: { code: string; label: string; hint: string; odds: number; cr: number; n: number }[] }[];
      total: number;
      people: number;
      recent: { name: string; code: string; amount: number; odds: number }[];
      command: string;
    }
  | { state: 'result'; text: string; wins: string; winners: { name: string; profit: number }[]; paid: number; until: number };

export const RESULT_MS = 60_000;

export function betsView(round: Round | null, last: Settled | null, opts: { grid: string; gridShort?: string; closesAt: number | null; command: string; bonus?: number; now?: number }): BetsView {
  const now = opts.now ?? Date.now();
  if (round) {
    const p = pools(round);
    return {
      state: round.state === 'open' ? 'open' : 'closed',
      grid: opts.grid,
      gridShort: opts.gridShort ?? opts.grid,
      closesAt: round.state === 'open' ? opts.closesAt : null,
      boost: round.state === 'open' && round.boost ? { bonus: opts.bonus ?? 0.5 } : null,
      qualy: !!round.info?.qualy,
      checking: !!round.pending,
      markets: markets(round.line)
        .map((m) => ({
          title: m.id === 'finish' ? 'Finish' : m.id === 'crash' ? 'Crash (meatball or DNF)' : `Incidents ${round.line}x`,
          // closed picks only show while bets are already on them (after closing they just wait for the result)
          picks: m.outcomes.filter((o) => round.odds?.[o.code] || p[o.code]?.cr).map((o) => ({ code: o.code, label: o.label, hint: hintOf(o.code, round.line), odds: round.odds?.[o.code] ?? 0, cr: p[o.code]?.cr ?? 0, n: p[o.code]?.n ?? 0 })),
        }))
        .filter((m) => m.picks.length),
      total: round.bets.reduce((a, b) => a + b.amount, 0),
      people: new Set(round.bets.map((b) => b.login)).size,
      recent: round.bets.slice(-4).reverse().map((b) => ({ name: b.name, code: b.outcome, amount: b.amount, odds: b.odds })),
      command: opts.command,
    };
  }
  if (last && now - last.at < RESULT_MS) {
    const best = new Map<string, { name: string; profit: number }>();
    for (const w of last.winners) {
      const b = best.get(w.login) ?? { name: w.name, profit: 0 };
      b.profit += w.payout - w.amount;
      best.set(w.login, b);
    }
    return {
      state: 'result',
      text: last.voided ? `Bets voided: ${last.text}` : last.text,
      wins: last.voided ? 'everyone refunded' : winsText(last.result),
      winners: [...best.values()].sort((a, b) => b.profit - a.profit).slice(0, 3),
      paid: last.winners.reduce((a, w) => a + w.payout, 0),
      until: last.at + RESULT_MS,
    };
  }
  return { state: 'none' };
}
