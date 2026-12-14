// iRacing shared memory (Windows only): hands the page raw bytes; the page decodes them (src/features/iracing/irsdk.ts).
// Reads are limited to what iRacing's own header says exists, so a bad offset can't read past the mapping.
const FILE_MAP_READ = 0x0004;
let api = null; // kernel32 functions, loaded on first use
let view = null; // pointer to the mapped memory while iRacing (or its old mapping) is open
let koffi = null;

function open() {
  if (process.platform !== 'win32') return false;
  if (view) return true;
  try {
    if (!api) {
      koffi = require('koffi');
      const k32 = koffi.load('kernel32.dll');
      api = {
        OpenFileMappingW: k32.func('void* __stdcall OpenFileMappingW(uint32_t, int, str16)'),
        MapViewOfFile: k32.func('void* __stdcall MapViewOfFile(void*, uint32_t, uint32_t, uint32_t, size_t)'),
      };
    }
    const h = api.OpenFileMappingW(FILE_MAP_READ, 0, 'Local\\IRSDKMemMapFileName');
    if (!h) return false; // iRacing not running
    view = api.MapViewOfFile(h, FILE_MAP_READ, 0, 0, 0); // kept for the app's lifetime; iRacing reuses the same mapping
    return !!view;
  } catch {
    return false;
  }
}

const bytes = (offset, len) => Buffer.from(koffi.view(view, offset + len)).subarray(offset, offset + len);

/** Bytes at offset..offset+len, or null (not Windows / iRacing never started / out of range). */
function read(offset, len) {
  offset = Number(offset) >>> 0;
  len = Number(len) >>> 0;
  if (!open()) return null;
  const h = new Int32Array(Uint8Array.from(bytes(0, 112)).buffer);
  // header: [3] sessionInfoUpdate, [4] sessionInfoLen, [5] sessionInfoOffset, [6] numVars, [7] varHeaderOffset, [8] numBuf, [9] bufLen, varBuf at [12 + 4i] = tickCount, bufOffset
  let end = Math.max(112, h[5] + h[4], h[7] + h[6] * 144);
  for (let i = 0; i < Math.min(4, h[8]); i++) end = Math.max(end, h[13 + 4 * i] + h[9]);
  if (len === 0 || offset + len > end || end > 64 * 1024 * 1024) return null;
  return Uint8Array.from(bytes(offset, len));
}

module.exports = { read };
