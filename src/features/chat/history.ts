// Chat + events history per channel in localStorage, so a restart or app update brings them back.
import { useChat, type ChatMsg } from './store';
import { usePolls } from '../polls/polls';

const key = (c: string) => `chatdeck:history:${c}`;
let channel = '';
let timer: ReturnType<typeof setTimeout> | undefined;

function saveNow() {
  clearTimeout(timer);
  if (!channel) return;
  const messages = useChat.getState().messages;
  const { byId } = usePolls.getState();
  const polls = Object.fromEntries(messages.filter((m) => m.vote && byId[m.vote.id]).map((m) => [m.vote!.id, byId[m.vote!.id]]));
  try {
    localStorage.setItem(key(channel), JSON.stringify({ messages, polls }));
  } catch { /* storage full or blocked: history just isn't kept */ }
}

/** Saves the channel you leave, then loads the one you join (lines flagged `restored`). */
export function switchHistory(c: string) {
  saveNow();
  channel = c;
  try {
    const d = JSON.parse(localStorage.getItem(key(c)) ?? 'null');
    if (!d?.messages?.length) return;
    usePolls.setState((s) => ({ byId: { ...d.polls, ...s.byId } }));
    useChat.getState().restore(d.messages.map((m: ChatMsg) => ({ ...m, restored: true })));
  } catch { /* unreadable: start empty */ }
}

useChat.subscribe(() => {
  clearTimeout(timer);
  timer = setTimeout(saveNow, 2000); // batches busy chat into one write
});
if (typeof window !== 'undefined') window.addEventListener('beforeunload', saveNow);
