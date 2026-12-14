// Twitch whispers (Helix POST /whispers): from the bot account when it may whisper, else from your account.
// Twitch only lets accounts with a verified phone number whisper, and limits new recipients per day.
import { useSession } from '../../session';
import { helix, userId } from '../../twitch/helix';
import { idOf } from '../chat/colors';
import { botWhispers, whisperAsBot } from './account';

export async function whisper(login: string, message: string): Promise<void> {
  const to = idOf(login) ?? (await userId(login));
  if (botWhispers()) return whisperAsBot(to, message);
  const auth = useSession.getState().auth;
  if (!auth?.scopes?.includes('user:manage:whispers')) throw new Error('log out and in again to allow whispers');
  await helix(`/whispers?from_user_id=${auth.userId}&to_user_id=${to}`, { method: 'POST', body: { message } });
}
