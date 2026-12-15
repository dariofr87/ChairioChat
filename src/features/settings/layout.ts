// Settings panel layout: tabs -> sections -> rows. Every visible key in FIELDS must appear here once (checked by a test).
// Row: a key (FIELDS label), { k, l } (shorter label), or { on?, colors, l } = an on/off switch with its color swatch(es).
export type Row = string | { k: string; l: string } | { on?: string; colors: string[]; l: string };
export type Section = { name: string; note?: string; rows: Row[]; dep?: string; font?: boolean };
export type Tab = { id: string; name: string; icon: string; sections: Section[] };

export const LAYOUT: Tab[] = [
  {
    id: 'general', name: 'General', icon: 'M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M7 16v4',
    sections: [
      { name: 'Account', rows: ['clientId', 'channel', 'autostart'] },
      { name: 'Appearance', rows: ['theme', 'fontSize'], font: true },
      { name: 'Performance', rows: ['gpu'] },
    ],
  },
  {
    id: 'chat', name: 'Chat', icon: 'M4 5h16v11H9l-5 4z',
    sections: [
      { name: 'Messages', rows: ['timestamps', 'showBadges', 'nameColors', 'paints'] },
      { name: 'Behaviour', rows: ['pauseOnHover', 'splitEvents', 'greetPlace', 'chatLogs'] },
      {
        name: 'Highlights', note: 'Tick to highlight. The swatch is the color.',
        rows: [
          { on: 'highlightMentions', colors: ['hlMention'], l: 'Mentions of you' },
          { on: 'highlightFirst', colors: ['hlFirst'], l: 'First-time chatters' },
          { on: 'highlightHello', colors: ['hlHello'], l: 'First message of the day' },
          { on: 'highlightReturning', colors: ['hlReturning'], l: 'Returning chatters' },
          { colors: ['hlBits'], l: 'Bits messages' },
          { colors: ['hlStreak'], l: 'Watch streaks' },
          { colors: ['hlAutomod'], l: 'AutoMod held messages' },
          { colors: ['hlKeyword'], l: 'Keywords' },
          { k: 'keywords', l: 'Keywords to highlight (comma-separated)' },
        ],
      },
    ],
  },
  {
    id: 'events', name: 'Events', icon: 'M13 2 4 14h7l-1 8 9-12h-7z',
    sections: [
      { name: 'Display', rows: ['eventTimestamps', 'predictionChime'] },
      {
        name: 'Alerts', note: 'Tick to show it in the events column. The swatch is the color.',
        rows: [
          { on: 'alertFollows', colors: ['evFollow'], l: 'Follows' },
          { on: 'alertSubs', colors: ['evSub', 'evGift', 'evPrime'], l: 'Subs, gifted subs, Prime' },
          { on: 'alertBits', colors: ['evBits'], l: 'Bits' },
          { on: 'alertRaids', colors: ['evRaid'], l: 'Raids' },
          { on: 'alertShoutouts', colors: ['evShoutout'], l: 'Shoutouts' },
          { on: 'alertStreaks', colors: ['evStreak'], l: 'Watch streaks' },
          { on: 'alertHype', colors: ['evHype'], l: 'Hype trains' },
          { on: 'alertRedeems', colors: ['evRedeem'], l: 'Channel point redemptions' },
          { on: 'alertDonations', colors: ['evDonation'], l: 'Donations' },
          { colors: ['evPoll'], l: 'Polls' },
          { colors: ['evPrediction'], l: 'Predictions' },
          { colors: ['evAd'], l: 'Ads' },
          { colors: ['evGreet'], l: 'Say hello box' },
        ],
      },
      {
        name: 'Mod actions',
        rows: [
          { colors: ['evBan'], l: 'Bans' },
          { colors: ['evTimeout'], l: 'Timeouts' },
          { colors: ['evWarn'], l: 'Warnings' },
          { colors: ['evUnban'], l: 'Unbans' },
          { colors: ['evOther'], l: 'Other mod actions' },
        ],
      },
    ],
  },
  {
    id: 'obs', name: 'OBS', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    sections: [
      { name: 'Connection', rows: [{ k: 'obsAuto', l: 'Connect when ChairioChat starts (keeps retrying)' }, 'obsUrl', 'obsPassword'] },
      { name: 'Chat overlay', rows: ['overlayFontFamily', 'overlayFontSize', 'overlayFontWeight', 'overlayPadding', { k: 'overlayBgOpacity', l: 'Background opacity (0 = transparent, 100 = solid)' }] },
      {
        name: 'Ad timer: before the ad', dep: 'adShowApproach',
        rows: [
          { k: 'adShowApproach', l: 'Show a warning before an ad' },
          { k: 'adApproachDelay', l: 'Starts this many seconds before' },
          { k: 'adApproachStyle', l: 'Style' },
          { k: 'adApproachLabel', l: 'Text ({TIMER} = countdown)' },
          { k: 'adApproachSize', l: 'Text size (px)' },
          { k: 'adApproachThickness', l: 'Bar thickness (px)' },
          { k: 'adApproachColor', l: 'Color' },
          { k: 'adApproachPlace', l: 'Position' },
        ],
      },
      {
        name: 'Ad timer: during the ad', dep: 'adShowRun',
        rows: [
          { k: 'adShowRun', l: 'Show a countdown during the ad' },
          { k: 'adRunStyle', l: 'Style' },
          { k: 'adRunLabel', l: 'Text ({TIMER} = time left)' },
          { k: 'adRunSize', l: 'Text size (px)' },
          { k: 'adRunThickness', l: 'Bar thickness (px)' },
          { k: 'adRunColor', l: 'Color' },
          { k: 'adRunPlace', l: 'Position' },
        ],
      },
    ],
  },
  {
    id: 'connections', name: 'Connections', icon: 'M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4',
    sections: [
      { name: 'Donations', rows: ['seToken', 'slToken'] },
      { name: 'Kick', rows: ['kickChannel'] },
      { name: 'YouTube', rows: ['youtubeKey', 'youtubeSource', 'youtubeClientId', 'youtubeClientSecret'] },
    ],
  },
];

/** Every settings key a row uses. */
export const rowKeys = (r: Row): string[] => (typeof r === 'string' ? [r] : 'k' in r ? [r.k] : [...(r.on ? [r.on] : []), ...r.colors]);

/** Keys the layout shows (a test checks nothing in FIELDS is left out). */
export const shownKeys = () => LAYOUT.flatMap((t) => t.sections.flatMap((sec) => sec.rows.flatMap(rowKeys)));
