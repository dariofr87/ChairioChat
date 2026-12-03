// Settings panel generated from FIELDS in src/settings.ts. No per-setting UI code needed (fonts have their own picker).
import { useState } from 'react';
import { FIELDS, useSettings } from '../../settings';
import { Panel } from '../../Panel';
import { FontPicker } from './FontPicker';

function SecretInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="secret">
      <input id={id} type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" />
      <button type="button" onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
    </div>
  );
}

export function SettingsPanel() {
  const s = useSettings() as Record<string, string | number | boolean>;
  const fields = FIELDS.filter((f) => !('hidden' in f));
  const sections = [...new Set(fields.map((f) => f.section))];
  const set = (key: string, v: unknown) => useSettings.setState({ [key]: v });

  return (
    <Panel title="Settings">
      {sections.map((sec) => (
        <div key={sec}>
          <fieldset>
            <legend>{sec}</legend>
            {fields.filter((f) => f.section === sec).map((f) => {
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
                : 'color' in f ? <input id={id} type="color" value={String(v)} onChange={(e) => set(f.key, e.target.value)} />
                : 'secret' in f ? <SecretInput id={id} value={String(v)} onChange={(x) => set(f.key, x)} />
                : <input id={id} value={String(v)} onChange={(e) => set(f.key, e.target.value)} />;
              return (
                <div key={f.key} className={`field ${typeof f.def === 'boolean' ? 'check' : 'color' in f ? 'color' : ''}`}>
                  <label htmlFor={id}>{f.label}</label>
                  {input}
                  {'help' in f && <small>{f.help}</small>}
                </div>
              );
            })}
          </fieldset>
          {sec === 'Look' && <FontPicker />}
          {sec.endsWith(' colors') && (
            <button onClick={() => fields.forEach((f) => f.section === sec && set(f.key, f.def))}>Reset {sec.toLowerCase()}</button>
          )}
        </div>
      ))}
    </Panel>
  );
}
