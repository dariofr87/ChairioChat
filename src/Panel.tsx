// Side panel frame shared by Settings, Stream and Polls.
import type { ReactNode } from 'react';
import { useSession } from './session';

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="panel">
      <header>
        <h2>{title}</h2>
        <button onClick={() => useSession.setState({ panel: null })}>Close</button>
      </header>
      {children}
    </aside>
  );
}

/** Runs an async action and returns its error message (or '') for display. */
export const attempt = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
