// Durable copies of important stores (cRating balances) in data/<key>.json in the ChairioChat folder, shared by Electron and Tauri.
// Chromium/WebView2 can hold localStorage writes in memory for a long time and drops them if the app is closed by force; the file is written within a second.
type DataApi = { read(name: string): Promise<string | null>; write(name: string, text: string): Promise<unknown> };
const api = (): DataApi | undefined => (globalThis as any).window?.chairiochat?.data;
const at = (key: string) => `${key}:savedAt`;
const ls = () => globalThis.localStorage as Storage | undefined;

/** At start, before the stores load: a file saved later than this shell's localStorage copy replaces it. */
export async function restoreDurable(keys: string[]) {
  const d = api();
  if (!d) return;
  for (const key of keys) {
    try {
      const f = JSON.parse((await d.read(key)) ?? 'null') as { savedAt?: number; value?: string } | null;
      if (typeof f?.value !== 'string' || !f.savedAt) continue;
      if (f.savedAt > Number(ls()?.getItem(at(key)) || 0)) {
        ls()?.setItem(key, f.value);
        ls()?.setItem(at(key), String(f.savedAt));
      }
    } catch { /* unreadable file: keep localStorage */ }
  }
}

const pending = new Map<string, string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let chain: Promise<unknown> = Promise.resolve();

/** Saves to localStorage now and to the file within half a second (writes go one after another, newest last). */
export function saveDurable(key: string, value: string, now = Date.now()) {
  try {
    ls()?.setItem(key, value);
    ls()?.setItem(at(key), String(now));
  } catch { /* storage full: the file still gets it */ }
  if (!api()) return;
  pending.set(key, JSON.stringify({ savedAt: now, value }));
  timer ??= setTimeout(flushDurable, 500);
}

export function flushDurable() {
  if (timer) clearTimeout(timer);
  timer = undefined;
  const d = api();
  if (!d) return chain;
  for (const [key, text] of pending) chain = chain.then(() => d.write(key, text)).catch(() => {});
  pending.clear();
  return chain;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('beforeunload', () => void flushDurable());
