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
      recent: round.bets.slice(-3).reverse().map((b) => ({ name: b.name, code: b.outcome, amount: b.amount, odds: b.odds })),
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

// ---- sample data, so you can set the overlay up in OBS without a race (cRating panel > Test the overlay)
export const DEMO_STAGES = { qualy: 'Bets open in qualifying (boost)', race: 'Bets closing (16 cars)', big: 'Big field (34 cars, every pick)', closed: 'Bets closed', result: 'Result' } as const;
export type DemoStage = keyof typeof DEMO_STAGES;
const demoBets = (list: [string, string, number, number][]) =>
  list.map(([name, outcome, amount, odds]) => ({ login: name.toLowerCase(), name, market: (outcome === 'over' || outcome === 'under' ? 'incidents' : outcome === 'crash' ? 'crash' : 'finish') as Round['bets'][0]['market'], outcome, amount, odds }));
const DEMO_BETS = demoBets([['pixel_wren', 'top5', 300, 3.6], ['NeonBadger', 'win', 50, 7.5], ['ModMarta', 'under', 100, 2.25], ['sunny_fern', 'crash', 25, 7.2], ['tea_and_tactics', 'top10', 75, 2.6]]);

export function demoView(stage: DemoStage, command: string, now = Date.now()): BetsView {
  const odds = { win: 5.1, top5: 1.65, top10: 2.4, top20: 0, top30: 0, crash: 6.6, under: 2.4, over: 1.15 };
  const round = (o: Record<string, number>, extra: Partial<Round>): Round => ({ key: 'demo', state: 'open', opened: now, line: 3.5, odds: o, bets: DEMO_BETS, info: { field: 16 } as Round['info'], ...extra });
  const opts = { grid: 'P4/16 at 4:00 · SOF 1,744 · you 2,100', gridShort: 'P4/16 · SOF 1,744', closesAt: now + 61_000, command, bonus: 0.5, now };
  if (stage === 'qualy') return betsView(round({ ...odds, win: 7.5, top5: 3.6, top10: 2.7, over: 2.3 }, { boost: true, info: { field: 16, qualy: true } as Round['info'] }), null, { ...opts, grid: 'Qualifying: P9/16 so far · SOF 1,744 · you 2,100', gridShort: 'P9/16 · SOF 1,744', closesAt: null });
  if (stage === 'race') return betsView(round(odds, { green: now }), null, opts);
  if (stage === 'big') return betsView(round({ win: 10, top5: 3.25, top10: 2.75, top20: 2.4, top30: 7.75, crash: 6.6, under: 2.25, over: 1.65 }, { line: 4.5, green: now, info: { field: 34 } as Round['info'] }), null, { ...opts, grid: 'P18/34 at 2:00 · SOF 2,310 · you 2,100', gridShort: 'P18/34 · SOF 2,310', closesAt: now + 184_000 });
  if (stage === 'closed') return betsView(round(odds, { state: 'locked', green: now }), null, { ...opts, closesAt: null });
  return betsView(null, { at: now, result: { finish: 'top5', crash: 'none', incidents: 'under' }, text: 'Finished P4 with 2x', burned: 0, minted: 0,
    winners: [{ login: 'pixel_wren', name: 'pixel_wren', market: 'finish', amount: 300, payout: 1080 }, { login: 'modmarta', name: 'ModMarta', market: 'incidents', amount: 100, payout: 225 }] }, opts);
}
