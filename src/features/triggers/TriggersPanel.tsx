// Triggers panel: "when X happens, do Y". Each trigger has an event, an optional filter, and a list of actions.
import { useEffect, useState } from 'react';
import { Panel, attempt } from '../../Panel';
import { useObs, obsCall } from '../obs/obs';
import { voices, type Voice } from '../tts/ttsmonster';
import { useSettings } from '../../settings';
import { useTriggers, newTrigger, alertTrigger, queueRun, newAction, newOption, EVENTS, FILTER, ACTIONS, VAR_HELP, varsFor, type Trigger, type Action, type Option, type EventType } from './triggers';
import type { Level } from '../bot/bot';
import { useOpen } from '../../useOpen';

const LEVELS: [Level, string][] = [['everyone', 'Everyone'], ['sub', 'Subs'], ['vip', 'VIPs'], ['mod', 'Mods'], ['broadcaster', 'Only me']];
const SAMPLE = {
  user: 'TestUser', login: 'testuser', amount: 5, message: 'this is a test', reward: 'Hydrate', cost: 500, tier: 'Tier 1', months: 14, streak: 6, multimonth: 1,
  gifts: 5, totalgifts: 42, recipient: 'LuckyViewer', recipientmonths: 3, giftmonths: 1, anonymous: 'no', bits: 500, raiders: 37, seconds: 90, command: 'test',
};

/** Sources in a scene (empty = current scene), loaded from OBS while connected. */
function useSceneSources(scene: string) {
  const on = useObs((s) => s.status === 'on');
  const current = useObs((s) => s.current);
  const [items, setItems] = useState<{ name: string; kind: string }[]>([]);
  useEffect(() => {
    if (!on) return setItems([]);
    obsCall('GetSceneItemList', { sceneName: scene || current })
      .then((d) => setItems(d.sceneItems.map((i: any) => ({ name: i.sourceName, kind: i.inputKind ?? '' }))))
      .catch(() => setItems([]));
  }, [on, scene, current]);
  return items;
}

function AlertEditor({ a, set }: { a: Extract<Action, { type: 'obsAlert' }>; set: (p: Partial<Action>) => void }) {
  const items = useSceneSources(a.scene);
  const texts = items.filter((i) => i.kind.startsWith('text_'));
  // Sources picked earlier but not in OBS right now (OBS closed or renamed) still show, so nothing is lost silently.
  const names = [...new Set([...items.map((i) => i.name), ...a.show])].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: 'base', numeric: true }));
  const toggle = (n: string, on: boolean) => set({ show: on ? [...a.show, n] : a.show.filter((x) => x !== n) });
  return (
    <>
      <label>Scene <input list="obs-scenes" value={a.scene} placeholder="Current scene" onChange={(e) => set({ scene: e.target.value })} /></label>
      <datalist id="obs-text-sources">{(texts.length ? texts : items).map((i) => <option key={i.name} value={i.name} />)}</datalist>
      <label>Text source <input list="obs-text-sources" value={a.textSource} placeholder="e.g. text (empty = don't change text)" onChange={(e) => set({ textSource: e.target.value })} /></label>
      <label>Text <textarea rows={2} value={a.text} placeholder="${user} subscribed!" onChange={(e) => set({ text: e.target.value })} /></label>
      <fieldset className="source-checks">
        <legend>Show, then hide</legend>
        {!names.length && <small className="muted">Connect OBS (OBS panel) to pick sources.</small>}
        {names.map((n) => (
          <label key={n} className={`check ${items.length && !items.some((i) => i.name === n) ? 'error' : ''}`}>
            <input type="checkbox" checked={a.show.includes(n)} onChange={(e) => toggle(n, e.target.checked)} /> {n}
          </label>
        ))}
      </fieldset>
      <label>Seconds visible <input type="number" min={0} step={0.5} value={a.secs} onChange={(e) => set({ secs: Number(e.target.value) })} /></label>
    </>
  );
}

