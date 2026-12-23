// cRating (ChairioRating): the channel's own points. Earned by watching (while live), chatting, subbing, gifting and
// winning bets; spent on bets and rewards. Saved on this computer (localStorage) with an export/import in the panel.
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { saveDurable } from '../../durable';
import { useSession } from '../../session';
import type { Round, Settled } from './bets';
import type { RaceRecord } from './odds';

export type Viewer = { name: string; cr: number; mins: number; seen: number };
export type Reward = { name: string; cost: number; cooldown: number; enabled: boolean; reply: string };
export type Entry = { ts: number; login: string; name: string; delta: number; why: string; undone?: boolean };
export type Config = {
  enabled: boolean;
  start: number; // balance a new viewer starts with
  watchEvery: number; // minutes
  watchAmount: number;
  chatBonus: number; // extra per watch tick for viewers who chatted in it
  sub: number; // per sub (Tier 2 ×2, Tier 3 ×5, Prime ×1)
  gift: number; // per gifted sub, to the gifter
  giftee: number; // to whoever got a gifted sub
  redeemOn: boolean; // !rewards / !redeem answer (off for now: rewards are switched off)
  minBet: number;
  maxBet: number; // per market per race: caps how much one viewer can move
  margin: number; // house edge in %: odds pay (100 − margin)% of the fair price, so on average bets remove cR
  maxOdds: number; // longest odds offered
  closeAfter: number; // minutes after the green flag that bets stay open (odds follow your live position meanwhile)
  lateCut: number; // % the odds are cut by when bets close, growing from 0 at the green
  earlyBonus: number; // boosted odds: added to every pick from the start of qualifying until your first flying lap
  incidentLine: number; // starting incident line (x.5) while there is no race history; after that it follows your races
  autoRounds: boolean; // open when qualifying starts (else at gridding), close closeAfter min after the green, settle at the flag
  iracing: boolean;
  confirmBets: boolean;
  showPosts: boolean; // show the cRating bot's own posts in your chat column (viewers always see them)
  bets: boolean; // race bets on: off = no rounds open and !bet is left to other bots
  ignore: string; // bots that never earn
  cmd: { balance: string; top: string; bet: string; rewards: string; redeem: string };
  style: number; // bot message style (texts.ts STYLES)
  texts: Record<string, number | string>; // per message: another style (number) or your own text ('' = off)
};

export const DEFAULT_CONFIG: Config = {
  enabled: true, start: 200, watchEvery: 5, watchAmount: 5, chatBonus: 5, sub: 500, gift: 250, giftee: 250,
  minBet: 10, maxBet: 500, margin: 10, maxOdds: 10, closeAfter: 5, lateCut: 40, earlyBonus: 0.5, incidentLine: 3.5, bets: true, redeemOn: false, autoRounds: true, iracing: true, confirmBets: true, showPosts: false,
  ignore: 'nightbot, streamelements, streamlabs, moobot, fossabot, wizebot, soundalerts, sery_bot, kofistreambot',
  cmd: { balance: 'cr', top: 'crtop', bet: 'bet', rewards: 'rewards', redeem: 'redeem' },
  style: 1, // Hype
  texts: {},
};

/** Saved command names over the defaults; commands that no longer exist (like the old !odds) are dropped.
 * A function declaration on purpose: the store below loads the saved data while this module is still running, and a
 * `const` declared after it was not ready yet (the load threw, the store started empty and the next save wiped every balance). */
function cmdOf(saved?: Record<string, string>) {
  return Object.fromEntries(Object.entries(DEFAULT_CONFIG.cmd).map(([k, v]) => [k, saved?.[k] || v])) as Config['cmd'];
}

/** Set when the saved data could not be loaded: then nothing is saved, so the saved balances are never overwritten. */
export let loadError = '';

type State = { config: Config; viewers: Record<string, Viewer>; log: Entry[]; rewards: Reward[]; round: Round | null; last: Settled | null; races: RaceRecord[] };
export const useCRating = create<State>()(
  persist((): State => ({ config: DEFAULT_CONFIG, viewers: {}, log: [], rewards: [], round: null, last: null, races: [] }), {
    name: 'crating',
    // Saved values that were the old defaults move to the new ones (values you changed stay).
    // v1: early-odds bonus +1 -> +0.5. v2: start 100 -> 200, sub 300 -> 500, gift 150 -> 250. v3: message style Classic -> Hype.
    version: 3,
    migrate: (saved: any, v) => {
      const c = saved?.config;
      if (!c) return saved;
      if (v < 1 && c.earlyBonus === 1) c.earlyBonus = 0.5;
      if (v < 2) for (const [k, old] of [['start', 100], ['sub', 300], ['gift', 150]] as const) if (c[k] === old) c[k] = DEFAULT_CONFIG[k];
      if (v < 3 && (c.style ?? 0) === 0) c.style = 1;
      return saved;
    },
    // Demo mode plays with the real balances in memory but never saves; leaving demo reloads the saved ones.
    storage: createJSONStorage(() => ({
      getItem: (k) => globalThis.localStorage?.getItem(k) ?? null,
      setItem: (k, v) => void (!useSession.getState().demo && !loadError && saveDurable(k, v)), // also to data/crating.json
      removeItem: (k) => globalThis.localStorage?.removeItem(k),
    })),
    onRehydrateStorage: () => (_state, error) => {
      loadError = error ? String((error as Error)?.message ?? error) : '';
      if (error) console.error('cRating: saved balances could not be loaded; not saving this session so they stay safe', error);
    },
    merge: (saved: any, cur) => ({ ...cur, ...saved, races: saved?.races ?? [], config: { ...DEFAULT_CONFIG, ...saved?.config, cmd: cmdOf(saved?.config?.cmd) } }),
  }),
);

