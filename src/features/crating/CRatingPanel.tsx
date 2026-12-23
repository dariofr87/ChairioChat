// cRating panel: race bets (iRacing status, open/lock/settle/void), leaderboard + adjust, rewards, earning and betting
// settings, chat command names, bot message styles, recent activity with undo, backup export/import.
import { useEffect, useRef, useState } from 'react';
import { Panel } from '../../Panel';
import { loadError, useCRating, fmt, ranking, change, undo, exportData, importData, websiteData, type Config, type Reward } from './crating';
import { markets, pools, finishOutcome, crashOutcome, incidentOutcome, winsText, type Market } from './bets';
import { startRound, lockNow, settleNow, voidNow, undoNow, redoNow, repriceNow, gridLine, useOverlayDemo } from './run';
import { DEMO_STAGES, type DemoStage } from './betsOverlay';
import { oddsText, formOf, halfLine } from './odds';
import { useIracing, iracingAvailable } from '../iracing/iracing';
import { STATE_NAMES } from '../iracing/irsdk';
import { TEXTS, STYLES, template, fill } from './texts';
import { useSession } from '../../session';
import { useSettings } from '../../settings';
import { SecretInput } from '../settings/SettingsPanel';
import { useWebsite, uploadLeaderboard, uploadPage, uploadReady, pageUrl } from './website';

const setConfig = (c: Partial<Config>) => useCRating.setState((s) => ({ config: { ...s.config, ...c } }));

export function CRatingPanel() {
  const config = useCRating((s) => s.config);
  const demo = useSession((s) => s.demo);
  return (
    <Panel title="cRating & race bets">
      {demo && <p className="muted">Demo: bets and balances here are pretend and are not saved.</p>}
      {loadError && <p style={{ color: 'var(--danger)' }}>Saved balances could not be loaded ({loadError}). Nothing is saved this session, so they are not overwritten. Tell Claude.</p>}
      <label className="switch-row">
        <input type="checkbox" checked={config.enabled} onChange={(e) => setConfig({ enabled: e.target.checked })} /> cRating on (your channel only)
      </label>
      <RaceBets />
      <Leaderboard />
      <Rewards />
      <Settings />
      <BotTexts />
      <Activity />
      <Website />
      <Backup />
    </Panel>
  );
}

function SimStatus() {
  const sim = useIracing();
  const want = useCRating((s) => s.config.iracing);
  if (!want) return <small className="muted">iRacing link is off (Settings below).</small>;
  if (sim.source === 'none') return <small className="muted">{iracingAvailable() ? 'Starting iRacing link…' : 'iRacing link needs the desktop app on Windows, with iRacing on the same PC.'}</small>;
  if (!sim.connected) return <small className="muted">iRacing not running (or not in a session).</small>;
  return (
    <small>
      {sim.source === 'demo' ? 'Demo race' : `iRacing: ${sim.driver}`} · {sim.sessionType} · {STATE_NAMES[sim.state] ?? '—'}
      {sim.position > 0 && ` · P${sim.position}/${sim.fieldSize}`} · {sim.incidents}x · lap {sim.lap}
      {sim.finished && ' · finished'}{sim.out && ` · out (${sim.outReason})`}
    </small>
  );
}