function TtsEditor({ a, set }: { a: Extract<Action, { type: 'tts' }>; set: (p: Partial<Action>) => void }) {
  const key = useSettings((s) => s.ttsMonsterKey);
  const [list, setList] = useState<Voice[]>([]);
  const [err, setErr] = useState('');
  const load = (fresh = false) => (key ? voices(fresh).then((v) => (setList(v), setErr('')), (e) => setErr(e.message)) : setErr('Add your TTS Monster API key in Settings → TTS Monster.'));
  useEffect(() => void load(), [key]);
  const known = list.some((v) => v.id === a.voice);
  return (
    <>
      <label>Text <textarea rows={2} value={a.text} placeholder="${user} says ${message}" onChange={(e) => set({ text: e.target.value })} /></label>
      <div className="bot-row">
        <label>Voice
          {list.length ? (
            <select value={a.voice} onChange={(e) => set({ voice: e.target.value })}>
              {!known && <option value={a.voice}>{a.voice ? `ID ${a.voice}` : 'Pick a voice…'}</option>}
              {list.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          ) : <input value={a.voice} placeholder="Voice ID" onChange={(e) => set({ voice: e.target.value.trim() })} />}
        </label>
        <label style={{ maxWidth: '5rem' }}>Volume % <input type="number" min={0} max={100} value={a.volume} onChange={(e) => set({ volume: Number(e.target.value) })} /></label>
      </div>
      {err && <small className="error">{err} <button onClick={() => load(true)}>Retry</button></small>}
    </>
  );
}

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
    case 'obsAlert':
      return <AlertEditor a={a} set={set} />;
    case 'tts':
      return <TtsEditor a={a} set={set} />;
    case 'text':
      return (
        <>
          <label>Text source <input value={a.source} placeholder="Source name" onChange={(e) => set({ source: e.target.value })} /></label>
          <label>Text <textarea rows={2} value={a.text} placeholder="${user}" onChange={(e) => set({ text: e.target.value })} /></label>
        </>
      );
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
      <small className="muted">When something happens in your channel, run actions in order. Each trigger lists the variables its text can use. OBS actions need OBS connected (OBS panel).</small>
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
          <label className="check" title="Queued triggers wait for each other, so two alerts never play on top of each other"><input type="checkbox" checked={!!t.queue} onChange={(e) => setT(i, { queue: e.target.checked })} /> Queue (wait for other queued alerts)</label>
          <small className="muted vars">Variables: {varsFor(t.on).map((k) => <code key={k} title={VAR_HELP[k]}>{'${' + k + '}'}</code>)}</small>
          <ActionList actions={t.actions} set={(actions) => setT(i, { actions })} scenes={scenes} />
          <div className="bot-row">
            <label className="check"><input type="checkbox" checked={t.enabled} onChange={(e) => setT(i, { enabled: e.target.checked })} /> On</label>
            <button title="Runs the actions for real (chat messages included) with a fake user called TestUser" onClick={() => attempt(() => queueRun(t, SAMPLE)).then((e) => setMsg({ ...msg, [i]: e || 'Test ran.' }))}>Test</button>
            <button onClick={() => (openItem(`t${triggers.length}`), useTriggers.setState({ triggers: [...triggers, { ...structuredClone(t), name: `${t.name || EVENTS[t.on]} copy` }] }))}>Duplicate</button>
            <button onClick={() => useTriggers.setState({ triggers: triggers.filter((_, j) => j !== i) })}>Delete trigger</button>
          </div>
          {msg[i] && <small className={msg[i] === 'Test ran.' ? 'muted' : 'error'}>{msg[i]}</small>}
        </details>
      ))}
      <div className="bot-row">
        <button onClick={() => (openItem(`t${triggers.length}`), useTriggers.setState({ triggers: [...triggers, newTrigger()] }))}>+ Add trigger</button>
        <select value="" aria-label="Add OBS alert" onChange={(e) => e.target.value && (openItem(`t${triggers.length}`), useTriggers.setState({ triggers: [...triggers, alertTrigger(e.target.value as EventType)] }))}>
          <option value="">+ OBS alert for…</option>
          {Object.entries(EVENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
    </Panel>
  );
}
