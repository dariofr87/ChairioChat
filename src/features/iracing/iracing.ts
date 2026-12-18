// Live iRacing state for cRating bets: polls the sim's shared memory once a second (desktop app on Windows, iRacing on
// the same PC). Demo mode runs a fake qualifying + 6-lap race instead. Finished = took the checkered flag (leader's lap count at the
// flag reached, or one more lap completed after it).
import { create } from 'zustand';
import { parseHeader, parseSession, parseVarHeaders, readVar, STATE, type SessionInfo, type VarHeader } from './irsdk';
import type { Entrant } from '../crating/odds';

export type Sim = {
  source: 'none' | 'iracing' | 'demo';
  connected: boolean;
  key: string; // `${subsession}:${session}`: this session
  raceKey: string; // the key of this event's race session (same as key once racing): qualifying and the race share it
  sessionTime: number; // seconds since this session started
  qualyAhead: boolean; // this event still has a qualifying session before its race
  series: number; // iRacing SeriesID (0 = hosted/test)
  sessionType: string;
  state: number;
  driver: string;
  position: number; // class position (same as overall in single-class races)
  fieldSize: number;
  incidents: number;
  lap: number;
  out: boolean; // retired / disconnected per iRacing's results
  outReason: string;
  finished: boolean;
  meatball: boolean; // got the meatball (repair) flag in this race session
  result: { pos: number; laps: number; out: boolean; incidents: number } | null; // your line in iRacing's results for this session (class position)
  official: boolean; // iRacing marked this session's results official
  flying: number; // first flying lap of this session done: its time in seconds (-1 = done, no time yet / invalid); 0 = not yet
  field: Entrant[]; // your class: iRating, grid slot, live class position (0 = unknown), for bet odds
};

const EMPTY: Sim = { source: 'none', connected: false, key: '', raceKey: '', sessionTime: 0, qualyAhead: false, series: 0, sessionType: '', state: 0, driver: '', position: 0, fieldSize: 0, incidents: 0, lap: 0, out: false, outReason: '', finished: false, meatball: false, result: null, official: false, flying: 0, field: [] };
export const useIracing = create<Sim>(() => EMPTY);

type Read = (offset: number, len: number) => Promise<Uint8Array | null>;
const shellRead = (): Read | undefined => (globalThis as any).window?.chairiochat?.irsdk;
export const iracingAvailable = () => !!shellRead();

/** Your class with grid slots and the live class position (`now`). Grid = qualifying order; cars without a
 * qualifying time (or every car, when there was no qualifying) line up behind in iRating order. */
export function classField(info: SessionInfo, me: number, live: number[]): Entrant[] {
  const mine = info.drivers.find((d) => d.idx === me);
  const cls = info.drivers.filter((d) => !mine || d.classId === mine.classId);
  const q = info.qualify.filter((i) => cls.some((d) => d.idx === i));
  const rest = cls.filter((d) => !q.includes(d.idx)).sort((a, b) => b.irating - a.irating || a.idx - b.idx).map((d) => d.idx);
  const grid = [...q, ...rest];
  return cls.map((d) => ({ ir: d.irating, start: grid.indexOf(d.idx) + 1, now: live[d.idx] || 0, ...(d.idx === me && { me: true }) }));
}

/** Your first flying lap per session: a lap completed without touching pit road (or leaving the car) at any point in
 * it, so the out lap never counts. Laps we didn't see start are skipped. Returns its time (-1 = no time), 0 = not yet. */
export function flyingWatcher() {
  let key = '';
  let lastLap = 0;
  let pitted = true; // this lap touched pit road / started before we saw it
  let done = 0;
  let prevTime = 0; // last-lap time on the reading before
  let stale = 0; // last-lap time when the flying lap ended: still the lap before's until it changes
  return (k: string, lap: number, onPit: boolean, onTrack: boolean, lastTime: number) => {
    if (k !== key) (key = k), (lastLap = lap), (pitted = true), (done = 0), (prevTime = lastTime);
    if (lap > lastLap) {
      if (!done && !pitted) (done = -1), (stale = prevTime);
      pitted = onPit || !onTrack; // the new lap starts here
    } else if (lap < lastLap) pitted = true; // reset
    if (onPit || !onTrack) pitted = true;
    lastLap = lap;
    // the lap time can land a moment after the lap count
    if (done === -1 && lastTime > 0 && lastTime !== stale) done = lastTime;
    prevTime = lastTime;
    return done;
  };
}

