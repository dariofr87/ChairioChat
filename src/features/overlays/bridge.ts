// Bridge to the local overlay server (Electron only): sends chat, alerts, pin and widget state to OBS overlays.
import { create } from 'zustand';
import { useChat, type ChatMsg } from '../chat/store';
import { tokenize } from '../chat/emotes';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Message } from '../chat/Message';
import { useBadges7 } from '../chat/seventv';
import { useSettings, type Settings } from '../../settings';
import { useStats } from '../stream/stats';

export const OVERLAY_PORT = 3737; // shortcut: fixed port, must match electron/main.cjs
export const OVERLAY_TYPES = ['alerts', 'chat', 'pin', 'timer', 'wheel', 'credits', 'ads'] as const;

const inElectron = navigator.userAgent.includes('Electron');
export const useBridge = create<{ connected: boolean; pinned: ChatMsg | null }>(() => ({ connected: false, pinned: null }));

let ws: WebSocket | null = null;
const retained = new Map<string, string>(); // resent after reconnects so overlays never show stale state

function connect() {
  if (!inElectron) return;
  ws = new WebSocket(`ws://127.0.0.1:${OVERLAY_PORT}`);
  ws.onopen = () => {
    useBridge.setState({ connected: true });
    retained.forEach((s) => ws!.send(s));
  };
  ws.onclose = () => {
    useBridge.setState({ connected: false });
    setTimeout(connect, 3000);
  };
}
connect();

export function overlaySend(type: string, data: unknown, retain = false) {
  const s = JSON.stringify({ type, data, retain });
  if (retain) retained.set(type, s);
  if (ws?.readyState === WebSocket.OPEN) ws.send(s);
}

const badge7 = (m: ChatMsg) => (m.userId && useSettings.getState().paints ? useBadges7.getState()[m.userId] : undefined);
const chatLine = (m: ChatMsg) => ({ id: m.id, name: m.name, color: m.color, parts: m.parts ?? tokenize(m.text, m.emotes), platform: m.platform, first: m.first, streak: m.streak, badge7: badge7(m) });

export function pin(m: ChatMsg | null) {
  useBridge.setState({ pinned: m });
  overlaySend('pin', m && chatLine(m), true);
}

// Chat overlay lines are the chat column's own markup (Message in overlay mode: no buttons), rendered off-screen.
// Read after 300 ms so quick lookups (shared chat avatar) are in; equal delays keep the order.
function sendLine(m: ChatMsg) {
  if (ws?.readyState !== WebSocket.OPEN) return; // no overlay server (browser, tests): nothing to render for
  const host = document.createElement('div');
  const root = createRoot(host);
  root.render(createElement(Message, { m, overlay: true }));
  setTimeout(() => {
    overlaySend('chat', { id: m.id, html: host.innerHTML });
    root.unmount();
  }, 300);
}

// Forward new chat lines and alerts; deleted messages (and banned users' lines) are taken off the chat overlay.
let last = 0;
const onOverlay = new Set<string>();
useChat.subscribe((s) => {
  for (const m of s.messages) {
    if (m.deleted && onOverlay.delete(m.id)) overlaySend('chat', { remove: m.id });
    if (m.seq <= last || m.restored) continue; // saved history: never replayed on stream
    if (m.kind === 'alert') overlaySend('alerts', { text: [m.text, m.say].filter(Boolean).join(' · ') });
    else if (m.kind === 'msg' && !m.modOnly && !m.deleted && !m.held) {
      sendLine(m);
      onOverlay.add(m.id);
      if (onOverlay.size > 100) onOverlay.delete(onOverlay.values().next().value!); // the overlay keeps 15 lines
    }
  }
  last = s.messages.at(-1)?.seq ?? last;
});

// Chat overlay look (own settings) + the chat font, retained so OBS gets it on load.
const colorVars = (s: Settings) =>
  Object.fromEntries(Object.entries(s).filter(([k, v]) => /^hl[A-Z]/.test(k) && typeof v === 'string').map(([k, v]) => [`--hl-${k.slice(2).toLowerCase()}`, v as string]));
const overlayWeight = (s: Settings) => /^\d+/.exec(s.overlayFontWeight)?.[0] ?? s.fontWeight; // "700 · Bold" -> 700; "Same as chat" -> the app's
const sendStyle = (s: Settings) =>
  overlaySend('style', { size: s.overlayFontSize, padding: s.overlayPadding, bg: s.overlayBgOpacity, font: s.overlayFontFamily === 'Same as chat' ? s.fontFamily : s.overlayFontFamily, weight: overlayWeight(s), vars: colorVars(s) }, true);
sendStyle(useSettings.getState());
useSettings.subscribe(sendStyle);

// Ad timer overlay: next ad + running ad + its look, retained. Sent only when something it uses changes.
const adLook = (s: Settings, w: 'Approach' | 'Run') => ({
  style: s[`ad${w}Style`], label: s[`ad${w}Label`], size: s[`ad${w}Size`], thickness: s[`ad${w}Thickness`], color: s[`ad${w}Color`], place: s[`ad${w}Place`],
});
let preview = 0; // start time of a test run (testAds), 0 = real data
let lastAds = '';
function sendAds() {
  const s = useSettings.getState();
  const { ads, adRun } = useStats.getState();
  const p = preview && Date.now() < preview + 40_000 ? preview : 0;
  const data = {
    next: p ? p + 10_000 : ads?.next ?? 0,
    run: p ? { start: p + 10_000, end: p + 40_000 } : adRun,
    approach: s.adShowApproach ? { ...adLook(s, 'Approach'), within: p ? 10_000 : s.adApproachDelay * 1000 } : null,
    running: s.adShowRun ? adLook(s, 'Run') : null,
  };
  const key = JSON.stringify(data);
  if (key !== lastAds) (lastAds = key), overlaySend('ads', data, true);
}
sendAds();
useSettings.subscribe(sendAds);
useStats.subscribe(sendAds);

/** Preview in OBS: a 10s warning, then a 30s ad. Settings changes show live meanwhile. */
export function testAds() {
  preview = Date.now();
  sendAds();
  setTimeout(sendAds, 40_500);
}
