// App shell: top bar (channel, login, panels) + chat. Startup and per-channel loading live here.
import { useEffect, useRef, useState } from 'react';
import { useSession } from './session';
import { FIELDS, useSettings } from './settings';
import { refreshToken, SCOPES } from './twitch/auth';
import { join, startChannelEvents } from './features/chat/connection';
import { loadBadges, loadEmotes } from './features/chat/emotes';
import { startPaints } from './features/chat/seventv';
import { startPins } from './features/chat/pinned';
import { PinnedChat } from './features/chat/PinnedChat';
import { ChatView } from './features/chat/ChatView';
import { Composer } from './features/chat/Composer';
import { SettingsPanel } from './features/settings/SettingsPanel';
import { StreamPanel } from './features/stream/StreamPanel';
import { PollsPanel } from './features/polls/PollsPanel';
import { HypeBanner } from './features/hype/HypeBanner';
import { LoginButton } from './features/auth/LoginButton';
import { TimersPanel } from './features/timers/TimersPanel';
import { RaidPanel } from './features/raid/RaidPanel';
import { LogsPanel } from './features/chat/LogsPanel';
import { BotPanel } from './features/bot/BotPanel';
import { TriggersPanel } from './features/triggers/TriggersPanel';
import { ObsPanel } from './features/obs/ObsPanel';
import { OverlaysPanel, PinnedBar } from './features/overlays/OverlaysPanel';
import { startKick } from './features/kick/kick';
import { startYouTube } from './features/youtube/youtube';
import { startStreamElements, startStreamlabs } from './features/donations/donations';
import { useConnection } from './useConnection';
import { CRatingPanel } from './features/crating/CRatingPanel';
import { startCRating } from './features/crating/run';
import { useCRating } from './features/crating/crating';
import { startIracing, iracingAvailable } from './features/iracing/iracing';
import { obsConnect, obsDisconnect } from './features/obs/obs';
import { StatusBar } from './features/stream/StatusBar';
import { GreetBox } from './features/greet/GreetBox';
import { UserCard } from './features/usercard/UserCard';
import { refreshLive, refreshAds } from './features/stream/stats';
import { fontStack, loadFont } from './fonts';
import { isEvent, useChat } from './features/chat/store';

