// Message input with reply indicator. Enter sends, Escape cancels the reply.
import { useState } from 'react';
import { useSession } from '../../session';
import { run, HELP } from './commands';
import { handle as botHandle, markSent } from '../bot/bot';
import { handleCRating } from '../crating/run';
import { fire } from '../triggers/triggers';

export function Composer() {
  const [text, setText] = useState('');
  const replyTo = useSession((s) => s.replyTo);
  const canSend = useSession((s) => !!s.auth || s.demo);

  const send = async () => {
    const s = text.trim();
    const cmd = s.startsWith('!');
    if (cmd) markSent(s); // before sending: Twitch's copy over IRC can arrive before the send call returns (isEcho skips it)
    if (!(await run(text))) return;
    setText('');
    if (!cmd) return;
    // Your own !commands are handled here, once.
    const me = useSession.getState().auth?.login ?? 'you';
    if (!handleCRating({ login: me, name: me, text: s, self: true })) botHandle({ login: me, name: me, text: s, self: true });
    fire('command', { user: me, command: s.slice(1).split(/\s+/)[0], message: s.split(/\s+/).slice(1).join(' '), badges: 'broadcaster/1' });
  };

  return (
    <div className="composer">
      {replyTo && (
        <div className="reply-chip">
          Replying to @{replyTo.name}
          <button aria-label="Cancel reply" onClick={() => useSession.setState({ replyTo: null })}>×</button>
        </div>
      )}
      <input
        id="composer"
        value={text}
        disabled={!canSend}
        placeholder={canSend ? 'Send a message' : 'Log in to chat'}
        title={HELP}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') send();
          if (e.key === 'Escape') useSession.setState({ replyTo: null });
        }}
      />
    </div>
  );
}
