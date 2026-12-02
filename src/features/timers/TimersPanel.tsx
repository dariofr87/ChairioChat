// Timers panel: count-up timer and a countdown, both shown on the timer overlay.
import { useEffect, useState } from 'react';
import { Panel } from '../../Panel';
import { useTimers, elapsed, timerStart, timerPause, timerReset, startCountdown, stopCountdown, clock } from './timers';

export function TimersPanel() {
  const { timer, countdown } = useTimers();
  const [, tick] = useState(0);
  const [mins, setMins] = useState(5);
  const [label, setLabel] = useState('Starting soon');
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, []);

  return (
    <Panel title="Timers">
      <fieldset>
        <legend>Timer</legend>
        <p className="big-clock">{clock(elapsed(timer))}</p>
        <div className="row-buttons">
          {timer.start ? <button onClick={timerPause}>Pause</button> : <button className="primary" onClick={timerStart}>Start</button>}
          <button onClick={timerReset}>Reset</button>
        </div>
      </fieldset>
      <fieldset>
        <legend>Countdown</legend>
        {countdown.end ? (
          <>
            <p className="big-clock">{clock(countdown.end - Date.now())}</p>
            <p className="muted">{countdown.label}</p>
            <button onClick={stopCountdown}>Stop</button>
          </>
        ) : (
          <form onSubmit={(e) => (e.preventDefault(), startCountdown(mins, label))} className="create">
            <label htmlFor="cd-label">Label</label>
            <input id="cd-label" value={label} onChange={(e) => setLabel(e.target.value)} />
            <label htmlFor="cd-mins">Minutes</label>
            <input id="cd-mins" type="number" min={0.5} step={0.5} value={mins} onChange={(e) => setMins(Number(e.target.value))} />
            <button className="primary">Start countdown</button>
          </form>
        )}
      </fieldset>
    </Panel>
  );
}
