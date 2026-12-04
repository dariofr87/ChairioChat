// Twitch's pinned chat message: a card at the bottom of the events column, above the Say hello box when that's at the bottom.
import { useEffect, useState } from 'react';
import { usePinned, unpin } from './pinned';
import { useChat } from './store';
import { useSession } from '../../session';
import { attempt } from '../../Panel';
import { Text } from './Message';
import { useNameStyle } from './seventv';
import { LineIcon, ICONS } from '../../LineIcon';
import { duration } from '../../clock';

export function PinnedChat() {
  const pin = usePinned((s) => s.pin);
  const orig = useChat((s) => (pin ? s.messages.find((m) => m.id === pin.id) : undefined)); // same line in chat: reuse its emotes and color
  const canUnpin = useSession((s) => s.isMod || s.demo);
  const style = useNameStyle(pin?.userId ?? orig?.userId, orig?.color);
  const [now, setNow] = useState(Date.now());
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!pin?.endsAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pin?.endsAt]);
  if (!pin || (pin.endsAt && now >= pin.endsAt)) return null;
  return (
    <section className="pinned-chat" aria-label="Pinned message">
      <header>
        <LineIcon d={ICONS.pin} color="currentColor" />
        <b>Pinned</b>
        {pin.by && <span className="muted">by {pin.by}</span>}
        {pin.endsAt && <span className="muted">· {duration(Math.ceil((pin.endsAt - now) / 1000))} left</span>}
        {canUnpin && <button title="Unpin on Twitch" onClick={() => attempt(unpin).then(setErr)}>Unpin</button>}
      </header>
      <div className="pinned-msg">
        <b style={style}>{pin.name}</b>: {orig ? <Text text={orig.text} emotes={orig.emotes} parts={orig.parts} bits={orig.bits} /> : <Text text={pin.text} />}
      </div>
      {err && <small className="error">{err}</small>}
    </section>
  );
}
