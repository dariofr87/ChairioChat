// Desktop bridge: what the page asks the app shell for (Tauri build; the Electron build's preload gives the same window.chairiochat).
// Import first in main.tsx: it sets window.chairiochat, routes CORS-less APIs through Tauri's HTTP client and opens links in your browser.
import { invoke, convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { openUrl } from '@tauri-apps/plugin-opener';

export const inTauri = typeof window !== 'undefined' && isTauri();
/** Desktop app (Tauri or Electron): overlay server, chat logs, start with Windows. */
export const isDesktop = inTauri || (typeof navigator !== 'undefined' && navigator.userAgent.includes('Electron'));

/** Local sound file for the page: Tauri serves allowed files through its asset protocol. */
export const localFileUrl = (path: string) => convertFileSrc(path);

// These APIs send no CORS headers, so the page can't call them directly (Twitch device login, Kick, StreamElements, Open-Meteo, Google device login, GitHub uploads of the website leaderboard).
const NO_CORS = /^https:\/\/(id\.twitch\.tv|kick\.com|api\.streamelements\.com|(geocoding-)?api\.open-meteo\.com|oauth2\.googleapis\.com|api\.github\.com\/repos)\//;

if (inTauri) {
  (window as any).chairiochat = {
    setAutostart: (on: boolean) => invoke('set_autostart', { on: !!on }),
    setGpu: (on: boolean) => invoke('set_gpu', { on: !!on }),
    raidWindow: (channel: string) => invoke('raid_window', { channel: String(channel) }),
    raidWindowClose: () => invoke('raid_window_close'),
    irsdk: async (offset: number, len: number) => {
      const b = new Uint8Array(await invoke<ArrayBuffer>('irsdk_read', { offset, len }));
      return b.length ? b : null;
    },
    logs: {
      append: (batch: unknown[]) => void invoke('log_append', { batch }).catch(() => {}),
      list: () => invoke('log_list'),
      read: (channel: string, day: string, before?: number) => invoke('log_read', { channel, day, before: before ?? null }),
      search: (channel: string, query: string) => invoke('log_search', { channel, query }),
      open: () => invoke('log_open'),
    },
    data: {
      read: (name: string) => invoke<string | null>('data_read', { name }),
      write: (name: string, text: string) => invoke('data_write', { name, text }),
    },
  };

  const pageFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return NO_CORS.test(url) ? tauriFetch(input, init) : pageFetch(input, init);
  };

  // Links and window.open go to your browser, not a new app window.
  window.open = ((url?: string | URL) => {
    if (url && /^https?:/i.test(String(url))) void openUrl(String(url));
    return null;
  }) as typeof window.open;
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (a && /^https?:/i.test(a.href) && new URL(a.href).origin !== location.origin) {
      e.preventDefault();
      void openUrl(a.href);
    }
  }, true);
}

/** First Tauri start: copies the Electron version's saved data (login, settings, bot, history...) into this page's storage. */
export async function migrateFromElectron() {
  if (!inTauri || localStorage.getItem('chairiochat:migrated')) return;
  try {
    const old = await invoke<Record<string, string> | null>('legacy_storage');
    if (old) for (const [k, v] of Object.entries(old)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  } catch { /* nothing to copy */ }
  localStorage.setItem('chairiochat:migrated', '1');
}
