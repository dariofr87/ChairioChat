// "Title updated" line in chat when your title/category changes: saved in ChairioChat, or anywhere else (Twitch dashboard, other apps).
import { on } from '../../twitch/events';
import { useChat } from '../chat/store';

let last = ''; // the change we last announced: Twitch also reports ChairioChat's own save, which must not show twice

export function titleNotice(title: string, category?: string) {
  const key = `${title}|${category ?? ''}`;
  if (key === last) return;
  last = key;
  useChat.getState().notice(`Title updated: ${title}${category ? ` (${category})` : ''}`); // only you see this line
}

/** What the channel has now (loaded by the Stream panel), so a later change of something else (e.g. language) isn't announced. */
export const knownTitle = (title: string, category?: string) => void (last = `${title}|${category ?? ''}`);

on('channel.update', '2', 'broadcaster', (ev) => titleNotice(ev.title, ev.category_name));
