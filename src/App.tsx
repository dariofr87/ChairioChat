// App shell: top bar (channel, login, panels) + chat. Startup and per-channel loading live here.
import { useEffect, useState } from 'react';
import { useSession } from './session';
import { useSettings } from './settings';
import { refreshToken, SCOPES } from './twitch/auth';
import { join, startChannelEvents } from './features/chat/connection';
import { useChat } from './features/chat/store';
import { loadBadges, loadEmotes } from './features/chat/emotes';
import { ChatView } from './features/chat/ChatView';
import { Composer } from './features/chat/Composer';
import { SettingsPanel } from './features/settings/SettingsPanel';
import { StreamPanel } from './features/stream/StreamPanel';
import { PollsPanel } from './features/polls/PollsPanel';
import { HypeBanner } from './features/hype/HypeBanner';
import { LoginButton } from './features/auth/LoginButton';
import { TimersPanel } from './features/timers/TimersPanel';
import { ObsPanel } from './features/obs/ObsPanel';
import { OverlaysPanel, PinnedBar } from './features/overlays/OverlaysPanel';
import { startKick } from './features/kick/kick';
import { startYouTube } from './features/youtube/youtube';
import { startStreamElements, startStreamlabs } from './features/donations/donations';
import { useConnection } from './useConnection';
import { StatusBar } from './features/stream/StatusBar';
import { refreshLive } from './features/stream/stats';
import type { ChatMsg } from './features/chat/store';

const isEvent = (m: ChatMsg) => m.kind === 'alert' || m.kind === 'mod';

type PanelId = NonNullable<ReturnType<typeof useSession.getState>['panel']>;

export function App() {
  const { channel, status, roomId, isMod, demo, auth, panel } = useSession();
  const { theme, splitEvents, kickChannel, youtubeKey, youtubeSource, seToken, slToken } = useSettings();
  const [input, setInput] = useState('');
  const broadcaster = !!auth && auth.userId === roomId;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Startup: refresh the saved login (tokens expire after ~4h), then open a channel.
  useEffect(() => {
    (async () => {
      if (useSession.getState().auth) await refreshToken().catch(() => false);
      const a = useSession.getState().auth;
      join(useSettings.getState().channel || a?.login || 'demo');
      if (a && a.scopes !== SCOPES) useChat.getState().notice('New features need more Twitch permissions: log out, then log in again.');
    })();
  }, []);

  useEffect(() => setInput(channel), [channel]);

  useEffect(() => {
    if (!roomId) return;
    loadEmotes(roomId);
    if (auth) loadBadges(roomId);
    if (auth && isMod) startChannelEvents();
  }, [roomId, isMod, !!auth]);

  // Viewer count for the status bar, every minute.
  useEffect(() => {
    if (!auth || !roomId) return;
    const tick = () => refreshLive(roomId).catch(() => {});
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, [!!auth, roomId]);

  // Other platforms and donations: connected while their settings are filled in.
  useConnection(kickChannel ? () => startKick(kickChannel) : null, [kickChannel]);
  useConnection(youtubeKey && youtubeSource ? () => startYouTube(youtubeKey, youtubeSource) : null, [youtubeKey, youtubeSource]);
  useConnection(seToken ? () => startStreamElements(seToken) : null, [seToken]);
  useConnection(slToken ? () => startStreamlabs(slToken) : null, [slToken]);

  const toggle = (p: PanelId) => useSession.setState({ panel: panel === p ? null : p });

  return (
    <div className="app">
      <header className="topbar">
        <form onSubmit={(e) => { e.preventDefault(); if (input.trim()) join(input); }}>
          <input id="channel" value={input} onChange={(e) => setInput(e.target.value)} placeholder="channel (or demo)" aria-label="Channel" />
          <button>Join</button>
        </form>
        <span className={`status ${status}`} title={status}>{demo ? 'demo' : status}</span>
        <LoginButton />
        <button aria-label="Stream" title="Stream" onClick={() => toggle('stream')}>📊</button>
        {broadcaster && <button aria-label="Polls" title="Polls & predictions" onClick={() => toggle('polls')}>🗳</button>}
        <button aria-label="Timers" title="Timers" onClick={() => toggle('timers')}>⏱</button>
        <button aria-label="Overlays" title="Overlays" onClick={() => toggle('overlays')}>🖼</button>
        <button aria-label="OBS" title="OBS" onClick={() => toggle('obs')}>🎬</button>
        <button aria-label="Settings" title="Settings" onClick={() => toggle('settings')}>⚙</button>
      </header>
      <main>
        <div className="chat-col">
          <HypeBanner />
          <PinnedBar />
          <div className="columns">
            <ChatView show={splitEvents ? (m) => !isEvent(m) : undefined} />
            {splitEvents && <ChatView show={isEvent} className="events" empty="Alerts, raids, subs and mod actions show here." />}
          </div>
        </div>
        {panel === 'settings' && <SettingsPanel />}
        {panel === 'stream' && <StreamPanel />}
        {panel === 'polls' && broadcaster && <PollsPanel />}
        {panel === 'timers' && <TimersPanel />}
        {panel === 'overlays' && <OverlaysPanel />}
        {panel === 'obs' && <ObsPanel />}
      </main>
      <Composer />
      <StatusBar />
    </div>
  );
}