useSession.subscribe((s, p) => void (p.demo && !s.demo && useCRating.persist.rehydrate()));

export const fmt = (n: number) => `${Math.round(n).toLocaleString('en-US')} cR`;
export const LOG_MAX = 500;

export const ignored = (login: string, also: string[] = []) =>
  [...useCRating.getState().config.ignore.split(','), ...also].some((x) => x.trim().toLowerCase() === login.toLowerCase());

/** The viewer's record, created with the starting balance the first time they show up. */
export function viewer(login: string, name = login): Viewer {
  const key = login.toLowerCase();
  const s = useCRating.getState();
  const v = s.viewers[key];
  if (v) return v;
  const fresh = { name, cr: s.config.start, mins: 0, seen: Date.now() };
  useCRating.setState({ viewers: { ...s.viewers, [key]: fresh } });
  return fresh;
}

/** Changes a balance (never below 0) and logs why. `quiet` skips the log (watch time, ticks every few minutes). */
export function change(login: string, name: string, delta: number, why: string, quiet = false): number {
  const key = login.toLowerCase();
  const v = viewer(key, name);
  const cr = Math.max(0, Math.round(v.cr + delta));
  useCRating.setState((s) => ({
    viewers: { ...s.viewers, [key]: { ...s.viewers[key], name, cr } },
    log: quiet || !delta ? s.log : [...s.log, { ts: Date.now(), login: key, name, delta: cr - v.cr, why }].slice(-LOG_MAX),
  }));
  return cr;
}

/** Many changes at once (watch ticks, payouts): one store update. */
export function changeMany(list: { login: string; name: string; delta: number; why: string; mins?: number }[], quiet = false) {
  if (!list.length) return;
  const s = useCRating.getState();
  const viewers = { ...s.viewers };
  const log = [...s.log];
  const now = Date.now();
  for (const c of list) {
    const key = c.login.toLowerCase();
    const v = viewers[key] ?? { name: c.name, cr: s.config.start, mins: 0, seen: now };
    const cr = Math.max(0, Math.round(v.cr + c.delta));
    viewers[key] = { ...v, name: c.name, cr, mins: v.mins + (c.mins ?? 0), seen: now };
    if (!quiet && cr !== v.cr) log.push({ ts: now, login: key, name: c.name, delta: cr - v.cr, why: c.why });
  }
  useCRating.setState({ viewers, log: log.slice(-LOG_MAX) });
}

export const balance = (login: string) => useCRating.getState().viewers[login.toLowerCase()]?.cr ?? 0;

/** Leaderboard, highest first. */
export const ranking = () =>
  Object.entries(useCRating.getState().viewers)
    .map(([login, v]) => ({ login, ...v }))
    .sort((a, b) => b.cr - a.cr);

export const rankOf = (login: string) => ranking().findIndex((v) => v.login === login.toLowerCase()) + 1;

/** Reverses one log entry (e.g. a redeem you refunded). */
export function undo(i: number) {
  const e = useCRating.getState().log[i];
  if (!e || e.undone || e.why.startsWith('undo')) return;
  // marked first: the undo line is pushed after it (the log may drop its oldest line, which only shifts indices down)
  useCRating.setState((s) => ({ log: s.log.map((x) => (x === e ? { ...x, undone: true } : x)) }));
  change(e.login, e.name, -e.delta, `undo: ${e.why}`);
}

/** Public data for the website leaderboard page (website/cr-leaderboard.html): names, balances, hours watched.
 * No settings, log or anything private. */
export const websiteData = (channel: string) => {
  const list = ranking().filter((v) => !ignored(v.login) && v.login !== channel.toLowerCase());
  return JSON.stringify({
    app: 'ChairioChat cRating', channel, updated: new Date().toISOString(),
    viewers: list.map((v, i) => ({ rank: i + 1, name: v.name, cr: Math.round(v.cr), hours: Math.round((v.mins / 60) * 10) / 10 })),
  });
};

/** Backup as JSON (viewers, rewards, settings, log). Import replaces everything. */
export const exportData = () => {
  const { config, viewers, rewards, log, races } = useCRating.getState();
  return JSON.stringify({ app: 'ChairioChat cRating', version: 1, saved: new Date().toISOString(), config, viewers, rewards, log, races });
};
export function importData(json: string) {
  const d = JSON.parse(json);
  if (!d || typeof d.viewers !== 'object') throw new Error('That is not a cRating backup.');
  useCRating.setState({ config: { ...DEFAULT_CONFIG, ...d.config, cmd: cmdOf(d.config?.cmd) }, viewers: d.viewers, rewards: d.rewards ?? [], log: d.log ?? [], races: d.races ?? [] });
}
