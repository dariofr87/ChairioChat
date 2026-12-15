// iRacing SDK memory layout, decoded from raw bytes the shell hands over (electron/irsdk.cjs, src-tauri/src/irsdk.rs).
// Layout from iRacing's irsdk_defines.h: 112-byte header, 144-byte variable headers, YAML session info, data buffers.

export type Header = {
  connected: boolean;
  sessionInfoUpdate: number;
  sessionInfoLen: number;
  sessionInfoOffset: number;
  numVars: number;
  varHeaderOffset: number;
  bufLen: number;
  bufOffset: number; // newest data buffer
  tick: number;
};
export type VarHeader = { type: number; offset: number; count: number };

export function parseHeader(b: Uint8Array): Header {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const i = (n: number) => d.getInt32(n * 4, true);
  let best = 0;
  for (let k = 1; k < Math.min(4, i(8)); k++) if (i(12 + 4 * k) > i(12 + 4 * best)) best = k;
  return {
    connected: (i(1) & 1) === 1,
    sessionInfoUpdate: i(3),
    sessionInfoLen: i(4),
    sessionInfoOffset: i(5),
    numVars: i(6),
    varHeaderOffset: i(7),
    bufLen: i(9),
    bufOffset: i(13 + 4 * best),
    tick: i(12 + 4 * best),
  };
}

export function parseVarHeaders(b: Uint8Array, n: number): Map<string, VarHeader> {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = new Map<string, VarHeader>();
  for (let k = 0; k < n; k++) {
    const at = k * 144;
    const raw = b.subarray(at + 16, at + 48);
    const name = String.fromCharCode(...raw.subarray(0, raw.indexOf(0) < 0 ? 32 : raw.indexOf(0)));
    out.set(name, { type: d.getInt32(at, true), offset: d.getInt32(at + 4, true), count: d.getInt32(at + 8, true) });
  }
  return out;
}

/** One variable from a data buffer: a number, or an array for per-car variables (CarIdx…). */
export function readVar(buf: Uint8Array, v: VarHeader | undefined): number | number[] | undefined {
  if (!v) return undefined;
  const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const size = [1, 1, 4, 4, 4, 8][v.type] ?? 4;
  const one = (o: number) =>
    v.type <= 1 ? d.getUint8(o) : v.type === 2 ? d.getInt32(o, true) : v.type === 3 ? d.getUint32(o, true) : v.type === 4 ? d.getFloat32(o, true) : d.getFloat64(o, true);
  if (v.offset + size * v.count > buf.length) return undefined;
  return v.count === 1 ? one(v.offset) : Array.from({ length: v.count }, (_, k) => one(v.offset + k * size));
}

export type Driver = { idx: number; name: string; number: string; irating: number; classId: number };
export type Result = { carIdx: number; position: number; classPosition: number; laps: number; incidents: number; out: boolean; outReason: string };
export type SessionInfo = { subSession: string; series: number; playerIdx: number; sessions: { num: number; type: string; official: boolean; results: Result[] }[]; drivers: Driver[]; qualify: number[] };

// iRacing's YAML is machine-written and flat enough for line-based reading: top-level sections, "- Key:" list items, "Key: value" fields.
function sections(y: string) {
  const out: Record<string, string> = {};
  let name = '';
  for (const line of y.split(/\r?\n/)) {
    const m = /^(\w+):\s*$/.exec(line);
    if (m) out[(name = m[1])] = '';
    else if (name) out[name] += line + '\n';
  }
  return out;
}
const items = (text = '', key: string) => text.split(new RegExp(`^\\s*- ${key}:`, 'm')).slice(1).map((b) => `${key}:${b}`);
const field = (block: string, key: string) => {
  const m = new RegExp(`^[\\s-]*${key}: *(.*)$`, 'm').exec(block);
  return m ? m[1].trim().replace(/^"(.*)"$/, '$1') : '';
};

export function parseSession(yaml: string): SessionInfo {
  const s = sections(yaml);
  const sessions = items(s.SessionInfo, 'SessionNum').map((b) => ({
    num: Number(field(b, 'SessionNum')),
    type: field(b, 'SessionType'),
    official: field(b, 'ResultsOfficial') === '1',
    results: items(b, 'Position').map((r) => ({
      carIdx: Number(field(r, 'CarIdx')),
      position: Number(field(r, 'Position')),
      // ClassPosition is 0-based in iRacing's YAML
      classPosition: field(r, 'ClassPosition') === '' ? 0 : Number(field(r, 'ClassPosition')) + 1,
      laps: Number(field(r, 'LapsComplete') || 0),
      incidents: Number(field(r, 'Incidents')),
      out: Number(field(r, 'ReasonOutId') || 0) !== 0,
      outReason: field(r, 'ReasonOutStr'),
    })),
  }));
  // Starting order: QualifyResultsInfo (iRacing's grid source), else the last qualifying session's results.
  const order = (list: { carIdx: number; position: number }[]) => [...list].sort((a, b) => a.position - b.position).map((r) => r.carIdx);
  const qual = items(s.QualifyResultsInfo, 'Position').map((r) => ({ carIdx: Number(field(r, 'CarIdx')), position: Number(field(r, 'Position')) }));
  const qs = [...sessions].reverse().find((x) => /qualify/i.test(x.type) && x.results.length);
  return {
    qualify: qual.length ? order(qual) : qs ? order(qs.results) : [],
    subSession: field(s.WeekendInfo ?? '', 'SubSessionID'),
    series: Number(field(s.WeekendInfo ?? '', 'SeriesID') || 0), // 0 = hosted/test session
    playerIdx: Number(field(s.DriverInfo ?? '', 'DriverCarIdx') || -1),
    sessions,
    drivers: items(s.DriverInfo, 'CarIdx')
      .filter((b) => field(b, 'CarIsPaceCar') !== '1' && field(b, 'IsSpectator') !== '1')
      .map((b) => ({ idx: Number(field(b, 'CarIdx')), name: field(b, 'UserName'), number: field(b, 'CarNumber'), irating: Number(field(b, 'IRating') || 0), classId: Number(field(b, 'CarClassID') || 0) })),
  };
}

/** SessionState values (irsdk_SessionState). */
export const STATE = { invalid: 0, getInCar: 1, warmup: 2, parade: 3, racing: 4, checkered: 5, cooldown: 6 } as const;
export const STATE_NAMES = ['—', 'Getting in car', 'Warmup', 'Pace laps', 'Green', 'Checkered', 'Cool down'];
