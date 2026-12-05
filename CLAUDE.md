# ChairioChat

Desktop app for Twitch chat and streaming, two shells over one React page: Electron (`start.bat`, default) and Tauri 2 (`start-tauri.bat`, trial, lighter shell on Windows) (v2.1.0; called ChatDeck before v2, and the repo/folder still are). React 18 + Vite + TypeScript + Zustand. No cloud backend: a local server (127.0.0.1:3737) feeds OBS overlays.

## Commands
- `npm run dev`: Vite + Electron with hot reload
- `npm run dev:web`: browser only (use channel `demo`; Twitch login needs Electron because of CORS)
- `npm test`: vitest (`src/chat.test.ts`)
- `npm run typecheck`, `npm run dist` (installer in `release/`)
- `start.bat` (Windows): git pull, rebuild if changed, launch Electron. The user runs the app this way, so pushes to main reach them on next launch
- `start-tauri.bat` (Windows): same for the Tauri build (`npx tauri build --no-bundle` -> `src-tauri/target/release/chairiochat.exe`); installs Rust + MSVC build tools via winget if missing; closes the running copy before rebuilding (exe is locked) and the Electron copy (same overlay port)
- `npm run tauri:dev`, `npm run tauri:build`; `cd src-tauri && cargo test`. Linux build deps: libwebkit2gtk-4.1-dev, libsoup-3.0-dev. Release profile is tuned for fast rebuilds (no LTO): a page-only update relinks in seconds

