// Every chat message the cRating bot sends, in three styles (Classic, Hype with Twitch emotes, Short). The panel picks
// a style for all of them, and can switch one message to another style, your own text, or off. `{name}` = a value.
import { useCRating } from './crating';

export const STYLES = ['Classic', 'Hype', 'Short'] as const;
type Text = { label: string; group: 'Race' | 'Replies'; vars: Record<string, string>; v: [string, string, string] };

// vars = sample values for the preview (and the list of what each message can use)
const ODDS = 'win ×6.5 · top5 ×3.1 · top10 ×2.2 · crash ×7.2 · under 3.5x ×1.75 · over ×1.8';
const GRID = 'Start P12/20 · SOF 1,850 · you 2,100';

export const TEXTS: Record<string, Text> = {
  open_boost: {
    label: 'Bets open at qualifying (boosted odds)', group: 'Race', vars: { grid: 'Qualifying: P9/20 so far · SOF 1,850 · you 2,100', odds: 'win ×7 · top5 ×3.6 · top10 ×2.7 · crash ×7.7 · under 3.5x ×2.25 · over ×2.3', bonus: '0.5', bet: '!bet', close: '5' },
    v: [
      '🏁 Bets are open for the race! ⭐ Boosted odds: +{bonus} on every pick until I finish my first flying lap in qualifying. {grid} · {odds} · {bet} <pick> <amount> · open until {close} min into the race.',
      '🏁 BETS ARE OPEN PowerUpL ⭐ BOOSTED ODDS +{bonus} until my first flying lap, get in early! Kreygasm {odds} · {bet} <pick> <amount> PowerUpR',
      '🏁 Bets open · ⭐ +{bonus} until my first flying lap: {odds} · {bet} <pick> <amount>',
    ],
  },
  open_noqualy: {
    label: 'Bets open (no qualifying)', group: 'Race', vars: { grid: GRID, odds: ODDS, bet: '!bet', close: '5' },
    v: [
      '🏁 Bets are open for the race! No qualifying, so the grid goes by iRating: {grid} · {odds} · {bet} <pick> <amount> · open until {close} min into the race.',
      '🏁 BETS ARE OPEN PowerUpL No qualy, grid by iRating: {grid} SeemsGood {odds} · {bet} <pick> <amount> PowerUpR',
      '🏁 Bets open (grid by iRating): {odds} · {bet} <pick> <amount>',
    ],
  },
  open: {
    label: 'Bets open', group: 'Race', vars: { grid: GRID, odds: ODDS, bet: '!bet', close: '5' },
    v: [
      '🏁 Bets are open! {grid} · {odds} · {bet} <pick> <amount> · open until {close} min into the race, odds drop as it goes.',
      '🏁 BETS ARE OPEN PowerUpL {grid} · {odds} · {bet} <pick> <amount> · odds drop once we go green, don\'t wait! PowerUpR',
      '🏁 Bets open: {odds} · {bet} <pick> <amount>',
    ],
  },
  boost_over: {
    label: 'First flying lap done: boost over', group: 'Race', vars: { laptime: '1:32.418', grid: 'Qualifying: P6/20 so far · SOF 1,850 · you 2,100', odds: 'win ×5.6 · top5 ×2.6 · top10 ×2.4 · crash ×7.2 · under 3.5x ×1.75 · over ×1.8' },
    v: [
      '⏱ First flying lap done ({laptime})! ⭐ Boosted odds are over NotLikeThis Odds now: {grid} · {odds}',
      '⏱ FLYING LAP IN: {laptime} 🏎️💨 Boost is OVER, too slow LUL Odds now: {odds}',
      '⏱ Lap done ({laptime}), boost over: {odds}',
    ],
  },
  grid_set: {
    label: 'Grid set (race session loaded)', group: 'Race', vars: { grid: GRID, odds: ODDS },
    v: ['📋 Grid set: {grid} · {odds}', '📋 GRID IS SET SeemsGood {grid} · last odds before the green: {odds}', '📋 {grid} · {odds}'],
  },
  new_odds: {
    label: 'New odds (fixed grid slot)', group: 'Race', vars: { grid: GRID, odds: ODDS },
    v: ['📊 New odds: {grid} · {odds}', '📊 Odds shake-up! {grid} · {odds}', '📊 {odds}'],
  },
  green: {
    label: 'Green flag', group: 'Race', vars: { close: '5', odds: ODDS },
    v: [
      '🟢 Green flag! Bets stay open for {close} more minutes. Odds now follow my position and drop the longer you wait: {odds}',
      '🟢 GREEN GREEN GREEN PowerUpL {close} min left to bet and the odds drop every second Kreygasm {odds} PowerUpR',
      '🟢 Green! {close} min to bet: {odds}',
    ],
  },
  closing: {
    label: 'Bets close in 1 minute', group: 'Race', vars: { grid: 'P7/20 at 4:00 · SOF 1,850 · you 2,100', odds: 'win ×5.1 · top5 ×1.6 · top10 ×2.4 · crash ×6.6 · under 3.5x ×2.4 · over ×1.15' },
    v: ['⏳ Bets close in 1 minute: {grid} · {odds}', '⏳ 1 MINUTE LEFT to get your bets in! {grid} · {odds} HSCheers', '⏳ 1 min left: {odds}'],
  },
  closed: {
    label: 'Bets closed', group: 'Race', vars: { total: '565 cR', people: '6' },
    v: ['🔒 Bets closed: {total} on the line. Good luck!', '🔒 BETS LOCKED: {total} on the line from {people} of you. Pray for me BibleThump', '🔒 Closed: {total} on the line'],
  },
  result: {
    label: 'Result', group: 'Race', vars: { result: 'Finished P4 with 6x', wins: 'top5 + over', winners: 'pixel_wren +570, ModMarta +80, lurkingotter +52' },
    v: ['🏆 {result}: {wins} win · {winners}', '🏆 {result}! {wins} cash in Kreygasm Big winners: {winners}', '🏆 {result}: {wins} · {winners}'],
  },
  result_none: {
    label: 'Result, nobody won', group: 'Race', vars: { result: 'Finished P4 with 6x', wins: 'top5 + over' },
    v: ['🏆 {result}: {wins} win · nobody called it', '🏆 {result}! {wins} win… and NOBODY called it LUL', '🏆 {result}: {wins} · no winners'],
  },
  result_wait: {
    label: 'Result unsure: waiting before paying out', group: 'Race', vars: {},
    v: ['⏳ Checking the official result before bets pay out…', '⏳ Hold on, checking the official result before paying out SeemsGood', '⏳ Checking the result…'],
  },
  voided: {
    label: 'Bets voided (refund)', group: 'Race', vars: { why: 'left the race before the start' },
    v: ['↩️ Bets voided ({why}). Everyone got their cR back.', '↩️ Bets are OFF ({why}), everyone gets their cR back SeemsGood', '↩️ Voided ({why}), cR refunded'],
  },
  undo: {
    label: 'Result undone', group: 'Race', vars: { result: 'Finished P5 with 6x' },
    v: [
      '↩️ Correction: the bet result ({result}) is undone and payouts were taken back. Bets will be settled again.',
      '↩️ Hold up NotLikeThis that result ({result}) was wrong, payouts taken back, fixing it now',
      '↩️ Result undone ({result}), settling again',
    ],
  },
  undo_refund: {
    label: 'Refund undone', group: 'Race', vars: {},
    v: ['↩️ Correction: that refund is undone, the bets are back on and will be settled again.', '↩️ Wait, bets are BACK ON, that refund was a mistake NotLikeThis', '↩️ Refund undone, bets back on'],
  },
  bet_ok: {
    label: '!bet placed', group: 'Replies', vars: { amount: '100', pick: 'top5', x: '3.1', pays: '310', balance: '400' },
    v: ['{amount} cR on {pick} at ×{x} (pays {pays}). Bets are final. Balance: {balance} cR', 'locked in Kreygasm {amount} cR on {pick} at ×{x}, pays {pays}! Balance: {balance} cR', '✅ {amount} on {pick} ×{x} → {pays} · {balance} left'],
  },
  bet_final: {
    label: '!bet again in the same market', group: 'Replies', vars: { market: 'finish', amount: '100', pick: 'top5', x: '3.1' },
    v: ['your {market} bet is final: {amount} cR on {pick} at ×{x}.', 'no take-backs Kappa your {market} bet stays {amount} cR on {pick} at ×{x}', '{market} bet already in: {amount} on {pick} ×{x}'],
  },
  bet_help: {
    label: '!bet with nothing after it (the rules; the live odds follow in a second message while bets are open)', group: 'Replies',
    vars: { bet: '!bet', oddscmd: '!odds', min: '10', max: '500', inc: 'under/over 3.5x incidents', open: "in qualifying (+0.5 odds until my first flying lap), or when I load in if there's none", boost: ' (+0.5 odds until my first flying lap)', close: '5', odds: ODDS },
    v: [
      'how to bet: {bet} <pick> <cR|all> ({min}-{max} cR). Picks: win · top5 = P2-5 · top10 = P6-10 · top20 = P11-20 · top30 = P21-30 (big fields) · crash = meatball or DNF · {inc}. One bet per group (finish, crash, incidents), final once placed, odds locked when you bet. Bets open {open} and close {close} min after the green; odds drop the longer you wait. {oddscmd} for live odds.',
      'HOW TO BET PowerUpL {bet} <pick> <cR|all> ({min}-{max} cR) PowerUpR win · top5 = P2-5 · top10 = P6-10 · top20 = P11-20 · top30 = P21-30 (big fields) · crash = meatball or DNF NotLikeThis · {inc}. One bet per group, FINAL once placed, odds locked when you bet. Bets open {open} and close {close} min after the green, odds drop the longer you wait Kreygasm {oddscmd} for live odds',
      '{bet} <pick> <cR|all> ({min}-{max}) · win, top5 P2-5, top10 P6-10, top20 P11-20, top30 P21-30, crash = meatball/DNF, {inc} · one per group, final · open {open}, close {close} min after green · {oddscmd}',
    ],
  },
  bet_unknown: {
    label: '!bet with an unknown pick', group: 'Replies', vars: { pick: 'p1', picks: 'win top5 top10 crash under over' },
    v: ['unknown pick "{pick}". Open picks: {picks}', '"{pick}"? LUL open picks: {picks}', 'picks: {picks}'],
  },
  bet_locked: {
    label: 'Bets already closed', group: 'Replies', vars: {},
    v: ['bets are closed for this race.', 'too late, bets are locked NotLikeThis', 'bets closed'],
  },
  bet_none: {
    label: 'No bets open', group: 'Replies', vars: {},
    v: ['no bets are open right now.', 'no bets open right now, wait for the next race SeemsGood', 'no bets open'],
  },
  bet_min: { label: 'Bet below the minimum', group: 'Replies', vars: { min: '10' }, v: ['minimum bet is {min} cR.', 'go bigger Kappa minimum bet is {min} cR', 'min {min} cR'] },
  bet_max: { label: 'Bet above the maximum', group: 'Replies', vars: { max: '500' }, v: ['maximum bet is {max} cR per pick.', 'easy there LUL max is {max} cR per pick', 'max {max} cR'] },
  bet_broke: { label: 'Not enough cR', group: 'Replies', vars: { balance: '40' }, v: ['you only have {balance} cR.', 'you only have {balance} cR BibleThump', 'you have {balance} cR'] },
  bet_usage: { label: '!bet without an amount', group: 'Replies', vars: { bet: '!bet' }, v: ['usage: {bet} <pick> <amount|all>', 'how much? {bet} <pick> <amount|all>', '{bet} <pick> <amount>'] },
  bet_driver: { label: 'You trying to bet', group: 'Replies', vars: {}, v: ["the driver can't bet on their own race.", "nice try Kappa the driver can't bet", "driver can't bet"] },
  odds: {
    label: '!odds', group: 'Replies', vars: { grid: GRID, odds: ODDS, bet: '!bet' },
    v: ['{grid} · {odds}', '{grid} · {odds} · {bet} <pick> <amount> SeemsGood', '{odds}'],
  },
  cr: { label: '!cr', group: 'Replies', vars: { cr: '1,240 cR', rank: '4', count: '57' }, v: ['you have {cr} (#{rank} of {count}).', "you're sitting on {cr}, #{rank} of {count} SeemsGood", '{cr} · #{rank}/{count}'] },
  cr_other: { label: '!cr <name>', group: 'Replies', vars: { name: 'pixel_wren', cr: '1,320 cR', rank: '2', count: '57' }, v: ['{name} has {cr} (#{rank} of {count}).', '{name} is sitting on {cr}, #{rank} of {count}', '{name}: {cr} · #{rank}/{count}'] },
  cr_none: { label: '!cr <name> without cRating', group: 'Replies', vars: { name: 'somebody' }, v: ['{name} has no cRating yet.', "{name} hasn't got any cRating yet BibleThump", '{name}: no cR yet'] },
  crtop: {
    label: '!crtop', group: 'Replies', vars: { top: '1. ModMarta 1,480 cR · 2. pixel_wren 1,320 cR · 3. NeonBadger 610 cR' },
    v: ['🏆 Top cRating: {top}', '🏆 cRating LEADERBOARD PowerUpL {top} PowerUpR', '🏆 {top}'],
  },
  crtop_none: { label: '!crtop with nobody yet', group: 'Replies', vars: {}, v: ['Nobody has cRating yet.', 'Nobody has cRating yet, be the first SeemsGood', 'No cRating yet'] },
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
