// OBS browser-source overlays: one page, ?type=alerts|chat|pin|timer|wheel|credits|ads|bets (bets also &layout=wide: one row). Data comes from the app via the local relay.
import './overlay.css';
import { clock } from '../clock';
import { fontStack, loadFont } from '../fonts';

type Part = { t: string; v: string; url?: string };
type ChatLine = { id?: string; name: string; color?: string; parts: Part[]; platform?: string; first?: boolean; streak?: number; badge7?: { url: string; title: string } };

const q = new URLSearchParams(location.search);
const type = q.get('type') ?? 'alerts';
const root = document.getElementById('root')!;
document.body.className = type;
if (q.get('layout') === 'wide') document.body.classList.add('wide');
// bets: the WNP1 tracker's type (Inter labels, monospace numbers), from Google Fonts like the chat fonts
if (type === 'bets') {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700&family=JetBrains+Mono:wght@700&display=swap';
  document.head.append(link);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const html = (ps: Part[]) => ps.map((p) => (p.t === 'emote' ? `<img class="emote" src="${esc(p.url!)}" alt="">` : esc(p.v))).join('');
const chips = (m: ChatLine) =>
  (m.streak ? `<span class="chip streak">🔥 ${m.streak}</span>` : '') + (m.first ? '<span class="chip first">1st</span>' : '');
const line = (m: ChatLine) =>
  `${chips(m)}${m.badge7 && /^https:\/\/cdn\.7tv\.app\//.test(m.badge7.url) ? `<img class="badge" src="${esc(m.badge7.url)}" alt="${esc(m.badge7.title)}">` : ''}<b style="color:${esc(m.color || '#c9b8ff')}">${esc(m.name)}</b>${m.platform ? ` <small>${esc(m.platform)}</small>` : ''} ${html(m.parts)}`;

// ---- alerts: queued, 6s each
const alertQueue: string[] = [];
let alertBusy = false;
function nextAlert() {
  const text = alertQueue.shift();
  if (!text) return void (alertBusy = false);
  alertBusy = true;
  root.innerHTML = `<div class="alert">${esc(text)}</div>`;
  setTimeout(() => ((root.innerHTML = ''), setTimeout(nextAlert, 500)), 6000);
}

// ---- timer/countdown: state from the app, ticking here
let timers: { timer: { start: number | null; acc: number }; countdown: { label: string; end: number | null } } | null = null;
setInterval(() => {
  if (type !== 'timer' || !timers) return;
  const { timer, countdown } = timers;
  const elapsed = timer.acc + (timer.start ? Date.now() - timer.start : 0);
  root.innerHTML =
    (countdown.end ? `<div class="clock"><small>${esc(countdown.label)}</small>${clock(countdown.end - Date.now())}</div>` : '') +
    (timer.start || timer.acc ? `<div class="clock">${clock(elapsed)}</div>` : '');
}, 250);

// ---- ad timer: warning before the ad, countdown during it. Text or a shrinking bar, 9 positions.
type AdLook = { style: string; label: string; size: number; thickness: number; color: string; place: string };
let ads: { next: number; run: { start: number; end: number } | null; approach: (AdLook & { within: number }) | null; running: AdLook | null } | null = null;
setInterval(() => {
  if (type !== 'ads' || !ads) return;
  const now = Date.now();
  const { next, run, approach, running } = ads;
  let look: AdLook | null = null;
  let left = 0;
  let total = 1;
  if (running && run && now >= run.start && now < run.end) (look = running), (left = run.end - now), (total = run.end - run.start);
  else if (approach && next > now && next - now <= approach.within) (look = approach), (left = next - now), (total = approach.within);
  if (!look) return void (root.innerHTML = '');
  const [v, h] = look.place === 'middle' ? ['center', 'center'] : look.place.split('-').length === 2 ? look.place.split('-')
    : ['top', 'bottom'].includes(look.place) ? [look.place, 'center'] : ['center', look.place];
  const pct = Math.max(0, Math.min(100, (left / total) * 100));
  if (look.style === 'bar') {
    const vertical = look.place === 'left' || look.place === 'right';
    const edge = vertical ? look.place : v === 'center' ? 'middle' : v;
    root.innerHTML = `<div class="adbar ${vertical ? 'vertical' : ''} ${edge}" style="--t:${look.thickness}px;--c:${esc(look.color)}"><i style="${vertical ? 'height' : 'width'}:${pct}%"></i></div>`;
  } else {
    const align = (x: string) => (x === 'center' ? 'center' : x === 'top' || x === 'left' ? 'start' : 'end');
    root.innerHTML = `<div class="adtext" style="align-self:${align(v)};justify-self:${align(h)};font-size:${look.size}px;background:${esc(look.color)}">${esc(look.label).replace('{TIMER}', clock(left))}</div>`;
  }
}, 250);

// ---- bets (cRating race bets): odds + cR per pick, countdown after the green, latest bets, then the result
type Pick = { code: string; label: string; hint?: string; odds: number; cr: number; n: number };
let bets: any = null;
const cr = (n: number) => `${Math.round(n).toLocaleString('en-US')} cR`;
// Redraw only when something changed, and animate only what's new (the card when it appears, a new bet line):
// rebuilding everything every second restarted the pop animation and made the overlay flash.
let shown = '';
let shownKind = ''; // 'live' (open/closed) or 'result'
let seenBets = new Set<string>();
function show(html: string, kind: string) {
  if (html === shown) return tick();
  const was = shown && shownKind === kind;
  shown = html;
  shownKind = kind;
  root.innerHTML = html;
  const card = root.querySelector<HTMLElement>('.bets');
  if (card && was) card.classList.add('still'); // same card, new numbers: no pop
  const now = new Set<string>();
  root.querySelectorAll<HTMLElement>('.recent li').forEach((li) => (now.add(li.dataset.k!), !seenBets.has(li.dataset.k!) && was && li.classList.add('new')));
  seenBets = now;
  tick();
}
/** The countdown: only its text changes each second. */
function tick() {
  // every copy: the long (box) and short (one-row) status each have one, and only one of them is visible
  if (bets?.closesAt) root.querySelectorAll<HTMLElement>('.cd').forEach((el) => (el.textContent = clock(Math.max(0, bets.closesAt - Date.now()))));
}
function drawBets() {
  const b = bets;
  if (!b || b.state === 'none' || (b.state === 'result' && Date.now() > b.until)) return void ((shown = ''), (root.innerHTML = ''));
  if (b.state === 'result') {
    show(`<div class="bets result"><div class="head"><h3>🏆 ${esc(b.text)}</h3><p class="wins">${esc(b.wins)}</p></div>${
      b.winners.length ? `<ol>${b.winners.map((w: any) => `<li><b>${esc(w.name)}</b> <span>+${cr(w.profit)}</span></li>`).join('')}</ol>` : '<p class="muted">Nobody called it</p>'
    }</div>`, 'result');
    return;
  }
  // long text for the box, short for the one-row layout (CSS picks)
  const two = (long: string, short: string) => `<span class="l">${long}</span><span class="s">${short}</span>`;
  const cd = '<span class="cd"></span>'; // filled by tick()
  const status = b.checking ? two('⏳ Checking the result', '⏳ Checking') : b.state === 'closed' ? two('🔒 Bets closed', '🔒 Closed')
    : b.closesAt ? two(`🏁 Bets close in ${cd}`, `🏁 ${cd}`) : two(`🏁 Bets open${b.qualy ? ' · qualifying' : ''}`, '🏁 Bets open');
  const early = b.boost ? `<p class="early">⭐ ${two(`+${b.boost.bonus} odds till my 1st flying lap`, `+${b.boost.bonus} boost`)}</p>` : '';
  // one grid of picks, no market headings (each pick's hint says what it is); `sep` starts a new market
  const pick = (p: Pick, sep: boolean) => `<div class="pick ${p.odds ? '' : 'shut'} ${p.cr ? 'on' : ''} ${sep ? 'sep' : ''}"><span class="nm"><b>${esc(p.code)}</b>${p.hint ? `<em>${esc(p.hint)}</em>` : ''}</span><i>${p.odds ? `×${p.odds}` : 'closed'}</i><small>${p.cr ? cr(p.cr) : '&nbsp;'}</small></div>`;
  show(`<div class="bets ${b.state}">
    <div class="head">
      <h3>${status}</h3>
      ${early}
      ${b.grid ? `<p class="grid">${two(esc(b.grid), esc(b.gridShort ?? b.grid))}</p>` : ''}
    </div>
    <div class="picks">${b.markets.map((m: { picks: Pick[] }, i: number) => m.picks.map((p, j) => pick(p, i > 0 && j === 0)).join('')).join('')}</div>
    <div class="foot">
      <p class="total">${two(`${cr(b.total)} from ${b.people} viewer${b.people === 1 ? '' : 's'}`, `${cr(b.total)} · ${b.people} 👤`)}${b.state === 'open' ? `<span class="l"> · </span><b class="cmd">${esc(b.command)} &lt;pick&gt; &lt;amount&gt;</b>` : ''}</p>
      ${b.recent.length ? `<ul class="recent">${b.recent.map((r: any) => `<li data-k="${esc(`${r.name}|${r.code}|${r.amount}`)}"><b>${esc(r.name)}</b> ${cr(r.amount)} on ${esc(r.code)} ×${r.odds}</li>`).join('')}</ul>` : ''}
    </div>
  </div>`, 'live');
}
setInterval(() => type === 'bets' && bets && (bets.state === 'result' ? drawBets() : tick()), 1000);

// ---- wheel: the app picks the winner, the overlay animates to it
function spin(entries: string[], winner: number) {
  root.innerHTML = '<canvas width="600" height="640"></canvas><div class="winner"></div>';
  const cv = root.querySelector('canvas')!;
  const ctx = cv.getContext('2d')!;
  const a = (2 * Math.PI) / entries.length;
  const target = -Math.PI / 2 - (winner + 0.5) * a + 2 * Math.PI * 6;
  const t0 = performance.now();
  const draw = (r: number) => {
    ctx.clearRect(0, 0, 600, 640);
    entries.forEach((e, i) => {
      ctx.beginPath();
      ctx.moveTo(300, 320);
      ctx.arc(300, 320, 290, r + i * a, r + (i + 1) * a);
      ctx.fillStyle = `hsl(${(i * 360) / entries.length} 70% 55%)`;
      ctx.fill();
      ctx.save();
      ctx.translate(300, 320);
      ctx.rotate(r + (i + 0.5) * a);
      ctx.fillStyle = '#111';
      ctx.font = 'bold 20px system-ui';
      ctx.textAlign = 'right';
      ctx.fillText(e.slice(0, 20), 270, 7);
      ctx.restore();
    });
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(285, 0);
    ctx.lineTo(315, 0);
    ctx.lineTo(300, 40);
    ctx.fill();
  };
  const frame = (now: number) => {
    const p = Math.min(1, (now - t0) / 5000);
    draw(target * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(frame);
    else root.querySelector('.winner')!.textContent = entries[winner];
  };
  requestAnimationFrame(frame);
}

// ---- credits: scroll once
function credits(sections: { title: string; names: string[] }[]) {
  root.innerHTML = `<div class="roll">${sections
    .filter((s) => s.names.length)
    .map((s) => `<h2>${esc(s.title)}</h2>${s.names.map((n) => `<p>${esc(n)}</p>`).join('')}`)
    .join('')}</div>`;
  const roll = root.querySelector<HTMLElement>('.roll')!;
  const secs = Math.max(15, roll.offsetHeight / 60);
  roll.animate([{ transform: 'translateY(100vh)' }, { transform: 'translateY(-100%)' }], { duration: secs * 1000, easing: 'linear', fill: 'forwards' });
}

const handlers: Record<string, (d: any) => void> = {
  alerts: (d) => (alertQueue.push(d.text), alertBusy || nextAlert()),
  // html = the app's own chat line markup (ChairioChat renders it; same look as the chat column).
  chat: (d: ChatLine & { remove?: string; html?: string }) => {
    if (d.remove) return root.querySelectorAll<HTMLElement>('[data-id]').forEach((el) => el.dataset.id === d.remove && el.remove());
    root.insertAdjacentHTML('beforeend', d.html ? `<div class="ov" data-id="${esc(d.id ?? '')}">${d.html}</div>` : `<div class="line" data-id="${esc(d.id ?? '')}">${line(d)}</div>`);
    while (root.children.length > 15) root.firstElementChild!.remove();
  },
  pin: (d: ChatLine | null) => (root.innerHTML = d ? `<div class="pin">${line(d)}</div>` : ''),
  timer: (d) => (timers = d),
  wheel: (d) => spin(d.entries, d.winner),
  credits: (d) => credits(d.sections),
  ads: (d) => (ads = d),
  bets: (d) => ((bets = d), drawBets()),
};

function applyStyle(d: { size: number; padding: number; bg: number; font: string; weight: string; vars?: Record<string, string> }) {
  const r = document.documentElement.style;
  Object.entries(d.vars ?? {}).forEach(([k, v]) => r.setProperty(k, v));
  r.setProperty('--size', `${d.size}px`);
  r.setProperty('--pad', `${d.padding}px`);
  r.setProperty('--bg-a', String(Math.min(100, Math.max(0, d.bg)) / 100));
  r.setProperty('--font', fontStack(d.font));
  r.setProperty('--weight', d.weight);
  loadFont(d.font);
}

function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${q.get('port') ?? '3737'}`);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'style') applyStyle(m.data);
    else if (m.type === type) handlers[type]?.(m.data);
  };
  ws.onclose = () => setTimeout(connect, 2000);
}
connect();