/** Leader's and our lap count when the flag first came out, per race. */
/** You took the chequered flag: your own lap count went up after the flag was out, or you were leading when it came out
 * and crossed the line with it. The flag comes out when the leader finishes, so their lap alone never counts for you
 * (reading the leader's lap at the flag was off by one when iRacing updated it a tick late, which paid bets early).
 * Cool down (everyone done) also counts. `overall` = your overall position (CarIdxPosition). */
export function finishWatcher() {
  let key = '';
  let pre: { mine: number; leading: boolean } | null = null; // last reading before the flag
  let atFlag = -1; // your laps at the first chequered reading
  return (k: string, state: number, mine: number, overall: number) => {
    if (k !== key) (key = k), (pre = null), (atFlag = -1);
    if (state < STATE.checkered) {
      if (state === STATE.racing) pre = { mine, leading: overall === 1 };
      return false;
    }
    if (state >= STATE.cooldown) return true;
    if (atFlag < 0) atFlag = mine;
    return mine > atFlag || (!!pre && pre.leading && mine > pre.mine);
  };
}

export function startIracing(demo: boolean): () => void {
  let stop = false;
  let timer: ReturnType<typeof setTimeout>;
  const finished = finishWatcher();
  const flying = flyingWatcher();
  if (demo) return demoRace();
  const read = shellRead();
  if (!read) return () => {};
  useIracing.setState({ ...EMPTY, source: 'iracing' });
  let info: SessionInfo | null = null;
  let infoUpdate = -1;
  let vars = new Map<string, VarHeader>();
  let varsAt = '';

  const tick = async () => {
    try {
      const hb = await read(0, 112);
      const h = hb && parseHeader(hb);
      if (!h || !h.connected) return useIracing.setState({ ...EMPTY, source: 'iracing' });
      if (h.sessionInfoUpdate !== infoUpdate) {
        const y = await read(h.sessionInfoOffset, h.sessionInfoLen);
        if (y) {
          const end = y.indexOf(0);
          info = parseSession(new TextDecoder('latin1').decode(end < 0 ? y : y.subarray(0, end)));
          infoUpdate = h.sessionInfoUpdate;
        }
      }
      if (varsAt !== `${h.numVars}:${h.varHeaderOffset}`) {
        const vb = await read(h.varHeaderOffset, h.numVars * 144);
        if (vb) (vars = parseVarHeaders(vb, h.numVars)), (varsAt = `${h.numVars}:${h.varHeaderOffset}`);
      }
      const buf = await read(h.bufOffset, h.bufLen);
      if (!buf || !info) return;
      const v = (name: string) => readVar(buf, vars.get(name));
      const sessionNum = v('SessionNum') as number;
      const state = v('SessionState') as number;
      const me = (v('PlayerCarIdx') as number) ?? info.playerIdx;
      const laps = (v('CarIdxLapCompleted') as number[]) ?? [];
      const cls = (v('CarIdxClassPosition') as number[]) ?? [];
      const pos = (v('CarIdxPosition') as number[]) ?? [];
      const session = info.sessions.find((s) => s.num === sessionNum);
      const result = session?.results.find((r) => r.carIdx === me);
      const key = `${info.subSession}:${sessionNum}`;
      const race = info.sessions.find((x) => x.type === 'Race' && x.num >= sessionNum);
      useIracing.setState({
        source: 'iracing',
        connected: true,
        key,
        raceKey: race ? `${info.subSession}:${race.num}` : key,
        sessionTime: (v('SessionTime') as number) ?? 0,
        qualyAhead: !!race && info.sessions.some((x) => /qualify/i.test(x.type) && x.num > sessionNum && x.num < race.num),
        series: info.series,
        sessionType: session?.type ?? '',
        state,
        driver: info.drivers.find((d) => d.idx === me)?.name ?? '',
        position: cls[me] || pos[me] || result?.position || 0,
        fieldSize: info.drivers.length,
        field: classField(info, me, cls),
        incidents: (v('PlayerCarMyIncidentCount') as number) ?? result?.incidents ?? 0,
        lap: laps[me] ?? 0,
        out: !!result?.out,
        result: result ? { pos: result.classPosition || result.position, laps: result.laps, out: result.out, incidents: result.incidents } : null,
        official: !!session?.official,
        outReason: result?.out ? result.outReason : '',
        finished: finished(key, state, laps[me] ?? 0, pos[me] ?? 0),
        flying: flying(key, laps[me] ?? 0, !!(v('OnPitRoad') ?? ((v('CarIdxOnPitRoad') as number[]) ?? [])[me]), !!(v('IsOnTrack') ?? true), (v('LapLastLapTime') as number) ?? ((v('CarIdxLastLapTime') as number[]) ?? [])[me] ?? 0),
        meatball: meatball(key, session?.type ?? '', state, ((v('SessionFlags') as number) ?? 0) | (((v('CarIdxSessionFlags') as number[]) ?? [])[me] ?? 0)),
      });
    } catch {
      useIracing.setState({ ...EMPTY, source: 'iracing' });
    } finally {
      if (!stop) timer = setTimeout(tick, 1000);
    }
  };
  tick();
  return () => {
    stop = true;
    clearTimeout(timer);
    useIracing.setState(EMPTY);
  };
}

