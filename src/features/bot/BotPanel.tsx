// Bot panel: on/off, StreamElements import, custom !commands and timed messages (all saved on this computer).
import { useState } from 'react';
import { Panel, attempt } from '../../Panel';
import { useSettings } from '../../settings';
import { useOpen } from '../../useOpen';
import { useBot, newCmd, newTimer, importStreamElements, unsupported, VARIABLES, type Cmd, type Timer, type Level } from './bot';

const LEVELS: [Level, string][] = [['everyone', 'Everyone'], ['sub', 'Subs'], ['vip', 'VIPs'], ['mod', 'Mods'], ['broadcaster', 'Only me']];

export function BotPanel() {
  const { enabled, onlyLive, commands, timers } = useBot();
  const seToken = useSettings((s) => s.seToken);
  const [msg, setMsg] = useState('');
  const [filter, setFilter] = useState('');
  const { props: openProps, openItem } = useOpen();
  const setCmd = (i: number, p: Partial<Cmd>) => useBot.setState({ commands: commands.map((c, j) => (j === i ? { ...c, ...p, warn: p.reply !== undefined ? undefined : c.warn } : c)) });
  const setTimer = (i: number, p: Partial<Timer>) => useBot.setState({ timers: timers.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const doImport = () => attempt(async () => {
    const r = await importStreamElements(seToken);
    setMsg(`Imported ${r.commands} commands and ${r.timers} timers${r.flagged ? `, ${r.flagged} need a look (marked ⚠)` : ''}. Turn off the StreamElements bot (or those commands) so viewers don't get two answers.`);
  }).then((e) => e && setMsg(e));

  return (
    <Panel title="Bot">
      <fieldset>
        <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => useBot.setState({ enabled: e.target.checked })} /> Bot on (answers in your own channel, as you)</label>
        <label className="check"><input type="checkbox" checked={onlyLive} onChange={(e) => useBot.setState({ onlyLive: e.target.checked })} /> Timers only while live</label>
        <button onClick={doImport}>Import from StreamElements</button>
        {msg && <small>{msg}</small>}
        <small className="muted">Variables: {VARIABLES.join(' ')}</small>
      </fieldset>

      <fieldset>
        <legend>Commands ({commands.length})</legend>
        {commands.length > 6 && <input value={filter} placeholder="Find a command" aria-label="Find a command" onChange={(e) => setFilter(e.target.value)} />}
        {commands.map((c, i) => !`${c.trigger} ${c.reply}`.toLowerCase().includes(filter.toLowerCase()) ? null : (
          <details key={i} className={`bot-item ${c.enabled ? '' : 'off'}`} {...openProps(`c${i}`)}>
            <summary>{c.warn || unsupported(c.reply).length ? '⚠ ' : ''}<b>!{c.trigger || '…'}</b> <span className="muted">{c.reply}</span></summary>
            {c.warn && <small className="error">{c.warn}</small>}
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
    </Panel>
  );
}
