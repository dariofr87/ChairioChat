// User card: click a name in chat. Avatar, account age, follow date, sub months, their recent messages, mod actions.
import { useEffect, useState } from 'react';
import { useSession } from '../../session';
import { useSettings } from '../../settings';
import { helix } from '../../twitch/helix';
import { useChat } from '../chat/store';
import { run } from '../chat/commands';
import { badgeMap } from '../chat/emotes';
import { Text, Message } from '../chat/Message';
import { useNotes } from './notes';

export const openCard = (login: string, name: string) => useSession.setState({ userCard: { login, name } });
const close = () => useSession.setState({ userCard: null });

type Info = { avatar?: string; created?: number; followed?: number | null; error?: string };

const since = (ts: number) => {
  const d = (Date.now() - ts) / 864e5;
  const [n, u] = d >= 365 ? [Math.floor(d / 365), 'year'] : d >= 30 ? [Math.floor(d / 30), 'month'] : [Math.max(0, Math.floor(d)), 'day'];
  return `${new Date(ts).toLocaleDateString()} (${n} ${u}${n === 1 ? '' : 's'} ago)`;
};

/** Demo: stable fake dates from the name. */
function demoInfo(login: string): Info {
  const h = [...login].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100000, 7);
  return { created: Date.now() - (200 + (h % 3000)) * 864e5, followed: h % 4 ? Date.now() - (5 + (h % 600)) * 864e5 : null };
}

async function loadInfo(login: string): Promise<Info> {
  const { roomId, isMod } = useSession.getState();
  const u = (await helix(`/users?login=${encodeURIComponent(login)}`)).data[0];
  if (!u) return { error: 'User not found.' };
  const info: Info = { avatar: u.profile_image_url, created: Date.parse(u.created_at) };
  if (roomId && isMod) {
    const f = await helix(`/channels/followers?broadcaster_id=${roomId}&user_id=${u.id}`).catch(() => null);
    info.followed = f ? (f.data[0] ? Date.parse(f.data[0].followed_at) : null) : undefined;
  }
  return info;
}

export function UserCard() {
  const card = useSession((s) => s.userCard);
  const { isMod, demo, auth } = useSession();
  const nameColors = useSettings((s) => s.nameColors);
  const all = useChat((s) => s.messages);
  const [info, setInfo] = useState<Info>({});
  const [reason, setReason] = useState('');
  const note = useNotes((s) => (card ? s.notes[card.login] ?? '' : ''));

  useEffect(() => {
    if (!card) return;
    setInfo({});
    setReason('');
    if (demo) return setInfo(demoInfo(card.login));
    if (!auth) return setInfo({ error: 'Log in to see account details.' });
    loadInfo(card.login).then(setInfo, (e) => setInfo({ error: e.message }));
  }, [card?.login]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, []);

  if (!card) return null;
  const msgs = all.filter((m) => m.kind === 'msg' && m.login === card.login && !m.platform);
  const modLog = all.filter((m) => m.kind === 'mod' && m.target?.toLowerCase() === card.login);
  const last = msgs.at(-1);
  const subBadge = last?.badges?.split(',').find((b) => b.startsWith('subscriber/'));
  const sub = last?.subMonths ? `${last.subMonths} month${last.subMonths === 1 ? '' : 's'}` : subBadge ? 'yes' : 'no';
  const color = nameColors && last?.color ? last.color : undefined;
  const mod = isMod && card.login !== auth?.login;
  const act = (cmd: string) => run(reason.trim() ? `${cmd} ${reason.trim()}` : cmd);

  return (
    <div className="ucard-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className="ucard" role="dialog" aria-label={`User card: ${card.name}`}>
        <header>
          {info.avatar ? <img className="avatar" src={info.avatar} alt="" /> : <span className="avatar" style={{ background: color ?? 'var(--accent)' }}>{card.name[0]?.toUpperCase()}</span>}
          <div>
            <h2 style={{ color }}>{card.name}</h2>
            <span className="badges">
              {last?.badges?.split(',').map((b) => {
                const img = badgeMap.get(b);
                return img && <img key={b} className="badge" src={img.url} alt={img.title} title={img.title} />;
              })}
            </span>
          </div>
          <button className="x" aria-label="Close" onClick={close}>×</button>
        </header>
        {info.error && <p className="error">{info.error}</p>}
        <dl>
          <dt>Account created</dt><dd>{info.created ? since(info.created) : '…'}</dd>
          <dt>Following since</dt><dd>{info.followed ? since(info.followed) : info.followed === null ? 'Not following' : mod ? '…' : 'Mods only'}</dd>
          <dt>Subscribed</dt><dd>{sub}</dd>
          <dt>Messages here</dt><dd>{msgs.length}</dd>
        </dl>
        {mod && (
          <div className="ucard-actions">
            <input className="reason" placeholder="Reason (optional for timeout and ban, needed to warn)" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            {[[60, '1m'], [600, '10m'], [3600, '1h'], [86400, '24h']].map(([s, l]) => (
              <button key={l} className="t" onClick={() => act(`/timeout ${card.login} ${s}`)}>Timeout {l}</button>
            ))}
            <button className="warn" disabled={!reason.trim()} title={reason.trim() ? 'They must acknowledge it before chatting again' : 'Type a reason first'} onClick={() => act(`/warn ${card.login}`)}>Warn</button>
            <button className="ban" onClick={() => act(`/ban ${card.login}`)}>Ban</button>
            <button className="unban" onClick={() => run(`/unban ${card.login}`)}>Unban</button>
          </div>
        )}
        {modLog.length > 0 && (
          <>
            <h3>Mod actions ({modLog.length})</h3>
            <div className="ucard-mod">{modLog.slice(-10).map((m) => <Message key={m.seq} m={m} />)}</div>
          </>
        )}
        <label className="ucard-note">
          <h3>Notes (only you see these)</h3>
          <textarea rows={2} value={note} placeholder="e.g. regular, plays bass" onChange={(e) => useNotes.getState().setNote(card.login, e.target.value)} />
        </label>
        <h3>Recent messages</h3>
        <div className="ucard-msgs">
          {msgs.length === 0 && <p className="muted">No messages since you joined.</p>}
          {msgs.slice(-25).map((m) => (
            <p key={m.seq} className={m.deleted ? 'deleted' : ''}>
              <time>{new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time> <Text text={m.text} emotes={m.emotes} parts={m.parts} bits={m.bits} />
            </p>
          ))}
        </div>
        <a href={`https://www.twitch.tv/${card.login}`} target="_blank" rel="noreferrer">Open on Twitch</a>
      </section>
    </div>
  );
}
