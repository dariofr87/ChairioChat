// Fixed race odds. Your finish is simulated against every rival in your class: pace from iRating on iRacing's own scale
// (1600 more = beats them 2 times out of 3), a bad race now and then for anyone (spin, lap-1 contact), a head start per grid slot (in the race: per place of the live order), and your "form",
// learned from how your past finishes compared with what this model expected. Form and DNF use your races in the
// same iRacing series first, backed by your others while there are few. Crash (meatball flag or not finishing) from
// your last races; incidents over/under a half-point line that splits your recent races (in this series when there are
// some) about 50/50. Odds = (1 − margin) / chance, between ×1.05 and maxOdds; once the race is on they are cut more the
// longer it has run (lateCut), so late bets with more information pay less. Only picks that can't happen any more are
// closed: topX in a class with fewer than X cars, and incidents once they are past the line.
export type Entrant = { ir: number; start: number; now?: number; me?: boolean }; // start/now 0 = unknown
export type RaceRecord = { at: number; pos: number; field: number; start: number; inc: number; dnf: boolean; crash?: boolean; z?: number; series?: number }; // crash = meatball or DNF
export type OddsInfo = { start: number; field: number; sof: number; ir: number; dnf: number; crash?: number; over: number; form: number; pos?: number; minutes?: number; incidents?: number; qualy?: boolean; practice?: boolean; series?: number; seriesRaces?: number };
export type Priced = { odds: Record<string, number>; chance: Record<string, number>; info: OddsInfo; dist: number[] };
export type Live = { minutes: number; incidents: number }; // since the green flag
export type PriceConfig = { margin: number; maxOdds: number; lateCut: number; closeAfter: number };

const K = 1600 / Math.LN2;
const IR_PACE = 0.61 / 1600; // race pace per iRating, iRacing's scale: 1600 more = beats them 2 times out of 3
const TROUBLE = 0.12; // chance anyone (you too) has a bad race: a spin, lap-1 contact, a penalty
const TROUBLE_COST = 2; // what a bad race costs, in pace
const FORM_MAX = 0.75; // learned form can move your pace this far at most
const GRID_EDGE = 0.06; // pace-equivalent head start per grid slot (P12 vs pole ≈ 1,700 iRating)
const RIVAL_DNF = 0.06; // a rival who retires ends up behind you
const FORM_PRIOR = 5; // races of "as expected" the learned form starts from
const RUNS = 20000;
const MIN_ODDS = 1.05;

/** Finish picks: [code, from, to]. topX needs at least X cars in your class. */
export const BUCKETS: [string, number, number][] = [['win', 1, 1], ['top5', 2, 5], ['top10', 6, 10], ['top20', 11, 20], ['top30', 21, 30]];

/** iRacing's strength of field. */
export const sof = (irs: number[]) => (irs.length ? Math.round(K * Math.log(irs.length / irs.reduce((a, r) => a + Math.exp(-r / K), 0))) : 0);

/** Seeded random numbers, so the same grid always gets the same odds. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Chance of each class finishing position (index 0 = P1), given you finish: every run, each driver gets a random
 * day (normal noise) on top of iRating pace and slot (`now` once racing, else `start`); rivals can retire. */
export function positions(me: Entrant, rivals: Entrant[], form = 0): number[] {
  const slot = (e: Entrant) => e.now || e.start;
  const rand = rng(rivals.length * 7919 + Math.round(me.ir) * 31 + slot(me) + Math.round(form * 1000));
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const n = rivals.length + 1;
  const pace = (e: Entrant) => e.ir * IR_PACE - (slot(e) ? (slot(e) - 1) * GRID_EDGE : ((n - 1) / 2) * GRID_EDGE);
  const mine = pace(me) + form;
  const theirs = rivals.map(pace);
  const count = new Array(n).fill(0);
  for (let r = 0; r < RUNS; r++) {
    const bad = () => (rand() < TROUBLE ? TROUBLE_COST : 0);
    const day = mine + normal() - bad();
    let ahead = 0;
    for (const t of theirs) if (rand() >= RIVAL_DNF && t + normal() - bad() > day) ahead++;
    count[ahead]++;
  }
  return count.map((c) => c / RUNS);
}

