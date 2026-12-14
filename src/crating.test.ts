// cRating + iRacing: memory decoding (synthetic image), payout math and caps, bets/redeems from chat.
import { describe, it, expect, beforeEach } from 'vitest';
import { parseHeader, parseVarHeaders, readVar, parseSession } from './features/iracing/irsdk';
import { payouts, placeBet, openRound, lockRound, settleRound, voidRound, finishOutcome, type Bet } from './features/crating/bets';
import { useCRating, DEFAULT_CONFIG, change, balance, importData, exportData } from './features/crating/crating';
import { handleCRating } from './features/crating/run';
import { useSession } from './session';
import { useChat } from './features/chat/store';

/** A tiny iRacing memory image: header, 3 variables, session YAML, one data buffer. */
function image() {
  const yaml = `---
WeekendInfo:
 TrackName: spa
 SubSessionID: 777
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
     Incidents: 4
     ReasonOutId: 32
     ReasonOutStr: Disconnected
   ResultsOfficial: 0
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
 - CarIdx: 4
   UserName: Rival Racer
   CarNumber: "12"
   IRating: 3100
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
    expect(s.playerIdx).toBe(1);
    expect(s.drivers.map((x) => [x.idx, x.name, x.number, x.irating])).toEqual([[1, 'Chairio', '7', 2500], [4, 'Rival Racer', '12', 3100]]);
    const race = s.sessions.find((x) => x.type === 'Race')!;
    expect(race.num).toBe(2);
    expect(race.results.find((r) => r.carIdx === 1)).toMatchObject({ position: 2, incidents: 4, out: true, outReason: 'Disconnected' });
  });
});

const bet = (login: string, outcome: string, amount: number): Bet => ({ login, name: login, market: 'finish', outcome, amount });

describe('payouts', () => {
  const cfg = { winBonus: 10, maxWin: 5 };
  it('splits the losing pool by stake, adds the bonus, and removes what is left over', () => {
    const p = payouts([bet('a', 'p1', 100), bet('b', 'p1', 300), bet('c', 'p4-5', 400)], 'p1', cfg);
    expect(p.winners.map((w) => w.payout)).toEqual([100 + 100 + 10, 300 + 300 + 30]);
    expect(p.minted).toBe(40);
    expect(p.burned).toBe(0);
  });
  it('caps a long shot at maxWin × stake and removes the rest', () => {
    const p = payouts([bet('a', 'p1', 10), bet('b', 'p4-5', 500)], 'p1', cfg);
    expect(p.winners[0].payout).toBe(10 * 5 + 1); // 4× profit cap + stake + 10% bonus
    expect(p.burned).toBe(500 - 40);
  });
  it('nobody right: the whole pool is removed', () => {
    const p = payouts([bet('a', 'p1', 100)], 'dnf', cfg);
    expect(p.winners).toEqual([]);
    expect(p.burned).toBe(100);
  });
  it('position buckets', () => {
    expect([1, 2, 3, 5, 8, 15].map((p) => finishOutcome(p, false))).toEqual(['p1', 'p2-3', 'p2-3', 'p4-5', 'p6-10', 'p11+']);
    expect(finishOutcome(2, true)).toBe('dnf');
  });
});

describe('cRating', () => {
  beforeEach(() => {
    useCRating.setState({ config: DEFAULT_CONFIG, viewers: {}, log: [], rewards: [], round: null, last: null });
    useSession.setState({ demo: true, channel: 'demo' });
    useChat.setState({ messages: [] });
  });

  it('new viewers start with the starting balance; bets are capped and need the cR', () => {
    openRound('r1');
    expect(placeBet('ann', 'Ann', 'p1', '50', 'demo').ok).toBe(true);
    expect(balance('ann')).toBe(50);
    expect(placeBet('ann', 'Ann', 'p1', '500', 'demo').text).toMatch(/only have 100/);
    expect(placeBet('ann', 'Ann', 'p1', '5', 'demo').text).toMatch(/minimum/);
    change('ann', 'Ann', 5000, 'test');
    expect(placeBet('ann', 'Ann', 'win', '900', 'demo').text).toMatch(/maximum bet is 500/);
    expect(placeBet('demo', 'demo', 'p1', '50', 'demo').text).toMatch(/driver/);
    expect(placeBet('ann', 'Ann', 'pole', '50', 'demo').text).toMatch(/unknown pick/);
  });

  it('a second bet in the same market replaces the first', () => {
    openRound('r1');
    placeBet('ann', 'Ann', 'p1', '50', 'demo');
    const r = placeBet('ann', 'Ann', 'podium', '80', 'demo');
    expect(r.text).toMatch(/changed from 50 on p1/);
    expect(balance('ann')).toBe(20);
    expect(useCRating.getState().round!.bets).toHaveLength(1);
  });

  it('locks, then pays winners; voiding refunds everyone', () => {
    openRound('r1');
    placeBet('ann', 'Ann', 'p2-3', '100', 'demo');
    placeBet('bob', 'Bob', 'p1', '50', 'demo');
    placeBet('bob', 'Bob', 'under', '50', 'demo');
    lockRound();
    expect(placeBet('cat', 'Cat', 'p1', '10', 'demo').text).toMatch(/locked/);
    const s = settleRound({ finish: 'p2-3' }, 'Finished P3')!; // no incidents result: that market is refunded
    expect(s.winners.map((w) => [w.login, w.payout])).toEqual([['ann', 160]]); // 100 stake + Bob's 50 + 10% bonus
    expect(balance('ann')).toBe(160);
    expect(balance('bob')).toBe(50); // incidents market refunded
    openRound('r2');
    placeBet('ann', 'Ann', 'p1', '200', 'demo');
    voidRound('test');
    expect(balance('ann')).toBe(160);
  });

  it('chat: balance, bets, rewards with cooldown and cost', () => {
    useCRating.setState({ rewards: [{ name: 'Hydrate', cost: 60, cooldown: 30, enabled: true, reply: '' }] });
    const say = (login: string, text: string) => handleCRating({ login, name: login, text });
    expect(say('ann', '!cr')).toBe(true);
    expect(say('ann', '!redeem hydrate drink up')).toBe(true);
    expect(balance('ann')).toBe(40);
    expect(useChat.getState().messages.some((m) => m.text === 'ann redeemed Hydrate (60 cR)' && m.say === 'drink up')).toBe(true);
    say('bob', '!redeem hydrate');
    expect(useCRating.getState().viewers.bob).toBeUndefined(); // cooldown: nothing charged
    expect(say('ann', '!lurk')).toBe(false);
    openRound('r1');
    say('ann', '!bet under 30');
    expect(useCRating.getState().round!.bets[0]).toMatchObject({ login: 'ann', market: 'incidents', outcome: 'under', amount: 30 });
    say('ModMarta', '!cr add ann 1000'); // not a mod: ignored as a balance check
    expect(balance('ann')).toBe(10);
    handleCRating({ login: 'modmarta', name: 'ModMarta', text: '!cr add ann 1000', badges: 'moderator/1' });
    expect(balance('ann')).toBe(1010);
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