const REPAIR = 0x100000; // irsdk_repair: the meatball flag
let meatballIn = ''; // race session key you got a meatball in (kept once seen)
function meatball(key: string, type: string, state: number, flags: number) {
  if (type === 'Race' && state >= STATE.racing && flags & REPAIR) meatballIn = key;
  return meatballIn === key;
}

/** Demo field: 16 cars, you at 2100 iRating from a random slot, grid roughly by iRating. */
function demoField(): Entrant[] {
  const irs = Array.from({ length: 15 }, () => Math.round(900 + Math.random() * 1800)).sort((a, b) => b - a);
  const start = 1 + Math.floor(Math.random() * 16);
  irs.splice(start - 1, 0, 2100);
  return irs.map((ir, i) => ({ ir, start: i + 1, ...(i === start - 1 && { me: true }) }));
}

/** Demo: rivals keep their grid order around your live position. */
function liveOrder(field: Entrant[], pos: number): Entrant[] {
  if (!pos) return field.map((e) => ({ ...e, now: 0 }));
  let k = 0;
  return [...field].sort((a, b) => a.start - b.start).map((e) => {
    if (e.me) return { ...e, now: pos };
    if (++k === pos) k++;
    return { ...e, now: k };
  });
}

/** Demo (10× fast): qualifying 30s (5s in the pits, out lap, first flying lap done at 25s), gridding 25s, pace laps 20s, then 6 green laps of 10s, flag, cool down, next race.
 * Every third race (the 2nd, 5th, …) you get a meatball flag on lap 3. */
function demoRace() {
  const Q = 30;
  let race = 0;
  let t = 0;
  let field = demoField();
  let pos = field.find((e) => e.me)!.start;
  let inc = 0;
  const id = setInterval(() => {
    const qualy = t < Q;
    const rt = t - Q; // race session time
    const lap = Math.max(0, Math.floor((rt - 45) / 10));
    const state = qualy ? STATE.racing : rt < 25 ? STATE.getInCar : rt < 45 ? STATE.parade : lap < 6 ? STATE.racing : rt < 140 ? STATE.cooldown : -1;
    if (state === -1) return void ((t = 0), race++, (field = demoField()), (pos = field.find((e) => e.me)!.start), (inc = 0));
    if (!qualy && state === STATE.racing && t % 5 === 0) pos = Math.min(12, Math.max(1, pos + (Math.random() < 0.6 ? -1 : 1)));
    if (!qualy && state === STATE.racing && Math.random() < 0.04) inc += 2;
    // results: your finishing lap shows 3s after the flag, official 20s later. The first race's live timing
    // wrongly shows you a place higher after the flag (as iRacing's can), so its result has to be checked.
    const done = !qualy && lap >= 6;
    const live = done && race % 4 === 0 ? (pos > 1 ? pos - 1 : 2) : pos;
    useIracing.setState({
      result: qualy ? null : { pos: done && rt >= 108 ? pos : Math.max(1, pos - 2), laps: done && rt >= 108 ? 6 : Math.max(0, lap - 1), out: false, incidents: inc },
      official: done && rt >= 128,
      source: 'demo', connected: true, key: `demo:${race}:${qualy ? 1 : 2}`, raceKey: `demo:${race}:2`, sessionTime: (qualy ? t : rt) * 10, qualyAhead: false, series: 4242,
      sessionType: qualy ? 'Lone Qualify' : 'Race', state: state === STATE.cooldown && rt < 110 ? STATE.checkered : state,
      driver: 'You', position: qualy ? 0 : live, fieldSize: 16, incidents: qualy ? 0 : inc, lap: qualy ? 0 : Math.min(lap, 6), out: false, outReason: '', finished: !qualy && lap >= 6, flying: qualy && t >= 25 ? 92.418 : 0, meatball: !qualy && race % 3 === 1 && lap >= 3, field: liveOrder(field, !qualy && state >= STATE.racing ? pos : 0),
    });
    t++;
  }, 1000);
  return () => (clearInterval(id), useIracing.setState(EMPTY));
}
