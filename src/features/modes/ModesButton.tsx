// Footer item: shield icon + active chat modes; click for a popover with all mode toggles (mods only).
import { useState } from 'react';
import { useSession, type Room } from '../../session';
import { attempt } from '../../Panel';
import { LineIcon } from '../../LineIcon';
import { activeModes, setModes } from './modes';
import { useOutside } from '../../useOutside';

const SHIELD = 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z';
const FOLLOW = [[-1, 'Off'], [0, 'Any follower'], [10, '10 min'], [30, '30 min'], [60, '1 hour'], [1440, '1 day'], [10080, '1 week'], [43200, '1 month'], [129600, '3 months']] as const;
const SLOW = [[0, 'Off'], [3, '3s'], [5, '5s'], [10, '10s'], [30, '30s'], [60, '1 min'], [120, '2 min']] as const;

export function ModesButton() {
  const room = useSession((s) => s.room);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const ref = useOutside<HTMLSpanElement>(open, () => setOpen(false));
  const on = activeModes(room);
  const set = (p: Partial<Room>) => attempt(() => setModes(p)).then(setMsg);
  const toggle = (k: 'emote' | 'subs' | 'unique' | 'shield', label: string) => (
    <button className={`mode ${room[k] ? 'on' : ''} ${k}`} aria-pressed={room[k]} onClick={() => set({ [k]: !room[k] })}>{label}</button>
  );
  return (
    <span className="ad-timer" ref={ref}>
      <button className={`link modes ${on.length ? 'active' : ''} ${room.shield ? 'shield' : ''}`} onClick={() => (setOpen(!open), setMsg(''))} title="Chat modes">
        <LineIcon d={SHIELD} color={room.shield ? '#ef4444' : on.length ? '#f59e0b' : '#8b8fa3'} /> {on.length ? on.join(' · ') : 'Chat modes'}
      </button>
      {open && (
        <div className="popover modes-pop">
          {toggle('emote', 'Emote only')}
          {toggle('subs', 'Subscribers only')}
          {toggle('unique', 'Unique chat')}
          <label>Followers only
            <select value={room.followers} onChange={(e) => set({ followers: Number(e.target.value) })}>
              {FOLLOW.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label>Slow mode
            <select value={room.slow} onChange={(e) => set({ slow: Number(e.target.value) })}>
              {SLOW.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              {!SLOW.some(([v]) => v === room.slow) && <option value={room.slow}>{room.slow}s</option>}
            </select>
          </label>
          {toggle('shield', 'Shield mode')}
          {msg && <small className="error">{msg}</small>}
        </div>
      )}
    </span>
  );
}
