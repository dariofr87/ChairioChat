// Message input with reply indicator. Enter sends, Escape cancels the reply.
import { useState } from 'react';
import { useSession } from '../../session';
import { run, HELP } from './commands';
import { handle as botHandle } from '../bot/bot';
import { fire } from '../triggers/triggers';

export function Composer() {
  const [text, setText] = useState('');
  const replyTo = useSession((s) => s.replyTo);
  const canSend = useSession((s) => !!s.auth || s.demo);

  const send = async () => {
    const sent = text;
    if (await run(sent)) {
      setText('');
      const me = useSession.getState().auth?.login ?? 'you';
      const s = sent.trim();
      if (s.startsWith('!')) {
        // Twitch doesn't echo your own messages, so bot and triggers hear them here.
        botHandle({ login: me, name: me, text: s, self: true });
        fire('command', { user: me, command: s.slice(1).split(/\s+/)[0], message: s.split(/\s+/).slice(1).join(' '), badges: 'broadcaster/1' });
      }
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
