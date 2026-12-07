# ChairioChat v2

Formerly ChatDeck. On first start, v2 copies your old settings and login over by itself.

**Lighter version (trial):** double-click `start-tauri.bat` instead of `start.bat`. Same app in a Tauri shell, which should use less RAM on Windows. The first run installs Rust and the Microsoft C++ build tools (asks first, about 5 GB) and builds for a few minutes; later updates take seconds. It copies your settings and login from the Electron version once. Don't run both at the same time (they share the overlay port).

A desktop app for Twitch chat and streaming: emotes (Twitch, BTTV, FFZ, 7TV), highlights, moderation, alerts, polls, OBS overlays and control, timers, donations, and Kick + YouTube chat merged in.

## First run

1. Install [Node.js 22 or newer](https://nodejs.org).
2. In this folder, run:
   ```bash
   npm install
   ```
   ```bash
   npm run dev
   ```
3. The app opens on the `demo` channel, which shows fake chat so you can try everything.

## Log in with Twitch (one-time setup)

1. Go to https://dev.twitch.tv/console/apps and click **Register Your Application**.
2. Name: anything. OAuth Redirect URL: `http://localhost`. Category: Chat Bot. **Client Type: Public**.
3. Copy the **Client ID**.
4. In ChairioChat, open Settings (⚙), paste it into **Twitch Client ID**.
5. Click **Log in with Twitch**, open the link shown and type the code.

## Chat commands
`/me`, `/ban user [reason]`, `/unban user`, `/timeout user [seconds] [reason]`, `/untimeout user`, `/delete messageId`, `/clear`, `/shoutout user`, `/clip`.
Hover a message for reply, delete, timeout (10 min) and ban buttons. The mod log (who did what) appears in channels where you are a moderator or the broadcaster.

## Panels
- 📊 **Stream**: viewers, uptime, top chatters, create a clip. On your own channel also: title, category, next ad and snooze.
- 🗳 **Polls** (your own channel): start and end polls; start, lock, resolve or cancel predictions.
- Alerts (subs, gifts, raids, bits, follows, channel points, ad breaks) show in chat. Turn types on or off in Settings. A hype train shows as a bar above chat.

- ⏱ **Timers**: count-up timer and countdown (shown on the timer overlay).
- 🖼 **Overlays**: URLs for OBS, pinned message, prize wheel, end credits, test alert.
- 🎬 **OBS**: switch scenes, show or hide sources.

## OBS overlays
1. Open 🖼 Overlays, click **Copy** next to an overlay.
2. In OBS: Sources → + → Browser → paste the URL, set the width and height shown next to it.
3. Overlays: `alerts`, `chat`, `pin` (hover a message → 📌), `timer`, `wheel`, `credits`. They update live while ChairioChat is open.
Restyle them with OBS's "Custom CSS" box, or edit `src/overlay/overlay.css`.

## OBS control
In OBS: Tools → WebSocket Server Settings → Enable, then Show Connect Info. Put the password in ChairioChat Settings → OBS, then 🎬 → Connect.

## Donations, Kick, YouTube
Fill these in Settings and they connect by themselves:
- **StreamElements**: JWT token (streamelements.com → Account → Channels → Show secrets). Test with "Emulate" in the StreamElements dashboard.
- **Streamlabs**: Socket API token (Settings → API Settings → API Tokens).
- **Kick**: channel name. Read-only.
- **YouTube**: an API key (Google Cloud → enable YouTube Data API v3 → create API key) and the live video URL. Read-only. The free quota is about 10,000 units a day; chat polling uses about 5 units every 10 seconds, so roughly 5 hours of streaming per day. Using a channel @handle instead of a video URL costs 100 extra units per connection.
- **YouTube title, category and thumbnail** (Stream panel): in the same Google Cloud project, set up the OAuth consent screen (External; add yourself as a test user, or press Publish so the login doesn't expire every 7 days), then Credentials → Create OAuth client ID → type **TVs and Limited Input devices**. Paste its client ID and secret in Settings → Connections → YouTube, then Stream panel → Log in to YouTube and enter the code on google.com/device. It edits your live stream, or your next scheduled one. YouTube's API has no game field, so the panel links to YouTube Studio for that. Custom thumbnails need a verified YouTube account (phone). Each save costs about 50 quota units (100 with a thumbnail).

Ko-fi and Patreon are not included: they only send donations to a public web address.

After an update that adds features, log out and log in again if the app asks: new features need new Twitch permissions.

## Build an installer
```bash
npm run dist
```
The installer is written to `release/`.
