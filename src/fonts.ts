// Chat fonts: built-in list + loader (Google Fonts link, or a font installed on the PC). Shared by the app and overlays.
export const BUILTIN_FONTS: { name: string; axis?: string }[] = [
  { name: 'System UI' },
  { name: 'Inter', axis: 'wght@300..800' },
  { name: 'Roboto', axis: 'wght@300..800' },
  { name: 'Nunito', axis: 'wght@300..800' },
  { name: 'Poppins', axis: 'wght@300;400;500;600;700;800' },
  { name: 'Montserrat', axis: 'wght@300..800' },
  { name: 'Lexend', axis: 'wght@300..800' },
  { name: 'Fredoka', axis: 'wght@300..700' },
  { name: 'Atkinson Hyperlegible', axis: 'wght@400;700' },
  { name: 'JetBrains Mono', axis: 'wght@300..800' },
];
export const WEIGHTS = ['300', '400', '500', '600', '700', '800'];

export const fontStack = (name: string) => (name === 'System UI' ? "system-ui, 'Segoe UI', sans-serif" : `'${name}', system-ui, sans-serif`);

const loaded = new Set<string>();
/** Adds the Google Fonts stylesheet once. Unknown names just fail to load, so installed fonts still work. */
export function loadFont(name: string) {
  if (name === 'System UI' || loaded.has(name)) return;
  loaded.add(name);
  const axis = BUILTIN_FONTS.find((f) => f.name === name)?.axis;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}${axis ? `:${axis}` : ''}&display=swap`;
  document.head.append(link);
}
