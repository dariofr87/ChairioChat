// OBS panel: connect, switch scenes, show/hide sources in the current scene.
import { useState } from 'react';
import { Panel, attempt } from '../../Panel';
import { useSettings } from '../../settings';
import { useObs, obsConnect, obsDisconnect, setScene, setItem } from './obs';

export function ObsPanel() {
  const { status, error, scenes, current, items } = useObs();
  const [err, setErr] = useState('');
  const act = (f: () => Promise<unknown>) => attempt(f).then(setErr);
  const connect = () => {
    const s = useSettings.getState();
    obsConnect(s.obsUrl, s.obsPassword);
  };

  return (
    <Panel title="OBS">
      <fieldset>
        <legend>Connection</legend>
        <p className="muted">In OBS: Tools → WebSocket Server Settings → enable. Put the password in Settings → OBS.</p>
        {status === 'on' ? <button onClick={obsDisconnect}>Disconnect</button> : <button className="primary" disabled={status === 'connecting'} onClick={connect}>{status === 'connecting' ? 'Connecting…' : 'Connect to OBS'}</button>}
        {(error || err) && <p className="error">{error || err}</p>}
      </fieldset>
      {status === 'on' && (
        <>
          <fieldset>
            <legend>Scenes</legend>
            <div className="chips">
              {scenes.map((s) => <button key={s} className={s === current ? 'primary' : ''} onClick={() => act(() => setScene(s))}>{s}</button>)}
            </div>
          </fieldset>
          <fieldset>
            <legend>Sources in “{current}”</legend>
            {items.map((i) => (
              <div key={i.id} className="field check">
                <label htmlFor={`src-${i.id}`}>{i.name}</label>
                <input id={`src-${i.id}`} type="checkbox" checked={i.enabled} onChange={(e) => act(() => setItem(i.id, e.target.checked))} />
              </div>
            ))}
          </fieldset>
        </>
      )}
    </Panel>
  );
}
