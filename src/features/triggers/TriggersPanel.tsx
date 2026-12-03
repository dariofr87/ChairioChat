// Triggers panel: "when X happens, do Y". Each trigger has an event, an optional filter, and a list of actions.
import { useState } from 'react';
import { Panel, attempt } from '../../Panel';
import { useObs } from '../obs/obs';
import { useTriggers, newTrigger, newAction, newOption, runActions, EVENTS, FILTER, ACTIONS, VARS, type Trigger, type Action, type Option, type EventType } from './triggers';
import type { Level } from '../bot/bot';
import { useOpen } from '../../useOpen';

const LEVELS: [Level, string][] = [['everyone', 'Everyone'], ['sub', 'Subs'], ['vip', 'VIPs'], ['mod', 'Mods'], ['broadcaster', 'Only me']];
const SAMPLE = { user: 'TestUser', amount: 100, message: 'this is a test', reward: 'Hydrate', tier: 'Tier 1' };

function ActionEditor({ a, set, scenes }: { a: Action; set: (p: Partial<Action>) => void; scenes: string[] }) {
  const sceneInput = (v: string, onChange: (s: string) => void, placeholder: string) => (
    <input list="obs-scenes" value={v} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  );
  switch (a.type) {
    case 'scene':
      return <label>Scene {sceneInput(a.scene, (scene) => set({ scene }), 'Scene name')}</label>;
    case 'source':
      return (
        <>
          <label>Scene {sceneInput(a.scene, (scene) => set({ scene }), 'Current scene')}</label>
          <label>Source <input value={a.source} placeholder="Source name" onChange={(e) => set({ source: e.target.value })} /></label>
          <div className="bot-row">
            <label>Make it <select value={a.show ? 'show' : 'hide'} onChange={(e) => set({ show: e.target.value === 'show' })}><option value="show">Visible</option><option value="hide">Hidden</option></select></label>
            <label>Undo after s (0 = never) <input type="number" min={0} value={a.revert} onChange={(e) => set({ revert: Number(e.target.value) })} /></label>
          </div>
        </>
      );
    case 'sound':
      return (
        <div className="bot-row">
          <label>File or URL <input value={a.file} placeholder="C:\sounds\airhorn.mp3" onChange={(e) => set({ file: e.target.value })} /></label>
          <label style={{ maxWidth: '5rem' }}>Volume % <input type="number" min={0} max={100} value={a.volume} onChange={(e) => set({ volume: Number(e.target.value) })} /></label>
        </div>
      );
    case 'chat':
    case 'overlay':
      return <label>Text <textarea rows={2} value={a.text} placeholder="Thanks ${user}!" onChange={(e) => set({ text: e.target.value })} /></label>;
    case 'wait':
      return <label>Seconds <input type="number" min={0} step={0.5} value={a.secs} onChange={(e) => set({ secs: Number(e.target.value) })} /></label>;
    case 'random': {
      const total = a.options.reduce((s, o) => s + Math.max(0, o.weight), 0);
      const setO = (k: number, p: Partial<Option>) => set({ options: a.options.map((o, j) => (j === k ? { ...o, ...p } : o)) });
      return (
        <>
          {a.options.map((o, k) => (
            <div key={k} className="random-option">
              <div className="bot-row">
                <input value={o.name} placeholder={`Option ${k + 1}`} aria-label="Option name" onChange={(e) => setO(k, { name: e.target.value })} />
                <b className="chance">{total ? Math.round((Math.max(0, o.weight) / total) * 100) : 0}%</b>
                <button aria-label="Remove option" onClick={() => set({ options: a.options.filter((_, j) => j !== k) })}>×</button>
              </div>
              <label className="weight">Weight {o.weight}
                <input type="range" min={1} max={100} value={o.weight} onChange={(e) => setO(k, { weight: Number(e.target.value) })} />
              </label>
              <ActionList actions={o.actions} set={(actions) => setO(k, { actions })} scenes={scenes} />
            </div>
          ))}
          <button onClick={() => set({ options: [...a.options, newOption()] })}>+ Add option</button>
        </>
      );
    }
  }
}

