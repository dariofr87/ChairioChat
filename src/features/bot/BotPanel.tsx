// Bot panel: on/off, StreamElements import, custom !commands, timed messages and quotes (all saved on this computer).
import { useRef, useState } from 'react';
import { Panel, attempt } from '../../Panel';
import { useSettings } from '../../settings';
import { useOpen } from '../../useOpen';
import { useBotAccount, botLoginStart, botLoginFinish } from './account';
import type { DeviceCode } from '../../twitch/auth';
import { useQuotes, formatQuote } from './quotes';
import { useCounters } from './counters';
import { VOTE_TEXTS, VOTE_VARS } from '../polls/polls';
import { useBot, newCmd, newTimer, importStreamElements, unsupported, VARIABLES, type Cmd, type Timer, type Level } from './bot';

const LEVELS: [Level, string][] = [['everyone', 'Everyone'], ['sub', 'Subs'], ['vip', 'VIPs'], ['mod', 'Mods'], ['broadcaster', 'Only me']];

/** Who the bot speaks as: you, or a second account logged in here (code on twitch.tv/activate). */
function BotAccount() {
  const account = useBotAccount((s) => s.account);
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [msg, setMsg] = useState('');
  const cancelled = useRef(false);
  const login = async () => {
    setMsg('');
    cancelled.current = false;
    try {
      const d = await botLoginStart();
      setCode(d);
      const name = await botLoginFinish(d, () => cancelled.current);
      setMsg(`The bot now answers as ${name}. Make it a mod in your channel (type /mod ${name} on Twitch) so slow mode and links don't block it.`);
    } catch (e) {
      if (!cancelled.current) setMsg((e as Error).message);
    }
    setCode(null);
  };
  return (
    <fieldset>
      <legend>Answers as</legend>
      {account ? (
        <div className="bot-row">
          <span>Bot account: <b>{account.login}</b></span>
          <button onClick={() => (useBotAccount.setState({ account: null }), setMsg('The bot answers as you again.'))}>Use my account</button>
          {!account.scopes?.includes('user:manage:whispers') && <small className="muted">It can't whisper yet (cRating's !cr and !odds whisper from your account meanwhile): press Use my account, then log the bot in again.</small>}
        </div>
      ) : code ? (
        <>
          <p>In a <b>private browser window</b> logged in as the bot account, open <a href={code.verification_uri} target="_blank" rel="noreferrer">{code.verification_uri}</a> and enter:</p>
          <p className="code">{code.user_code}</p>
          <button onClick={() => ((cancelled.current = true), setCode(null))}>Cancel</button>
        </>
      ) : (
        <>
          <span>Your account. Use a second account for the bot:</span>
          <button onClick={login}>Log in bot account</button>
        </>
      )}
      {msg && <small>{msg}</small>}
      <small className="muted">Bot replies, timed messages and trigger chat messages use it. /commands in replies still run as you.</small>
    </fieldset>
  );
}

