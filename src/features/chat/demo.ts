// Demo mode (channel "demo"): fake IRC lines through the real parser, so the UI works without Twitch.
import { emit } from '../../twitch/events';
import { donation } from '../donations/donations';
import { forget } from './hello';
import { useStats, demoAd } from '../stream/stats';
import { usePolls } from '../polls/polls';
import { useCRating } from '../crating/crating';
const USERS = [
  ['pixel_wren', '#FF7F50', 'subscriber/12'],
  ['ModMarta', '#1E90FF', 'moderator/1,subscriber/24'],
  ['lurkingotter', '', ''],
  ['NeonBadger', '#9ACD32', 'vip/1,hype-train/1'], // the demo hype train's conductor
  ['tea_and_tactics', '#DA70D6', 'subscriber/3'],
  ['firstTimeFinn', '#2E8B57', ''],
];
// [text, emotes tag]
const LINES: [string, string][] = [
  ['Kappa that play was clean', '25:0-4'],
  ['LUL no way', '425618:0-2'],
  ['what game is this?', ''],
  ['check https://example.com for the schedule', ''],
  ['@pixel_wren good call on the build', ''],
  ['GG everyone PogChamp', '305954156:12-19'],
  ['is the giveaway still on?', ''],
  ['catJAM catJAM', ''],
  ['💜 love this stream Kappa', '25:19-23'],
  ['did you see this?? https://clips.twitch.tv/InsaneClutchDemo-AbC123xyz', ''],
  ['!discord', ''],
  ['!lurk', ''],
];

// Fake EventSub events (follows, mod actions by ModMarta), sent through the real handlers.
const at = (s: number) => new Date(Date.now() + s * 1000).toISOString();
const modBy = { moderator_user_name: 'ModMarta', moderator_user_login: 'modmarta' };
const EVENTS = (): [string, any][] => [
  ['channel.follow', { user_name: 'quietkoala', user_login: 'quietkoala' }],
  ['channel.moderate', { ...modBy, action: 'timeout', timeout: { user_name: 'spammy_sam', user_login: 'spammy_sam', expires_at: at(90), reason: 'caps' } }],
  ['channel.moderate', { ...modBy, action: 'ban', ban: { user_name: 'bot_4512', user_login: 'bot_4512', reason: 'spam bot' } }],
  ['channel.moderate', { ...modBy, action: 'timeout', timeout: { user_name: 'loudLarry', user_login: 'loudlarry', expires_at: at(45) } }],
];

