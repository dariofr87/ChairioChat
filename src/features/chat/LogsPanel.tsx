// Chat logs viewer: one day at a time, read from the end in 64 KB chunks ("Load earlier"); search runs in the main process.
// Holds at most MAX lines, so memory stays flat however big the log files get.
import { useEffect, useRef, useState } from 'react';
import { Panel, attempt } from '../../Panel';
import { useSession } from '../../session';
import { logApi, logDay } from './logger';

const MAX = 2000;
type View = { lines: string[]; offset: number };

/** "[18:32:05] name: text" -> time, name and text styled; event lines ("-- ...") muted. */
function LogLine({ line, day }: { line: string; day?: string }) {
  const m = /^\[(\d\d:\d\d:\d\d)\] (.*)$/.exec(line);
  if (!m) return <div className="log-line">{line}</div>;
  const rest = m[2];
  const ev = rest.startsWith('-- ');
  const who = ev ? null : /^((?:\[\w+\] )?(?:\* )?[^\s:]+)(:? )(.*)$/.exec(rest);
  return (
    <div className={`log-line ${ev ? 'ev' : ''}`}>
      <time>{day ? `${day} ` : ''}{m[1]}</time>
      {who ? <><b>{who[1]}</b>{who[2]}{who[3]}</> : ev ? rest.slice(3) : rest}
    </div>
  );
}

export function LogsPanel() {
  const api = logApi();
  const current = useSession((s) => s.channel);
  const [list, setList] = useState<Record<string, string[]>>({});
  const [chan, setChan] = useState(current);
  const [day, setDay] = useState(logDay(Date.now()));
  const [view, setView] = useState<View | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<{ day: string; line: string }[] | null>(null);
  const [err, setErr] = useState('');
  const [n, reload] = useState(0);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => void api?.list().then(setList), []);
  useEffect(() => {
    if (!api || !chan) return;
    setView(null);
    api.read(chan, day).then((v) => (setView(v), requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'end' }))), (e) => setErr(String(e))); // newest at the bottom, in view
  }, [chan, day, n]);

  if (!api) return <Panel title="Chat logs"><p className="muted">Chat logs are saved by the desktop app only.</p></Panel>;
  const days = list[chan] ?? [];
  const earlier = () =>
    view && api.read(chan, day, view.offset).then((r) => setView({ lines: [...r.lines, ...view.lines].slice(0, MAX), offset: r.offset }));
  const search = () => attempt(async () => setHits(q.trim() ? await api.search(chan, q) : null)).then(setErr);

  return (
    <Panel title="Chat logs">
      <div className="row-buttons">
        <select aria-label="Channel" value={chan} onChange={(e) => (setChan(e.target.value), setHits(null))}>
          {[...new Set([current, ...Object.keys(list)])].filter(Boolean).map((c) => <option key={c}>{c}</option>)}
        </select>
        <select aria-label="Day" value={day} onChange={(e) => (setDay(e.target.value), setHits(null))}>
          {[...new Set([logDay(Date.now()), ...days])].map((d) => <option key={d}>{d}</option>)}
        </select>
        <button onClick={() => reload(n + 1)} title="Reload (the view doesn't update by itself)">↻</button>
        <button onClick={() => api.open()} title="Open the logs folder">Folder</button>
      </div>
      <form className="row-buttons" onSubmit={(e) => (e.preventDefault(), search())}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search all days (name or words)" aria-label="Search logs" />
        <button type="submit">Search</button>
        {hits && <button type="button" onClick={() => (setHits(null), setQ(''))}>Clear</button>}
      </form>
      {err && <p className="error">{err}</p>}
      <div className="log-view">
        {hits ? (
          <>
            <small className="muted">{hits.length >= 300 ? 'First 300 matches, newest days first' : `${hits.length} matches`}</small>
            {hits.map((h, i) => <LogLine key={i} line={h.line} day={h.day} />)}
          </>
        ) : !view ? <p className="muted">Loading…</p>
        : !view.lines.length ? <p className="muted">Nothing logged for {chan} on {day}.</p>
        : (
          <>
            {view.offset > 0 && <button className="load-earlier" onClick={earlier}>Load earlier</button>}
            {view.lines.map((l, i) => <LogLine key={view.offset + ':' + i} line={l} />)}
          </>
        )}
      </div>
      <div ref={end} />
    </Panel>
  );
}
