// YouTube live chat, read-only, via the Data API with your API key. Polls at most every 10s to stay inside the daily quota.
import { useChat } from '../chat/store';
import { tokenize } from '../chat/emotes';
import { credit } from '../stream/stats';
import { fire } from '../triggers/triggers';

const yt = async (path: string, key: string) => {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${encodeURIComponent(key)}`);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message ?? `error ${r.status}`);
  return j;
};

/** Video URL/ID passes through; otherwise "@handle" or "UC…" channel id -> its current live video (costs ~100 quota units). */
export function videoIdFrom(input: string): string | null {
  const s = input.trim();
  const m = s.match(/(?:v=|youtu\.be\/|\/live\/|\/shorts\/)([\w-]{11})/) ?? s.match(/^([\w-]{11})$/);
  return m ? m[1] : null;
}

async function findLiveVideo(input: string, key: string) {
  const s = input.trim();
  let channelId = s.startsWith('UC') ? s : '';
  if (!channelId) {
    const d = await yt(`channels?part=id&forHandle=${encodeURIComponent(s.replace(/^@?/, '@'))}`, key);
    channelId = d.items?.[0]?.id;
    if (!channelId) throw new Error(`no channel ${s}`);
  }
  const d = await yt(`search?part=id&channelId=${channelId}&eventType=live&type=video`, key);
  const id = d.items?.[0]?.id.videoId;
  if (!id) throw new Error('that channel is not live right now');
  return id;
}

export function startYouTube(key: string, source: string) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const chat = useChat.getState();
  (async () => {
    const video = videoIdFrom(source) ?? (await findLiveVideo(source, key));
    const v = await yt(`videos?part=liveStreamingDetails&id=${video}`, key);
    const chatId = v.items?.[0]?.liveStreamingDetails?.activeLiveChatId;
    if (!chatId) throw new Error('that video has no live chat');
    chat.notice('YouTube chat connected.');
    let page = '';
    let first = true;
    const poll = async () => {
      if (stopped) return;
      try {
        const d = await yt(`liveChat/messages?liveChatId=${chatId}&part=snippet,authorDetails&maxResults=200${page ? `&pageToken=${page}` : ''}`, key);
        page = d.nextPageToken;
        if (!first) d.items.forEach(add); // skip the backlog on connect
        first = false;
        timer = setTimeout(poll, Math.max(10_000, d.pollingIntervalMillis ?? 0));
      } catch (e) {
        chat.notice(`YouTube: ${(e as Error).message}`);
        timer = setTimeout(poll, 60_000);
      }
    };
    poll();
  })().catch((e) => chat.notice(`YouTube: ${e.message}`));
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

function add(item: any) {
  const s = item.snippet;
  const a = item.authorDetails;
  const chat = useChat.getState();
  if (s.type === 'superChatEvent') {
    credit('Super Chats', a.displayName);
    fire('donation', { user: a.displayName, amount: s.superChatDetails.amountDisplayString, message: s.superChatDetails.userComment });
    return chat.add({ kind: 'alert', icon: 'donation', text: `${a.displayName} sent a Super Chat ${s.superChatDetails.amountDisplayString}`, say: s.superChatDetails.userComment || undefined, names: [{ name: a.displayName }] });
  }
  if (s.type === 'newSponsorEvent') {
    credit('Members', a.displayName);
    return chat.add({ kind: 'alert', icon: 'sub', text: `${a.displayName} became a member`, names: [{ name: a.displayName }] });
  }
  if (s.type !== 'textMessageEvent') return;
  chat.add({ kind: 'msg', platform: 'youtube', id: `yt-${item.id}`, text: s.displayMessage, parts: tokenize(s.displayMessage), login: a.channelId, name: a.displayName });
}
