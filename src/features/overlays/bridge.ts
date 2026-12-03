// Bridge to the local overlay server (Electron only): sends chat, alerts, pin and widget state to OBS overlays.
import { create } from 'zustand';
import { useChat, type ChatMsg } from '../chat/store';
import { tokenize } from '../chat/emotes';
import { useSettings, type Settings } from '../../settings';

export const OVERLAY_PORT = 3737; // shortcut: fixed port, must match electron/main.cjs
export const OVERLAY_TYPES = ['alerts', 'chat', 'pin', 'timer', 'wheel', 'credits'] as const;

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

const chatLine = (m: ChatMsg) => ({ name: m.name, color: m.color, parts: m.parts ?? tokenize(m.text, m.emotes), platform: m.platform });

export function pin(m: ChatMsg | null) {
  useBridge.setState({ pinned: m });
  overlaySend('pin', m && chatLine(m), true);
}

// Forward new chat lines and alerts.
let last = 0;
useChat.subscribe((s) => {
  for (const m of s.messages) {
    if (m.seq <= last) continue;
    if (m.kind === 'alert') overlaySend('alerts', { text: m.text });
    else if (m.kind === 'msg') overlaySend('chat', chatLine(m));
  }
  last = s.messages.at(-1)?.seq ?? last;
});

// Chat overlay look (own settings) + the chat font, retained so OBS gets it on load.
const sendStyle = (s: Settings) =>
  overlaySend('style', { size: s.overlayFontSize, padding: s.overlayPadding, bg: s.overlayBgOpacity, font: s.fontFamily, weight: s.fontWeight }, true);
sendStyle(useSettings.getState());
useSettings.subscribe(sendStyle);