/** Inverse of the standard normal distribution (Acklam's approximation). */
function probit(p: number) {
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const tail = (q: number) => (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  if (p < 0.02425) return tail(Math.sqrt(-2 * Math.log(p)));
  if (p > 1 - 0.02425) return -tail(Math.sqrt(-2 * Math.log(1 - p)));
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** How a finish compared with the expected spread `dist` (from bets opening): negative = better than expected. */
export function surprise(dist: number[], pos: number): number | undefined {
  if (!dist.length || pos < 1) return undefined;
  const k = Math.min(pos, dist.length) - 1;
  const q = dist.slice(0, k).reduce((a, b) => a + b, 0) + dist[k] / 2;
  return probit(Math.min(0.98, Math.max(0.02, q)));
}

const SERIES_PRIOR = 4; // races in a series before they count as much as your others

/** Your last 20 races in this iRacing series, DNFs included (0/undefined = hosted or unknown: none). */
const inSeries = (history: RaceRecord[], series?: number) => (series ? history.filter((r) => r.series === series).slice(-20) : []);

/** Learned pace adjustment: positive = you beat the model's expectations. Starts at 0 and needs a few races to move.
 * With a series: your races in it, backed by your overall form while there are few. */
export const formOf = (history: RaceRecord[], series?: number) => {
  const zs = (list: RaceRecord[]) => list.filter((r) => !r.dnf && r.z !== undefined).map((r) => -r.z!);
  const all = zs(history.slice(-20));
  const overall = all.reduce((a, b) => a + b, 0) / (all.length + FORM_PRIOR);
  const same = zs(inSeries(history, series));
  const form = same.length ? (same.reduce((a, b) => a + b, 0) + SERIES_PRIOR * overall) / (same.length + SERIES_PRIOR) : overall;
  return Math.max(-FORM_MAX, Math.min(FORM_MAX, form));
};

/** DNF chance: last 20 races (no history: 8%), then your races in this series, backed by that while there are few. */
export const dnfOf = (history: RaceRecord[], series?: number) => {
  const recent = history.slice(-20);
  const overall = (recent.filter((r) => r.dnf).length + 0.5) / (recent.length + 6);
  const same = inSeries(history, series);
  return same.length ? (same.filter((r) => r.dnf).length + SERIES_PRIOR * overall) / (same.length + SERIES_PRIOR) : overall;
};

/** Crash chance (meatball flag or not finishing): last 20 races (no history: 12.5%; races from before meatballs were
 * recorded count their DNF), then your races in this series, backed by that while there are few. */
export const crashOf = (history: RaceRecord[], series?: number) => {
  const crashed = (r: RaceRecord) => r.crash ?? r.dnf;
  const recent = history.slice(-20);
  const overall = (recent.filter(crashed).length + 1) / (recent.length + 8);
  const same = inSeries(history, series);
  return same.length ? (same.filter(crashed).length + SERIES_PRIOR * overall) / (same.length + SERIES_PRIOR) : overall;
};

/** A half-point incident line (3.5 = 3x or fewer is under, 4x or more is over). Whole numbers from older settings
 * mean "under = fewer than", so 4 becomes 3.5. */
export const halfLine = (v: number) => (Number.isInteger(v) ? Math.max(0.5, v - 0.5) : Math.max(0.5, Math.floor(v) + 0.5));

const INC_PRIOR = 4; // races of weight for the starting guess
const poissonCdf = (k: number, m: number) => {
  let term = Math.exp(-m);
  let sum = term;
  for (let i = 1; i <= k; i++) sum += term *= m / i;
  return Math.min(1, sum);
};

/** Your last 20 finished races in this iRacing series (0/undefined = hosted or unknown: none). */
export const seriesRaces = (history: RaceRecord[], series?: number) => inSeries(history, series).filter((r) => !r.dnf);

/** P(incidents ≤ k): your finished races in this series, backed by your last 20 finished races overall while there are
 * few in the series, and those by a guess centred on `fallback` while there are few at all. */
export function incidentCdf(history: RaceRecord[], fallback: number, series?: number) {
  const inc = history.slice(-20).filter((r) => !r.dnf).map((r) => r.inc);
  const m = (inc.reduce((a, b) => a + b, 0) + INC_PRIOR * (halfLine(fallback) + 0.17)) / (inc.length + INC_PRIOR);
  const all = (k: number) => (k < 0 ? 0 : (inc.filter((x) => x <= k).length + INC_PRIOR * poissonCdf(k, m)) / (inc.length + INC_PRIOR));
  const same = seriesRaces(history, series).map((r) => r.inc);
  return same.length ? (k: number) => (k < 0 ? 0 : (same.filter((x) => x <= k).length + INC_PRIOR * all(k)) / (same.length + INC_PRIOR)) : all;
}

/** The half-point line that splits your recent races (this series first) closest to 50/50; set when bets open. */
export function incidentLine(history: RaceRecord[], fallback: number, series?: number) {
  const F = incidentCdf(history, fallback, series);
  let best = 0;
  for (let k = 1; k <= 60; k++) if (Math.abs(F(k) - 0.5) < Math.abs(F(best) - 0.5)) best = k;
  return best + 0.5;
}

/** Rounds odds down: 0.05 steps under 2, 0.1 under 10, whole numbers above. */
const tidy = (o: number) => (o < 2 ? Math.floor(o * 20) / 20 : o < 10 ? Math.floor(o * 10) / 10 : Math.floor(o));

/** `line` = the round's half-point incident line; `fallback` = the settings' line, for the guess with no history. */
export function price(field: Entrant[], history: RaceRecord[], line: number, cfg: PriceConfig & { incidentLine: number }, live?: Live, series?: number): Priced {
  const known = field.filter((e) => e.ir > 0);
  const avg = known.length ? known.reduce((a, e) => a + e.ir, 0) / known.length : 1500;
  const all = (field.length > 1 ? field : ([{ ir: avg, start: 0, me: true }, ...Array.from({ length: 15 }, () => ({ ir: avg, start: 0 }))] as Entrant[])).map((e) => ({
    ...e,
    ir: e.ir > 0 ? e.ir : avg,
    now: live ? e.now : undefined, // grid before the green, live order after
  }));
  const me = all.find((e) => e.me) ?? all[0];
  const rivals = all.filter((e) => e !== me);
  const form = formOf(history, series);
  // No history: 8% DNF. Over = more than the line; in the race, counting the incidents you already have (and,
  // conservatively, a whole race of them still to come).
  const dnf = dnfOf(history, series);
  const crash = Math.max(dnf, crashOf(history, series));
  const over = 1 - incidentCdf(history, cfg.incidentLine, series)(Math.floor(line) - (live?.incidents ?? 0));
  const dist = positions(me, rivals, form);
  const chance: Record<string, number> = { crash, under: 1 - over, over };
  const closed = new Set<string>();
  for (const [code, a, b] of BUCKETS) {
    if (all.length < Math.max(2, b === a ? 2 : b)) closed.add(code); // the class is too small for it
    chance[code] = (1 - dnf) * dist.slice(a - 1, Math.min(b, dist.length)).reduce((x, y) => x + y, 0);
  }
  // incidents already past the line: decided
  if (live && live.incidents > line) closed.add('under').add('over');
  const cut = live ? (cfg.lateCut / 100) * Math.min(1, live.minutes / Math.max(0.1, cfg.closeAfter)) : 0;
  const odds: Record<string, number> = {};
  // a long shot pays maxOdds (even if the model says it can't happen); a near-certain pick still pays ×1.05
  for (const [code, p] of Object.entries(chance)) odds[code] = closed.has(code) ? 0 : Math.max(MIN_ODDS, tidy(Math.min(cfg.maxOdds, p > 0 ? (1 - cfg.margin / 100) / p : Infinity) * (1 - cut)));
  return {
    odds,
    chance,
    dist,
    info: { start: me.start, field: all.length, sof: sof(all.map((e) => e.ir)), ir: Math.round(me.ir), dnf, crash, over, form, series, seriesRaces: inSeries(history, series).length, ...(live && { pos: me.now || undefined, minutes: live.minutes, incidents: live.incidents }) },
  };
}

export const oddsText = (o: number) => (o ? `×${o}` : 'closed');
