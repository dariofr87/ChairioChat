// Stream panel: YouTube login + your live (or next scheduled) stream's title, category and thumbnail.
// YouTube's API has no "game" field (only a category), so the game is set via a link to YouTube Studio.
import { useEffect, useRef, useState } from 'react';
import { attempt } from '../../Panel';
import { useSettings } from '../../settings';
import { useYouTubeAccount, ytApi, ytLoginStart, ytLoginFinish, type GoogleCode } from './account';

type Broadcast = { id: string; title: string; live: boolean };
type Snippet = { title: string; description?: string; tags?: string[]; categoryId: string; defaultLanguage?: string; defaultAudioLanguage?: string; thumbnails?: Record<string, { url: string }> };

const MAX_THUMB = 2 * 1024 * 1024; // YouTube's limit

export function YouTubeInfo() {
  const hasClient = useSettings((s) => !!s.youtubeClientId.trim() && !!s.youtubeClientSecret.trim());
  const account = useYouTubeAccount((s) => s.account);
  if (!hasClient) return null;
  return account ? <YouTubeStream channel={account.channel} /> : <YouTubeLogin />;
}

function YouTubeLogin() {
  const [code, setCode] = useState<GoogleCode | null>(null);
  const [msg, setMsg] = useState('');
  const cancelled = useRef(false);
  useEffect(() => () => void (cancelled.current = true), []);
  const login = async () => {
    setMsg('');
    cancelled.current = false;
    try {
      const d = await ytLoginStart();
      setCode(d);
      await ytLoginFinish(d, () => cancelled.current);
    } catch (e) {
      if (!cancelled.current) setMsg((e as Error).message);
    }
    setCode(null);
  };
  return (
    <fieldset>
      <legend>YouTube</legend>
      {code ? (
        <>
          <p>Open <a href={code.verification_url} target="_blank" rel="noreferrer">{code.verification_url}</a>, pick your YouTube account and enter:</p>
          <p className="code">{code.user_code}</p>
          <button onClick={() => ((cancelled.current = true), setCode(null))}>Cancel</button>
        </>
      ) : (
        <>
          <span>Log in to change your YouTube title, category and thumbnail.</span>
          <button onClick={login}>Log in to YouTube</button>
        </>
      )}
      {msg && <small className="error">{msg}</small>}
    </fieldset>
  );
}

function YouTubeStream({ channel }: { channel: string }) {
  const [list, setList] = useState<Broadcast[] | null>(null);
  const [id, setId] = useState('');
  const [snippet, setSnippet] = useState<Snippet | null>(null);
  const [title, setTitle] = useState('');
  const [cat, setCat] = useState('');
  const [cats, setCats] = useState<{ id: string; title: string }[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [thumb, setThumb] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');

  const load = () =>
    attempt(async () => {
      const get = (status: string) => ytApi(`liveBroadcasts?part=snippet&broadcastStatus=${status}&broadcastType=all&maxResults=10`);
      const [live, next] = await Promise.all([get('active'), get('upcoming')]);
      const all: Broadcast[] = [
        ...live.items.map((b: any) => ({ id: b.id, title: b.snippet.title, live: true })),
        ...next.items.map((b: any) => ({ id: b.id, title: b.snippet.title, live: false })),
      ];
      setList(all);
      setId((cur) => (all.some((b) => b.id === cur) ? cur : all[0]?.id ?? ''));
    }).then(setMsg);

  useEffect(() => {
    load();
    const region = navigator.language.split('-')[1] ?? 'US';
    ytApi(`videoCategories?part=snippet&regionCode=${region}`)
      .then((d) => setCats(d.items.filter((c: any) => c.snippet.assignable).map((c: any) => ({ id: c.id, title: c.snippet.title }))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setSnippet(null);
    setFile(null);
    if (!id) return;
    ytApi(`videos?part=snippet&id=${id}`)
      .then((d) => {
        const s: Snippet = d.items[0].snippet;
        setSnippet(s);
        setTitle(s.title);
        setCat(s.categoryId);
        setThumb((s.thumbnails?.medium ?? s.thumbnails?.default)?.url ?? '');
      })
      .catch((e) => setMsg(e.message));
  }, [id]);

  const pick = (f: File | undefined) => {
    setMsg('');
    if (!f) return setFile(null);
    if (!/^image\/(jpeg|png)$/.test(f.type)) return setMsg('Thumbnail must be a JPG or PNG.');
    if (f.size > MAX_THUMB) return setMsg('Thumbnail must be under 2 MB.');
    setFile(f);
    setThumb(URL.createObjectURL(f));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snippet) return;
    const t = title.trim();
    if (!t) return setMsg('Title can’t be empty.');
    if (/[<>]/.test(t)) return setMsg('YouTube doesn’t allow < or > in titles.');
    setBusy(true);
    const err = await attempt(async () => {
      if (t !== snippet.title || cat !== snippet.categoryId) {
        // videos.update replaces the whole snippet: send back what we don't change, or it is wiped.
        const { description, tags, defaultLanguage, defaultAudioLanguage } = snippet;
        await ytApi('videos?part=snippet', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, snippet: { title: t, categoryId: cat, description, tags, defaultLanguage, defaultAudioLanguage } }),
        });
        setSnippet({ ...snippet, title: t, categoryId: cat });
        setList((l) => l?.map((b) => (b.id === id ? { ...b, title: t } : b)) ?? l);
      }
      if (file) {
        await ytApi(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${id}&uploadType=media`, {
          method: 'POST',
          headers: { 'Content-Type': file.type },
          body: file,
        });
        setFile(null);
        if (fileInput.current) fileInput.current.value = '';
      }
    });
    setBusy(false);
    setMsg(err || 'Saved on YouTube.');
  };

  const logout = () => useYouTubeAccount.setState({ account: null });

  return (
    <form onSubmit={save}>
      <fieldset>
        <legend>YouTube</legend>
        <div className="bot-row">
          <span>Logged in as <b>{channel}</b></span>
          <button type="button" onClick={logout}>Log out</button>
        </div>
        {list && !list.length && (
          <p className="muted">
            No live or scheduled stream. Go live or schedule one, then <button type="button" className="link" onClick={load}>check again</button>.
          </p>
        )}
        {list && list.length > 1 && (
          <>
            <label htmlFor="yt-broadcast">Stream</label>
            <select id="yt-broadcast" value={id} onChange={(e) => setId(e.target.value)}>
              {list.map((b) => <option key={b.id} value={b.id}>{b.live ? '🔴 ' : ''}{b.title}</option>)}
            </select>
          </>
        )}
        {snippet && (
          <>
            <label htmlFor="yt-title">Title</label>
            <input id="yt-title" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
            <label htmlFor="yt-cat">Category</label>
            <select id="yt-cat" value={cat} onChange={(e) => setCat(e.target.value)}>
              {!cats.some((c) => c.id === cat) && <option value={cat}>Current ({cat})</option>}
              {cats.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
            <small className="muted">
              Game: YouTube’s API can’t set it. <a href={`https://studio.youtube.com/video/${id}/livestreaming`} target="_blank" rel="noreferrer">Set the game in YouTube Studio</a>.
            </small>
            <label htmlFor="yt-thumb">Thumbnail (JPG/PNG, 1280×720, max 2 MB)</label>
            {thumb && <img className="yt-thumb" src={thumb} alt="Current thumbnail" />}
            <input id="yt-thumb" ref={fileInput} type="file" accept="image/jpeg,image/png" onChange={(e) => pick(e.target.files?.[0])} />
            <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </>
        )}
        {msg && <small>{msg}</small>}
      </fieldset>
    </form>
  );
}
