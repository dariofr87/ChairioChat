// One chat line: mod buttons (always visible), badges, tags, name, emotes, highlight; reply/pin on hover.
// Event lines (alerts, mod log): icon, bold names (in their color) and numbers, Unban button.
import { memo, useState } from 'react';
import { useSettings, type Settings } from '../../settings';
import { useSession } from '../../session';
import { tokenize, stripCheers, badgeMap, type Part } from './emotes';
import { run } from './commands';
import { useChat, isEvent, type ChatMsg } from './store';
import { time } from '../../clock';
import { pin } from '../overlays/bridge';
import { usePinned, pinMessage, unpin } from './pinned';
import { EventIcon } from './EventIcon';
import { LineIcon, ICONS } from '../../LineIcon';
import { decide } from '../automod/automod';
import { VoteCard } from '../polls/VoteCard';
import { usePolls } from '../polls/polls';
import { openCard } from '../usercard/UserCard';
import { attempt } from '../../Panel';
import { ClipPreview } from '../clips/ClipPreview';
import { useNotes } from '../usercard/notes';
import { useSuspects } from '../suspicious/suspicious';
import { SharedSource } from '../shared/SharedSource';
import { useNameStyle, useBadges7 } from './seventv';
import { knownColor, idOf } from './colors';


export function highlight(m: ChatMsg, s: Settings, me?: string): string {
  if (m.kind !== 'msg') return '';
  if (s.highlightMentions && me && new RegExp(`(^|\\W)@?${me}(\\W|$)`, 'i').test(m.text)) return 'hl-mention';
  const t = m.text.toLowerCase();
  const kws = s.keywords.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (kws.some((k) => t.includes(k))) return 'hl-keyword';
  if (s.highlightFirst && m.first) return 'hl-first';
  if (s.highlightHello && m.hello) return 'hl-hello';
  if (s.highlightReturning && m.returning) return 'hl-returning';
  return '';
}

export function Text({ text, emotes, parts, bits }: { text: string; emotes?: string; parts?: Part[]; bits?: number }) {
  const ps = parts ?? tokenize(text, emotes);
  return (bits ? stripCheers(ps, text, bits) : ps).map((p, i) =>
    p.t === 'emote' ? <img key={i} className="emote" src={p.url} alt={p.v} title={p.v} />
    : p.t === 'link' ? <a key={i} href={p.v} target="_blank" rel="noreferrer">{p.v}</a>
    : p.t === 'mention' ? <Mention key={i} v={p.v} />
    : <span key={i}>{p.v}</span>,
  );
}

/** @name in the chatter's own color (or 7TV paint) when we've seen them. */
function Mention({ v }: { v: string }) {
  const login = /\w+/.exec(v)?.[0];
  const style = useNameStyle(idOf(login), knownColor(login));
  return <b className="mention" style={style}>{v}</b>;
}

const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Event text with usernames (colored when known) and numbers in bold. */
function EventText({ m, colors }: { m: ChatMsg; colors: boolean }) {
  const names = (m.names ?? []).filter((n) => n.name).sort((a, b) => b.name.length - a.name.length);
  const re = new RegExp(`(?<!\\w)(${[...names.map((n) => escRe(n.name)), '\\d+(?:[,.:]\\d+)*[smhdw]?'].join('|')})(?!\\w)`, 'gi');
  return m.text.split(re).map((p, i) => {
    if (i % 2 === 0) return p;
    const n = names.find((x) => x.name.toLowerCase() === p.toLowerCase());
    return <b key={i} className={n ? 'name' : undefined} style={n && colors && n.color ? { color: n.color } : undefined}>{p}</b>;
  });
}

