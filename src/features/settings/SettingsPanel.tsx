// Settings panel generated from FIELDS in src/settings.ts. No per-setting UI code needed.
import { FIELDS, useSettings } from '../../settings';
import { Panel } from '../../Panel';

export function SettingsPanel() {
  const s = useSettings() as Record<string, string | number | boolean>;
  const sections = [...new Set(FIELDS.map((f) => f.section))];
  const set = (key: string, v: unknown) => useSettings.setState({ [key]: v });

  return (
    <Panel title="Settings">
      {sections.map((sec) => (
        <fieldset key={sec}>
          <legend>{sec}</legend>
          {FIELDS.filter((f) => f.section === sec).map((f) => {
            const id = `set-${f.key}`;
            const v = s[f.key];
            const input =
              typeof f.def === 'boolean' ? <input id={id} type="checkbox" checked={!!v} onChange={(e) => set(f.key, e.target.checked)} />
              : 'options' in f ? (
                <select id={id} value={String(v)} onChange={(e) => set(f.key, e.target.value)}>
                  {f.options.map((o) => <option key={o}>{o}</option>)}
                </select>
              )
              : typeof f.def === 'number' ? <input id={id} type="number" value={Number(v)} onChange={(e) => set(f.key, Number(e.target.value))} />
              : <input id={id} type={'secret' in f ? 'password' : 'text'} value={String(v)} onChange={(e) => set(f.key, e.target.value)} />;
            return (
              <div key={f.key} className={`field ${typeof f.def === 'boolean' ? 'check' : ''}`}>
                <label htmlFor={id}>{f.label}</label>
                {input}
                {'help' in f && <small>{f.help}</small>}
              </div>
            );
          })}
        </fieldset>
      ))}
    </Panel>
  );
}
