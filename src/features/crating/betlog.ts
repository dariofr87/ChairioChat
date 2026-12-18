// Bets log file (desktop app): every bet, round event and cR change (but watch time) goes to logs/crating_bets/<day>.log,
// readable in the Logs panel (channel "crating_bets") or Notepad. Not written in demo.
import { useCRating, fmt } from './crating';
import { winsText, type Round } from './bets';
import { logApi, logDay } from '../chat/logger';
import { useSession } from '../../session';

export const BET_LOG = 'crating_bets';
const p2 = (n: number) => String(n).padStart(2, '0');
const stamp = (ts: number) => { const d = new Date(ts); return `[${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}]`; };
const oddsText = (r: Round) => Object.entries(r.odds).filter(([, x]) => x).map(([c, x]) => `${c} ×${x}`).join(' ');

let queue: { channel: string; day: string; text: string }[] = [];
export function betLog(text: string, ts = Date.now()) {
  if (useSession.getState().demo || !logApi()) return;
  queue.push({ channel: BET_LOG, day: logDay(ts), text: `${stamp(ts)} ${text}` });
}
export const flush = () => { if (queue.length) logApi()?.append(queue); queue = []; };
setInterval(flush, 2000);
if (typeof window !== 'undefined') window.addEventListener('beforeunload', flush);

useCRating.subscribe((s, p) => {
  // cR changes (bets themselves are logged with their odds below)
  if (s.log !== p.log) {
    const seen = new Set(p.log);
    for (const e of s.log) {
      if (seen.has(e) || e.why.startsWith('bet ')) continue;
      if (p.log.some((x) => x.ts === e.ts && x.login === e.login && x.why === e.why)) continue; // the same line marked undone
      betLog(`${e.delta >= 0 ? '+' : ''}${e.delta} ${e.name} · ${e.why} → ${fmt(s.viewers[e.login]?.cr ?? 0)}`, e.ts);
    }
  }
  const r = s.round;
  const q = p.round;
  if (r && r.key !== q?.key) betLog(`BETS OPEN ${r.key}${r.boost ? ' (boost on)' : ''} · incidents line ${r.line}x · ${oddsText(r)}`);
  if (r && q && r.key === q.key) {
    for (const b of r.bets.slice(q.bets.length)) betLog(`BET ${b.name} ${b.amount} on ${b.outcome} ×${b.odds} (pays ${fmt(Math.floor(b.amount * b.odds))})`);
    if (r.state === 'locked' && q.state === 'open') betLog(`BETS LOCKED · ${r.bets.length} bets · ${fmt(r.bets.reduce((a, b) => a + b.amount, 0))}`);
    if (r.pending && !q.pending) betLog(`RESULT UNSURE: ${r.pending.why} · suggested ${r.pending.text} → ${winsText(r.pending.result) || 'nothing'}`);
    if (oddsText(r) !== oddsText(q) && r.state === 'open') betLog(`odds · ${oddsText(r)}`);
  }
  if (r?.restored && !q?.restored) betLog(`RESULT UNDONE · bets back, locked: ${r.bets.length} bets`);
  const l = s.last;
  if (l && p.last && l.at === p.last.at && p.last.undone && !l.undone) betLog(`RESULT REDONE: ${l.voided ? 'refund' : l.text}`);
  if (l && l !== p.last && !l.undone && l.at !== p.last?.at) {
    betLog(l.voided
      ? `BETS VOIDED (${l.text}) · everyone refunded`
      : `BETS SETTLED: ${l.text} → ${winsText(l.result) || 'no result'} · ${l.winners.length} winning bet${l.winners.length === 1 ? '' : 's'}${l.winners.length ? ': ' + l.winners.map((w) => `${w.name} +${fmt(w.payout)}`).join(', ') : ''}`);
  }
});
