// TTS Monster: text -> voice audio (POST api.console.tts.monster/generate), played in ChatDeck one message at a time.
import { useSettings } from '../../settings';

const API = 'https://api.console.tts.monster';
export type Voice = { id: string; name: string };

async function post(path: string, body?: object) {
  const key = useSettings.getState().ttsMonsterKey;
  if (!key) throw new Error('Add your TTS Monster API key in Settings → TTS Monster.');
  const r = await fetch(API + path, { method: 'POST', headers: { Authorization: key, 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  if (!r.ok) throw new Error(`TTS Monster: ${r.status === 401 || r.status === 403 ? 'API key not accepted' : `error ${r.status}`}`);
  return r.json();
}

let cached: Promise<Voice[]> | null = null;
/** Your voices (public + custom). The response shape isn't verified, so a few field names are tried. */
export function voices(fresh = false): Promise<Voice[]> {
  if (fresh || !cached) {
    cached = post('/voices').then((d) =>
      [...(Array.isArray(d) ? d : []), ...(d.voices ?? []), ...(d.customVoices ?? d.custom_voices ?? [])]
        .map((v: any) => ({ id: String(v.voice_id ?? v.id ?? ''), name: String(v.name ?? v.voice_id ?? v.id) }))
        .filter((v) => v.id),
    );
    cached.catch(() => (cached = null));
  }
  return cached;
}

let line: Promise<unknown> = Promise.resolve(); // one voice at a time, never on top of each other

/** Speaks text; resolves when it has finished playing. */
export function speak(text: string, voiceId: string, volume = 100): Promise<void> {
  const run = line.then(async () => {
    if (!voiceId) throw new Error('Pick a TTS Monster voice.');
    const message = text.trim().slice(0, 500); // the API reads 500 characters at most
    if (!message) return;
    const d = await post('/generate', { voice_id: voiceId, message });
    if (!d.url) throw new Error('TTS Monster sent no audio.');
    const audio = new Audio(d.url);
    audio.volume = Math.min(1, Math.max(0, volume / 100));
    await new Promise<void>((ok, fail) => {
      audio.onended = () => ok();
      audio.onerror = () => fail(new Error('Could not play the TTS Monster audio.'));
      audio.play().catch(fail);
    });
  });
  line = run.catch(() => {});
  return run;
}
