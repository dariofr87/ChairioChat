// Demo mode (channel "demo"): fake IRC lines through the real parser, so the UI works without Twitch.
const USERS = [
  ['pixel_wren', '#FF7F50', 'subscriber/12'],
  ['ModMarta', '#1E90FF', 'moderator/1,subscriber/24'],
  ['lurkingotter', '', ''],
  ['NeonBadger', '#9ACD32', 'vip/1'],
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
];

export function startDemo(onLine: (line: string) => void) {
  let n = 0;
  const timer = setInterval(() => {
    n++;
    const [login, color, badges] = USERS[n % USERS.length];
    if (n % 17 === 0) return onLine(`@ban-duration=600 :tmi.twitch.tv CLEARCHAT #demo :${login.toLowerCase()}`);
    if (n % 11 === 0)
      return onLine(`@display-name=pixel_wren;login=pixel_wren;msg-id=resub;system-msg=pixel_wren\\ssubscribed\\sat\\sTier\\s1.\\sThey've\\ssubscribed\\sfor\\s12\\smonths! :tmi.twitch.tv USERNOTICE #demo :still here!`);
    if (n % 19 === 0)
      return onLine(`@badges=subscriber/3;color=#DA70D6;display-name=tea_and_tactics;login=tea_and_tactics;msg-id=viewermilestone;msg-param-category=watch-streak;msg-param-value=7;id=demo-${n};tmi-sent-ts=${Date.now()} :tmi.twitch.tv USERNOTICE #demo :7 in a row let's go`);
    if (n % 13 === 0)
      return onLine(`@display-name=NeonBadger;login=neonbadger;msg-id=raid;msg-param-viewerCount=42;system-msg=42\\sraiders\\sfrom\\sNeonBadger\\shave\\sjoined! :tmi.twitch.tv USERNOTICE #demo`);
    if (n % 7 === 0)
      return onLine(`@bits=100;display-name=tea_and_tactics;color=#DA70D6;id=demo-${n};tmi-sent-ts=${Date.now()} :tea_and_tactics!tea_and_tactics@tmi.twitch.tv PRIVMSG #demo :Cheer100 great stream`);
    const [text, emotes] = LINES[n % LINES.length];
    const tags = [
      `badges=${badges}`,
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
