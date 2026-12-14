// Fixed race odds, set when bets open. Your finish is simulated against every rival in your class: pace from iRating
// (1200 more = beats them 10 times out of 11) plus a head start per grid slot, so starting last in a weak field still
// makes a good result likely. DNF and incident chances come from your last races. Odds = (1 − margin) /
// chance, rounded down and capped; picks that are near certain or impossible are closed.
export type Entrant = { ir: number; start: number; me?: boolean }; // start 0 = unknown
export type RaceRecord = { at: number; pos: number; field: number; start: number; inc: number; dnf: boolean };
export type OddsInfo = { start: number; field: number; sof: number; ir: number; dnf: number; over: number };
export type Priced = { odds: Record<string, number>; chance: Record<string, number>; info: OddsInfo };

const K = 1600 / Math.LN2;
const IR_PACE = 1.888 / 1200; // race pace per iRating: 1200 more = beats them 10 times out of 11
const GRID_EDGE = 0.1; // pace-equivalent head start per grid slot
const RIVAL_DNF = 0.06; // a rival who retires ends up behind you
const RUNS = 20000;
const MIN_ODDS = 1.05;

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
 * day (normal noise) on top of iRating pace and grid slot; rivals can retire. */
export function positions(me: Entrant, rivals: Entrant[]): number[] {
  const rand = rng(rivals.length * 7919 + Math.round(me.ir) * 31 + me.start);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const n = rivals.length + 1;
  const pace = (e: Entrant) => e.ir * IR_PACE - (e.start ? (e.start - 1) * GRID_EDGE : ((n - 1) / 2) * GRID_EDGE);
  const mine = pace(me);
  const theirs = rivals.map(pace);
  const count = new Array(n).fill(0);
  for (let r = 0; r < RUNS; r++) {
    const day = mine + normal();
    let ahead = 0;
    for (const t of theirs) if (rand() >= RIVAL_DNF && t + normal() > day) ahead++;
    count[ahead]++;
  }
  return count.map((c) => c / RUNS);
}

const BUCKETS: [string, number, number][] = [['p1', 1, 1], ['p2-3', 2, 3], ['p4-5', 4, 5], ['p6-10', 6, 10], ['p11+', 11, Infinity]];

/** Rounds odds down: 0.05 steps under 2, 0.1 under 10, whole numbers above. */
const tidy = (o: number) => (o < 2 ? Math.floor(o * 20) / 20 : o < 10 ? Math.floor(o * 10) / 10 : Math.floor(o));

export function price(field: Entrant[], history: RaceRecord[], line: number, cfg: { margin: number; maxOdds: number }): Priced {
  const known = field.filter((e) => e.ir > 0);
  const avg = known.length ? known.reduce((a, e) => a + e.ir, 0) / known.length : 1500;
  const all = (field.length > 1 ? field : ([{ ir: avg, start: 0, me: true }, ...Array.from({ length: 15 }, () => ({ ir: avg, start: 0 }))] as Entrant[])).map((e) => ({ ...e, ir: e.ir > 0 ? e.ir : avg }));
  const me = all.find((e) => e.me) ?? all[0];
  const rivals = all.filter((e) => e !== me);
  const recent = history.slice(-20);
  // Laplace-style priors: no history = 8% DNF, 50/50 incidents.
  const dnf = (recent.filter((r) => r.dnf).length + 0.5) / (recent.length + 6);
  const over = (recent.filter((r) => !r.dnf && r.inc >= line).length + 1) / (recent.filter((r) => !r.dnf).length + 2);
  const pos = positions(me, rivals);
  const chance: Record<string, number> = { dnf, under: 1 - over, over };
  for (const [code, a, b] of BUCKETS) chance[code] = (1 - dnf) * pos.slice(a - 1, Math.min(b, pos.length)).reduce((x, y) => x + y, 0);
  const odds: Record<string, number> = {};
  for (const [code, p] of Object.entries(chance)) {
    const o = tidy(Math.min(cfg.maxOdds, (1 - cfg.margin / 100) / p));
    odds[code] = p < 0.002 || !(o >= MIN_ODDS) ? 0 : o;
  }
  return { odds, chance, info: { start: me.start, field: all.length, sof: sof(all.map((e) => e.ir)), ir: Math.round(me.ir), dnf, over } };
}

export const oddsText = (o: number) => (o ? `×${o}` : 'closed');
