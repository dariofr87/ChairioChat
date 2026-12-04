// Chat + events history per channel in localStorage, so a restart or app update brings them back.
import { useChat, type ChatMsg } from './store';
import { usePolls } from '../polls/polls';

const key = (c: string) => `chairiochat:history:${c}`;
const oldKey = (c: string) => `chatdeck:history:${c}`; // before v2 (the app's old name): read once, then saved under the new key
let channel = '';
let timer: ReturnType<typeof setTimeout> | undefined;

/** Saves the current channel's chat + events (call before clearing the store). */
export function saveHistory() {
  clearTimeout(timer);
  timer = undefined;
  if (!channel) return;
  const messages = useChat.getState().messages;
  const { byId } = usePolls.getState();
  const polls = Object.fromEntries(messages.filter((m) => m.vote && byId[m.vote.id]).map((m) => [m.vote!.id, byId[m.vote!.id]]));
  try {
    localStorage.setItem(key(channel), JSON.stringify({ messages, polls }));
  } catch { /* storage full or blocked: history just isn't kept */ }
}

/** Loads the channel you join (lines flagged `restored`). Call saveHistory() first, before the store is reset. */
export function loadHistory(c: string) {
  channel = c;
  try {
    const d = JSON.parse(localStorage.getItem(key(c)) ?? localStorage.getItem(oldKey(c)) ?? 'null');
    localStorage.removeItem(oldKey(c));
    if (!d?.messages?.length) return;
    usePolls.setState((s) => ({ byId: { ...d.polls, ...s.byId } }));
    useChat.getState().restore(d.messages.map((m: ChatMsg) => ({ ...m, restored: true })));
  } catch { /* unreadable: start empty */ }
}

useChat.subscribe(() => {
  timer ??= setTimeout(saveHistory, 2000); // at most one write per 2 s, even in busy chat (resetting the timer would never save)
});
if (typeof window !== 'undefined') window.addEventListener('beforeunload', saveHistory);