## Map
- `electron/main.cjs`: memory savers at start: `app.disableHardwareAcceleration()` unless setting `gpu` (General > Performance, saved to userData/perf.json via `setGpu`, applies after restart) + `NetworkServiceInProcess2` (measured in demo on Linux: 351 -> 290 MB PSS; our JS heap is ~9 MB, the rest is Chromium); on first v2 start copies the old `%APPDATA%\ChatDeck` data folder to the new one (`OLD_NAME`; also removes the old autostart entry); app icon = 7TV emote downloaded once to userData/icon.png (`build/icon.png` overrides); title shows the version; window (position saved to userData/window.json), starts overlay server, chat log files (`log:*` IPC: append, list, read 64 KB chunks from the end, streamed search capped at 300; `logs/` in the app folder, gitignored), CORS header fix for id.twitch.tv + kick.com/api + api.streamelements.com + Open-Meteo, external links
- `electron/preload.cjs`: `window.chairiochat.setAutostart(on)` -> main `setLoginItemSettings` (runs start.bat at login; setting `autostart`, synced in `App.tsx`); `raidWindow(channel)`/`raidWindowClose()` -> Twitch popout chat window (partition `persist:twitch`, Electron stripped from its user agent) for Raid Now
- `electron/server.cjs`: serves `dist/overlay.html`, WebSocket relay (broadcast + retained last message per type)
- `src-tauri/` (Tauri 2 port of `electron/`, keep both in sync): `lib.rs` (main window built in setup with `on_navigation` sending other sites to the browser; title with version; commands `set_autostart` (HKCU Run value `ChairioChat` -> start-tauri.bat), `raid_window`/`raid_window_close`, `legacy_storage`; single instance asks Restart/Keep; `browser_args`: WebView2 flags = Tauri defaults + the same memory savers as Electron (`set_gpu` -> app data perf.json; every window must get the same flags or WebView2 refuses it); window-state plugin; icon = build/icon.png or the 7TV emote cached in app data, set at runtime; logs in `<repo>/logs` when run from the checkout), `server.rs` (axum overlay server on 3737, same origins + tauri.localhost; dev builds serve `<repo>/dist`, release builds the embedded files), `logs.rs` (same `log:*` behavior as Electron), `legacy.rs` (reads Electron's localStorage LevelDB, `_file://` keys, read-only); capabilities: http plugin only for the CORS-less hosts; asset protocol only for audio files (trigger sounds)
- `src/desktop.ts`: imported first by `main.tsx`; in Tauri sets `window.chairiochat` via `invoke`, routes CORS-less hosts through `@tauri-apps/plugin-http`, sends links/`window.open` to the browser; `isDesktop` (bridge), `inTauri`/`localFileUrl` (trigger sounds); `migrateFromElectron()` copies the Electron data once (marker `chairiochat:migrated`) before `App` is imported (stores read localStorage at import)
- `overlay.html` + `src/overlay/`: vanilla TS OBS page, `?type=alerts|chat|pin|timer|wheel|credits|ads`
- `src/session.ts`: runtime state (auth persisted, channel, roomId, isMod, demo, replyTo, `room` chat modes, `userCard`)
- `src/settings.ts`: every setting. Add one line to `FIELDS`, then place its key in `settings/layout.ts` (a test fails if a visible setting is missing)
- `src/twitch/`: shared Twitch layer, no UI
  - `irc.ts`: IRC parser + socket. `eventsub.ts`: EventSub socket. `helix.ts`: API fetch with token refresh, `userId()`
  - `events.ts`: `on(type, version, role, handler, cond?)` registers an EventSub event (`cond` = custom condition, e.g. `channel.raid` from you); `startEvents` subscribes per role
  - `auth.ts`: Device Code login, `SCOPES` (add scopes here; users must log in again)
- `src/features/<name>/`: one folder per feature
  - `chat/`: `connection.ts` (join channel, mod log), `ingest.ts` (IRC to store), `store.ts`, `logger.ts` (new chat/event lines -> log files every 2 s via `window.chairiochat.logs`, setting `chatLogs`; `logLine` format) + `LogsPanel` (footer 'logs': one day at a time, Load earlier, search; max 2000 lines held), `history.ts` (chat + events + their poll/prediction cards saved per channel in localStorage at most every 2 s, on close, and before switching channel (`saveHistory` must run before `reset()`); pre-v2 `chatdeck:history:` keys are read once; restored on join with `restored: true`, which `bridge.ts` never sends to overlays), `emotes.ts` (BTTV/FFZ/7TV/badges + `tokenize`), `commands.ts` (/commands incl. /mod /unmod /vip /unvip via `ROLES`, sending), `demo.ts` (also fake EventSub via `emit`), `modlog.ts` (ban/timeout/unban lines; timeout lines get Remove timeout, not Unban; your own /unban /untimeout add an events line when the EventSub mod log is off), `colors.ts` (name colors + user ids by login; `@mentions` use them), `seventv.ts` (7TV name paints + badges from EventAPI `wss://events.7tv.io/v3`, keyed by Twitch user id; `useNameStyle` for names and mentions, `useBadges7`; setting `paints`), `pinned.ts` + `PinnedChat.tsx` (Twitch's own mod-pinned chat message: Helix GET/DELETE `/chat/pins` (mods only), changes from undocumented PubSub `wss://pubsub-edge.twitch.tv` topic `pinned-chat-updates-v1.<id>` + a 2 min poll; card under the events (CSS `order: 1`, above a bottom Say hello box at `order: 2`), countdown from `ends_at`, Unpin; mods pin/unpin any chat line from its small purple pin (top right, `pinMessage`: PUT, unpins first if Twitch refuses; stays visible on the pinned line); demo pins a line after 4 s), `EventIcon.tsx` (event line icons), `ChatView`/`Message`/`Composer`
  - `alerts/alerts.ts`: subs/gifts/raids from IRC USERNOTICE (events column; raid lines get the raider's title · category via `raidInfo`); watch streaks become chat messages (`watchStreak`); follows/redeems/ads via `on()`
  - `hype/HypeBanner.tsx`, `polls/` (store; `predictionOf` = predictions badge -> 🔮 outcome chip on chat lines (Twitch blue/pink; a numbered bauble when any outcome of that prediction is over 10 characters); prediction `locksAt` -> countdown under the title (`Bars`), chime on start (setting `predictionChime`); `showPoll`/`showPrediction` = every update: events-column live card via `vote` field + `VoteCard`, bot announcements (setting `announceVotes`; texts editable in the Bot panel: `VOTE_TEXTS` defaults, `useBot.voteTexts` overrides, empty = off); demo creates fake votes; `PollsPanel`), `stream/` (`stats.ts`: viewers, credits, ad schedule + `runAd`; `StreamPanel`; `StatusBar`: footer with panel buttons, viewers, ad countdown ("Ad in progress" from `adRun`, set by EventSub or the schedule's `last_ad_at`; red for 10 min after an ad ends (`ads.last`), green after); `runAd`/`readAds` post an events line (`adFailed`) when Twitch refuses an ad, a run doesn't start within 20s, or a scheduled ad passes without a break (needs EventSub `channel.ad_break.begin`, see `session.liveEvents`); `title.ts`: "Title updated" chat line from Stream panel saves + EventSub `channel.update`, deduped)
  - `overlays/`: `bridge.ts` (app -> overlay server: `overlaySend(type, data, retain)`, `pin()`, forwards chat (font + weight: settings `overlayFontFamily` (options = `DYNAMIC` in SettingsPanel: built-in + added fonts) and `overlayFontWeight`, "Same as chat" = the app's; each line is `Message` rendered in `overlay` mode: same look as the chat column, no buttons/notes/suspicious chips, read 300 ms after render; pin overlay still uses `chatLine`) + alerts, ad timer state + `testAds`), `OverlaysPanel` (URLs, wheel, credits, `PinnedBar`)
  - `timers/`: count-up timer + countdown, mirrored to the timer overlay
  - `obs/`: obs-websocket v5 client (`obsCall`, keeps reconnecting until `obsDisconnect`; auto-connect setting `obsAuto`) + `ObsPanel` (scenes, sources)
  - `kick/`, `youtube/`: read-only chat merged into the chat store (`platform` field, pre-split `parts`)
  - `donations/`: StreamElements + Streamlabs via a tiny socket.io v2 client (`socketIo`)
  - `settings/SettingsPanel.tsx`: five tabs (General, Chat, Events, OBS, Connections) from `layout.ts` `LAYOUT` (rows: a key, `{k, l}` shorter label, or `{on, colors, l}` = switch + color swatches on one row; `dep` greys a section while its switch is off); inputs from `FIELDS` (`secret: true` = hidden input with Show button, `hidden: true` = no auto UI, `color: true` = color picker; keys `evX`/`hlX` drive CSS vars `--ev-x`/`--hl-x` via `App.tsx`); `FontPicker.tsx` for chat font/weight/custom fonts
  - `greet/GreetBox.tsx`: "Say hello" box on top of the events column (first message today/ever, 3 min, `hello`/`first` flags)
  - `auth/LoginButton.tsx`
  - `modes/`: `modes.ts` (ROOMSTATE -> `session.room`, `setModes` via PATCH /chat/settings + shield mode), `ModesButton.tsx` (footer item `modes`, mods only)
  - `automod/automod.ts`: held messages (`held` field) shown in the chat column, red (`hlAutomod`), with Allow/Deny (`decide`)
  - `raid/`: `raid.ts` (live followed channels, `startRaid`/`cancelRaid`, also `/raid` `/unraid`; `raidNow` opens your Twitch popout chat since Helix can't skip the countdown; EventSub `channel.raid` from you opens the raided channel in the browser), `RaidPanel` (footer 'raid', broadcaster)
  - `bot/`: `bot.ts` (custom !commands + timed messages, SE-style `${var}` replies via `fill`, `handle()` called from ingest/Composer, runs only in your own channel; `importStreamElements` also brings quotes; mods edit commands from chat via `manageCommand` (StreamElements `!command`/`!cmd` syntax: add/edit/remove/show/alias/options, setting `modsEdit`, replies can't start with `/`); SE quotes fetched page by page (`allQuotes`)), `counters.ts` (named counters `$(count x)`/`$(getcount x)`, `!editcounter`, imported from SE), `services.ts` (`$(weather place)` via Open-Meteo, `resolveServices`; every variable also works as `$(x)`; `${1:}`/`${2:4}` ranges are in `fill`; `unsupported()` is checked live in the panel), `quotes.ts` (`!quote`, SE-style, numbers never reused), `BotPanel` (footer 'bot'); `account.ts`: optional second account the bot speaks as (`useBotAccount`, own Device Code login + refresh, `sendAsBot`; its messages are never greeted/answered)
  - `triggers/`: `triggers.ts` (`fire(type, vars)` from alerts/ingest/donations/Composer; event `prime` = Prime subs, uses Sub triggers if no Prime trigger exists; text variables: `fillVars` (event values passed to `fire`, listed per event in `EVENT_VARS`/`VAR_HELP`; SE `{name}`/`{{x}}` aliases; bot `fill` for random/args); actions: OBS scene/source, sound (path -> file:// URL), chat via bot `say`, overlay alert, wait, `random` = weighted options (1-100, `pickWeighted`) each with its own action list; `obsAlert` = set text + show sources, wait, hide (new ones copy the last alert's scene/sources; `alertTrigger(event)` template); `text` = set OBS text; `queue` triggers run one at a time via `queueRun`; own channel only), `TriggersPanel` (footer 'triggers')
  - `suspicious/suspicious.ts`: low-trust users (`useSuspects` by login) -> monitored/restricted chips; restricted messages added to chat
  - `shared/SharedSource.tsx`: shared chat source channel avatar (`source` = source-room-id)
  - `usercard/notes.ts`: private per-user notes (persisted), ✎ next to names
  - `clips/ClipPreview.tsx`: preview card (title, thumbnail, views) under chat lines with a clip link
  - `usercard/UserCard.tsx`: `openCard(login, name)` modal (account age, follow, sub, mod actions this session via `target`, recent messages, timeout/ban with reason)
- `src/App.tsx`: top bar, startup, per-channel loading, panel switching
- `src/Panel.tsx`: side panel frame + `attempt()` error helper
- `src/useConnection.ts`: start/stop a background connection from settings (used in `App.tsx`)
- `src/clock.ts`: shared time formatting (`clock`, `duration`, `time` for line timestamps; settings `timestamps` = chat, `eventTimestamps` = events column)
- Chat search: Ctrl+F in `ChatView` (`searchable`, `matches`)
- `src/useOpen.ts`: keeps `<details>` items open while editing (Bot/Triggers panels)
- `src/useOutside.ts`: close a popover on outside click / Esc
- `src/LineIcon.tsx`: colored line icons (`ICONS`) for mod/reply/pin buttons
- `src/fonts.ts`: font list + Google Fonts loader, shared by app and overlays (chat overlay gets a retained `style` message from `bridge.ts`)
- `src/styles.css`: theme tokens at the top; style with the vars

## Conventions
- New feature: new folder in `src/features/`, mount in `App.tsx`. Twitch events: call `on()` at module top level (see `alerts.ts`). New scope: add to `SCOPES`.
- New panel: wrap in `<Panel>`, add its id to `Session.panel`, add it to `PANELS` in `StatusBar.tsx`, render it in `App.tsx`.
- New overlay: add a handler in `src/overlay/overlay.ts`, its name to `OVERLAY_TYPES`, send with `overlaySend`.
- New platform/service: `startX(settings) => stop` function + a `useConnection` line in `App.tsx`.
- Chat column vs events column: `isEvent` in `store.ts` (separate caps: 500 chat, 200 events) (kind `alert`/`mod` go right; width = hidden setting `eventsWidth`, dragged via `.splitter`).
- Event lines: add with `icon`, `names` (bolded/colored in text), `say` (user message/reason), `unban` (login for the button).
- Each file starts with a one-line comment saying what it does.
- Messages you or the bot send: `markSent` before sending so `isEcho` skips Twitch's IRC copy (no double bot/trigger runs).
- `modOnly` messages (restricted users) never go to OBS overlays; deleted messages are removed from the chat overlay.
- Channel `demo` feeds fake IRC lines through the real parser: use it to test UI.

## Roadmap
1. Done: core chat, emotes, highlights, pause, mod buttons, mod log, settings
2. Done: alerts (follows/subs/bits/raids/redeems), hype train, polls/predictions, shoutout, clips/ads, title/category, stats
3. Done: local overlay server + overlays, obs-websocket, timers, pinned message, wheel, credits
4. Done: StreamElements/Streamlabs donations, YouTube + Kick chat (read-only)

## Known gaps
- Kick/YouTube are read-only (sending needs their OAuth). Ko-fi/Patreon need public webhooks: not built.
- Overlay port 3737 is fixed (`electron/main.cjs`, `src-tauri/src/lib.rs`, `bridge.ts`).
- Tauri build: never run on Windows from the build environment (Linux WebKitGTK only; its RAM there is higher than Electron's, so it says nothing about WebView2). Raid window login popups, trigger sounds via the asset protocol and log search are untested in Tauri. Electron and Tauri keep separate settings after the one-time copy.
- Nothing was tested against live Twitch/Kick/YouTube/OBS from the build environment; demo + unit tests only.
