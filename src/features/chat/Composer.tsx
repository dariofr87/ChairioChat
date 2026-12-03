// Message input with reply indicator. Enter sends, Escape cancels the reply.
import { useState } from 'react';
import { useSession } from '../../session';
import { run, HELP } from './commands';
import { handle as botHandle } from '../bot/bot';

export function Composer() {
  const [text, setText] = useState('');
  const replyTo = useSession((s) => s.replyTo);
  const canSend = useSession((s) => !!s.auth || s.demo);

  const send = async () => {
    const sent = text;
    if (await run(sent)) {
      setText('');
      const me = useSession.getState().auth?.login ?? 'you';
      if (sent.trim().startsWith('!')) botHandle({ login: me, name: me, text: sent.trim(), self: true }); // Twitch doesn't echo your own messages
    }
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
