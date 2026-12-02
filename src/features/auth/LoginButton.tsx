// Log in / log out. Login shows a code to enter at twitch.tv/activate (Device Code Flow).
import { useRef, useState } from 'react';
import { useSession } from '../../session';
import { startLogin, finishLogin, type DeviceCode } from '../../twitch/auth';
import { join } from '../chat/connection';
import { useSettings } from '../../settings';

export function LoginButton() {
  const auth = useSession((s) => s.auth);
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [error, setError] = useState('');
  const cancelled = useRef(false);

  const login = async () => {
    setError('');
    cancelled.current = false;
    try {
      const d = await startLogin();
      setCode(d);
      await finishLogin(d, () => cancelled.current);
      join(useSettings.getState().channel || useSession.getState().auth!.login);
    } catch (e) {
      if (!cancelled.current) setError((e as Error).message);
    }
    setCode(null);
  };

  if (auth)
    return (
      <button onClick={() => { useSession.setState({ auth: null }); join(useSession.getState().channel); }}>
        Log out {auth.login}
      </button>
    );

  return (
    <>
      <button className="primary" onClick={login}>Log in with Twitch</button>
      {(code || error) && (
        <div className="modal">
          {code ? (
            <>
              <p>Open <a href={code.verification_uri} target="_blank" rel="noreferrer">{code.verification_uri}</a> and enter:</p>
              <p className="code">{code.user_code}</p>
              <p>Waiting for you to approve…</p>
              <button onClick={() => { cancelled.current = true; setCode(null); }}>Cancel</button>
            </>
          ) : (
            <>
              <p>{error}</p>
              <button onClick={() => setError('')}>OK</button>
            </>
          )}
        </div>
      )}
    </>
  );
}
