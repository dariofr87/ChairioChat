// All user settings. Add one line to FIELDS and it appears in the settings panel and in useSettings().
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type Field = { key: string; label: string; def: string | number | boolean; section: string; options?: string[]; help?: string; secret?: boolean; hidden?: boolean; color?: boolean };

export const FIELDS = [
  { key: 'clientId', label: 'Twitch Client ID', def: '', section: 'Account', secret: true, help: 'From dev.twitch.tv/console. App type: Public. See README.' },
  { key: 'channel', label: 'Channel to open on start (empty = your own)', def: '', section: 'Account' },
  { key: 'theme', label: 'Theme', def: 'dark', section: 'Look', options: ['dark', 'light'] },
  { key: 'fontFamily', label: 'Chat font', def: 'System UI', section: 'Look', hidden: true },
  { key: 'fontWeight', label: 'Chat font weight', def: '400', section: 'Look', hidden: true },
  { key: 'greetPlace', label: 'Say hello box position', def: 'top', section: 'Look', options: ['top', 'bottom'] },
  { key: 'footerOrder', label: 'Footer order', def: '', section: 'Look', hidden: true },
  { key: 'eventsWidth', label: 'Events column width (%)', def: 40, section: 'Look', hidden: true },
  { key: 'customFonts', label: 'Added fonts', def: '', section: 'Look', hidden: true },
  { key: 'fontSize', label: 'Font size (px), whole app', def: 14, section: 'Look' },
  { key: 'timestamps', label: 'Show timestamps', def: true, section: 'Look' },
  { key: 'showBadges', label: 'Show badges', def: true, section: 'Look' },
  { key: 'nameColors', label: 'Use chatters’ name colors', def: true, section: 'Look' },
  { key: 'splitEvents', label: 'Show events in a second column', def: true, section: 'Chat' },
  { key: 'pauseOnHover', label: 'Pause chat while the mouse is over it', def: true, section: 'Chat' },
  { key: 'highlightMentions', label: 'Highlight messages that mention you', def: true, section: 'Highlights' },
  { key: 'highlightFirst', label: 'Highlight first-time chatters', def: true, section: 'Highlights' },
  { key: 'highlightHello', label: 'Highlight first message of the day', def: true, section: 'Highlights' },
  { key: 'highlightReturning', label: 'Highlight returning chatters', def: true, section: 'Highlights' },
  { key: 'alertFollows', label: 'Follows', def: true, section: 'Alerts in chat' },
  { key: 'alertSubs', label: 'Subs and gifted subs', def: true, section: 'Alerts in chat' },
  { key: 'alertBits', label: 'Bits', def: true, section: 'Alerts in chat' },
  { key: 'alertRaids', label: 'Raids', def: true, section: 'Alerts in chat' },
  { key: 'alertRedeems', label: 'Channel point redemptions', def: true, section: 'Alerts in chat' },
  { key: 'alertDonations', label: 'Donations', def: true, section: 'Alerts in chat' },
  // Chat highlight colors: key hlX styles .hl-x and its chip through --hl-x (applied in App.tsx).
  { key: 'hlMention', label: 'Mentions of you', def: '#8f6cff', section: 'Highlight colors', color: true },
  { key: 'hlKeyword', label: 'Keywords', def: '#d29922', section: 'Highlight colors', color: true },
  { key: 'hlFirst', label: 'First-time chatters (1st)', def: '#3fb950', section: 'Highlight colors', color: true },
  { key: 'hlHello', label: 'First message today (hello)', def: '#2ea043', section: 'Highlight colors', color: true },
  { key: 'hlReturning', label: 'Returning chatters', def: '#4c8dff', section: 'Highlight colors', color: true },
  { key: 'hlBits', label: 'Bits messages', def: '#d29922', section: 'Highlight colors', color: true },
  { key: 'hlStreak', label: 'Watch streaks', def: '#f97316', section: 'Highlight colors', color: true },
  { key: 'hlAutomod', label: 'AutoMod held messages', def: '#ef4444', section: 'Highlight colors', color: true },
  // Event card colors: key evX styles class .ev-x through the CSS var --ev-x (applied in App.tsx).
  { key: 'evFollow', label: 'Follows', def: '#f472b6', section: 'Event colors', color: true },
  { key: 'evSub', label: 'Subs', def: '#9146ff', section: 'Event colors', color: true },
  { key: 'evGift', label: 'Gifted subs', def: '#9146ff', section: 'Event colors', color: true },
  { key: 'evPrime', label: 'Prime subs', def: '#22d3ee', section: 'Event colors', color: true },
  { key: 'evRaid', label: 'Raids', def: '#3fb950', section: 'Event colors', color: true },
  { key: 'evBits', label: 'Cheers (bits)', def: '#facc15', section: 'Event colors', color: true },
  { key: 'evDonation', label: 'Donations', def: '#facc15', section: 'Event colors', color: true },
  { key: 'evRedeem', label: 'Channel point redemptions', def: '#58a6ff', section: 'Event colors', color: true },
  { key: 'evBan', label: 'Bans', def: '#ef4444', section: 'Event colors', color: true },
  { key: 'evTimeout', label: 'Timeouts', def: '#ef4444', section: 'Event colors', color: true },
  { key: 'evWarn', label: 'Warnings', def: '#f59e0b', section: 'Event colors', color: true },
  { key: 'evUnban', label: 'Unbans', def: '#3fb950', section: 'Event colors', color: true },
  { key: 'evGreet', label: 'Say hello box', def: '#3fb950', section: 'Event colors', color: true },
  { key: 'evOther', label: 'Ads and other mod actions', def: '#8b8fa3', section: 'Event colors', color: true },
  { key: 'overlayFontSize', label: 'Font size (px)', def: 22, section: 'Chat overlay (OBS)' },
  { key: 'overlayPadding', label: 'Vertical padding per message (px)', def: 6, section: 'Chat overlay (OBS)' },
  { key: 'overlayBgOpacity', label: 'Message background opacity (0 = transparent, 100 = solid)', def: 45, section: 'Chat overlay (OBS)' },
  // Ad timer overlay, modeled on Twitchat's ad break overlay: a warning before the ad, a countdown while it runs.
  { key: 'adShowApproach', label: 'Show warning before an ad', def: true, section: 'Ad timer overlay (OBS)' },
  { key: 'adApproachDelay', label: 'Warning starts this many seconds before', def: 60, section: 'Ad timer overlay (OBS)' },
  { key: 'adApproachStyle', label: 'Warning style', def: 'text', section: 'Ad timer overlay (OBS)', options: ['text', 'bar'] },
  { key: 'adApproachLabel', label: 'Warning text ({TIMER} = countdown)', def: 'Ad break in {TIMER}', section: 'Ad timer overlay (OBS)' },
  { key: 'adApproachSize', label: 'Warning text size (px)', def: 40, section: 'Ad timer overlay (OBS)' },
  { key: 'adApproachThickness', label: 'Warning bar thickness (px)', def: 12, section: 'Ad timer overlay (OBS)' },
  { key: 'adApproachColor', label: 'Warning color', def: '#8f6cff', section: 'Ad timer overlay (OBS)', color: true },
  { key: 'adApproachPlace', label: 'Warning position', def: 'top', section: 'Ad timer overlay (OBS)', options: ['top-left', 'top', 'top-right', 'left', 'middle', 'right', 'bottom-left', 'bottom', 'bottom-right'] },
  { key: 'adShowRun', label: 'Show countdown during the ad', def: true, section: 'Ad timer overlay (OBS)' },
  { key: 'adRunStyle', label: 'Countdown style', def: 'bar', section: 'Ad timer overlay (OBS)', options: ['text', 'bar'] },
  { key: 'adRunLabel', label: 'Countdown text ({TIMER} = time left)', def: 'Back in {TIMER}', section: 'Ad timer overlay (OBS)' },
  { key: 'adRunSize', label: 'Countdown text size (px)', def: 40, section: 'Ad timer overlay (OBS)' },
  { key: 'adRunThickness', label: 'Countdown bar thickness (px)', def: 12, section: 'Ad timer overlay (OBS)' },
  { key: 'adRunColor', label: 'Countdown color', def: '#e5534b', section: 'Ad timer overlay (OBS)', color: true },
  { key: 'adRunPlace', label: 'Countdown position', def: 'bottom', section: 'Ad timer overlay (OBS)', options: ['top-left', 'top', 'top-right', 'left', 'middle', 'right', 'bottom-left', 'bottom', 'bottom-right'] },
  { key: 'ttsMonsterKey', label: 'TTS Monster API key', def: '', section: 'TTS Monster', secret: true, help: 'console.tts.monster → API. Used by the "TTS Monster" trigger action.' },
  { key: 'obsAuto', label: 'Connect to OBS when ChatDeck starts (keeps retrying)', def: true, section: 'OBS' },
  { key: 'obsUrl', label: 'obs-websocket address', def: 'ws://127.0.0.1:4455', section: 'OBS' },
  { key: 'obsPassword', label: 'obs-websocket password', def: '', section: 'OBS', secret: true, help: 'OBS → Tools → WebSocket Server Settings → Show Connect Info.' },
  { key: 'seToken', label: 'StreamElements JWT token', def: '', section: 'Donations', secret: true, help: 'streamelements.com → your avatar → Account → Channels → Show secrets → JWT Token.' },
  { key: 'slToken', label: 'Streamlabs Socket API token', def: '', section: 'Donations', secret: true, help: 'streamlabs.com → Settings → API Settings → API Tokens → Your Socket API Token.' },
  { key: 'kickChannel', label: 'Kick channel to merge in (read-only)', def: '', section: 'Other platforms' },
  { key: 'youtubeKey', label: 'YouTube Data API key', def: '', section: 'Other platforms', secret: true, help: 'console.cloud.google.com → enable "YouTube Data API v3" → Credentials → Create API key.' },
  { key: 'youtubeSource', label: 'YouTube live: video URL, @handle or channel ID', def: '', section: 'Other platforms', help: 'A video URL uses the least quota.' },
  { key: 'keywords', label: 'Highlight keywords (comma-separated)', def: '', section: 'Highlights' },
] as const satisfies readonly Field[];

type Widen<T> = T extends boolean ? boolean : T extends number ? number : T extends string ? string : T;
export type Settings = { [F in (typeof FIELDS)[number] as F['key']]: Widen<F['def']> };

const defaults = Object.fromEntries(FIELDS.map((f) => [f.key, f.def])) as Settings;

export const useSettings = create<Settings>()(persist(() => defaults, { name: 'settings' }));