/** `overlay`: the OBS chat overlay's copy (bridge.ts): same look, no buttons, nothing private (notes, suspicious chips). */
export const Message = memo(function Message({ m, overlay }: { m: ChatMsg; overlay?: boolean }) {
  const s = useSettings();
  const me = useSession((x) => x.auth?.login);
  const isMod = useSession((x) => x.isMod);
  const pinnedHere = usePinned((p) => p.pin?.id === m.id); // pinned in Twitch chat right now
  const [unbanned, setUnbanned] = useState(false);
  const note = useNotes((x) => (m.login ? x.notes[m.login] : undefined));
  const sus = useSuspects((x) => (m.login && m.kind === 'msg' && !m.platform ? x[m.login] : undefined));
  const nameStyle = useNameStyle(m.userId, m.color);
  // Prediction chip shows the outcome text, or just its number when any outcome of that prediction is over 10 characters.
  const predNumber = usePolls((x) => {
    const t = m.predicted?.title;
    if (!t) return false;
    const outs = x.prediction?.outcomes.map((o) => o.title) ?? [];
    return (outs.includes(t) ? outs : [t]).some((o) => o.length > 10);
  });
  const badge7 = useBadges7((x) => (m.userId && s.paints ? x[m.userId] : undefined));

  if (m.vote) return <VoteCard m={m} />;
  if (m.held) {
    const who = m.names?.[0];
    const h = m.held;
    return (
      <div className={`line msg held hl-automod ${Date.now() - m.ts < 3000 ? 'fresh' : ''}`}>
        {s.timestamps && <time>{time(m.ts)}</time>}
        <EventIcon m={m} />
        <b className="name" style={{ color: s.nameColors && who?.color ? who.color : undefined }}>{who?.name}</b>: <Text text={h.text} />
        <span className="chip automod" title="Held by AutoMod">AutoMod{h.why ? `: ${h.why}` : ''}</span>
        {h.status ? <span className={`held-status ${h.status}`}>{h.status}</span>
          : isMod && (
            <span className="held-btns">
              <button className="allow" onClick={() => attempt(() => decide(h.msgId, true)).then((e) => e && useChat.getState().notice(e))}>Allow</button>
              <button className="deny" onClick={() => attempt(() => decide(h.msgId, false)).then((e) => e && useChat.getState().notice(e))}>Deny</button>
            </span>
          )}
      </div>
    );
  }

  if (m.kind !== 'msg')
    return (
      // fresh: blinks for 3s when it arrives (not when an old line re-mounts)
      <div className={`line ${m.kind} ${m.icon ? `ev-${m.icon}` : ''} ${m.icon && Date.now() - m.ts < 3000 ? 'fresh' : ''}`}>
        {(isEvent(m) ? s.eventTimestamps : s.timestamps) && <time>{time(m.ts)}</time>}
        <EventIcon m={m} />
        {m.icon || m.names ? <EventText m={m} colors={s.nameColors} /> : <Text text={m.text} />}
        {m.say && <span className="say"> · <Text text={m.say} /></span>}
        {m.raid && isMod && <button className="inline" onClick={() => run(`/shoutout ${m.raid}`)}>Shoutout {m.raid}</button>}
        {m.unban && isMod && (
          <button className="inline" disabled={unbanned} onClick={() => run(`/${m.icon === 'timeout' ? 'untimeout' : 'unban'} ${m.unban}`).then((ok) => ok && setUnbanned(true))}>
            {m.icon === 'timeout' ? (unbanned ? 'Timeout removed' : 'Remove timeout') : unbanned ? 'Unbanned' : 'Unban'}
          </button>
        )}
        {m.kind === 'notice' && <ClipPreview text={m.text} />}
      </div>
    );

  const hl = m.streak ? 'hl-streak' : m.bits && s.alertBits ? 'hl-bits' : highlight(m, s, me);
  const twitch = !m.platform;
  const canMod = !overlay && twitch && isMod && m.login && m.login !== me && m.login !== 'you';
  const twitchPin = () => attempt(() => (pinnedHere ? unpin() : pinMessage(m))).then((e) => e && useChat.getState().notice(`Pin: ${e}`));
  return (
    <div className={`line msg ${hl} ${m.deleted ? 'deleted' : ''}`}>
      {m.reply && <div className="reply-ctx">↪ @{m.reply.name}: {m.reply.text}</div>}
      {canMod && (
        <span className={`modbtns ${m.deleted ? 'off' : ''}`}>
          <button title={`Ban ${m.name}`} aria-label={`Ban ${m.name}`} onClick={() => run(`/ban ${m.login}`)}><LineIcon d={ICONS.ban} color="#ef4444" /></button>
          <button title="Timeout 10 min" aria-label={`Timeout ${m.name} 10 min`} onClick={() => run(`/timeout ${m.login} 600`)}><LineIcon d={ICONS.timeout} color="#f59e0b" /></button>
          <button title="Delete message" aria-label="Delete message" onClick={() => run(`/delete ${m.id}`)} disabled={m.deleted}><LineIcon d={ICONS.trash} color="#94a3b8" /></button>
        </span>
      )}
      {s.timestamps && <time>{time(m.ts)}</time>}
      {s.showBadges &&
        m.badges?.split(',').map((b) => {
          if (m.predicted && b.startsWith('predictions/')) return null; // shown as a chip
          const img = badgeMap.get(b);
          return img && <img key={b} className="badge" src={img.url} alt={img.title} title={img.title} />;
        })}
      {s.showBadges && badge7 && <img className="badge" src={badge7.url} alt={badge7.title} title={badge7.title} />}
      {m.platform && <span className={`platform ${m.platform}`}>{m.platform === 'kick' ? 'K' : 'YT'}</span>}
      {m.source && <SharedSource id={m.source} />}
      {sus && !overlay && <span className={`chip sus ${sus.status}`} title={`Suspicious user: ${sus.why}`}>{sus.status}</span>}
      {m.streak && <span className="chip streak" title={`Watch streak: ${m.streak} streams in a row`}>🔥 {m.streak}</span>}
      {m.predicted && (predNumber
        ? <span className={`chip pred bauble ${m.predicted.color}`} title={`Predicted: ${m.predicted.title}`}>{m.predicted.n}</span>
        : <span className={`chip pred ${m.predicted.color}`} title={`Predicted: ${m.predicted.title}`}>🔮 {m.predicted.title}</span>)}
      {m.first && <span className="chip first">1st</span>}
      {m.hello && !m.first && <span className="chip hello">👋 hello</span>}
      {m.returning && <span className="chip returning">returning</span>}
      {!overlay && twitch && m.login && m.login !== 'you' ? (
        <button className="name namebtn" style={nameStyle} onClick={() => openCard(m.login!, m.name!)}>{m.name}</button>
      ) : (
        <b className="name" style={nameStyle}>{m.name}</b>
      )}
      {note && !overlay && <span className="note-mark" title={note}>✎</span>}
      {m.action ? ' ' : m.text ? ': ' : ''}
      {m.bits && <b className="bits">{m.bits} bits </b>}
      <span className={m.action ? 'action' : ''}>
        <Text text={m.text} emotes={m.emotes} parts={m.parts} bits={m.bits} />
      </span>
      {m.deleted && <em className="tag"> (deleted)</em>}
      {!m.deleted && !overlay && <ClipPreview text={m.text} />}
      {!m.deleted && !overlay && m.login !== 'you' && (
        <span className="actions">
          {twitch && isMod && (
            <button className={`twpin ${pinnedHere ? 'on' : ''}`} title={pinnedHere ? 'Unpin in Twitch chat' : 'Pin in Twitch chat'} aria-label={pinnedHere ? 'Unpin in Twitch chat' : 'Pin in Twitch chat'} onClick={twitchPin}>
              <LineIcon d={ICONS.pin} color="#a970ff" />
            </button>
          )}
          {twitch && <button title="Reply" aria-label="Reply" onClick={() => useSession.setState({ replyTo: { id: m.id, name: m.name! } })}><LineIcon d={ICONS.reply} color="#60a5fa" /></button>}
          <button title="Pin to overlay" aria-label="Pin to overlay" onClick={() => pin(m)}><LineIcon d={ICONS.pin} color="#f472b6" /></button>
        </span>
      )}
    </div>
  );
});
