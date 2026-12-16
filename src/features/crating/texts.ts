// Every chat message the cRating bot sends, in three styles (Classic, Hype with Twitch emotes, Short). The panel picks
// a style for all of them, and can switch one message to another style, your own text, or off. `{name}` = a value.
import { useCRating } from './crating';

export const STYLES = ['Classic', 'Hype', 'Short'] as const;
type Text = { label: string; group: 'Race' | 'Replies'; vars: Record<string, string>; v: [string, string, string] };

// vars = sample values for the preview (and the list of what each message can use). Kept short on purpose, and race
// posts carry no odds: the overlay shows them.
const ODDS = 'win ×6.5 · top5 ×3.1 · top10 ×2.2 · crash ×7.2 · under 3.5x ×1.75 · over ×1.8';
const GRID = 'Start P12/20 · SOF 1,850 · you 2,100';
const OFF: [string, string, string] = ['', '', ''];

export const TEXTS: Record<string, Text> = {
  open_boost: {
    label: 'Bets open at qualifying (boosted odds)', group: 'Race', vars: { bonus: '0.5', bet: '!bet', close: '5', grid: 'Qualifying: P9/20 so far · SOF 1,850 · you 2,100', odds: ODDS },
    v: ['🏁 Bets open · ⭐ +{bonus} until my first flying lap · {bet}', '🏁 BETS OPEN PowerUpL ⭐ +{bonus} until my first flying lap · {bet}', '🏁 Bets open · ⭐ +{bonus}'],
  },
  open_noqualy: {
    label: 'Bets open (no qualifying)', group: 'Race', vars: { bet: '!bet', close: '5', grid: GRID, odds: ODDS },
    v: ['🏁 Bets open · {bet}', '🏁 BETS OPEN PowerUpL {bet}', '🏁 Bets open'],
  },
  open: {
    label: 'Bets open', group: 'Race', vars: { bet: '!bet', close: '5', grid: GRID, odds: ODDS },
    v: ['🏁 Bets open · {bet}', '🏁 BETS OPEN PowerUpL {bet}', '🏁 Bets open'],
  },
  boost_over: {
    label: 'First flying lap done: boost over', group: 'Race', vars: { laptime: '1:32.418', grid: GRID, odds: ODDS },
    v: ['⏱ {laptime}, boost over', '⏱ {laptime}, boost OVER NotLikeThis', '⏱ Boost over'],
  },
  grid_set: { label: 'Grid set (off unless you write your own)', group: 'Race', vars: { grid: GRID, odds: ODDS }, v: OFF },
  new_odds: { label: 'New odds after a grid-slot fix (off unless you write your own)', group: 'Race', vars: { grid: GRID, odds: ODDS }, v: OFF },
  green: {
    label: 'Green flag', group: 'Race', vars: { close: '5', odds: ODDS },
    v: ['🟢 Bets close in {close} min', '🟢 GREEN PowerUpL {close} min to bet', '🟢 {close} min'],
  },
  closing: {
    label: 'Bets close in 1 minute', group: 'Race', vars: { grid: GRID, odds: ODDS },
    v: ['⏳ 1 min to bet', '⏳ 1 MIN LEFT HSCheers', '⏳ 1 min'],
  },
  closed: {
    label: 'Bets closed', group: 'Race', vars: { total: '565 cR', people: '6' },
    v: ['🔒 Bets closed · {total}', '🔒 BETS LOCKED · {total} BibleThump', '🔒 Closed'],
  },
  result: {
    label: 'Result', group: 'Race', vars: { result: 'Finished P4 with 6x', wins: 'top5 + over', winners: 'pixel_wren +570, ModMarta +80, lurkingotter +52' },
    v: ['🏆 {wins} · {winners}', '🏆 {wins} Kreygasm {winners}', '🏆 {wins}'],
  },
  result_none: {
    label: 'Result, nobody won', group: 'Race', vars: { result: 'Finished P4 with 6x', wins: 'top5 + over' },
    v: ['🏆 {wins} · no winners', '🏆 {wins} · nobody called it LUL', '🏆 {wins}'],
  },
  result_wait: { label: 'Result unsure: waiting before paying out', group: 'Race', vars: {}, v: ['⏳ Checking the result', '⏳ Checking the result SeemsGood', '⏳ Checking'] },
  voided: { label: 'Bets voided (refund)', group: 'Race', vars: { why: 'left the race before the start' }, v: ['↩️ Bets refunded', '↩️ Bets OFF, refunded', '↩️ Refunded'] },
  undo: { label: 'Result undone', group: 'Race', vars: { result: 'Finished P5 with 6x' }, v: ['↩️ Result undone', '↩️ Result undone NotLikeThis', '↩️ Undone'] },
  undo_refund: { label: 'Refund undone', group: 'Race', vars: {}, v: ['↩️ Bets back on', '↩️ Bets BACK ON', '↩️ Back on'] },
  bet_ok: {
    label: '!bet placed', group: 'Replies', vars: { amount: '100', pick: 'top5', x: '3.1', pays: '310', balance: '400' },
    v: ['✅ {amount} on {pick}', '✅ {amount} on {pick} Kreygasm', '✅'],
  },
  bet_final: { label: '!bet again in the same market', group: 'Replies', vars: { market: 'finish', amount: '100', pick: 'top5', x: '3.1' }, v: ['already on {pick}', 'already on {pick} Kappa', 'already in'] },
  bet_help: {
    label: '!bet with nothing after it (the rules)', group: 'Replies',
    vars: { bet: '!bet', min: '10', max: '500', inc: 'under/over 3.5x', open: 'opens in qualy (+0.5 till my 1st flying lap) or at load-in', boost: ' (+0.5 till my 1st flying lap)', close: '5', odds: ODDS },
    v: [
      '{bet} <pick> <cR> · win, top5 (P2-5), top10 (P6-10), top20, top30, crash (meatball/DNF), {inc} · 1 per group, final · {open}, closes {close} min after green',
      '{bet} <pick> <cR> · win, top5 (P2-5), top10 (P6-10), top20, top30, crash (meatball/DNF), {inc} · 1 per group, FINAL · {open}, closes {close} min after green PowerUpR',
      '{bet} <pick> <cR> · win top5 top10 top20 top30 crash {inc}',
    ],
  },
  bet_unknown: { label: '!bet with an unknown pick', group: 'Replies', vars: { pick: 'p1', picks: 'win top5 top10 crash under over' }, v: ['picks: {picks}', 'picks: {picks} LUL', '{picks}'] },
  bet_closed: { label: '!bet on a pick not offered this race (field too small, incidents past the line)', group: 'Replies', vars: { pick: 'top20', picks: 'win top5 top10 crash under over' }, v: ['{pick} not on · picks: {picks}', '{pick} not on LUL picks: {picks}', '{pick} off · {picks}'] },
  bet_locked: { label: 'Bets already closed', group: 'Replies', vars: {}, v: ['bets closed', 'bets locked NotLikeThis', 'closed'] },
  bet_none: { label: 'No bets open', group: 'Replies', vars: {}, v: ['no bets open', 'no bets open SeemsGood', 'none open'] },
  bet_min: { label: 'Bet below the minimum', group: 'Replies', vars: { min: '10' }, v: ['min {min} cR', 'min {min} cR Kappa', 'min {min}'] },
  bet_max: { label: 'Bet above the maximum', group: 'Replies', vars: { max: '500' }, v: ['max {max} cR', 'max {max} cR LUL', 'max {max}'] },
  bet_broke: { label: 'Not enough cR', group: 'Replies', vars: { balance: '40' }, v: ['you have {balance} cR', 'you have {balance} cR BibleThump', '{balance} cR'] },
  bet_usage: { label: '!bet without an amount', group: 'Replies', vars: { bet: '!bet' }, v: ['{bet} <pick> <cR>', '{bet} <pick> <cR> SeemsGood', '{bet} <pick> <cR>'] },
  bet_driver: { label: 'You trying to bet', group: 'Replies', vars: {}, v: ["driver can't bet", 'nice try Kappa', 'no'] },
  cr: { label: '!cr', group: 'Replies', vars: { cr: '1,240 cR', rank: '4', count: '57' }, v: ['{cr} (#{rank})', '{cr}, #{rank} SeemsGood', '{cr}'] },
  cr_other: { label: '!cr <name>', group: 'Replies', vars: { name: 'pixel_wren', cr: '1,320 cR', rank: '2', count: '57' }, v: ['{name}: {cr} (#{rank})', '{name}: {cr}, #{rank}', '{name}: {cr}'] },
  cr_none: { label: '!cr <name> without cRating', group: 'Replies', vars: { name: 'somebody' }, v: ['{name}: no cR', '{name}: no cR BibleThump', '{name}: 0'] },
  crtop: { label: '!crtop', group: 'Replies', vars: { top: '1. ModMarta 1,480 · 2. pixel_wren 1,320 · 3. NeonBadger 610' }, v: ['🏆 {top}', '🏆 PowerUpL {top} PowerUpR', '{top}'] },
  crtop_none: { label: '!crtop with nobody yet', group: 'Replies', vars: {}, v: ['no cR yet', 'no cR yet SeemsGood', 'none'] },
};

/** The template in use: a style's text, your own (a string), or '' = off. */
export function template(key: string, config = useCRating.getState().config): string {
  const t = TEXTS[key];
  const pick = config.texts?.[key];
  if (typeof pick === 'string') return pick;
  return t.v[pick ?? config.style ?? 0] ?? t.v[0];
}

export const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)).replace(/\s+/g, ' ').trim();

/** A message to send ('' = switched off). */
export const msg = (key: string, vars: Record<string, string | number> = {}) => fill(template(key), vars);