// New chatters every ~13s so the Say hello box keeps getting entries (every other one is a first-ever chatter).
const NEW_NAMES = ['sunny_fern', 'byte_bandit', 'cozy_crow', 'lofi_luna', 'mossy_mike', 'pip_squeak', 'zen_zebra', 'noodle_nick'];
const NEW_LINES = ['hi everyone!', 'first time here, love the vibe', 'hello from Lisbon 👋', 'just found this stream', 'yo what are we playing today?'];
const NEW_COLORS = ['#00C2A8', '#FF69B4', '#5F9EA0', '#DAA520', '#8A2BE2', '#3CB371'];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export function startDemo(onLine: (line: string) => void) {
  let n = 0;
  forget('#demo'); // the regular demo chatters say hello again each time
  // Fake live stats: a viewer count that drifts, live for 2h14m, an ad due in 4 minutes.
  useStats.setState({ live: { viewers: 1284, startedAt: Date.now() - (2 * 60 + 14) * 60_000, game: 'Just Chatting' }, ads: { next: Date.now() + 4 * 60_000, snoozes: 3, last: Date.now() - 25 * 60_000 } });
  const timer = setInterval(() => {
    n++;
    const { live, ads } = useStats.getState();
    if (live) useStats.setState({ live: { ...live, viewers: Math.max(900, live.viewers + Math.round((Math.random() - 0.45) * 6)) } });
    if (ads && ads.next <= Date.now()) demoAd(90, true);
    const [login, color, badges] = USERS[n % USERS.length];
    if (n % 5 === 0 && n / 5 <= 4) return emit(...EVENTS()[n / 5 - 1]);
    // A hype train: starts, levels up, ends.
    if (n === 11) emit('channel.hype_train.begin', { level: 1, progress: 300, goal: 1600, type: 'regular', expires_at: new Date(Date.now() + 300_000).toISOString() });
    if (n === 13) emit('channel.hype_train.progress', { level: 2, progress: 200, goal: 1800, type: 'regular', expires_at: new Date(Date.now() + 300_000).toISOString() });
    if (n === 17)
      emit('channel.hype_train.end', { level: 2, type: 'regular', top_contributions: [{ user_name: 'NeonBadger', type: 'bits', total: 1000 }, { user_name: 'pixel_wren', type: 'subscription', total: 1500 }] });
    // A demo race runs (iracing.ts): chatters bet while bets are open, and check their cRating now and then.
    if (useCRating.getState().round?.state === 'open' && n % 3 === 1) {
      const [who, c, b] = USERS[(n / 3) % USERS.length | 0];
      return onLine(`@badges=${b};color=${c};display-name=${who};id=demo-${n};tmi-sent-ts=${Date.now()} :${who.toLowerCase()}!${who.toLowerCase()}@tmi.twitch.tv PRIVMSG #demo :!bet ${pick(['win', 'top5', 'top10', 'top10', 'top20', 'crash', 'under', 'over'])} ${pick(['25', '40', '60', 'all'])}`);
    }
    if (n % 37 === 0)
      return emit('automod.message.hold', {
        user_name: 'sp1cy_tom', user_login: 'sp1cy_tom', message_id: `demo-held-${n}`, reason: 'automod',
        automod: { category: 'swearing', level: 3 }, message: { text: 'this game is f***ing rigged lol' },
      });
    if (n === 8) emit('channel.shoutout.receive', { from_broadcaster_user_name: 'NeonBadger', from_broadcaster_user_login: 'neonbadger', viewer_count: 42 });
    // Watch streak shared without a message: events line only.
    if (n === 12) return onLine(`@color=#2E8B57;display-name=quietkoala;login=quietkoala;msg-id=viewermilestone;msg-param-category=watch-streak;msg-param-value=3;system-msg=quietkoala\\swatched\\s3\\sconsecutive\\sstreams\\sand\\ssparked\\sa\\swatch\\sstreak!;id=demo-${n};tmi-sent-ts=${Date.now()} :tmi.twitch.tv USERNOTICE #demo`);
    if (n === 6) emit('channel.update', { title: 'Demo stream: chill games and chat', category_name: 'Just Chatting' }); // title changed on the Twitch dashboard
    if (n === 3) emit('channel.suspicious_user.update', { user_login: 'lurkingotter', user_name: 'lurkingotter', low_trust_status: 'active_monitoring', types: ['manually_added'] });
    if (n % 41 === 0)
      return emit('channel.suspicious_user.message', {
        user_login: 'sneaky_alt', user_name: 'sneaky_alt', low_trust_status: 'restricted', ban_evasion_evaluation: 'likely', types: ['ban_evader_detector'],
        message: { message_id: `demo-sus-${n}`, text: 'hey remember me' },
      });
    // Shared chat: a message from another channel in the session.
    if (n % 9 === 4)
      return onLine(`@room-id=1;source-room-id=999;color=#E9967A;display-name=pal_viewer;id=demo-${n};tmi-sent-ts=${Date.now()} :pal_viewer!pal_viewer@tmi.twitch.tv PRIVMSG #demo :hi from the other stream!`);
    if (n % 31 === 0) return donation('generous_gus', '10.00 EUR', 'keep it up!');
    if (n % 23 === 0)
      return onLine(`@badges=subscriber/1;color=#FF7F50;display-name=pixel_wren;login=pixel_wren;msg-id=sub;msg-param-cumulative-months=14;msg-param-should-share-streak=1;msg-param-streak-months=6;msg-param-sub-plan=Prime;system-msg=pixel_wren\\ssubscribed\\swith\\sPrime. :tmi.twitch.tv USERNOTICE #demo`);
    if (n % 29 === 0)
      return onLine(`@display-name=NeonBadger;login=neonbadger;msg-id=subgift;msg-param-sender-count=42;msg-param-months=3;msg-param-sub-plan=1000;msg-param-recipient-display-name=lurkingotter;msg-param-recipient-user-name=lurkingotter;system-msg=NeonBadger\\sgifted\\sa\\sTier\\s1\\ssub\\sto\\slurkingotter! :tmi.twitch.tv USERNOTICE #demo`);
    if (n % 17 === 0) return onLine(`@ban-duration=600 :tmi.twitch.tv CLEARCHAT #demo :${login.toLowerCase()}`);
    if (n % 11 === 0)
      return onLine(`@display-name=pixel_wren;login=pixel_wren;msg-id=resub;system-msg=pixel_wren\\ssubscribed\\sat\\sTier\\s1.\\sThey've\\ssubscribed\\sfor\\s12\\smonths! :tmi.twitch.tv USERNOTICE #demo :still here!`);
    if (n % 19 === 0)
      return onLine(`@badges=subscriber/3;color=#DA70D6;display-name=tea_and_tactics;login=tea_and_tactics;msg-id=viewermilestone;msg-param-category=watch-streak;msg-param-value=7;id=demo-${n};tmi-sent-ts=${Date.now()} :tmi.twitch.tv USERNOTICE #demo :7 in a row let's go`);
    if (n % 13 === 0)
      return onLine(`@display-name=NeonBadger;login=neonbadger;msg-id=raid;msg-param-viewerCount=42;system-msg=42\\sraiders\\sfrom\\sNeonBadger\\shave\\sjoined! :tmi.twitch.tv USERNOTICE #demo`);
    if (n % 15 === 0) {
      const name = `${pick(NEW_NAMES)}${100 + Math.floor(Math.random() * 900)}`;
      return onLine(`@color=${pick(NEW_COLORS)};display-name=${name};first-msg=${(n / 15) % 2};id=demo-${n};tmi-sent-ts=${Date.now()} :${name}!${name}@tmi.twitch.tv PRIVMSG #demo :${pick(NEW_LINES)}`);
    }
    if (n % 7 === 0)
      return onLine(`@bits=100;display-name=tea_and_tactics;color=#DA70D6;id=demo-${n};tmi-sent-ts=${Date.now()} :tea_and_tactics!tea_and_tactics@tmi.twitch.tv PRIVMSG #demo :Cheer100 great stream`);
    const [text, emotes] = LINES[n % LINES.length];
    // While a prediction runs, chatters carry its badge (badge-info = outcome title, commas as ⸝).
    const pr = usePolls.getState().prediction;
    const u = n % USERS.length;
    const o = pr && pr.status !== 'RESOLVED' && pr.status !== 'CANCELED' && u % 2 === 0 ? (u / 2) % pr.outcomes.length : -1;
    const pred = o >= 0 ? [`predictions/${o ? 'pink' : 'blue'}-${o + 1}`, pr!.outcomes[o].title.replace(/,/g, '⸝').replace(/ /g, '\\s')] : null;
    const tags = [
      `badges=${[badges, pred?.[0]].filter(Boolean).join(',')}`,
      `badge-info=${pred ? `predictions/${pred[1]}` : ''}`,
      `user-id=${1000 + u}`,
      `color=${color}`,
      `display-name=${login}`,
      `emotes=${emotes}`,
      `first-msg=${login === 'firstTimeFinn' && n < 12 ? 1 : 0}`,
      `id=demo-${n}`,
      `returning-chatter=${login === 'NeonBadger' ? 1 : 0}`,
      `tmi-sent-ts=${Date.now()}`,
    ].join(';');
    onLine(`@${tags} :${login.toLowerCase()}!${login.toLowerCase()}@tmi.twitch.tv PRIVMSG #demo :${text}`);
  }, 900);
  return () => clearInterval(timer);
}
