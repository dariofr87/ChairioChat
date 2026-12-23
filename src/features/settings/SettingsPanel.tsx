// Settings panel: five tabs from LAYOUT (layout.ts); inputs come from FIELDS in src/settings.ts. No per-setting UI code needed.
import { useState } from 'react';
import { FIELDS, useSettings } from '../../settings';
import { Panel } from '../../Panel';
import { LineIcon } from '../../LineIcon';
import { FontPicker, customFonts } from './FontPicker';
import { BUILTIN_FONTS, fontStack, loadFont } from '../../fonts';
import { LAYOUT, type Row, type Section } from './layout';

type Field = (typeof FIELDS)[number];
const byKey = new Map<string, Field>(FIELDS.map((f) => [f.key, f]));
const set = (key: string, v: unknown) => useSettings.setState({ [key]: v });
/** Choices that depend on other settings (FIELDS only holds the fixed first one). */
const fontOptions = (s: Record<string, unknown>) => [...BUILTIN_FONTS.map((f) => f.name), ...customFonts(String(s.customFonts))];
const DYNAMIC: Record<string, (s: Record<string, unknown>) => string[]> = { overlayFontFamily: fontOptions };

export function SecretInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="secret">
      <input id={id} type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" />
      <button type="button" onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
    </div>
  );
}

/** One setting from FIELDS (label can be shortened by the layout). */
function FieldRow({ f, label, v, off, s }: { f: Field; label: string; v: unknown; off?: boolean; s: Record<string, unknown> }) {
  const id = `set-${f.key}`;
  const extra = DYNAMIC[f.key]?.(s) ?? [];
  if (f.key === 'overlayFontFamily') extra.forEach(loadFont); // so each option previews in its own font
  const input =
    typeof f.def === 'boolean' ? <input id={id} type="checkbox" checked={!!v} onChange={(e) => set(f.key, e.target.checked)} />
    : 'options' in f ? (
      <select id={id} value={String(v)} onChange={(e) => set(f.key, e.target.value)}>
        {[...f.options, ...extra].map((o) => <option key={o} style={extra.includes(o) ? { fontFamily: fontStack(o) } : undefined}>{o}</option>)}
      </select>
    )
    : typeof f.def === 'number' ? <input id={id} type="number" value={Number(v)} onChange={(e) => set(f.key, Number(e.target.value))} />
    : 'color' in f ? <input id={id} type="color" value={String(v)} onChange={(e) => set(f.key, e.target.value)} />
    : 'secret' in f ? <SecretInput id={id} value={String(v)} onChange={(x) => set(f.key, x)} />
    : <input id={id} value={String(v)} onChange={(e) => set(f.key, e.target.value)} />;
  return (
    <div className={`field ${typeof f.def === 'boolean' ? 'check' : 'color' in f ? 'color' : ''} ${off ? 'off' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {input}
      {'help' in f && <small>{f.help}</small>}
    </div>
  );
}

function SectionBox({ sec, s }: { sec: Section; s: Record<string, unknown> }) {
  const colorKeys = sec.rows.flatMap((r) => (typeof r === 'object' && 'colors' in r ? r.colors : []));
  const row = (r: Row, i: number) => {
    const off = !!sec.dep && i > 0 && !s[sec.dep]; // greyed while the section's switch is off
    if (typeof r === 'string' || 'k' in r) {
      const k = typeof r === 'string' ? r : r.k;
      const f = byKey.get(k)!;
      return <FieldRow key={k} f={f} label={typeof r === 'string' ? f.label : r.l} v={s[k]} off={off} s={s} />;
    }
    // On/off switch and its color(s) on one row.
    const id = r.on ? `set-${r.on}` : `set-${r.colors[0]}`;
    return (
      <div key={r.l} className={`field swatch-row ${r.on && !s[r.on] ? 'off' : ''}`}>
        {r.on ? <input id={id} type="checkbox" checked={!!s[r.on]} onChange={(e) => set(r.on!, e.target.checked)} /> : null}
        <label htmlFor={id}>{r.l}</label>
        <span className="swatches">
          {r.colors.map((c) => (
            <input key={c} id={`set-${c}`} type="color" value={String(s[c])} title={byKey.get(c)!.label} aria-label={`${r.l}: ${byKey.get(c)!.label} color`} onChange={(e) => set(c, e.target.value)} />
          ))}
        </span>
      </div>
    );
  };
  return (
    <fieldset>
      <legend>{sec.name}</legend>
      {sec.note && <small className="muted">{sec.note}</small>}
      {sec.rows.map(row)}
      {colorKeys.length > 0 && (
        <button className="reset-colors" onClick={() => colorKeys.forEach((k) => set(k, byKey.get(k)!.def))}>Reset {sec.name.toLowerCase()} colors</button>
      )}
    </fieldset>
  );
}

let lastTab = 'general'; // remembered while the app runs

export function SettingsPanel() {
  const s = useSettings() as unknown as Record<string, unknown>;
  const [tab, setTab] = useState(lastTab);
  const cur = LAYOUT.find((t) => t.id === tab) ?? LAYOUT[0];
  const pick = (id: string) => setTab((lastTab = id));
  return (
    <Panel title="Settings">
      <div className="settings-tabs" role="tablist">
        {LAYOUT.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === cur.id} className={t.id === cur.id ? 'on' : ''} onClick={() => pick(t.id)}>
            <LineIcon d={t.icon} color="currentColor" />
            {t.name}
          </button>
        ))}
      </div>
      {cur.sections.map((sec) => (
        <div key={sec.name}>
          <SectionBox sec={sec} s={s} />
          {sec.font && <FontPicker />}
        </div>
      ))}
    </Panel>
  );
}
