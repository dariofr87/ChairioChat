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
- Alerts (subs, gifts, raids, bits, follows, channel points, ad breaks) show in chat. Turn types on or off in Settings. A hype train shows as a bar above chat and as lines in the events column (started, each new level, ended with the top contributors). Twitch doesn't say who the conductor is, so the end line adds "conductor: X" once that person chats with the conductor badge.

- ⏱ **Timers**: count-up timer and countdown (shown on the timer overlay).
- 🖼 **Overlays**: URLs for OBS, pinned message, prize wheel, end credits, test alert.
- 🎬 **OBS**: switch scenes, show or hide sources.

## cRating and iRacing bets

cRating (ChairioRating) is your channel's own points, run by ChairioChat in your channel (footer flag button → **cRating & race bets**).

- **Earning:** new viewers start with 200 cR. While you're live, everyone watching gets 5 cR every 5 minutes, plus 5 once if they chatted in those 5 minutes (not per message). A sub earns 500 (Tier 2 ×2, Tier 3 ×5), and each gifted sub earns 250 for the gifter and 250 for whoever got it. Winning bets also earn. All amounts can be changed in the panel.
  - Counting viewers who never chat needs Twitch's viewer list: log out and back in once. Until then only chatters earn.
  - Bots in the "Never earn" list, you and your bot account never earn.
