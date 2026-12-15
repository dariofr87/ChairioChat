// Overlays panel: OBS browser-source URLs, pinned message, prize wheel, end credits, test alert.
import { useState } from 'react';
import { Panel } from '../../Panel';
import { useChat } from '../chat/store';
import { useStats, topChatters } from '../stream/stats';
import { LineIcon, ICONS } from '../../LineIcon';
import { useBridge, overlaySend, pin, testAds, OVERLAY_PORT, OVERLAY_TYPES } from './bridge';

const base = import.meta.env.DEV ? 'http://localhost:5173' : `http://127.0.0.1:${OVERLAY_PORT}`;
const SIZES: Record<string, string> = { alerts: '1920×1080', chat: '500×800', pin: '800×200', timer: '400×250', wheel: '600×640', credits: '1920×1080', ads: '1920×1080', bets: '460×600', 'bets&layout=wide': '1920×140' };

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => navigator.clipboard.writeText(text).then(() => (setDone(true), setTimeout(() => setDone(false), 1500)))}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

export function OverlaysPanel() {
  const { connected, pinned } = useBridge();
  const { counts, credits } = useStats();
  const [entries, setEntries] = useState('');
  const [winner, setWinner] = useState('');

  const spin = () => {
    const list = entries.split('\n').map((e) => e.trim()).filter(Boolean);
    if (list.length < 2) return setWinner('Add at least 2 entries.');
    const i = crypto.getRandomValues(new Uint32Array(1))[0] % list.length;
    overlaySend('wheel', { entries: list, winner: i });
    setWinner('Spinning…');
    setTimeout(() => {
      setWinner(`Winner: ${list[i]}`);
      useChat.getState().notice(`Wheel winner: ${list[i]}`);
    }, 5200);
  };

  const rollCredits = () =>
    overlaySend('credits', {
      sections: [
        ...Object.entries(credits).map(([title, names]) => ({ title, names })),
        { title: 'Top chatters', names: topChatters(counts, 10).map((c) => c.name) },
      ],
    });

  return (
    <Panel title="Overlays">
      <fieldset>
        <legend>OBS browser sources</legend>
        <p className={connected ? '' : 'error'}>{connected ? 'Overlay server running.' : 'Overlay server not reachable (desktop app only).'}</p>
        <p className="muted">In OBS: Sources → + → Browser, paste the URL, set the size shown.</p>
        {[...OVERLAY_TYPES, 'bets&layout=wide'].map((t) => {
          const url = `${base}/overlay.html?type=${t}`;
          return (
            <div key={t} className="url-row">
              <span><b>{t === 'bets&layout=wide' ? 'bets (one row)' : t}</b> <small className="muted">{SIZES[t]}</small></span>
              <Copy text={url} />
            </div>
          );
        })}
      </fieldset>
      <fieldset>
        <legend>Pinned message</legend>
        {pinned ? (
          <>
            <p><b>{pinned.name}</b>: {pinned.text}</p>
            <button onClick={() => pin(null)}>Unpin</button>
          </>
        ) : (
          <p className="muted">Hover a chat message and click the pink pin.</p>
        )}
      </fieldset>
      <fieldset>
        <legend>Wheel</legend>
        <label htmlFor="wheel-entries">Entries (one per line)</label>
        <textarea id="wheel-entries" rows={4} value={entries} onChange={(e) => setEntries(e.target.value)} />
        <div className="row-buttons">
          <button onClick={() => setEntries(Object.values(counts).map((c) => c.name).join('\n'))}>Use chatters</button>
          <button className="primary" onClick={spin}>Spin</button>
        </div>
        {winner && <p>{winner}</p>}
      </fieldset>
      <fieldset>
        <legend>Credits and tests</legend>
        <p className="muted">Ad timer look: Settings → Ad timer overlay.</p>
        <div className="row-buttons">
          <button onClick={rollCredits}>Roll credits</button>
          <button onClick={() => overlaySend('alerts', { text: 'Test alert: pixel_wren subscribed!' })}>Test alert</button>
          <button onClick={testAds}>Test ad timer</button>
        </div>
      </fieldset>
    </Panel>
  );
}

export function PinnedBar() {
  const pinned = useBridge((s) => s.pinned);
  if (!pinned) return null;
  return (
    <div className="pinned">
      <span><LineIcon d={ICONS.pin} color="#f472b6" /> <b>{pinned.name}</b>: {pinned.text}</span>
      <button aria-label="Unpin" onClick={() => pin(null)}>×</button>
    </div>
  );
}