/** Sends sample numbers to the real bets overlay so you can place and size it in OBS without a race. */
function OverlayTest() {
  const stage = useOverlayDemo((s) => s.stage);
  return (
    <label>
      Test the overlay (sample numbers on your OBS bets source; viewers see it if you're live)
      <select value={stage} onChange={(e) => useOverlayDemo.setState({ stage: e.target.value as DemoStage | '' })}>
        <option value="">Off: show the real bets</option>
        {Object.entries(DEMO_STAGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </label>
  );
}

function RaceBets() {
  const { round, last, config } = useCRating();
  const sim = useIracing();
  const [pick, setPick] = useState<Partial<Record<Market['id'], string>>>({});
  const [start, setStart] = useState('');
  const p = round ? pools(round) : {};
  // Settle picks default to the suggested result when it's waiting for you, else what the sim says right now.
  const guess = (m: Market['id']) =>
    pick[m] ??
    (round?.pending ? round.pending.result[m] ?? '' : sim.connected
      ? m === 'finish' ? finishOutcome(sim.position, sim.out) : m === 'crash' ? crashOutcome(sim.out || sim.meatball) : incidentOutcome(sim.incidents, round?.line ?? halfLine(config.incidentLine))
      : '');
  return (
    <fieldset>
      <legend>Race bets</legend>
      <label className="switch-row">
        <input
          type="checkbox"
          checked={config.bets}
          onChange={(e) => {
            const on = e.target.checked;
            if (!on && round && !round.restored && !confirm('Bets are open. Turn race bets off and refund every bet?')) return;
            if (!on && round && !round.restored) voidNow('race bets turned off');
            setConfig({ bets: on });
          }}
        />{' '}
        Race bets on (off: no bets open, and !{config.cmd.bet} is left to other bots)
      </label>
      {config.bets && <SimStatus />}
      <OverlayTest />
      {!config.bets && !round ? null : !round ? (
        <>
          <p className="muted">{config.autoRounds ? 'No bets open. They open by themselves when you grid up for a race.' : 'No bets open.'}</p>
          <button className="primary" onClick={() => startRound()}>Open bets now</button>
        </>
      ) : (
        <>
          <p>
            <b>{round.state === 'open' ? 'Bets open' : 'Bets locked'}</b> · {fmt(round.bets.reduce((a, b) => a + b.amount, 0))} from{' '}
            {new Set(round.bets.map((b) => b.login)).size} viewers
            {gridLine() && <><br /><small className="muted">{gridLine()}</small></>}
            <br />
            <small className="muted">
              {round.info?.seriesRaces ? `${round.info.seriesRaces} race${round.info.seriesRaces > 1 ? 's' : ''} in this series${round.info.seriesRaces < 10 ? ' + your others' : ''}` : round.info?.series ? 'Your races (none in this series yet)' : 'Your races'}
              : form {(round.info?.form ?? 0) >= 0 ? '+' : ''}{(round.info?.form ?? 0).toFixed(2)} · crash {Math.round((round.info?.crash ?? round.info?.dnf ?? 0) * 100)}% · incident line {round.line}x
            </small>
          </p>
          {round.state === 'open' && round.green && <CloseCountdown green={round.green} />}
          {round.state === 'open' && !round.green && (
            <div className="row-buttons">
              <label>
                Your grid slot
                <input type="number" min={1} max={99} value={start} placeholder={String(round.info?.start || '')} onChange={(e) => setStart(e.target.value)} />
              </label>
              <button onClick={() => (repriceNow(Number(start) || undefined), setStart(''))}>Update odds</button>
            </div>
          )}
          {markets(round.line).map((m) => (
            <div key={m.id} className="bet-market">
              <small className="muted">{m.title}</small>
              <div className="chips">
                {m.outcomes.filter((o) => round.odds?.[o.code] || p[o.code]).map((o) => (
                  <span key={o.code} className={`chip ${p[o.code] ? 'on' : ''}`} title={o.label}>
                    {o.code} <b>{oddsText(round.odds?.[o.code] ?? 0)}</b> {p[o.code] ? `· ${fmt(p[o.code].cr)} · ${p[o.code].n}` : ''}
                  </span>
                ))}
              </div>
              {round.state === 'locked' && (
                <select aria-label={`Result: ${m.title}`} value={guess(m.id)} onChange={(e) => setPick({ ...pick, [m.id]: e.target.value })}>
                  <option value="">Refund this market</option>
                  {m.outcomes.map((o) => <option key={o.code} value={o.code}>{o.code}: {o.label}</option>)}
                  {m.id !== 'incidents' && <option value="none">{m.id === 'crash' ? 'No crash' : 'Did not finish (no finish pick wins)'}</option>}
                </select>
              )}
            </div>
          ))}
          <div className="row-buttons">
            {round.state === 'open' && <button className="primary" onClick={lockNow}>Lock now</button>}
            {round.state === 'locked' && (
              <button
                className="primary"
                onClick={() => {
                  const result = { finish: guess('finish') || undefined, crash: guess('crash') || undefined, incidents: guess('incidents') || undefined };
                  const pd = round.pending;
                  // the suggested result as it was: its text and race record; changed by you: settled by hand
                  const same = pd && (['finish', 'crash', 'incidents'] as const).every((k) => (result[k] ?? '') === (pd.result[k] ?? ''));
                  settleNow(result, same ? pd.text : 'Settled by hand', same ? pd.race : undefined);
                  setPick({});
                }}
              >
                {round.pending ? 'Pay this result' : 'Settle'}
              </button>
            )}
            <button onClick={() => confirm('Refund every bet in this round?') && voidNow('cancelled')}>Void & refund</button>
          </div>
          {round.pending && (
            <p className="error">
              ⚠️ Check the result before bets pay out: {round.pending.why}. Suggested: <b>{round.pending.text}</b>. Fix the picks above if needed, then press Pay this result. Official results from iRacing settle it by themselves if they arrive first.
            </p>
          )}
          {round.state === 'open' && round.boost && <small>⭐ Boosted odds: +{config.earlyBonus} on every pick until your first flying lap</small>}
          {round.state === 'open' && !round.green && config.autoRounds && <small className="muted">Stays open until {config.closeAfter} min after the green flag; odds follow your live position meanwhile.</small>}
          {round.state === 'locked' && config.autoRounds && !round.restored && !round.pending && <small className="muted">Pays out by itself once iRacing's results count your finish and agree with live timing (official results always win); otherwise it asks you.</small>}
          {round.restored && <small className="muted">Brought back by Undo: pick the right result and press Settle, or Redo to put the old result back.</small>}
        </>
      )}
      {last && (
        <small className="muted">
          {last.undone ? 'Undone: ' : 'Last: '}
          {last.voided ? `voided (${last.text})` : `${last.text} → ${winsText(last.result) || 'nothing won'} · ${new Set(last.winners.map((w) => w.login)).size} winners · paid ${fmt(last.winners.reduce((a, w) => a + w.payout, 0))} (${fmt(last.minted)} new), lost stakes removed ${fmt(last.burned)}`}
        </small>
      )}
      {last?.paid && (
        <div className="row-buttons">
          {!last.undone && !round && (
            <button onClick={() => confirm(`Undo the last bet result? Its payouts and refunds are taken back (never below 0 cR) and the bets come back, locked, to settle again.`) && undoNow()}>Undo result</button>
          )}
          {last.undone && round?.restored && <button onClick={() => confirm('Put the undone result back (same payouts again)?') && redoNow()}>Redo result</button>}
        </div>
      )}
    </fieldset>
  );
}

/** "Bets close in 3:12" after the green flag. */
function CloseCountdown({ green }: { green: number }) {
  const close = useCRating((s) => s.config.closeAfter);
  const demo = useIracing((s) => s.source === 'demo');
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, green + close * (demo ? 6_000 : 60_000) - Date.now()) / 1000;
  return <small>Race on · bets close in {Math.floor(left / 60)}:{String(Math.floor(left % 60)).padStart(2, '0')}{demo && ' (demo: 10× fast)'}</small>;
}

function Leaderboard() {
  const viewers = useCRating((s) => s.viewers);
  const [who, setWho] = useState('');
  const [amount, setAmount] = useState(100);
  const [find, setFind] = useState('');
  const list = ranking();
  const shown = (find ? list.filter((v) => v.login.includes(find.toLowerCase())) : list).slice(0, 10);
  const total = list.reduce((a, v) => a + v.cr, 0);
  const give = (sign: number) => who.trim() && change(who.trim().replace(/^@/, ''), viewers[who.trim().toLowerCase()]?.name ?? who.trim(), sign * Math.abs(amount), sign > 0 ? 'given by you' : 'taken by you');
  return (
    <fieldset>
      <legend>Leaderboard</legend>
      <small className="muted">{list.length} viewers · {fmt(total)} in circulation</small>
      <input placeholder="Find a viewer" value={find} onChange={(e) => setFind(e.target.value)} />
      <ol className="top">
        {shown.map((v) => (
          <li key={v.login}>
            <button className="link" onClick={() => setWho(v.login)}>{v.name}</button> <span className="muted">{fmt(v.cr)} · {Math.round(v.mins / 60)}h watched</span>
          </li>
        ))}
      </ol>
      <div className="bot-row">
        <label>Viewer<input value={who} onChange={(e) => setWho(e.target.value)} placeholder="login" /></label>
        <label>cR<input type="number" min={1} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></label>
      </div>
      <div className="row-buttons">
        <button onClick={() => give(1)}>Give</button>
        <button onClick={() => give(-1)}>Take</button>
      </div>
    </fieldset>
  );
}

function Rewards() {
  const rewards = useCRating((s) => s.rewards);
  const cmd = useCRating((s) => s.config.cmd);
  const redeemOn = useCRating((s) => s.config.redeemOn);
  const set = (i: number, r: Partial<Reward>) => useCRating.setState((s) => ({ rewards: s.rewards.map((x, j) => (j === i ? { ...x, ...r } : x)) }));
  return (
    <details>
      <summary>Rewards ({rewards.length})</summary>
      <fieldset>
        <label className="switch-row">
          <input type="checkbox" checked={redeemOn} onChange={(e) => setConfig({ redeemOn: e.target.checked })} /> Rewards on (off: !{cmd.rewards} and !{cmd.redeem} are left to other bots)
        </label>
        <small className="muted">
          Viewers spend cR with !{cmd.redeem} &lt;name&gt; (list: !{cmd.rewards}). Each redeem shows in the events column and runs your Channel point redemption triggers (filter by reward name).
        </small>
        {rewards.map((r, i) => (
          <div key={i} className="bot-item">
            <div className="bot-row">
              <label>Name<input value={r.name} onChange={(e) => set(i, { name: e.target.value })} /></label>
              <label>Cost<input type="number" min={1} value={r.cost} onChange={(e) => set(i, { cost: Number(e.target.value) })} /></label>
              <label>Cooldown s<input type="number" min={0} value={r.cooldown} onChange={(e) => set(i, { cooldown: Number(e.target.value) })} /></label>
            </div>
            <label>Reply (empty = "@user redeemed name!"; ${'{user}'} ${'{message}'})<input value={r.reply} onChange={(e) => set(i, { reply: e.target.value })} /></label>
            <div className="row-buttons">
              <label className="switch-row"><input type="checkbox" checked={r.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} /> On</label>
              <button onClick={() => useCRating.setState((s) => ({ rewards: s.rewards.filter((_, j) => j !== i) }))}>Remove</button>
            </div>
          </div>
        ))}
        <button onClick={() => useCRating.setState((s) => ({ rewards: [...s.rewards, { name: 'Hydrate', cost: 500, cooldown: 60, enabled: true, reply: '' }] }))}>Add reward</button>
      </fieldset>
    </details>
  );
}

const NUMS: [keyof Config, string][] = [
  ['start', 'New viewers start with'],
  ['watchEvery', 'Watch reward every (minutes, while live)'],
  ['watchAmount', 'Watch reward'],
  ['chatBonus', 'Extra if they chatted in that time'],
  ['sub', 'Per sub (Tier 2 ×2, Tier 3 ×5)'],
  ['gift', 'Per gifted sub (to the gifter)'],
  ['giftee', 'Per gifted sub (to whoever got it)'],
  ['minBet', 'Minimum bet'],
  ['maxBet', 'Maximum bet per pick per race'],
  ['margin', 'House margin (%; odds pay this much under fair)'],
  ['maxOdds', 'Longest odds offered (×)'],
  ['closeAfter', 'Bets close (minutes after the green flag)'],
  ['lateCut', 'Odds cut by the time bets close (%)'],
  ['earlyBonus', 'Boosted odds in qualifying, until your first flying lap: added to every pick (×, 0 = off)'],
  ['incidentLine', 'Incident line until you have race history (e.g. 3.5)'],
];

function Settings() {
  const config = useCRating((s) => s.config);
  const races = useCRating((s) => s.races.length);
  const form = formOf(useCRating((s) => s.races));
  return (
    <details>
      <summary>Earning & betting settings</summary>
      <fieldset>
        {NUMS.map(([k, l]) => (
          <label key={k}>
            {l}
            <input type="number" min={0} step={k === 'incidentLine' ? 0.5 : k === 'earlyBonus' ? 0.1 : 1} value={config[k] as number} onChange={(e) => setConfig({ [k]: Math.max(0, Number(e.target.value)) })} />
          </label>
        ))}
        <small className="muted">
          Odds: your grid slot (live position once the race is on) and iRating against your class, plus your form, learned from how your finishes compared with the odds. Crash (meatball or DNF) and incident chances from your last 20 races ({races} saved{races ? `; overall form ${form >= 0 ? '+' : ''}${form.toFixed(2)}` : ''}). After the green they are cut a little more every second until bets close. Each pick pays its fair price minus the margin, so on average bets remove cR.{' '}
          {races > 0 && <button className="link" onClick={() => confirm('Forget your saved race results?') && useCRating.setState({ races: [] })}>Forget</button>}
        </small>
        <label className="switch-row"><input type="checkbox" checked={config.iracing} onChange={(e) => setConfig({ iracing: e.target.checked })} /> Read iRacing (same PC)</label>
        <label className="switch-row"><input type="checkbox" checked={config.autoRounds} onChange={(e) => setConfig({ autoRounds: e.target.checked })} /> Open when qualifying starts (no qualifying: as soon as you've loaded in), close after the green, settle at the flag</label>
        <label className="switch-row"><input type="checkbox" checked={config.confirmBets} onChange={(e) => setConfig({ confirmBets: e.target.checked })} /> Reply to every bet in chat</label>
        <label className="switch-row"><input type="checkbox" checked={config.showPosts} onChange={(e) => setConfig({ showPosts: e.target.checked })} /> Show the bot's cRating posts in my chat too (viewers always see them)</label>
        <label>Never earn (bots, comma separated)<input value={config.ignore} onChange={(e) => setConfig({ ignore: e.target.value })} /></label>
        <small className="muted">Commands (without !)</small>
        <div className="bot-row">
          {(Object.keys(config.cmd) as (keyof Config['cmd'])[]).map((k) => (
            <label key={k}>{k}<input value={config.cmd[k]} onChange={(e) => setConfig({ cmd: { ...config.cmd, [k]: e.target.value.replace(/^!/, '').toLowerCase() } })} /></label>
          ))}
        </div>
        <small className="muted">!{config.cmd.top} answers once every 2 minutes. Bets are final once placed (one per market). Change balances by hand in the leaderboard. Everyone watching earns once you log in again (Twitch's viewer list); until then only chatters do.</small>
      </fieldset>
    </details>
  );
}

/** Every chat message the bot sends: one style for all, then per message another style, your own text, or off. */
function BotTexts() {
  const config = useCRating((s) => s.config);
  const set = (k: string, v: number | string | undefined) => {
    const texts = { ...config.texts };
    if (v === undefined) delete texts[k];
    else texts[k] = v;
    setConfig({ texts });
  };
  return (
    <details>
      <summary>Bot messages ({STYLES[config.style] ?? STYLES[0]})</summary>
      <fieldset>
        <label>
          Style for every message
          <select value={config.style} onChange={(e) => setConfig({ style: Number(e.target.value) })}>
            {STYLES.map((n, i) => <option key={n} value={i}>{n}</option>)}
          </select>
        </label>
        <small className="muted">Hype uses Twitch's global emotes (PowerUpL, Kreygasm, NotLikeThis, LUL…), which show for every viewer. Previews use sample values.</small>
        {(['Race', 'Replies'] as const).map((g) => (
          <div key={g}>
            <small className="muted">{g === 'Race' ? 'Race announcements' : 'Replies to commands (start with @name)'}</small>
            {Object.entries(TEXTS).filter(([, t]) => t.group === g).map(([k, t]) => {
              const pick = config.texts[k];
              const mode = pick === undefined ? 'style' : typeof pick === 'number' ? String(pick) : pick === '' ? 'off' : 'own';
              const preview = fill(template(k, config), t.vars);
              return (
                <div key={k} className="bot-text">
                  <label>
                    {t.label}
                    <select
                      value={mode}
                      onChange={(e) => {
                        const v = e.target.value;
                        set(k, v === 'style' ? undefined : v === 'off' ? '' : v === 'own' ? template(k, config) || t.v[0] : Number(v));
                      }}
                    >
                      <option value="style">Style ({STYLES[config.style] ?? STYLES[0]})</option>
                      {STYLES.map((n, i) => <option key={n} value={String(i)}>{n}</option>)}
                      <option value="own">Your own text</option>
                      <option value="off">Off</option>
                    </select>
                  </label>
                  {mode === 'own' && (
                    <>
                      <textarea rows={2} value={pick as string} onChange={(e) => set(k, e.target.value || ' ')} />
                      {Object.keys(t.vars).length > 0 && <small className="muted">Values: {Object.keys(t.vars).map((v) => `{${v}}`).join(' ')}</small>}
                    </>
                  )}
                  <small className={mode === 'off' ? 'muted' : 'bot-preview'}>{mode === 'off' ? 'Not sent' : preview}</small>
                </div>
              );
            })}
          </div>
        ))}
      </fieldset>
    </details>
  );
}

function Activity() {
  const log = useCRating((s) => s.log);
  const recent = log.map((e, i) => ({ e, i })).slice(-40).reverse();
  return (
    <details>
      <summary>Recent activity</summary>
      <ul className="cr-log">
        {recent.map(({ e, i }) => (
          <li key={i}>
            <span className={e.delta >= 0 ? 'plus' : 'minus'}>{e.delta >= 0 ? '+' : ''}{e.delta}</span> {e.name} · {e.why}
            {!e.why.startsWith('undo') && (e.undone ? <small className="muted"> · undone</small> : <button className="link" onClick={() => undo(i)}>Undo</button>)}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The public leaderboard file for website/cr-leaderboard.html (names, balances, hours watched). */
function Website() {
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([websiteData(useSession.getState().channel)], { type: 'application/json' }));
    a.download = 'cr-leaderboard.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  const s = useSettings();
  const web = useWebsite();
  const demo = useSession((x) => x.demo);
  const set = (k: string) => (v: string) => useSettings.setState({ [k]: v });
  const ready = uploadReady();
  const url = pageUrl();
  return (
    <details>
      <summary>Website leaderboard</summary>
      <fieldset>
        <small className="muted">Uploads <b>cr-leaderboard.json</b> to your GitHub Pages repo after every paid race and every 30 min while balances change. It only has names, cR and hours watched. The token stays on this PC (never in the backup or on GitHub).</small>
        <label>GitHub Pages repo (owner/name)<input value={s.ghPagesRepo} placeholder="you/you.github.io" onChange={(e) => set('ghPagesRepo')(e.target.value)} /></label>
        <label>Folder in the repo (empty = top)<input value={s.ghPagesFolder} placeholder="cr" onChange={(e) => set('ghPagesFolder')(e.target.value)} /></label>
        <label>Branch (empty = the repo's default)<input value={s.ghPagesBranch} placeholder="main" onChange={(e) => set('ghPagesBranch')(e.target.value)} /></label>
        <label>GitHub token<SecretInput id="gh-pages-token" value={s.ghPagesToken} onChange={set('ghPagesToken')} /></label>
        <small className="muted">github.com → Settings → Developer settings → Fine-grained tokens → Generate: Repository access = only your site repo, Permissions → Contents = Read and write.</small>
        <div className="row-buttons">
          <button disabled={!ready || demo} onClick={() => void uploadPage()} title="Puts cr-leaderboard.html next to the file (once; again after an update)">Upload the page</button>
          <button disabled={!ready || demo} onClick={() => void uploadLeaderboard(true)}>Upload now</button>
          <button onClick={save}>Save file by hand</button>
        </div>
        {demo && <small className="muted">No uploads in demo.</small>}
        {web.status && <small className={web.status.startsWith('Upload failed') ? undefined : 'muted'} style={web.status.startsWith('Upload failed') ? { color: 'var(--danger)' } : undefined}>{web.status}{web.at > 0 && web.status === 'Uploaded' && ` at ${new Date(web.at).toLocaleTimeString()}`}</small>}
        {url && <small>Page: <a href={url} target="_blank" rel="noreferrer">{url}</a> (a minute or two after an upload)</small>}
      </fieldset>
    </details>
  );
}

function Backup() {
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportData()], { type: 'application/json' }));
    a.download = `crating-${useSession.getState().channel || 'backup'}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setUrl(a.href);
  };
  const load = async (f?: File) => {
    if (!f || !confirm('Replace all cRating balances, rewards and settings with this backup?')) return;
    try {
      importData(await f.text());
      setMsg('Backup loaded.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <details>
      <summary>Backup</summary>
      <fieldset>
        <div className="row-buttons">
          <button onClick={save}>Export</button>
          <button onClick={() => file.current?.click()}>Import…</button>
        </div>
        <input ref={file} type="file" accept="application/json" hidden onChange={(e) => load(e.target.files?.[0])} />
        {msg && <small>{msg}</small>}
        <small className="muted">Balances live in this app on this PC. Export now and then to keep a copy.</small>
      </fieldset>
    </details>
  );
}
