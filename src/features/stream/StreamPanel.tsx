// Stream panel: viewers/uptime, top chatters, clip button; for the broadcaster also title/category and ads; YouTube title/category/thumbnail.
import { useEffect, useState } from 'react';
import { Panel, attempt } from '../../Panel';
import { useSession } from '../../session';
import { helix } from '../../twitch/helix';
import { run } from '../chat/commands';
import { titleNotice, knownTitle } from './title';
import { useStats, refreshLive, topChatters, runAd, snoozeAd } from './stats';
import { YouTubeInfo } from '../youtube/YouTubeInfo';

const duration = (ms: number) => `${Math.floor(ms / 3.6e6)}h ${Math.floor(ms / 6e4) % 60}m`;

export function StreamPanel() {
  const auth = useSession((s) => s.auth);
  const roomId = useSession((s) => s.roomId);
  const { counts, live } = useStats();
  const [now, setNow] = useState(Date.now());
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!auth || !roomId) return;
    attempt(() => refreshLive(roomId)).then(setErr); // App refreshes every minute; this shows errors here
    const c = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(c);
  }, [auth?.userId, roomId]);

  const broadcaster = !!auth && auth.userId === roomId;
  return (
    <Panel title="Stream">
      {err && <p className="error">{err}</p>}
      <fieldset>
        <legend>Live</legend>
        {!auth ? <p className="muted">Log in to see viewers and uptime.</p>
          : live ? <p><b>{live.viewers}</b> viewers · live for {duration(now - live.startedAt)} · {live.game}</p>
          : <p className="muted">Offline</p>}
        {auth && <button onClick={() => run('/clip')}>Create clip</button>}
      </fieldset>
      <fieldset>
        <legend>Top chatters since you joined</legend>
        <ol className="top">
          {topChatters(counts).map((c) => <li key={c.name}>{c.name} <span className="muted">{c.n}</span></li>)}
        </ol>
      </fieldset>
      {broadcaster && <ChannelInfo id={roomId!} />}
      {broadcaster && <Ads id={roomId!} />}
      <YouTubeInfo />
    </Panel>
  );
}

function ChannelInfo({ id }: { id: string }) {
  const [title, setTitle] = useState('');
  const [cat, setCat] = useState('');
  const [current, setCurrent] = useState({ id: '', name: '' });
  const [options, setOptions] = useState<{ id: string; name: string }[]>([]);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    helix(`/channels?broadcaster_id=${id}`)
      .then((d) => {
        const c = d.data[0];
        setTitle(c.title);
        setCat(c.game_name);
        setCurrent({ id: c.game_id, name: c.game_name });
        knownTitle(c.title, c.game_name);
      })
      .catch((e) => setMsg(e.message));
  }, [id]);

  useEffect(() => {
    if (!cat || cat === current.name) return;
    const t = setTimeout(() => helix(`/search/categories?first=8&query=${encodeURIComponent(cat)}`).then((d) => setOptions(d.data), () => {}), 300);
    return () => clearTimeout(t);
  }, [cat]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const gameId = cat === current.name ? current.id : options.find((o) => o.name.toLowerCase() === cat.toLowerCase())?.id;
    if (cat && !gameId) return setMsg('Pick a category from the list.');
    const err = await attempt(() => helix(`/channels?broadcaster_id=${id}`, { method: 'PATCH', body: { title, ...(gameId ? { game_id: gameId } : {}) } }));
    if (!err) {
      setCurrent({ id: gameId ?? '', name: cat });
      titleNotice(title, cat);
    }
    setMsg(err || 'Saved.');
  };

  return (
    <form onSubmit={save}>
      <fieldset>
        <legend>Title and category</legend>
        <label htmlFor="stream-title">Title</label>
        <input id="stream-title" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="stream-cat">Category</label>
        <input id="stream-cat" list="stream-cats" value={cat} onChange={(e) => setCat(e.target.value)} />
        <datalist id="stream-cats">{options.map((o) => <option key={o.id} value={o.name} />)}</datalist>
        <button className="primary">Save</button>
        {msg && <small>{msg}</small>}
      </fieldset>
    </form>
  );
}

function Ads({ id }: { id: string }) {
  const ad = useStats((s) => s.ads);
  const [msg, setMsg] = useState('');
  const act = (f: () => Promise<unknown>) => attempt(f).then(setMsg);
  return (
    <fieldset>
      <legend>Ads</legend>
      {msg && <small>{msg}</small>}
      {ad && (ad.next > Date.now() ? <p>Next ad in {Math.round((ad.next - Date.now()) / 60000)} min</p> : <p className="muted">No ad scheduled</p>)}
      <div className="row-buttons">
        <button onClick={() => attempt(async () => setMsg(await runAd(id))).then((e) => e && setMsg(e))}>Run 90s ad</button>
        {ad && <button disabled={!ad.snoozes} onClick={() => act(() => snoozeAd(id))}>Snooze 5 min ({ad.snoozes} left)</button>}
      </div>
    </fieldset>
  );
}
