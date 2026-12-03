// Chat font picker: built-in + your own fonts, weight, live preview. Applies to the app chat and the chat overlay.
import { useEffect, useState } from 'react';
import { useSettings } from '../../settings';
import { BUILTIN_FONTS, WEIGHTS, fontStack, loadFont } from '../../fonts';

const WEIGHT_NAMES: Record<string, string> = { '300': 'Light', '400': 'Regular', '500': 'Medium', '600': 'Semibold', '700': 'Bold', '800': 'Extra bold' };
export const customFonts = (s: string) => s.split(',').map((f) => f.trim()).filter(Boolean);

export function FontPicker() {
  const { fontFamily, fontWeight, customFonts: custom } = useSettings();
  const [name, setName] = useState('');
  const mine = customFonts(custom);
  const all = [...BUILTIN_FONTS.map((f) => f.name), ...mine];
  useEffect(() => all.forEach(loadFont), [custom]);

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (n && !all.includes(n)) useSettings.setState({ customFonts: [...mine, n].join(', '), fontFamily: n });
    setName('');
  };

  return (
    <fieldset>
      <legend>Chat font</legend>
      <label htmlFor="set-font">Font</label>
      <select id="set-font" value={fontFamily} onChange={(e) => useSettings.setState({ fontFamily: e.target.value })}>
        {all.map((f) => <option key={f} value={f} style={{ fontFamily: fontStack(f) }}>{f}</option>)}
      </select>
      <label htmlFor="set-weight">Weight</label>
      <select id="set-weight" value={fontWeight} onChange={(e) => useSettings.setState({ fontWeight: e.target.value })}>
        {WEIGHTS.map((w) => <option key={w} value={w}>{w} · {WEIGHT_NAMES[w]}</option>)}
      </select>
      <p className="font-preview" style={{ fontFamily: fontStack(fontFamily), fontWeight: Number(fontWeight) }}>
        <b>pixel_wren</b>: that clutch was insane, GG 1234567890
      </p>
      <form className="add-font" onSubmit={add}>
        <input id="set-add-font" value={name} onChange={(e) => setName(e.target.value)} placeholder="Font name, e.g. Comfortaa" aria-label="Font to add" />
        <button>Add font</button>
      </form>
      <small>Any font from fonts.google.com (type its exact name), or a font installed on your PC.</small>
      {mine.length > 0 && (
        <div className="chips">
          {mine.map((f) => (
            <span key={f} className="font-chip">
              {f}
              <button aria-label={`Remove ${f}`} onClick={() => useSettings.setState({ customFonts: mine.filter((x) => x !== f).join(', '), ...(fontFamily === f ? { fontFamily: 'System UI' } : {}) })}>×</button>
            </span>
          ))}
        </div>
      )}
    </fieldset>
  );
}