/** Ordered actions with move/remove/add. Used for a trigger and for each random option. */
function ActionList({ actions, set, scenes }: { actions: Action[]; set: (a: Action[]) => void; scenes: string[] }) {
  return (
    <>
      <ol className="actions-list">
        {actions.map((a, k) => (
          <li key={k}>
            <div className="bot-row">
              <b>{ACTIONS[a.type]}</b>
              <span className="spacer" />
              <button disabled={!k} title="Move up" aria-label="Move up" onClick={() => { const x = [...actions]; [x[k - 1], x[k]] = [x[k], x[k - 1]]; set(x); }}>↑</button>
              <button title="Remove" aria-label="Remove action" onClick={() => set(actions.filter((_, j) => j !== k))}>×</button>
            </div>
            <ActionEditor a={a} set={(p) => set(actions.map((x, j) => (j === k ? ({ ...x, ...p } as Action) : x)))} scenes={scenes} />
          </li>
        ))}
      </ol>
      <select value="" aria-label="Add action" onChange={(e) => e.target.value && set([...actions, newAction(e.target.value as Action['type'])])}>
        <option value="">+ Add action…</option>
        {Object.entries(ACTIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </>
  );
}

export function TriggersPanel() {
  const { triggers } = useTriggers();
  const scenes = useObs((s) => s.scenes);
  const [msg, setMsg] = useState<Record<number, string>>({});
  const { props: openProps, openItem } = useOpen();
  const setT = (i: number, p: Partial<Trigger>) => useTriggers.setState({ triggers: triggers.map((t, j) => (j === i ? { ...t, ...p } : t)) });

  return (
    <Panel title="Triggers">
      <datalist id="obs-scenes">{scenes.map((s) => <option key={s} value={s} />)}</datalist>
      <small className="muted">When something happens in your channel, run actions in order. Text can use {VARS.join(' ')}. OBS actions need OBS connected (OBS panel).</small>
      {triggers.map((t, i) => (
        <details key={i} className={`bot-item ${t.enabled ? '' : 'off'}`} {...openProps(`t${i}`)}>
          <summary><b>{t.name || EVENTS[t.on]}</b> <span className="muted">{t.actions.map((a) => ACTIONS[a.type]).join(' → ') || 'no actions yet'}</span></summary>
          <label>Name <input value={t.name} placeholder="e.g. Raid scene" onChange={(e) => setT(i, { name: e.target.value })} /></label>
          <div className="bot-row">
            <label>When <select value={t.on} onChange={(e) => setT(i, { on: e.target.value as EventType, filter: '' })}>{Object.entries(EVENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            {FILTER[t.on] && <label>{FILTER[t.on]} <input value={t.filter} onChange={(e) => setT(i, { filter: e.target.value })} /></label>}
          </div>
          <div className="bot-row">
            {t.on === 'command' && <label>Who <select value={t.level} onChange={(e) => setT(i, { level: e.target.value as Level })}>{LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
            <label>Cooldown s <input type="number" min={0} value={t.cooldown} onChange={(e) => setT(i, { cooldown: Number(e.target.value) })} /></label>
          </div>
          <ActionList actions={t.actions} set={(actions) => setT(i, { actions })} scenes={scenes} />
          <div className="bot-row">
            <label className="check"><input type="checkbox" checked={t.enabled} onChange={(e) => setT(i, { enabled: e.target.checked })} /> On</label>
            <button title="Runs the actions for real (chat messages included) with a fake user called TestUser" onClick={() => attempt(() => runActions(t, SAMPLE)).then((e) => setMsg({ ...msg, [i]: e || 'Test ran.' }))}>Test</button>
            <button onClick={() => useTriggers.setState({ triggers: triggers.filter((_, j) => j !== i) })}>Delete trigger</button>
          </div>
          {msg[i] && <small className={msg[i] === 'Test ran.' ? 'muted' : 'error'}>{msg[i]}</small>}
        </details>
      ))}
      <button onClick={() => (openItem(`t${triggers.length}`), useTriggers.setState({ triggers: [...triggers, newTrigger()] }))}>+ Add trigger</button>
    </Panel>
  );
}