export function App() {
  const { channel, status, roomId, isMod, demo, auth, panel } = useSession();
  const { theme, fontSize, eventsWidth, fontFamily, fontWeight, splitEvents, kickChannel, youtubeKey, youtubeSource, seToken, slToken, obsAuto, obsUrl, obsPassword } = useSettings();
  const [input, setInput] = useState('');
  const broadcaster = !!auth && auth.userId === roomId;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Font size scales the whole app (styles.css sizes text in rem).
  useEffect(() => {
    document.documentElement.style.fontSize = `${Math.min(32, Math.max(9, fontSize || 14))}px`;
  }, [fontSize]);

  // Event and highlight colors from settings: evFollow -> --ev-follow, hlFirst -> --hl-first (used in styles.css).
  useEffect(() => {
    const apply = (s: Record<string, unknown>) =>
      FIELDS.forEach((f) => 'color' in f && /^(ev|hl)[A-Z]/.test(f.key) && document.documentElement.style.setProperty(`--${f.key.slice(0, 2)}-${f.key.slice(2).toLowerCase()}`, String(s[f.key])));
    apply(useSettings.getState());
    return useSettings.subscribe(apply);
  }, []);

  useEffect(() => {
    loadFont(fontFamily);
    document.documentElement.style.setProperty('--chat-font', fontStack(fontFamily));
    document.documentElement.style.setProperty('--chat-weight', fontWeight);
  }, [fontFamily, fontWeight]);

  // Startup: refresh the saved login (tokens expire after ~4h), then open a channel.
  useEffect(() => {
    (async () => {
      if (useSession.getState().auth) await refreshToken().catch(() => false);
      const a = useSession.getState().auth;
      join(useSettings.getState().channel || a?.login || 'demo');
      // only missing permissions need a new login (one that has more than needed is fine)
      if (a && SCOPES.split(' ').some((x) => !a.scopes?.split(' ').includes(x))) useChat.getState().notice('New features need more Twitch permissions: log out, then log in again.');
    })();
  }, []);

  useEffect(() => setInput(channel), [channel]);

  const paints = useSettings((s) => s.paints);
  const paintRoom = roomId ?? (demo ? 'demo' : null);
  useEffect(() => (paintRoom && paints ? startPaints(paintRoom) : undefined), [paintRoom, paints]);
  useEffect(() => (paintRoom && (demo || (auth && isMod)) ? startPins(paintRoom) : undefined), [paintRoom, isMod, !!auth]); // Twitch's pinned message (GET needs a mod)

  useEffect(() => {
    if (!roomId) return;
    loadEmotes(roomId);
    if (auth) loadBadges(roomId);
    if (auth && isMod) startChannelEvents();
  }, [roomId, isMod, !!auth]);

  // Viewer count for the status bar, every minute.
  useEffect(() => {
    if (!auth || !roomId) return;
    const tick = () => {
      refreshLive(roomId).catch(() => {});
      if (auth.userId === roomId) refreshAds(roomId).catch(() => {});
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, [auth?.userId, roomId]);

  // Other platforms and donations: connected while their settings are filled in.
  const autostart = useSettings((s) => s.autostart);
  useEffect(() => void (window as any).chairiochat?.setAutostart(autostart), [autostart]); // desktop app only; re-applied each start
  const gpu = useSettings((s) => s.gpu);
  useEffect(() => void (window as any).chairiochat?.setGpu?.(gpu), [gpu]); // saved for the shell, used at its next start
  // cRating + iRacing: your own channel (or demo) only.
  const cr = useCRating((s) => s.config.enabled);
  const ir = useCRating((s) => s.config.iracing);
  const own = broadcaster || demo;
  useConnection(cr && own ? startCRating : null, [cr, own]);
  useConnection(cr && ir && own && (demo || iracingAvailable()) ? () => startIracing(demo) : null, [cr, ir, own, demo]);
  useConnection(kickChannel ? () => startKick(kickChannel) : null, [kickChannel]);
  useConnection(youtubeKey && youtubeSource ? () => startYouTube(youtubeKey, youtubeSource) : null, [youtubeKey, youtubeSource]);
  useConnection(seToken ? () => startStreamElements(seToken) : null, [seToken]);
  useConnection(slToken ? () => startStreamlabs(slToken) : null, [slToken]);
  useConnection(obsAuto ? () => (obsConnect(obsUrl, obsPassword), obsDisconnect) : null, [obsAuto, obsUrl, obsPassword]);

  // Drag the bar between chat and events (or arrow keys on it) to resize; double-click resets.
  const cols = useRef<HTMLDivElement>(null);
  const setWidth = (w: number) => useSettings.setState({ eventsWidth: Math.round(Math.min(80, Math.max(15, w))) });
  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const box = cols.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) => setWidth(((box.right - ev.clientX) / box.width) * 100);
    const up = () => (removeEventListener('pointermove', move), removeEventListener('pointerup', up));
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  return (
    <div className="app">
      <header className="topbar">
        <form onSubmit={(e) => { e.preventDefault(); if (input.trim()) join(input); }}>
          <input id="channel" value={input} onChange={(e) => setInput(e.target.value)} placeholder="channel (or demo)" aria-label="Channel" />
          <button>Join</button>
        </form>
        <span className={`status ${status}`} title={status}>{demo ? 'demo' : status}</span>
        <LoginButton />
      </header>
      <main>
        <div className="chat-col">
          <HypeBanner />
          <PinnedBar />
          {!splitEvents && <GreetBox />}
          <div className="columns" ref={cols} style={{ '--events-w': `${eventsWidth}%` } as React.CSSProperties}>
            <ChatView searchable show={splitEvents ? (m) => !isEvent(m) : undefined} />
            {splitEvents && (
              <div
                className="splitter"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize chat and events columns"
                aria-valuenow={eventsWidth}
                tabIndex={0}
                onPointerDown={drag}
                onDoubleClick={() => setWidth(40)}
                onKeyDown={(e) => (e.key === 'ArrowLeft' ? setWidth(eventsWidth + 2) : e.key === 'ArrowRight' ? setWidth(eventsWidth - 2) : null)}
              />
            )}
            {splitEvents && (
              <div className="events-col">
                <GreetBox />
                <ChatView show={isEvent} className="events" empty="Alerts, raids, subs and mod actions show here." />
                <PinnedChat />
              </div>
            )}
          </div>
          {!splitEvents && <PinnedChat />}
        </div>
        {panel === 'settings' && <SettingsPanel />}
        {panel === 'stream' && <StreamPanel />}
        {panel === 'polls' && (broadcaster || demo) && <PollsPanel />}
        {panel === 'timers' && <TimersPanel />}
        {panel === 'raid' && (broadcaster || demo) && <RaidPanel />}
        {panel === 'bot' && <BotPanel />}
        {panel === 'triggers' && <TriggersPanel />}
        {panel === 'overlays' && <OverlaysPanel />}
        {panel === 'obs' && <ObsPanel />}
        {panel === 'logs' && <LogsPanel />}
        {panel === 'crating' && (broadcaster || demo) && <CRatingPanel />}
      </main>
      <Composer />
      <StatusBar />
      <UserCard />
    </div>
  );
}
