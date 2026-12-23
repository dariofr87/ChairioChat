// cRating + iRacing: memory decoding (synthetic image), payout math and caps, bets/redeems from chat.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { parseHeader, parseVarHeaders, readVar, parseSession } from './features/iracing/irsdk';
import { classField, useIracing } from './features/iracing/iracing';
import { betsView } from './features/crating/betsOverlay';
import { flush as flushBetLog } from './features/crating/betlog';
import { price, surprise, formOf, dnfOf, halfLine, incidentLine } from './features/crating/odds';
import { payouts, placeBet, openRound, lockRound, settleRound, voidRound, undoResult, redoResult, finishOutcome, crashOutcome, winsText, incidentOutcome, openPicks, type Bet } from './features/crating/bets';
import { useCRating, DEFAULT_CONFIG, change, balance, importData, exportData, undo } from './features/crating/crating';
import { handleCRating, startCRating, giftReceived, oddsLine } from './features/crating/run';
import { msg, TEXTS } from './features/crating/texts';
import { flyingWatcher, finishWatcher } from './features/iracing/iracing';
import { useSession } from './session';
import { restoreDurable, flushDurable } from './durable';
import { uploadLeaderboard, uploadPage, pageUrl, useWebsite } from './features/crating/website';
import { useSettings } from './settings';
import { useChat } from './features/chat/store';

/** A tiny iRacing memory image: header, 3 variables, session YAML, one data buffer. */
function image() {
  const yaml = `---
WeekendInfo:
 TrackName: spa
 SubSessionID: 777
 SeriesID: 228
SessionInfo:
 Sessions:
 - SessionNum: 0
   SessionType: Practice
 - SessionNum: 2
   SessionType: Race
   ResultsPositions:
   - Position: 1
     ClassPosition: 0
     CarIdx: 4
     Incidents: 0
     ReasonOutId: 0
     ReasonOutStr: Running
   - Position: 2
     ClassPosition: 1
     CarIdx: 1
     LapsComplete: 12
     Incidents: 4
     ReasonOutId: 32
     ReasonOutStr: Disconnected
   ResultsOfficial: 0
QualifyResultsInfo:
 Results:
 - Position: 0
   ClassPosition: 0
   CarIdx: 5
 - Position: 1
   ClassPosition: 0
   CarIdx: 4
 - Position: 2
   ClassPosition: 1
   CarIdx: 1
DriverInfo:
 DriverCarIdx: 1
 Drivers:
 - CarIdx: 0
   UserName: Pace Car
   CarIsPaceCar: 1
 - CarIdx: 1
   UserName: Chairio
   CarNumber: "7"
   IRating: 2500
   CarClassID: 74
 - CarIdx: 4
   UserName: Rival Racer
   CarNumber: "12"
   IRating: 3100
   CarClassID: 74
 - CarIdx: 5
   UserName: Fast Prototype
   CarNumber: "1"
   IRating: 4000
   CarClassID: 99
...
`;
  const b = new Uint8Array(4096);
  const d = new DataView(b.buffer);
  const i = (n: number, v: number) => d.setInt32(n * 4, v, true);
  i(1, 1); // connected
  i(3, 9); // sessionInfoUpdate
  i(4, yaml.length);
  i(5, 1000); // sessionInfoOffset
  i(6, 3); // numVars
  i(7, 112); // varHeaderOffset
  i(8, 2); // numBuf
  i(9, 300); // bufLen
  i(12, 50), i(13, 2500); // buffer 0: older
  i(16, 51), i(17, 3000); // buffer 1: newest
  const vh = (k: number, type: number, offset: number, count: number, name: string) => {
    const at = 112 + k * 144;
    d.setInt32(at, type, true), d.setInt32(at + 4, offset, true), d.setInt32(at + 8, count, true);
    b.set([...name].map((c) => c.charCodeAt(0)), at + 16);
  };
  vh(0, 2, 0, 1, 'SessionState');
  vh(1, 2, 4, 64, 'CarIdxClassPosition');
  vh(2, 4, 260, 1, 'Speed');
  b.set([...yaml].map((c) => c.charCodeAt(0)), 1000);
  d.setInt32(3000, 4, true); // racing
  d.setInt32(3004 + 4, 3, true); // car 1 in P3
  d.setFloat32(3260, 42.5, true);
  return b;
}

describe('iRacing memory', () => {
  it('reads the header, newest buffer, variables and session YAML', () => {
    const b = image();
    const h = parseHeader(b.subarray(0, 112));
    expect(h).toMatchObject({ connected: true, sessionInfoUpdate: 9, numVars: 3, bufOffset: 3000, tick: 51 });
    const vars = parseVarHeaders(b.subarray(112, 112 + 3 * 144), 3);
    const buf = b.subarray(h.bufOffset, h.bufOffset + h.bufLen);
    expect(readVar(buf, vars.get('SessionState'))).toBe(4);
    expect((readVar(buf, vars.get('CarIdxClassPosition')) as number[])[1]).toBe(3);
    expect(readVar(buf, vars.get('Speed'))).toBeCloseTo(42.5);
    expect(readVar(buf, vars.get('Nope'))).toBeUndefined();
    const s = parseSession(new TextDecoder('latin1').decode(b.subarray(h.sessionInfoOffset, h.sessionInfoOffset + h.sessionInfoLen)));
    expect(s.subSession).toBe('777');
    expect(s.series).toBe(228);
    expect(s.playerIdx).toBe(1);
    expect(s.drivers.map((x) => [x.idx, x.name, x.number, x.irating])).toEqual([[1, 'Chairio', '7', 2500], [4, 'Rival Racer', '12', 3100], [5, 'Fast Prototype', '1', 4000]]);
    expect(s.qualify).toEqual([5, 4, 1]);
    // your class only, grid slots within it
    expect(classField(s, 1, [0, 4, 0, 0, 3])).toEqual([{ ir: 2500, start: 2, now: 4, me: true }, { ir: 3100, start: 1, now: 3 }]);
    // no qualifying: iRating order (here you, 2500, start behind the 3100)
    const noQ = { ...s, qualify: [] };
    expect(classField(noQ, 1, []).map((e) => [e.ir, e.start])).toEqual([[2500, 2], [3100, 1]]);
    // cars that didn't qualify go behind the qualified ones, by iRating
    const extra = { ...s, qualify: [1], drivers: [...s.drivers, { idx: 6, name: 'Late', number: '9', irating: 5000, classId: 74 }] };
    expect(classField(extra, 1, []).map((e) => [e.ir, e.start])).toEqual([[2500, 1], [3100, 3], [5000, 2]]);
    const race = s.sessions.find((x) => x.type === 'Race')!;
    expect(race.num).toBe(2);
    expect(race.results.find((r) => r.carIdx === 1)).toMatchObject({ position: 2, classPosition: 2, laps: 12, incidents: 4, out: true, outReason: 'Disconnected' });
  });
});

const bet = (login: string, outcome: string, amount: number, odds = 2): Bet => ({ login, name: login, market: 'finish', outcome, amount, odds });
const ODDS = { win: 6, top5: 3, top10: 2.2, top20: 4, top30: 0, crash: 10, under: 1.8, over: 1.8 };

