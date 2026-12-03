// Quotes, StreamElements style: !quote (random), !quote 12, !quote words (search), mods: !quote add <text>, !quote remove 12
// (also !addquote / !delquote). Saved on this computer; numbers never get reused.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Quote = { n: number; text: string; by?: string; game?: string; at: number };
type Quotes = { enabled: boolean; quotes: Quote[] };
export const useQuotes = create<Quotes>()(persist((): Quotes => ({ enabled: true, quotes: [] }), { name: 'quotes' }));

export const QUOTE_COMMANDS = ['quote', 'quotes', 'addquote', 'delquote'];

const day = (ts: number) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const formatQuote = (q: Quote) => `#${q.n}: ${q.text}${q.game || q.at ? ` (${[q.game, q.at && day(q.at)].filter(Boolean).join(', ')})` : ''}`;
const nextNumber = (qs: Quote[]) => qs.reduce((m, q) => Math.max(m, q.n), 0) + 1;
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** Reply for a quote command, or null when there's nothing to say (e.g. a viewer trying to add). lvl: 3+ = mod. */
export function quoteCommand(cmd: string, args: string[], ctx: { user: string; lvl: number; game?: string }): string | null {
  const { quotes } = useQuotes.getState();
  let sub = cmd === 'addquote' ? 'add' : cmd === 'delquote' ? 'remove' : (args[0] ?? '').toLowerCase();
  let rest = cmd === 'addquote' || cmd === 'delquote' ? args : args.slice(1);
  if (!['add', 'remove', 'delete', 'del'].includes(sub)) (sub = ''), (rest = args);

  if (sub === 'add') {
    if (ctx.lvl < 3) return null;
    const text = rest.join(' ').trim();
    if (!text) return 'Usage: !quote add <text>';
    const q: Quote = { n: nextNumber(quotes), text, by: ctx.user, game: ctx.game, at: Date.now() };
    useQuotes.setState({ quotes: [...quotes, q] });
    return `Quote #${q.n} added.`;
  }
  if (sub) {
    if (ctx.lvl < 3) return null;
    const n = Number(rest[0]?.replace('#', ''));
    if (!quotes.some((q) => q.n === n)) return `There is no quote #${rest[0] ?? ''}.`;
    useQuotes.setState({ quotes: quotes.filter((q) => q.n !== n) });
    return `Quote #${n} removed.`;
  }
  if (!quotes.length) return 'There are no quotes yet.';
  if (!rest.length) return formatQuote(pick(quotes));
  const n = Number(rest[0].replace('#', ''));
  if (Number.isInteger(n) && rest.length === 1) {
    const q = quotes.find((x) => x.n === n);
    return q ? formatQuote(q) : `There is no quote #${n}.`;
  }
  const words = rest.join(' ').toLowerCase();
  const hits = quotes.filter((q) => q.text.toLowerCase().includes(words));
  return hits.length ? formatQuote(pick(hits)) : `No quote matches "${rest.join(' ')}".`;
}

/** StreamElements quote -> ours. Their API isn't documented, so several field names are tried. */
export function fromSEQuote(q: any): Quote | null {
  const text = String(q.message ?? q.quote ?? q.text ?? '').trim();
  if (!text) return null;
  const n = Number(q.id ?? q.number ?? q.quoteId ?? q.index);
  return {
    n: Number.isInteger(n) && n > 0 ? n : 0, // 0 = no number: importQuotes gives it the next free one
    text,
    by: q.username ?? q.creator ?? q.user?.username ?? undefined,
    game: q.game ?? q.category ?? undefined,
    at: Date.parse(q.createdAt ?? q.date ?? '') || 0,
  };
}

/** Adds imported quotes; one with the same number replaces ours. Returns how many were imported. */
export function importQuotes(list: any[]) {
  const imported = list.map(fromSEQuote).filter((q): q is Quote => !!q);
  let next = Math.max(0, ...useQuotes.getState().quotes.map((q) => q.n), ...imported.map((q) => q.n));
  imported.forEach((q) => (q.n ||= ++next));
  const nums = new Set(imported.map((q) => q.n));
  useQuotes.setState((s) => ({ quotes: [...s.quotes.filter((q) => !nums.has(q.n)), ...imported].sort((a, b) => a.n - b.n) }));
  return imported.length;
}
