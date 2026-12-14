// Live iRacing state for cRating bets: polls the sim's shared memory once a second (desktop app on Windows, iRacing on
// the same PC). Demo mode runs a fake 6-lap race instead. Finished = took the checkered flag (leader's lap count at the
// flag reached, or one more lap completed after it).
import { create } from 'zustand';
import { parseHeader, parseSession, parseVarHeaders, readVar, STATE, type SessionInfo, type VarHeader } from './irsdk';

export type Sim = {
  source: 'none' | 'iracing' | 'demo';
  connected: boolean;
  key: string; // `${subsession}:${session}`: one race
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
};

const EMPTY: Sim = { source: 'none', connected: false, key: '', sessionType: '', state: 0, driver: '', position: 0, fieldSize: 0, incidents: 0, lap: 0, out: false, outReason: '', finished: false };
export const useIracing = create<Sim>(() => EMPTY);

type Read = (offset: number, len: number) => Promise<Uint8Array | null>;
const shellRead = (): Read | undefined => (globalThis as any).window?.chairiochat?.irsdk;
export const iracingAvailable = () => !!shellRead();

/** Leader's and our lap count when the flag first came out, per race. */
function finishWatcher() {
  let key = '';
  let atFlag: { leader: number; mine: number } | null = null;
  return (k: string, state: number, mine: number, leader: number) => {
    if (k !== key) (key = k), (atFlag = null);
    if (state < STATE.checkered) return false;
    atFlag ??= { leader, mine };
    return mine >= atFlag.leader || mine > atFlag.mine;
  };
}

export function startIracing(demo: boolean): () => void {
  let stop = false;
  let timer: ReturnType<typeof setTimeout>;
  const finished = finishWatcher();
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
      useIracing.setState({
        source: 'iracing',
        connected: true,
        key,
        sessionType: session?.type ?? '',
        state,
        driver: info.drivers.find((d) => d.idx === me)?.name ?? '',
        position: cls[me] || pos[me] || result?.position || 0,
        fieldSize: info.drivers.length,
        incidents: (v('PlayerCarMyIncidentCount') as number) ?? result?.incidents ?? 0,
        lap: laps[me] ?? 0,
        out: !!result?.out,
        outReason: result?.out ? result.outReason : '',
        finished: finished(key, state, laps[me] ?? 0, Math.max(0, ...laps)),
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

/** Demo: gridding 25s, pace laps 20s, then 6 green laps of 10s, flag, cool down 30s, next race. */
function demoRace() {
  let race = 0;
  let t = 0;
  let pos = 6;
  let inc = 0;
  const id = setInterval(() => {
    const lap = Math.max(0, Math.floor((t - 45) / 10));
    const state = t < 25 ? STATE.getInCar : t < 45 ? STATE.parade : lap < 6 ? STATE.racing : t < 140 ? STATE.cooldown : -1;
    if (state === -1) return void ((t = 0), race++, (pos = 6), (inc = 0));
    if (state === STATE.racing && t % 5 === 0) pos = Math.min(12, Math.max(1, pos + (Math.random() < 0.6 ? -1 : 1)));
    if (state === STATE.racing && Math.random() < 0.04) inc += 2;
    useIracing.setState({
      source: 'demo', connected: true, key: `demo:${race}`, sessionType: 'Race', state: state === STATE.cooldown && t < 110 ? STATE.checkered : state,
      driver: 'You', position: pos, fieldSize: 16, incidents: inc, lap: Math.min(lap, 6), out: false, outReason: '', finished: lap >= 6,
    });
    t++;
  }, 1000);
  return () => (clearInterval(id), useIracing.setState(EMPTY));
}