describe('fixed odds', () => {
  it('winners get stake × the odds they bet at; losing stakes are removed', () => {
    const p = payouts([bet('a', 'win', 100, 6), bet('b', 'win', 30, 5.5), bet('c', 'top5', 400)], 'win');
    expect(p.winners.map((w) => w.payout)).toEqual([600, 165]);
    expect(p.minted).toBe(500 + 135);
    expect(p.burned).toBe(400);
  });
  it('nobody right: every stake is removed', () => {
    const p = payouts([bet('a', 'win', 100)], 'dnf');
    expect(p.winners).toEqual([]);
    expect(p.burned).toBe(100);
  });
  const field = (n: number, myIr: number, myStart: number, ir: number) =>
    Array.from({ length: n }, (_, i) => (i + 1 === myStart ? { ir: myIr, start: i + 1, me: true } : { ir, start: i + 1 }));
  const cfg = { margin: 10, maxOdds: 10, closeAfter: 5, lateCut: 40, incidentLine: 3.5 };
  it('grid slot matters: pole pays less for a win than last', () => {
    const pole = price(field(20, 1500, 1, 1500), [], 3.5, cfg);
    const last = price(field(20, 1500, 20, 1500), [], 3.5, cfg);
    expect(pole.chance.win).toBeGreaterThan(0.1);
    expect(last.chance.win).toBeLessThan(0.02);
    expect(last.odds.win).toBe(10); // capped
    expect(last.odds.top20).toBeLessThan(pole.odds.top20);
  });
  it('starting last in a weak field still makes a good finish more likely', () => {
    const strong = price(field(20, 2500, 20, 1500), [], 3.5, cfg);
    const equal = price(field(20, 1500, 20, 1500), [], 3.5, cfg);
    expect(strong.chance.top20).toBeLessThan(equal.chance.top20);
    expect(strong.chance.win + strong.chance.top5).toBeGreaterThan(1.5 * (equal.chance.win + equal.chance.top5));
    expect(strong.odds.top5).toBeLessThan(equal.odds.top5);
    expect(strong.info).toMatchObject({ start: 20, field: 20, ir: 2500 });
    expect(Math.abs(strong.info.sof - 1541)).toBeLessThan(5);
  });
  it('house margin: picks pay less than fair; long shots and near-certain picks stay open (maxOdds / ×1.05)', () => {
    const p = price(field(20, 2000, 5, 1500), [], 3.5, cfg);
    for (const [k, o] of Object.entries(p.odds)) if (o > 1.05 && o < 10) expect(o * p.chance[k]).toBeLessThanOrEqual(0.9001);
    const sure = price(field(2, 5000, 1, 500), [], 3.5, cfg);
    expect(sure.odds.win).toBeGreaterThanOrEqual(1.05);
    expect(sure.odds.win).toBeLessThan(1.2);
    // iRacing's iRating scale plus bad races: 2k above a 3.5k field on pole is a good bet, not a sure one
    const fast = price(Array.from({ length: 20 }, (_, i) => ({ ir: i ? 3500 : 5500, start: i + 1, ...(!i && { me: true }) })), [], 3.5, cfg);
    expect(fast.chance.win).toBeLessThan(0.5);
    expect(fast.odds.win).toBeGreaterThan(1.8);
    const hopeless = price(field(20, 500, 20, 4000), [], 3.5, cfg);
    expect(hopeless.odds.win).toBe(10);
    // the case from a real race: P5 in a ~2.5k field, you a bit slower than them
    const p5 = price(Array.from({ length: 20 }, (_, i) => ({ ir: i === 4 ? 1600 : 2600, start: i + 1, ...(i === 4 && { me: true }) })), [], 3.5, cfg);
    expect(p5.odds.win).toBeGreaterThan(0);
  });
  it('topX needs at least X cars in the class', () => {
    const p = (n: number) => price(field(n, 1500, Math.ceil(n / 2), 1500), [], 3.5, cfg).odds;
    expect(p(4)).toMatchObject({ top5: 0, top10: 0, top20: 0, top30: 0 });
    expect(p(4).win).toBeGreaterThan(0);
    expect(p(9).top5).toBeGreaterThan(0);
    expect(p(9).top10).toBe(0);
    expect(p(12).top10).toBeGreaterThan(0);
    expect(p(12).top20).toBe(0);
    expect(p(25).top20).toBeGreaterThan(0);
    expect(p(25).top30).toBe(0);
  });
  it('crash odds (meatball or DNF) learn from your last races', () => {
    const fresh = price(field(10, 1500, 5, 1500), [], 3.5, cfg);
    expect(fresh.chance.crash).toBeCloseTo(0.125, 3);
    const messy = Array.from({ length: 10 }, (_, i) => ({ at: i, pos: 5, field: 10, start: 5, inc: 8, dnf: i < 3 }));
    expect(price(field(10, 1500, 5, 1500), messy, 3.5, cfg).chance.crash).toBeGreaterThan(fresh.chance.crash);
    const meatballs = Array.from({ length: 10 }, (_, i) => ({ at: i, pos: 5, field: 10, start: 5, inc: 8, dnf: false, crash: i < 5 }));
    expect(price(field(10, 1500, 5, 1500), meatballs, 3.5, cfg).chance.crash).toBeGreaterThan(0.3);
  });
  it('incident line: a half point that splits your recent races about 50/50', () => {
    const race = (inc: number, dnf = false) => ({ at: 0, pos: 5, field: 10, start: 5, inc, dnf });
    expect(halfLine(4)).toBe(3.5); // old whole-number setting: under = fewer than 4
    expect(halfLine(3.5)).toBe(3.5);
    expect(incidentLine([], 3.5)).toBe(3.5);
    const fresh = price(field(10, 1500, 5, 1500), [], 3.5, cfg);
    expect(Math.abs(fresh.chance.over - 0.5)).toBeLessThan(0.06);
    expect(fresh.odds.over).toBeCloseTo(fresh.odds.under, 0);
    // a clean driver: line comes down; a messy one: it goes up. DNFs don't count.
    const clean = [0, 0, 1, 2, 0, 1, 0, 2, 1, 0, 0, 4].map((x) => race(x));
    const messy = [8, 6, 12, 9, 4, 10, 7, 8, 11, 6, 9, 14].map((x) => race(x));
    expect(incidentLine(clean, 3.5)).toBeLessThan(2);
    expect(incidentLine(messy, 3.5)).toBeGreaterThan(6);
    expect(incidentLine([...clean, race(40, true)], 3.5)).toBe(incidentLine(clean, 3.5));
    for (const h of [clean, messy]) {
      const p = price(field(10, 1500, 5, 1500), h, incidentLine(h, 3.5), cfg);
      expect(Math.abs(p.chance.over - 0.5)).toBeLessThan(0.15);
    }
    // races in this series count first: a clean driver overall who is messy in this series gets a high line
    const inSeries = [7, 9, 8, 10, 6, 9, 8, 11].map((x) => ({ ...race(x), series: 228 }));
    const mixed = [...clean, ...inSeries.slice(0, 2), ...clean, ...inSeries.slice(2)];
    expect(incidentLine(mixed, 3.5)).toBeLessThan(incidentLine(mixed, 3.5, 228));
    expect(incidentLine(mixed, 3.5, 228)).toBeGreaterThan(5);
    expect(incidentLine(mixed, 3.5, 999)).toBe(incidentLine(mixed, 3.5)); // no races in that series: all races
    const p228 = price(field(10, 1500, 5, 1500), mixed, incidentLine(mixed, 3.5, 228), cfg, undefined, 228);
    expect(p228.info).toMatchObject({ series: 228, seriesRaces: 8 });
    expect(Math.abs(p228.chance.over - 0.5)).toBeLessThan(0.15);
    // settling: 3x is under a 3.5 line, 4x is over
    expect([incidentOutcome(3, 3.5), incidentOutcome(4, 3.5)]).toEqual(['under', 'over']);
  });
  it('finish odds learn your form: beating the expected finish again and again shortens good picks', () => {
    const f = field(20, 1500, 10, 1500);
    const base = price(f, [], 3.5, cfg);
    expect(base.info.form + 0).toBe(0);
    const z = surprise(base.dist, 2)!; // P2 from P10 in an equal field: much better than expected
    expect(z).toBeLessThan(-1);
    expect(surprise(base.dist, 19)!).toBeGreaterThan(1);
    const good = Array.from({ length: 10 }, (_, i) => ({ at: i, pos: 2, field: 20, start: 10, inc: 2, dnf: false, z }));
    const p = price(f, good, 3.5, cfg);
    expect(p.info.form).toBeGreaterThan(0.5);
    expect(p.chance.win + p.chance.top5).toBeGreaterThan(2 * (base.chance.win + base.chance.top5));
    // in a series: those races first, your overall form fills in while there are few
    const bad = surprise(base.dist, 14)!;
    const tough = [...good, ...Array.from({ length: 8 }, (_, i) => ({ at: i, pos: 14, field: 20, start: 10, inc: 2, dnf: false, z: bad, series: 7 }))];
    expect(formOf(tough, 7)).toBeLessThan(0);
    expect(formOf(tough, 7)).toBeGreaterThan(formOf(tough.slice(-8), 7)); // the good overall form softens it
    expect(formOf(tough)).toBeGreaterThan(formOf(tough, 7));
    expect(formOf(tough, 99)).toBe(formOf(tough)); // no races in that series
    const fSeries = price(f, tough, 3.5, cfg, undefined, 7);
    expect(fSeries.chance.win + fSeries.chance.top5).toBeLessThan(base.chance.win + base.chance.top5);
    // DNFs too
    const crashy = Array.from({ length: 6 }, (_, i) => ({ at: i, pos: 0, field: 20, start: 10, inc: 9, dnf: i < 4, series: 7 }));
    expect(dnfOf([...good, ...crashy], 7)).toBeGreaterThan(2 * dnfOf([...good, ...crashy]));
    // one good race barely moves it
    expect(formOf(good.slice(0, 1))).toBeLessThan(0.4);
  });
  it('in the race: odds follow the live position, count incidents so far, and drop with time', () => {
    const f = field(20, 1500, 15, 1500).map((e) => ({ ...e, now: e.me ? 3 : e.start < 3 ? e.start : e.start >= 15 ? e.start : e.start + 1 }));
    const grid = price(f, [], 3.5, cfg);
    const green = price(f, [], 3.5, cfg, { minutes: 0, incidents: 0 });
    const late = price(f, [], 3.5, cfg, { minutes: 4, incidents: 0 });
    expect(green.info.pos).toBe(3);
    expect(green.chance.top5).toBeGreaterThan(grid.chance.top5); // up to P3 from P15
    expect(late.odds.top5).toBeLessThan(green.odds.top5);
    expect(late.odds.top5).toBeCloseTo(green.odds.top5 * (1 - 0.4 * 0.8), 0);
    const crashy = price(f, [], 3.5, cfg, { minutes: 1, incidents: 4 });
    expect(crashy.odds.over).toBe(0); // already over the line
    expect(price(f, [], 3.5, cfg, { minutes: 1, incidents: 2 }).chance.over).toBeGreaterThan(green.chance.over);
  });
  it('position buckets', () => {
    expect([1, 2, 5, 6, 10, 11, 20, 21, 30, 31].map((p) => finishOutcome(p, false))).toEqual(['win', 'top5', 'top5', 'top10', 'top10', 'top20', 'top20', 'top30', 'top30', 'p31+']);
    expect(finishOutcome(2, true)).toBe('none');
    expect([crashOutcome(true), crashOutcome(false)]).toEqual(['crash', 'none']);
    expect(winsText({ finish: 'none', crash: 'crash', incidents: 'over' })).toBe('crash + over');
  });
});

