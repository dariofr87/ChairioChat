// StreamElements-style $(service ...) in bot replies: $(weather place) via Open-Meteo (free, no account), $(count x) / $(getcount x) counters.
import { counterVar } from './counters';
const cache = new Map<string, { at: number; text: string }>(); // place -> reply, 10 minutes

const WMO: Record<number, string> = {
  0: '☀️ clear', 1: '🌤️ mostly clear', 2: '⛅ partly cloudy', 3: '☁️ overcast', 45: '🌫️ fog', 48: '🌫️ fog',
  51: '🌦️ light drizzle', 53: '🌦️ drizzle', 55: '🌦️ heavy drizzle', 56: '🌧️ freezing drizzle', 57: '🌧️ freezing drizzle',
  61: '🌧️ light rain', 63: '🌧️ rain', 65: '🌧️ heavy rain', 66: '🌧️ freezing rain', 67: '🌧️ freezing rain',
  71: '🌨️ light snow', 73: '🌨️ snow', 75: '❄️ heavy snow', 77: '🌨️ snow grains', 80: '🌦️ light showers', 81: '🌦️ showers', 82: '⛈️ heavy showers',
  85: '🌨️ snow showers', 86: '🌨️ heavy snow showers', 95: '⛈️ thunderstorm', 96: '⛈️ thunderstorm with hail', 99: '⛈️ thunderstorm with hail',
};

/** "London" -> "London, United Kingdom: 🌧️ light rain, 12°C (54°F), wind 14 km/h, humidity 80%". */
export async function weather(place: string): Promise<string> {
  const q = place.trim();
  if (!q) return 'Tell me a place, e.g. !weather London';
  const hit = cache.get(q.toLowerCase());
  if (hit && Date.now() - hit.at < 600_000) return hit.text;
  const get = async (url: string) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  const geo = (await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1`)).results?.[0];
  if (!geo) return `I can't find a place called ${q}.`;
  const c = (await get(`https://api.open-meteo.com/v1/forecast?latitude=${geo.latitude}&longitude=${geo.longitude}&current=temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m`)).current;
  const t = Math.round(c.temperature_2m);
  const text = `${[geo.name, geo.country].filter(Boolean).join(', ')}: ${WMO[c.weather_code] ?? 'weather'}, ${t}°C (${Math.round((c.temperature_2m * 9) / 5 + 32)}°F), wind ${Math.round(c.wind_speed_10m)} km/h, humidity ${Math.round(c.relative_humidity_2m)}%`;
  cache.set(q.toLowerCase(), { at: Date.now(), text });
  return text;
}

const SERVICES: Record<string, (arg: string) => Promise<string>> = {
  weather,
  count: async (a) => counterVar(`count ${a}`) ?? '0',
  getcount: async (a) => counterVar(`getcount ${a}`) ?? '0',
};
export const SERVICE_NAMES = Object.keys(SERVICES);

/** Replaces each $(name arg) the bot knows with its result. A failing service says so instead of breaking the reply. */
export async function resolveServices(text: string): Promise<string> {
  const found = [...text.matchAll(/\$\((\w+)\s*([^)]*)\)/g)].filter((m) => SERVICES[m[1].toLowerCase()]);
  if (!found.length) return text;
  const results = await Promise.all(found.map((m) => SERVICES[m[1].toLowerCase()](m[2]).catch(() => `${m[1]} is unavailable right now`)));
  let i = 0;
  return text.replace(/\$\((\w+)\s*([^)]*)\)/g, (all, name) => (SERVICES[name.toLowerCase()] ? results[i++] : all));
}