export function BotPanel() {
  const { enabled, onlyLive, modsEdit, announceVotes, voteTexts, commands, timers } = useBot();
  const seToken = useSettings((s) => s.seToken);
  const [msg, setMsg] = useState('');
  const [filter, setFilter] = useState('');
  const { props: openProps, openItem } = useOpen();
  const setCmd = (i: number, p: Partial<Cmd>) => useBot.setState({ commands: commands.map((c, j) => (j === i ? { ...c, ...p, warn: p.reply !== undefined ? undefined : c.warn } : c)) });
  const setTimer = (i: number, p: Partial<Timer>) => useBot.setState({ timers: timers.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const doImport = () => attempt(async () => {
    const r = await importStreamElements(seToken);
    setMsg(`Imported ${r.commands} commands, ${r.timers} timers${r.quotes === null ? ' (quotes could not be read)' : `, ${r.quotes} quotes`}${r.counters === null ? ' (counters could not be read)' : ` and ${r.counters} counters`}${r.flagged ? `, ${r.flagged} need a look (marked ⚠)` : ''}. Turn off the StreamElements bot (or those commands) so viewers don't get two answers.`);
  }).then((e) => e && setMsg(e));

  return (
    <Panel title="Bot">
      <fieldset>
        <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => useBot.setState({ enabled: e.target.checked })} /> Bot on (answers in your own channel only)</label>
        <label className="check"><input type="checkbox" checked={onlyLive} onChange={(e) => useBot.setState({ onlyLive: e.target.checked })} /> Timers only while live</label>
        <label className="check"><input type="checkbox" checked={announceVotes !== false} onChange={(e) => useBot.setState({ announceVotes: e.target.checked })} /> Announce polls and predictions in chat (start, lock, result)</label>
        {announceVotes !== false && (
          <details className="vote-texts">
            <summary>Edit poll and prediction messages</summary>
            <small className="muted">Variables: {VOTE_VARS}. Empty = don't post that one.</small>
            {Object.entries(VOTE_TEXTS).map(([k, d]) => (
              <label key={k}>
                {d.label}
                <span className="row-buttons">
                  <input value={voteTexts?.[k] ?? d.text} onChange={(e) => useBot.setState({ voteTexts: { ...voteTexts, [k]: e.target.value } })} />
                  {voteTexts?.[k] !== undefined && <button title="Back to the default text" onClick={() => { const { [k]: _, ...rest } = voteTexts; useBot.setState({ voteTexts: rest }); }}>Reset</button>}
                </span>
              </label>
            ))}
          </details>
        )}
        <label className="check"><input type="checkbox" checked={modsEdit} onChange={(e) => useBot.setState({ modsEdit: e.target.checked })} /> Mods can manage commands from chat (StreamElements syntax: !command add|edit|remove|show|alias|options !name …)</label>
        <button onClick={doImport}>Import from StreamElements</button>
        {msg && <small>{msg}</small>}
        <small className="muted">Variables: {VARIABLES.join(' ')}</small>
      </fieldset>

      <BotAccount />

      <fieldset>
        <legend>Commands ({commands.length})</legend>
        {commands.length > 6 && <input value={filter} placeholder="Find a command" aria-label="Find a command" onChange={(e) => setFilter(e.target.value)} />}
        {commands.map((c, i) => !`${c.trigger} ${c.reply}`.toLowerCase().includes(filter.toLowerCase()) ? null : (
          <details key={i} className={`bot-item ${c.enabled ? '' : 'off'}`} {...openProps(`c${i}`)}>
            <summary>{c.warn?.replace(/unsupported: [^;]*;?\s*/, '') || unsupported(c.reply).length ? '⚠ ' : ''}<b>!{c.trigger || '…'}</b> <span className="muted">{c.reply}</span></summary>
            {[c.warn?.replace(/unsupported: [^;]*;?\s*/, ''), unsupported(c.reply).length ? `Not supported yet, sent as typed: ${unsupported(c.reply).join(' ')}` : '']
              .filter(Boolean).map((w) => <small key={w} className="error">{w}</small>)}
            <label>Command <input value={c.trigger} placeholder="discord" onChange={(e) => setCmd(i, { trigger: e.target.value.replace(/^!/, '').trim() })} /></label>
            <label>Also answers to <input value={c.aliases.join(' ')} placeholder="dc disc" onChange={(e) => setCmd(i, { aliases: e.target.value.split(/[\s,]+/).map((a) => a.replace(/^!/, '')).filter(Boolean) })} /></label>
            <label>Reply <textarea rows={2} value={c.reply} placeholder="Join the Discord: …" onChange={(e) => setCmd(i, { reply: e.target.value })} /></label>
            <div className="bot-row">
              <label>Who <select value={c.level} onChange={(e) => setCmd(i, { level: e.target.value as Level })}>{LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <label>Cooldown s <input type="number" min={0} value={c.cooldown} onChange={(e) => setCmd(i, { cooldown: Number(e.target.value) })} /></label>
              <label>Per user s <input type="number" min={0} value={c.userCooldown} onChange={(e) => setCmd(i, { userCooldown: Number(e.target.value) })} /></label>
            </div>
            <div className="bot-row">
              <label className="check"><input type="checkbox" checked={c.enabled} onChange={(e) => setCmd(i, { enabled: e.target.checked })} /> On</label>
              <button onClick={() => useBot.setState({ commands: commands.filter((_, j) => j !== i) })}>Delete</button>
            </div>
          </details>
        ))}
        <button onClick={() => (setFilter(''), openItem(`c${commands.length}`), useBot.setState({ commands: [...commands, newCmd()] }))}>+ Add command</button>
      </fieldset>

      <fieldset>
        <legend>Timed messages ({timers.length})</legend>
        {timers.map((t, i) => (
          <details key={i} className={`bot-item ${t.enabled ? '' : 'off'}`} {...openProps(`t${i}`)}>
            <summary>every {t.every} min <span className="muted">{t.messages.filter(Boolean).join(' / ')}</span></summary>
            <label>Messages (one per line, they take turns) <textarea rows={3} value={t.messages.join('\n')} onChange={(e) => setTimer(i, { messages: e.target.value.split('\n') })} /></label>
            <div className="bot-row">
              <label>Every min <input type="number" min={1} value={t.every} onChange={(e) => setTimer(i, { every: Math.max(1, Number(e.target.value)) })} /></label>
              <label>After chat lines <input type="number" min={0} value={t.lines} onChange={(e) => setTimer(i, { lines: Number(e.target.value) })} /></label>
            </div>
            <div className="bot-row">
              <label className="check"><input type="checkbox" checked={t.enabled} onChange={(e) => setTimer(i, { enabled: e.target.checked })} /> On</label>
              <button onClick={() => useBot.setState({ timers: timers.filter((_, j) => j !== i) })}>Delete</button>
            </div>
          </details>
        ))}
        <button onClick={() => (openItem(`t${timers.length}`), useBot.setState({ timers: [...timers, newTimer()] }))}>+ Add timed message</button>
      </fieldset>

      <Counters />

      <Quotes />
    </Panel>
  );
}

function Quotes() {
  const { enabled, quotes } = useQuotes();
  const [text, setText] = useState('');
  const [find, setFind] = useState('');
  const add = () => {
    if (!text.trim()) return;
    const n = quotes.reduce((m, q) => Math.max(m, q.n), 0) + 1;
    useQuotes.setState({ quotes: [...quotes, { n, text: text.trim(), at: Date.now() }] });
    setText('');
  };
  const shown = quotes.filter((q) => `#${q.n} ${q.text}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <fieldset>
      <legend>Quotes ({quotes.length})</legend>
      <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => useQuotes.setState({ enabled: e.target.checked })} /> !quote on</label>
      <small className="muted">!quote (random), !quote 12, !quote words. Mods: !quote add text, !quote remove 12.</small>
      {quotes.length > 6 && <input value={find} placeholder="Find a quote" aria-label="Find a quote" onChange={(e) => setFind(e.target.value)} />}
      <ul className="quote-list">
        {shown.map((q) => (
          <li key={q.n}>
            <span>{formatQuote(q)}{q.by && <small className="muted"> by {q.by}</small>}</span>
            <button aria-label={`Delete quote ${q.n}`} onClick={() => useQuotes.setState({ quotes: quotes.filter((x) => x.n !== q.n) })}>×</button>
          </li>
        ))}
      </ul>
      <div className="bot-row">
        <input value={text} placeholder="New quote" aria-label="New quote" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button onClick={add}>Add</button>
      </div>
    </fieldset>
  );
}

function Counters() {
  const { counters } = useCounters();
  const [name, setName] = useState('');
  const set = (k: string, v: number | null) =>
    useCounters.setState(({ counters: c }) => {
      const next = { ...c };
      if (v === null) delete next[k];
      else next[k] = v;
      return { counters: next };
    });
  return (
    <fieldset>
      <legend>Counters ({Object.keys(counters).length})</legend>
      <small className="muted">In replies: $(count deaths) adds 1 and shows it, $(count deaths 0) sets it, $(getcount deaths) only shows it. Mods: !editcounter deaths 5 / +1 / -1.</small>
      {Object.entries(counters).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => (
        <div key={k} className="bot-row counter-row">
          <span>{k}</span>
          <input type="number" value={v} aria-label={`Counter ${k}`} onChange={(e) => set(k, Number(e.target.value))} />
          <button aria-label={`Delete counter ${k}`} onClick={() => set(k, null)}>×</button>
        </div>
      ))}
      <div className="bot-row">
        <input value={name} placeholder="New counter name" aria-label="New counter name" onChange={(e) => setName(e.target.value.replace(/\s/g, ''))} />
        <button onClick={() => name && (set(name.toLowerCase(), counters[name.toLowerCase()] ?? 0), setName(''))}>Add</button>
      </div>
    </fieldset>
  );
}