- **Spending:** switched off for now (**Rewards on** in the panel turns it back on; while off, `!rewards` and `!redeem` are left to other bots). Add rewards in the panel. Viewers type `!rewards` and `!redeem <name> [message]`. A redeem shows in the events column and runs your Channel point redemption triggers (set the trigger's filter to the reward name), so it can play sounds or switch OBS scenes.
- **Commands:** `!cr` (balance and rank, or `!cr name`), `!bet` (on its own: one tiny line with how to bet, pointing viewers to the overlay, where every pick shows what it means: win P1, top5 P2–5, crash flag/DNF, under ≤3x…); `!crtop` answers at most once every 2 minutes; `!rewards` / `!redeem` (off for now). Balances are changed by hand in the panel's leaderboard (no mod commands). You can rename the commands in the panel, which helps if StreamElements already uses `!bet` or `!redeem`.
- **Race bets** (iRacing on the same Windows PC as ChairioChat):
  - Bets open by themselves **when qualifying starts** (for an event without qualifying: as soon as you've loaded in, in practice or the race session). From the start of qualifying **until you finish your first flying lap, every pick pays +0.5** (boosted odds, e.g. ×2.4 → ×2.9; changeable in the panel). The out lap and any lap that touches pit road don't count. Chat is told when the boost starts and when it ends (with your lap time). The odds follow your qualifying position and are recalculated when the race grid is set. They stay open until **5 minutes after the green flag** (gridding and pace laps don't count). They pay out once **iRacing's results** count your finish (a few seconds after the flag) and agree with live timing; official results always win. If the results are missing, disagree with live timing (e.g. live timing says P1, results say P2), or you leave before they're posted, nothing is paid: the cRating panel opens with the suggested result for you to check and pay (official results arriving first settle it by themselves). Bets also close early if you finish or retire inside those 5 minutes.
  - Picks: finish (class position) `win`, `top5` (P2–P5), `top10` (P6–P10), `top20` (P11–P20), `top30` (P21–P30); crash `crash` (a meatball flag in the race, or not finishing it; `dnf` works too); incidents `under`/`over` a half-point line (e.g. 3.5x: 3x or fewer is under, 4x or more is over). For example `!bet top5 100` or `!bet under all`. A `topX` pick needs at least X cars in your class. P31 or worse wins no finish pick.
  - One bet per market (finish, crash, incidents), **final once placed**. Several at once: `!bet win 100 under 50` (one reply for all).
  - **Paid only after you cross the line yourself** (the chequered flag comes out when the leader finishes; that alone no longer counts), and 10 s after iRacing's results agree with live timing.
  - **Bets log:** every bet (with its odds), open/lock/result/void/undo and cR change except watch time goes to `logs/crating_bets/<day>.log`, also readable in the Logs panel (channel `crating_bets`). Not written in demo.
  - **Test the overlay** (cRating panel, Race bets): sends sample numbers (qualifying, closing, a 34-car field, closed, result) to your real OBS bets source; pick Off to go back to the real bets. The bets overlay sits on the right edge of its source.
  - **Recent activity:** a line you undid shows "undone" instead of its Undo button. You can't bet on your own race. Not finishing loses every finish pick.
  - **Fixed odds**, shown on the overlay, e.g. `Start P14/20 · SOF 1,450 · you 2,100 · win ×10 · top5 ×2.9 …`. A bet pays stake × the odds it was placed at; losing stakes are removed.
    - Finish odds come from a simulation of the race against every car in your class: your grid slot and your iRating against each rival's on iRacing's own scale (1,600 more beats them about 2 times out of 3), plus a 12% chance for anyone, you included, of a bad race (spin, lap-1 contact). So even far above the field you're never a sure thing: 2k above a 3.5k field from pole is about a 30% win (×3).
    - **Your form:** after each race the app checks how your finish compared with what it expected and adjusts your pace for the next races. It moves slowly: one great race barely changes it, a run of them does.
    - **Per series:** your form and your crash chance come from your last 20 races in the same iRacing series first; your other races fill in while you have only a few there. Hosted and test sessions use all your races.
    - **After the green:** the odds follow your live position and incidents so far, and are cut a bit more every second, up to 40% less by the time bets close. Late bettors know more, so they get paid less.
    - The incident line is set when bets open, at the half point that splits your races closest to 50/50 (a clean run brings it down, a messy one up). It uses your last 20 finished races **in the same iRacing series** first; your other races fill in while you have only a few in that series. Hosted and test sessions use all your races. With no history it starts at 3.5x (changeable in the panel).
    - Crash odds learn from your races: meatballs and DNFs (no history: 12.5%).
    - Grid comes from iRacing's qualifying results; with no qualifying (or for cars without a time) it's iRating order. If it's wrong, type your slot in the panel and press **Update odds** before the green (bets already placed keep their odds).
  - **Caps against inflation:** every pick pays 10% under its fair price (house margin), odds go from ×1.05 up to ×10 (a long shot is never closed, it pays ×10; only `topX` in a too-small class and incidents already past the line are closed), and a viewer can bet at most 500 cR per pick per race. On average, bets remove cR. Picks that can't be bet on are left out of the chat odds and the overlay.
  - **Bot messages:** kept as short as possible, and race posts carry no odds (they're on the overlay). Your own chat column doesn't show the bot's cRating posts (viewers still see them on Twitch); tick "Show the bot's cRating posts in my chat too" to see them. Every message comes in three styles (Hype with Twitch emotes (the default), Classic, Short). Pick a style for all in cRating panel → Bot messages, then per message another style, your own text (with `{values}`), or Off.
  - If you leave the race before the green, everyone is refunded. If you leave mid-race, it counts as a crash and no finish pick wins.
  - You can also open, lock, settle or void bets by hand in the panel, for example for other sims.
  - **Undo result** takes the last payout (or refund) back and brings the bets back, locked, so you can settle them again with the right result. **Redo result** puts the undone result back. Balances never go below 0, so cR a winner already spent can't be taken back in full.
  - **Race bets on** (top of the Race bets section) turns betting off without turning off cRating: no bets open, and `!bet` is left to other bots. Turning it off while bets are open refunds them.
- **Website leaderboard (GitHub Pages):** cRating panel → Website leaderboard: enter your Pages repo (`owner/name`), an optional folder, and a fine-grained GitHub token (only that repo, Contents: Read and write; kept on this PC only). Click **Upload the page** once; after that `cr-leaderboard.json` uploads itself after every paid race and every 30 min while balances change (Upload now does it at once). Names, cR and hours watched only. Viewers can search their name. Not on GitHub Pages? Save file by hand and upload it next to `website/cr-leaderboard.html`.
- **Balances are saved to `data/crating.json`** in the ChairioChat folder within a second of each change, as well as in the app's own storage. (From Dec 16 to Dec 23 a loading bug started the balances from zero at every app start; fixed. If the saved balances ever fail to load, the cRating panel says so in red and nothing is saved that session, so they aren't overwritten.) Electron and Tauri share this file; the newer copy wins at start. `data/` is never uploaded to GitHub.
- **Your data:** everything is saved in the app on this PC. Use **Backup → Export** now and then. Demo mode runs a fake race with pretend balances and never touches your real ones.

## OBS overlays
1. Open 🖼 Overlays, click **Copy** next to an overlay.
2. In OBS: Sources → + → Browser → paste the URL, set the width and height shown next to it.
3. Overlays: `alerts`, `chat`, `pin` (hover a message → 📌), `timer`, `wheel`, `credits`, `ads`, `bets` (cRating race bets: odds and cR per pick, countdown after the green, each pick's meaning, latest 3 bets, then the result for a minute; a box about 460×460, or one row along the bottom: `bets&layout=wide` at 960×130, which shrinks to fit and leaves out the latest bets; the smallest text is 15–16px so it stays readable when OBS scales it down). They update live while ChairioChat is open.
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
