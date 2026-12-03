// "Say hello" box at the top or bottom of the events column (setting greetPlace): each chatter's first message today (or ever), shown for 3 minutes.
import { useEffect, useState } from 'react';
import { useChat } from '../chat/store';
import { useSession } from '../../session';
import { useSettings } from '../../settings';
import { Text } from '../chat/Message';
import { openCard } from '../usercard/UserCard';

const LIFE = 3 * 60_000;

export function GreetBox() {
  const messages = useChat((s) => s.messages);
  const me = useSession((s) => s.auth?.login);
  const { nameColors, greetPlace } = useSettings();
  const [done, setDone] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  const list = messages.filter(
    (m) => m.kind === 'msg' && (m.hello || m.first) && now - m.ts < LIFE && !done.has(m.id) && m.login !== me && m.login !== 'you',
  );
  if (!list.length) return null;
  const dismiss = (ids: string[]) => setDone((d) => new Set([...d, ...ids]));

  return (
    <section className={`greet ${greetPlace}`} aria-label="Say hello">
      <header>
        <b>👋 Say hello</b>
        <span className="muted">{list.length}</span>
        <button className="move" title={`Move to the ${greetPlace === 'top' ? 'bottom' : 'top'}`} onClick={() => useSettings.setState({ greetPlace: greetPlace === 'top' ? 'bottom' : 'top' })}>
          {greetPlace === 'top' ? '↓' : '↑'}
        </button>
        <button onClick={() => dismiss(list.map((m) => m.id))}>Clear</button>
      </header>
      {list.map((m) => (
        <div key={m.id} className="greet-row">
          <span className="greet-btns">
            {!m.platform && <button title="Reply" onClick={() => useSession.setState({ replyTo: { id: m.id, name: m.name! } })}>↩</button>}
            <button title="Done" aria-label={`Done with ${m.name}`} onClick={() => dismiss([m.id])}>×</button>
          </span>
          {m.first && <span className="chip first">1st</span>}
          {m.streak && <span className="chip streak">🔥 {m.streak}</span>}
          <button className="namebtn" style={{ color: nameColors && m.color ? m.color : undefined }} onClick={() => m.login && !m.platform && openCard(m.login, m.name!)}>{m.name}</button>: <Text text={m.text} emotes={m.emotes} parts={m.parts} bits={m.bits} />
        </div>
      ))}
    </section>
  );
}