describe('cRating', () => {
  beforeEach(() => {
    useCRating.setState({ config: { ...DEFAULT_CONFIG, start: 100, style: 0, showPosts: true }, viewers: {}, log: [], rewards: [], round: null, last: null, races: [] }); // tests count from a 100 start
    useSession.setState({ demo: true, channel: 'demo' });
    useChat.setState({ messages: [] });
  });

  it('new viewers start with the starting balance; bets are capped and need the cR', () => {
    openRound('r1', 3.5, ODDS);
    expect(placeBet('ann', 'Ann', 'p1', '50', 'demo').ok).toBe(true);
    expect(balance('ann')).toBe(50);
    expect(placeBet('ann', 'Ann', 'under', '500', 'demo').text).toBe('you have 50 cR');
    expect(placeBet('ann', 'Ann', 'under', '5', 'demo').text).toBe('min 10 cR');
    change('ann', 'Ann', 5000, 'test');
    expect(placeBet('ann', 'Ann', 'crash', '900', 'demo').text).toBe('max 500 cR');
    expect(placeBet('demo', 'demo', 'p1', '50', 'demo').text).toBe("driver can't bet");
    expect(placeBet('ann', 'Ann', 'pole', '50', 'demo').text).toMatch(/^picks: win/);
  });

  it('a bet is final: no second bet in the same market, the other markets are still open', () => {
    openRound('r1', 3.5, ODDS);
    expect(placeBet('ann', 'Ann', 'win', '50', 'demo').text).toBe('✅ 50 on win');
    expect(placeBet('ann', 'Ann', 'top5', '20', 'demo').text).toBe('already on win');
    expect(placeBet('ann', 'Ann', 'win', '20', 'demo').ok).toBe(false);
    expect(placeBet('ann', 'Ann', 'dnf', '20', 'demo').text).toBe('✅ 20 on crash'); // dnf = crash
    expect(placeBet('ann', 'Ann', 'over', '20', 'demo').ok).toBe(true);
    expect(balance('ann')).toBe(10);
    expect(useCRating.getState().round!.bets.map((b) => b.outcome)).toEqual(['win', 'crash', 'over']);
  });

  it('locks, then pays winners; voiding refunds everyone', () => {
    openRound('r1', 3.5, ODDS);
    placeBet('ann', 'Ann', 'top5', '100', 'demo');
    placeBet('bob', 'Bob', 'p1', '50', 'demo'); // p1 = win
    placeBet('bob', 'Bob', 'under', '50', 'demo');
    lockRound();
    expect(placeBet('cat', 'Cat', 'p1', '10', 'demo').text).toMatch(/closed/);
    const s = settleRound({ finish: 'top5' }, 'Finished P3')!; // no incidents result: that market is refunded
    expect(s.winners.map((w) => [w.login, w.payout])).toEqual([['ann', 300]]); // 100 × 3
    expect(s.burned).toBe(50); // Bob's p1 stake
    expect(balance('ann')).toBe(300);
    expect(balance('bob')).toBe(50); // incidents market refunded
    openRound('r2', 3.5, ODDS);
    placeBet('ann', 'Ann', 'p1', '200', 'demo');
    voidRound('test');
    expect(balance('ann')).toBe(300);
    openRound('r3', 3.5, ODDS);
    expect(placeBet('ann', 'Ann', 'top30', '50', 'demo').text).toMatch(/^top30 not on/);
    voidRound('test');
    openRound('r4', 3.5, ODDS, { start: 3, field: 16, sof: 1500, ir: 1500, dnf: 0.08, over: 1, form: 0, incidents: 4 });
    expect(placeBet('ann', 'Ann', 'top30', '50', 'demo').text).toBe('top30 not on · picks: ' + openPicks(useCRating.getState().round!).join(' '));
    useCRating.setState((s) => ({ round: s.round && { ...s.round, odds: { ...s.round.odds, under: 0 } } }));
    expect(placeBet('ann', 'Ann', 'under', '50', 'demo').text).toMatch(/^under not on · picks: .*over/);
  });

  it('bot messages: one style for all, another style, your own text or off per message', () => {
    for (const t of Object.values(TEXTS)) for (const v of t.v) expect(v.match(/\{(\w+)\}/g)?.every((x) => x.slice(1, -1) in t.vars) ?? true).toBe(true);
    expect(msg('closed', { total: '50 cR', people: 2 })).toBe('🔒 Bets closed · 50 cR');
    useCRating.setState((s) => ({ config: { ...s.config, style: 1 } }));
    expect(msg('closed', { total: '50 cR', people: 2 })).toBe('🔒 BETS LOCKED · 50 cR BibleThump');
    useCRating.setState((s) => ({ config: { ...s.config, texts: { closed: 2, green: 'GO {close}', voided: '' } } }));
    expect(msg('closed', { total: '50 cR' })).toBe('🔒 Closed');
    // short on purpose, and race posts carry no odds (only !odds does)
    for (const [k, t] of Object.entries(TEXTS)) for (const v of t.v) {
      expect(v.length).toBeLessThanOrEqual(70);
      if (k !== 'odds') expect(v).not.toContain('{odds}');
    }
    expect(msg('green', { close: 5 })).toBe('GO 5');
    expect(msg('voided', { why: 'x' })).toBe('');
    useCRating.setState((s) => ({ config: { ...s.config, style: 0, texts: {}, showPosts: true } }));
  });

  it('first flying lap: the out lap and laps that touch pit road never count', () => {
    const f = flyingWatcher();
    // in the pit box, cross the line on pit road, out lap, then the flying lap
    expect(f('q', 0, true, true, 0)).toBe(0);
    expect(f('q', 1, true, true, 0)).toBe(0);
    expect(f('q', 1, false, true, 0)).toBe(0);
    expect(f('q', 2, false, true, -1)).toBe(0); // out lap done
    expect(f('q', 2, false, true, -1)).toBe(0);
    expect(f('q', 3, false, true, 0)).toBe(-1); // flying lap done, time not in yet
    expect(f('q', 3, false, true, 92.418)).toBe(92.418);
    expect(f('q', 4, false, true, 91)).toBe(92.418); // kept
    // joined mid-lap: that lap doesn't count; a tow back to the pits starts over
    const g = flyingWatcher();
    expect(g('q', 5, false, true, 0)).toBe(0);
    expect(g('q', 6, false, true, 90)).toBe(0);
    expect(g('q', 6, true, true, 90)).toBe(0);
    expect(g('q', 7, false, true, 90)).toBe(0);
    expect(g('q', 8, false, true, 90)).toBe(-1); // still the lap before's time
    expect(g('q', 8, false, true, 89.5)).toBe(89.5);
    // a new session starts over
    expect(g('r', 0, false, true, 0)).toBe(0);
  });

  it('bets overlay: picks with odds and cR, latest bets, then the result for a minute', () => {
    openRound('r1', 3.5, ODDS);
    placeBet('ann', 'Ann', 'win', '50', 'demo');
    placeBet('bob', 'Bob', 'top5', '40', 'demo');
    placeBet('cat', 'Cat', 'top5', '30', 'demo');
    const v = betsView(useCRating.getState().round, null, { grid: 'Start P4/20', closesAt: 123, command: '!bet' }) as any;
    expect(v).toMatchObject({ state: 'open', closesAt: 123, total: 120, people: 3, grid: 'Start P4/20' });
    expect(v.markets[0].picks.find((p: any) => p.code === 'top5')).toMatchObject({ odds: 3, cr: 70, n: 2 });
    // picks that can't be bet on are left out (overlay, chat odds line, unknown-pick reply)
    expect(v.markets[0].picks.find((p: any) => p.code === 'top30')).toBeUndefined();
    expect(oddsLine()).not.toContain('top30');
    expect(oddsLine()).toContain('top20');
    expect(placeBet('dan', 'Dan', 'p9', '10', 'demo').text).toBe('picks: win top5 top10 top20 crash under over');
    expect(v.markets[1].title).toBe('Crash (meatball or DNF)');
    expect(v.markets[2].title).toBe('Incidents 3.5x');
    expect(v.recent.map((r: any) => r.name)).toEqual(['Cat', 'Bob', 'Ann']);
    lockRound();
    expect(betsView(useCRating.getState().round, null, { grid: '', closesAt: 123, command: '!bet' })).toMatchObject({ state: 'closed', closesAt: null });
    const s = settleRound({ finish: 'top5', incidents: 'under' }, 'Finished P3 with 2x')!;
    const r = betsView(null, s, { grid: '', closesAt: null, command: '!bet', now: s.at + 1000 }) as any;
    expect(r).toMatchObject({ state: 'result', wins: 'top5 + under', winners: [{ name: 'Bob', profit: 80 }, { name: 'Cat', profit: 60 }] });
    expect(betsView(null, s, { grid: '', closesAt: null, command: '!bet', now: s.at + 61_000 })).toEqual({ state: 'none' });
  });

  it('opens at qualifying with boosted odds until the first flying lap, reprices when the grid is set, never reopens a voided event', () => {
    const field = (me: number) => Array.from({ length: 16 }, (_, i) => ({ ir: 1800, start: i + 1, ...(i + 1 === me && { me: true }) }));
    const sim = { source: 'demo', connected: true, raceKey: 'e:2', series: 7, state: 4, driver: 'Me', position: 0, fieldSize: 16, incidents: 0, lap: 0, out: false, outReason: '', finished: false, flying: 0 };
    const stop = startCRating();
    try {
      // qualifying starts: open, +0.5 on every pick until the first flying lap
      useIracing.setState({ ...sim, key: 'e:1', sessionType: 'Lone Qualify', sessionTime: 60, field: field(8) } as any);
      const r = useCRating.getState().round!;
      expect(r).toMatchObject({ key: 'e:2', state: 'open', info: { qualy: true }, boost: true });
      const plain = price(field(8), [], r.line, { ...DEFAULT_CONFIG, incidentLine: r.line }, undefined, 7).odds;
      for (const k in plain) expect(r.odds[k]).toBeCloseTo(plain[k] ? plain[k] + 0.5 : 0, 5);
      expect(useChat.getState().messages.some((m: any) => /^🏁 Bets open · ⭐ \+0.5 until my first flying lap · !bet$/.test(m.text))).toBe(true);
      expect(betsView(r, null, { grid: '', closesAt: null, command: '!bet', bonus: 0.5 })).toMatchObject({ qualy: true, boost: { bonus: 0.5 } });
      // a bet placed now keeps the boosted odds
      change('ann', 'Ann', 1000, 'test');
      placeBet('ann', 'Ann', 'win', '100', 'demo');
      expect(useCRating.getState().round!.bets[0].odds).toBe(r.odds.win);
      // time alone doesn't end the boost; the first flying lap does
      useIracing.setState({ sessionTime: 900 } as any);
      expect(useCRating.getState().round!.boost).toBe(true);
      useIracing.setState({ flying: 92.418 } as any);
      const after = useCRating.getState().round!;
      expect(after.boost).toBe(false);
      for (const k in plain) expect(after.odds[k]).toBeCloseTo(plain[k], 5);
      expect(useChat.getState().messages.some((m: any) => /First flying lap done \(1:32\.418\)/.test(m.text))).toBe(true);
      // the race session: grid set
      useIracing.setState({ key: 'e:2', sessionType: 'Race', state: 1, sessionTime: 0, field: field(3) } as any);
      const g = useCRating.getState().round!;
      expect(g.info?.qualy).toBeFalsy();
      expect(g.info?.start).toBe(3);
      expect(g.odds.win).toBe(price(field(3), [], g.line, { ...DEFAULT_CONFIG, incidentLine: g.line }, undefined, 7).odds.win);
      expect(g.bets[0].odds).toBe(r.odds.win);
      // leave before the green: refunded, and the same event doesn't open again
      useIracing.setState({ key: '', raceKey: '', connected: false } as any);
      const t0 = Date.now();
      const real = Date.now;
      Date.now = () => t0 + 11_000;
      try {
        useIracing.setState({ sessionTime: 1 } as any);
        expect(useCRating.getState().round).toBeNull();
        expect(balance('ann')).toBe(1100);
        useIracing.setState({ ...sim, key: 'e:1', sessionType: 'Lone Qualify', sessionTime: 60, field: field(8) } as any);
        expect(useCRating.getState().round).toBeNull();
      } finally {
        Date.now = real;
      }
    } finally {
      stop();
    }
  });

  it('a fresh app start loads the saved balances (the store module loading on its own, not a later rehydrate)', async () => {
    const mem = new Map<string, string>();
    const real = (globalThis as any).localStorage;
    (globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const saved = JSON.stringify({ state: { config: { cmd: { bet: 'wager' } }, viewers: { ann: { name: 'Ann', cr: 4864, mins: 90, seen: 1 } }, log: [], races: [{ at: 1 }] }, version: 3 });
    mem.set('crating', saved);
    try {
      vi.resetModules();
      const fresh = await import('./features/crating/crating');
      expect(fresh.useCRating.persist.hasHydrated()).toBe(true);
      expect(fresh.loadError).toBe('');
      expect(fresh.useCRating.getState().viewers.ann.cr).toBe(4864);
      expect(fresh.useCRating.getState().config.cmd.bet).toBe('wager');
      // a save after loading keeps them
      fresh.change('bob', 'Bob', 10, 'test');
      expect(JSON.parse(mem.get('crating')!).state.viewers.ann.cr).toBe(4864);
      // saved data that can't be loaded is never overwritten
      mem.set('crating', '{"state": broken');
      vi.resetModules();
      const broken = await import('./features/crating/crating');
      expect(broken.loadError).not.toBe('');
      broken.change('bob', 'Bob', 10, 'test');
      expect(mem.get('crating')).toBe('{"state": broken');
    } finally {
      (globalThis as any).localStorage = real;
      vi.resetModules();
    }
  });

  it('balances are written to data/crating.json, and a newer file wins over stale localStorage at start', async () => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const files = new Map<string, string>();
    const hadWindow = 'window' in globalThis;
    (globalThis as any).window ??= {};
    (globalThis as any).window.chairiochat = { data: { read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t) } };
    try {
      useSession.setState({ demo: false });
      change('ann', 'Ann', 777, 'test');
      await flushDurable();
      const file = JSON.parse(files.get('crating')!);
      expect(JSON.parse(file.value).state.viewers.ann.cr).toBe(balance('ann'));
      // the app was killed and Chromium never wrote localStorage: the stale copy (older savedAt) is replaced by the file
      localStorage.setItem('crating', JSON.stringify({ state: { viewers: {} }, version: 3 }));
      localStorage.setItem('crating:savedAt', String(file.savedAt - 1000));
      await restoreDurable(['crating']);
      await useCRating.persist.rehydrate();
      expect(balance('ann')).toBe(JSON.parse(file.value).state.viewers.ann.cr);
      // demo never writes the file
      useSession.setState({ demo: true });
      files.clear();
      change('ann', 'Ann', 5, 'test');
      await flushDurable();
      expect(files.size).toBe(0);
    } finally {
      delete (globalThis as any).window.chairiochat;
      if (!hadWindow) delete (globalThis as any).window;
      localStorage.removeItem('crating');
      localStorage.removeItem('crating:savedAt');
    }
  });

  it('uploads the leaderboard to GitHub Pages with the file sha, skips unchanged and demo, explains a refused token', async () => {
    const calls: { url: string; method: string; body?: any; auth?: string }[] = [];
    let status = 200;
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: (init?.headers as any)?.Authorization });
      if (status !== 200) return new Response(JSON.stringify({ message: 'Bad credentials' }), { status });
      return init?.method === 'PUT' ? new Response('{}', { status: 200 }) : new Response(JSON.stringify({ sha: 'abc' }), { status: 200 });
    }) as any;
    try {
      useSession.setState({ demo: false, channel: 'chairio' });
      useSettings.setState({ ghPagesRepo: 'https://github.com/someone/someone.github.io', ghPagesFolder: '/cr/', ghPagesBranch: '', ghPagesToken: 'tok' });
      useWebsite.setState({ sent: '', status: '', at: 0 });
      expect(pageUrl()).toBe('https://someone.github.io/cr/cr-leaderboard.html');
      change('ann', 'Ann', 50, 'test');
      await uploadLeaderboard();
      const put = calls.find((c) => c.method === 'PUT')!;
      expect(put.url).toBe('https://api.github.com/repos/someone/someone.github.io/contents/cr/cr-leaderboard.json');
      expect(put.auth).toBe('Bearer tok');
      expect(put.body.sha).toBe('abc');
      const sent = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(put.body.content), (c) => c.charCodeAt(0))));
      expect(sent.viewers.find((v: any) => v.name === 'Ann').cr).toBe(balance('ann'));
      expect(JSON.stringify(sent)).not.toContain('tok');
      expect(useWebsite.getState().status).toBe('Uploaded');
      calls.length = 0;
      await uploadLeaderboard(); // nothing changed
      expect(calls).toHaveLength(0);
      await uploadPage();
      expect(calls.filter((c) => c.method === 'PUT').map((c) => c.url.split('/').pop())).toEqual(['cr-leaderboard.html', 'cr-leaderboard.json']);
      useSettings.setState({ ghPagesRepo: 'someone/site' });
      expect(pageUrl()).toBe('https://someone.github.io/site/cr/cr-leaderboard.html');
      status = 401;
      await uploadLeaderboard(true);
      expect(useWebsite.getState().status).toContain('refused the token');
      calls.length = 0;
      useSession.setState({ demo: true });
      await uploadLeaderboard(true);
      expect(calls).toHaveLength(0);
    } finally {
      globalThis.fetch = real;
      useSettings.setState({ ghPagesRepo: '', ghPagesFolder: '', ghPagesToken: '' });
    }
  });

  it('a saved +1 early bonus (the old default) becomes +0.5', async () => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    localStorage.setItem('crating', JSON.stringify({ state: { config: { earlyBonus: 1, start: 250 } }, version: 0 }));
    await useCRating.persist.rehydrate();
    expect(useCRating.getState().config).toMatchObject({ earlyBonus: 0.5, start: 250 });
    localStorage.setItem('crating', JSON.stringify({ state: { config: { earlyBonus: 1 } }, version: 1 }));
    await useCRating.persist.rehydrate();
    expect(useCRating.getState().config.earlyBonus).toBe(1);
    // v2: earning values that were the old defaults move to the new ones, changed ones stay
    localStorage.setItem('crating', JSON.stringify({ state: { config: { start: 100, sub: 300, gift: 400 } }, version: 1 }));
    await useCRating.persist.rehydrate();
    expect(useCRating.getState().config).toMatchObject({ start: 200, sub: 500, gift: 400, giftee: 250, style: 1 });
    // v3: Classic (the old default) becomes Hype
    localStorage.setItem('crating', JSON.stringify({ state: { config: { style: 0 } }, version: 2 }));
    await useCRating.persist.rehydrate();
    expect(useCRating.getState().config.style).toBe(1);
    localStorage.setItem('crating', JSON.stringify({ state: { config: { style: 2 } }, version: 2 }));
    await useCRating.persist.rehydrate();
    expect(useCRating.getState().config.style).toBe(2);
    localStorage.removeItem('crating');
  });

  it('without qualifying, opens as soon as you are loaded in (practice or the race session), with no early bonus', () => {
    const field = Array.from({ length: 12 }, (_, i) => ({ ir: 2000 - i * 50, start: i + 1, ...(i === 5 && { me: true }) }));
    const sim = { source: 'demo', connected: true, raceKey: 'h:2', series: 0, state: 4, driver: 'Me', position: 0, fieldSize: 12, incidents: 0, lap: 0, out: false, outReason: '', finished: false, sessionTime: 30, field };
    const stop = startCRating();
    try {
      // practice with a qualifying session still to come: wait for it
      useIracing.setState({ ...sim, key: 'h:0', sessionType: 'Practice', qualyAhead: true } as any);
      expect(useCRating.getState().round).toBeNull();
      // still loading (no driver yet): wait
      useIracing.setState({ ...sim, key: 'h:0', sessionType: 'Practice', qualyAhead: false, driver: '' } as any);
      expect(useCRating.getState().round).toBeNull();
      useIracing.setState({ driver: 'Me' } as any);
      const r = useCRating.getState().round!;
      expect(r).toMatchObject({ key: 'h:2', state: 'open', info: { practice: true, start: 6 } });
      expect(r.boost).toBeUndefined();
      expect(r.odds.win).toBe(price(field, [], r.line, { ...DEFAULT_CONFIG, incidentLine: r.line }).odds.win);
      expect(useChat.getState().messages.some((m: any) => /^🏁 Bets open · !bet$/.test(m.text))).toBe(true);
    } finally {
      stop();
    }
    // loading straight into the race session (e.g. qualifying was a separate session)
    useCRating.setState({ round: null });
    const stop2 = startCRating();
    try {
      useIracing.setState({ ...sim, key: 'r:1', raceKey: 'r:1', sessionType: 'Race', state: 0, qualyAhead: false } as any);
      expect(useCRating.getState().round).toMatchObject({ key: 'r:1', state: 'open' });
      expect(useCRating.getState().round!.info?.practice).toBeFalsy();
    } finally {
      stop2();
    }
  });

  it('undo takes a result back and brings the bets back to settle again; redo puts it back', () => {
    openRound('r1', 3.5, ODDS);
    change('ann', 'Ann', 400, 'test');
    change('bob', 'Bob', 400, 'test');
    placeBet('ann', 'Ann', 'top5', '100', 'demo');
    placeBet('bob', 'Bob', 'top10', '100', 'demo');
    lockRound();
    const race = { at: 1, pos: 3, field: 20, start: 5, inc: 2, dnf: false };
    useCRating.setState({ races: [race] });
    const s = settleRound({ finish: 'top5' }, 'Finished P3 with 2x')!;
    useCRating.setState({ last: { ...s, race } });
    const won = balance('ann');
    expect(won).toBe(400 + 100 * ODDS.top5); // 100 start + 400, staked 100
    expect(undoResult()).toMatchObject({ undone: true });
    expect(balance('ann')).toBe(400);
    expect(balance('bob')).toBe(400);
    expect(useCRating.getState().round).toMatchObject({ key: 'r1', state: 'locked', restored: true });
    expect(useCRating.getState().round!.bets).toHaveLength(2);
    expect(useCRating.getState().races).toEqual([]);
    expect(undoResult()).toBeNull(); // only once
    expect(redoResult()).toMatchObject({ undone: false });
    expect(balance('ann')).toBe(won);
    expect(useCRating.getState().round).toBeNull();
    expect(useCRating.getState().races).toEqual([race]);
    // undo again, then settle it right by hand: bob wins instead
    undoResult();
    const t = settleRound({ finish: 'top10' }, 'Settled by hand')!;
    expect(balance('ann')).toBe(400);
    expect(balance('bob')).toBe(400 + 100 * ODDS.top10);
    expect(t.round?.restored).toBe(true);
    // a refund can be undone too
    openRound('r2', 3.5, ODDS);
    placeBet('ann', 'Ann', 'win', '50', 'demo');
    voidRound('cancelled');
    expect(balance('ann')).toBe(400);
    undoResult();
    expect(balance('ann')).toBe(350);
    expect(useCRating.getState().round).toMatchObject({ key: 'r2', state: 'locked' });
  });

  it('a meatball flag wins crash even when you finish', () => {
    vi.useFakeTimers();
    const field = Array.from({ length: 12 }, (_, i) => ({ ir: 2000, start: i + 1, ...(i === 3 && { me: true }) }));
    const sim = { source: 'demo', connected: true, key: 'm:2', raceKey: 'm:2', series: 0, sessionType: 'Race', driver: 'Me', qualyAhead: false, sessionTime: 0, position: 4, fieldSize: 12, incidents: 2, lap: 0, out: false, outReason: '', finished: false, meatball: false, field };
    const stop = startCRating();
    try {
      useIracing.setState({ ...sim, state: 1 } as any);
      change('ann', 'Ann', 400, 'test');
      expect(placeBet('ann', 'Ann', 'crash', '100', 'demo').ok).toBe(true);
      expect(placeBet('ann', 'Ann', 'top5', '100', 'demo').ok).toBe(true);
      useIracing.setState({ state: 4 } as any); // green
      vi.setSystemTime(Date.now() + 31_000); // 5 demo minutes
      useIracing.setState({ lap: 3, meatball: true } as any);
      expect(useCRating.getState().round?.state).toBe('locked');
      useIracing.setState({ lap: 6, finished: true } as any);
      // iRacing's results count the finishing lap; paid a few seconds after the flag
      useIracing.setState({ result: { pos: 4, laps: 6, out: false, incidents: 2 } } as any);
      expect(useCRating.getState().round).not.toBeNull();
      vi.advanceTimersByTime(4100);
      useIracing.setState({ sessionTime: 1 } as any);
      const last = useCRating.getState().last!;
      expect(last.result).toEqual({ finish: 'top5', crash: 'crash', incidents: 'under' });
      expect(last.text).toBe('Finished P4 with 2x after a meatball flag');
      expect(balance('ann')).toBe(300 + last.round!.bets.reduce((a, b) => a + Math.floor(b.amount * b.odds), 0)); // both bets won
      expect(useCRating.getState().races.at(-1)).toMatchObject({ crash: true, dnf: false });
    } finally {
      stop();
      vi.useRealTimers();
    }
  });

  it('writes bets, results and cR changes to the bets log file', () => {
    const lines: string[] = [];
    const hadWindow = 'window' in globalThis;
    useSession.setState({ demo: false }); // demo never writes the file
    (globalThis as any).window ??= {};
    (globalThis as any).window.chairiochat = { logs: { append: (b: { channel: string; text: string }[]) => lines.push(...b.map((l) => `${l.channel} ${l.text.slice(11)}`)) } };
    try {
      change('ann', 'Ann', 0, 'test');
      openRound('lg', 3.5, ODDS);
      placeBet('ann', 'Ann', 'win', '50', 'demo');
      lockRound();
      settleRound({ finish: 'win', crash: 'none', incidents: 'under' }, 'Finished P1 with 0x');
      flushBetLog();
      expect(lines).toEqual([
        'crating_bets BETS OPEN lg · incidents line 3.5x · win ×6 top5 ×3 top10 ×2.2 top20 ×4 crash ×10 under ×1.8 over ×1.8',
        'crating_bets BET Ann 50 on win ×6 (pays 300 cR)',
        'crating_bets BETS LOCKED · 1 bets · 50 cR',
        `crating_bets +300 Ann · won finish bet (win) → ${balance('ann')} cR`,
        'crating_bets BETS SETTLED: Finished P1 with 0x → win + under · 1 winning bet: Ann +300 cR',
      ]);
    } finally {
      delete (globalThis as any).window.chairiochat;
      if (!hadWindow) delete (globalThis as any).window;
    }
  });

  it('an undone activity line can not be undone again', () => {
    change('ann', 'Ann', 50, 'given by you');
    const i = useCRating.getState().log.length - 1;
    undo(i);
    undo(i);
    expect(balance('ann')).toBe(100);
    expect(useCRating.getState().log.map((e) => [e.why, !!e.undone])).toEqual([['given by you', true], ['undo: given by you', false]]);
  });

  it('!bet takes several pick + amount pairs, one reply for all', () => {
    const said = () => useChat.getState().messages.map((m) => m.text);
    change('ann', 'Ann', 0, 'test'); // 100 cR
    openRound('mb', 3.5, ODDS);
    expect(handleCRating({ login: 'ann', name: 'Ann', text: '!bet win 50 under 30' })).toBe(true);
    expect(useCRating.getState().round!.bets.map((b) => `${b.outcome}:${b.amount}`)).toEqual(['win:50', 'under:30']);
    expect(said().at(-1)).toBe('@Ann ✅ 50 on win, 30 on under');
    // already in finish, too little left for the crash bet: the errors come in the same reply
    handleCRating({ login: 'ann', name: 'Ann', text: '!bet top5 10 crash 40' });
    expect(said().at(-1)).toBe('@Ann already on win · you have 20 cR');
    expect(balance('ann')).toBe(20);
    voidRound('test');
  });

  it('you finish when YOU cross the line after the flag, not when the leader does', () => {
    // second on the lead lap: the flag comes out (leader done, their lap a tick late), you're not done until your lap goes up
    let f = finishWatcher();
    expect(f('r', 4, 9, 2)).toBe(false);
    expect(f('r', 5, 9, 2)).toBe(false);
    expect(f('r', 5, 9, 2)).toBe(false);
    expect(f('r', 5, 10, 2)).toBe(true);
    // leading: crossing the line brings the flag out (lap count same tick or a tick late)
    f = finishWatcher();
    expect(f('r', 4, 9, 1)).toBe(false);
    expect(f('r', 5, 10, 1)).toBe(true);
    f = finishWatcher();
    f('r', 4, 9, 1);
    expect(f('r', 5, 9, 1)).toBe(false);
    expect(f('r', 5, 10, 1)).toBe(true);
    // lapped: one more crossing after the flag
    f = finishWatcher();
    f('r', 4, 8, 14);
    expect(f('r', 5, 8, 14)).toBe(false);
    expect(f('r', 5, 9, 14)).toBe(true);
    // cool down: everyone's done
    f = finishWatcher();
    expect(f('r', 6, 3, 0)).toBe(true);
    // a new session starts over
    expect(f('q', 4, 3, 2)).toBe(false);
  });

  it("waits for iRacing's results before paying, and asks you when unsure", () => {
    vi.useFakeTimers();
    const field = Array.from({ length: 12 }, (_, i) => ({ ir: 2000, start: i + 1, ...(i === 1 && { me: true }) }));
    const sim = { source: 'demo', connected: true, key: 'f:2', raceKey: 'f:2', series: 0, sessionType: 'Race', driver: 'Me', qualyAhead: false, sessionTime: 0, position: 2, fieldSize: 12, incidents: 1, lap: 0, out: false, outReason: '', finished: false, meatball: false, result: null, official: false, field };
    const race = (key: string) => {
      useCRating.setState({ round: null });
      useIracing.setState({ ...sim, key, raceKey: key, state: 1 } as any);
      change('ann', 'Ann', 100, 'test');
      placeBet('ann', 'Ann', 'win', '50', 'demo');
      useIracing.setState({ state: 4 } as any);
      vi.setSystemTime(Date.now() + 31_000);
      useIracing.setState({ lap: 3 } as any);
      expect(useCRating.getState().round?.state).toBe('locked');
    };
    const stop = startCRating();
    try {
      // live timing says P1 at the flag, iRacing's results say P2: not paid, you're asked, panel opens
      race('f:2');
      useSession.setState({ panel: null });
      useIracing.setState({ lap: 6, finished: true, position: 1 } as any);
      useIracing.setState({ result: { pos: 2, laps: 6, out: false, incidents: 1 } } as any);
      vi.advanceTimersByTime(10_000);
      useIracing.setState({ sessionTime: 1 } as any);
      let r = useCRating.getState().round!;
      expect(r.pending).toMatchObject({ result: { finish: 'top5' }, text: 'Finished P2 with 1x', why: "iRacing's results say P2 but live timing said P1" });
      expect(useSession.getState().panel).toBe('crating');
      expect(useChat.getState().messages.some((m: any) => /Check the race result before bets pay out/.test(m.text))).toBe(true);
      // official results settle it
      useIracing.setState({ official: true } as any);
      expect(useCRating.getState().last).toMatchObject({ text: 'Finished P2 with 1x', result: { finish: 'top5' } });
      expect(useCRating.getState().races.at(-1)).toMatchObject({ pos: 2 });

      // no results a minute after the flag: asked, with live timing as the suggestion
      race('g:2');
      useIracing.setState({ lap: 6, finished: true, position: 3 } as any);
      vi.advanceTimersByTime(7_000); // demo minute = 6 s
      useIracing.setState({ sessionTime: 2 } as any);
      r = useCRating.getState().round!;
      expect(r.pending).toMatchObject({ result: { finish: 'top5' }, why: "iRacing hasn't posted your result yet (live timing says P3)" });

      // left right after the flag before the results counted it: asked too
      useCRating.setState({ round: null });
      race('h:2');
      useIracing.setState({ lap: 6, finished: true, position: 5 } as any);
      useIracing.setState({ key: '', raceKey: '', connected: false } as any);
      vi.advanceTimersByTime(11_000);
      useIracing.setState({ sessionTime: 3 } as any);
      expect(useCRating.getState().round!.pending?.why).toBe('you left before iRacing posted your result (live timing said P5)');
    } finally {
      stop();
      vi.useRealTimers();
    }
  });

  it('race bets off: no round opens, !bet and !odds are left to other bots', () => {
    useCRating.setState((s) => ({ config: { ...s.config, bets: false } }));
    const stop = startCRating();
    try {
      useIracing.setState({ source: 'demo', connected: true, key: 'x:2', raceKey: 'x:2', sessionType: 'Race', state: 1, driver: 'Me', qualyAhead: false, sessionTime: 0, field: [{ ir: 1500, start: 1, me: true }, { ir: 1500, start: 2 }] } as any);
      expect(useCRating.getState().round).toBeNull();
    } finally {
      stop();
    }
    expect(handleCRating({ login: 'ann', name: 'Ann', text: '!bet win 10' } as any)).toBe(false);
    expect(handleCRating({ login: 'ann', name: 'Ann', text: '!odds' } as any)).toBe(false);
  });

  it('gift recipients get cRating (tier multiplier), not the broadcaster', () => {
    giftReceived('otter', 'Otter');
    expect(balance('otter')).toBe(100 + 250);
    giftReceived('fox', 'Fox', 'Tier 3');
    expect(balance('fox')).toBe(100 + 250 * 5);
    giftReceived('demo', 'Demo');
    expect(useCRating.getState().viewers.demo).toBeUndefined();
  });

  it('chat: balance and odds, !crtop cooldown, rewards off by default, no mod commands', () => {
    const say = (login: string, text: string) => handleCRating({ login, name: login, text });
    const said = () => useChat.getState().messages.map((m) => m.text);
    change('ann', 'ann', 0, 'test');
    expect(say('ann', '!cr')).toBe(true);
    expect(said().some((t) => /^@ann 100 cR \(#\d+\)$/.test(t))).toBe(true);
    expect(say('bob', '!cr ann')).toBe(true);
    expect(said().some((t) => /^@bob ann: 100 cR/.test(t))).toBe(true);
    expect(say('ann', '!odds')).toBe(false); // no !odds command any more: left to other bots
    // !bet alone: how to bet and the picks, one tiny message (all picks when no bets are open, else the open ones)
    const n = said().length;
    expect(say('ann', '!bet')).toBe(true);
    expect(said().slice(n)).toEqual(['@ann !bet <pick> <amount> · see overlay']);
    useCRating.setState({ round: { key: 'x', state: 'open', opened: 0, line: 4.5, bets: [], odds: { win: 3, top5: 2, crash: 9, under: 2, over: 2 } } as any });
    expect((betsView(useCRating.getState().round, null, { grid: '', closesAt: null, command: '!bet' }) as any).markets.flatMap((m: any) => m.picks.map((p: any) => `${p.code} ${p.hint}`))).toEqual(['win P1', 'top5 P2–5', 'crash flag/DNF', 'under ≤4x', 'over ≥5x']);
    // your own chat skips the bot's posts unless showPosts is on (viewers on Twitch still get them)
    useCRating.setState((st) => ({ config: { ...st.config, showPosts: false } }));
    const seenCount = said().length;
    say('ann', '!bet');
    expect(said()).toHaveLength(seenCount);
    useCRating.setState((st) => ({ config: { ...st.config, showPosts: true } }));
    useCRating.setState({ round: null });
    // mod commands are gone: a mod's !cr add is just a balance check
    handleCRating({ login: 'modmarta', name: 'ModMarta', text: '!cr add ann 1000', badges: 'moderator/1' });
    expect(balance('ann')).toBe(100);
    // !crtop: once every 2 minutes for the whole chat
    const tops = () => useChat.getState().messages.filter((m) => m.text.includes('Top cRating')).length;
    const before = tops();
    expect(say('ann', '!crtop')).toBe(true);
    const after = tops();
    expect(say('bob', '!crtop')).toBe(true);
    expect(tops()).toBe(after);
    expect(after).toBeGreaterThanOrEqual(before);
    // rewards are off by default: left to other bots
    useCRating.setState({ rewards: [{ name: 'Hydrate', cost: 60, cooldown: 30, enabled: true, reply: '' }] });
    expect(say('ann', '!redeem hydrate')).toBe(false);
    expect(say('ann', '!rewards')).toBe(false);
    expect(balance('ann')).toBe(100);
    // switched on: works, with cooldown and cost
    useCRating.setState((st) => ({ config: { ...st.config, redeemOn: true } }));
    expect(say('ann', '!redeem hydrate drink up')).toBe(true);
    expect(balance('ann')).toBe(40);
    expect(useChat.getState().messages.some((m) => m.text === 'ann redeemed Hydrate (60 cR)' && m.say === 'drink up')).toBe(true);
    say('bob', '!redeem hydrate');
    expect(useCRating.getState().viewers.bob).toBeUndefined(); // cooldown: nothing charged
    expect(say('ann', '!lurk')).toBe(false);
    openRound('r1', 3.5, ODDS);
    say('ann', '!bet under 30');
    expect(useCRating.getState().round!.bets[0]).toMatchObject({ login: 'ann', market: 'incidents', outcome: 'under', amount: 30 });
  });

  it('export and import round-trip', () => {
    change('ann', 'Ann', 50, 'test');
    const json = exportData();
    useCRating.setState({ viewers: {} });
    importData(json);
    expect(balance('ann')).toBe(150);
    expect(() => importData('{"x":1}')).toThrow();
  });
});
