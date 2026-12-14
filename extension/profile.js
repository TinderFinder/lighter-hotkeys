import { profileStats, tradeRoi, BUCKETS } from './profile-core.js';
import { dailyTotals, dayKey, monthName } from './journal-core.js';
import { formatDuration } from './trades.js';
import { boardApi } from './board-api.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const usd = (x, sign = true) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : (sign ? (x >= 0 ? (x > 0 ? '+' : '') : '-') : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const big = (x) => (x >= 1e6 ? '$' + (x / 1e6).toFixed(2) + 'M' : x >= 1e3 ? '$' + (x / 1e3).toFixed(1) + 'K' : '$' + x.toFixed(2));
const pct = (x, sign = true) => (x === null || !Number.isFinite(x) ? '—' : (sign && x > 0 ? '+' : '') + x.toFixed(1) + '%');
const cls = (x) => (x > 0 ? 'up' : x < 0 ? 'down' : '');
const dur = (ms) => (ms === null || ms === undefined ? '—' : formatDuration(ms));
const ago = (ms) => (ms = Math.max(0, ms), ms < 60000 ? Math.round(ms / 1000) + 's' : ms < 3600000 ? Math.round(ms / 60000) + ' min' : ms < 86400000 ? Math.round(ms / 3600000) + ' h' : Math.round(ms / 86400000) + ' j');
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const hue = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

let data = { trades: [], openTrades: {}, live: null, profile: {}, acct: '', network: '' };
let period = '30', chartMode = 'pnl', calMonth = null, custom = { from: null, to: null };

// profile.html?a=<account>: another player's profile, read from the leaderboard server (read only)
const other = new URLSearchParams(location.search).get('a');
async function load() {
  if (other !== null) {
    try {
      const r = await boardApi({ action: 'player', account: Number(other) });
      data = { trades: r.trades || [], openTrades: {}, live: null, profile: { pseudo: r.pseudo }, acct: String(r.account), network: 'mainnet', readOnly: true };
    } catch (e) { $('name').textContent = 'Joueur introuvable'; $('acct').textContent = e.message; return; }
    for (const id of ['editName', 'journal']) $(id).hidden = true;
    render();
    return;
  }
  const s = await chrome.storage.local.get(['trades', 'openTrades', 'live', 'profile', 'cfg']);
  data = { trades: s.trades || [], openTrades: s.openTrades || {}, live: s.live || null, profile: s.profile || {}, acct: s.cfg?.accountIndex ?? '', network: s.cfg?.network || '' };
  render();
}
chrome.storage.onChanged.addListener((c) => { if (other === null && (c.trades || c.openTrades || c.live || c.profile)) load(); });

function range() {
  const now = Date.now();
  if (period === 'all') return { from: 0, to: Infinity, label: 'Tout' };
  if (period === 'custom') return { from: custom.from ?? 0, to: custom.to ?? Infinity, label: 'Perso' };
  return { from: now - Number(period) * 86400000, to: Infinity, label: period + 'J' };
}

function render() {
  const now = Date.now();
  const { from, to, label } = range();
  const s = profileStats({ trades: data.trades, open: data.openTrades, live: data.live, from, to, now });
  const total = profileStats({ trades: data.trades, open: data.openTrades, live: data.live, now });
  for (const e of document.querySelectorAll('.per')) e.textContent = label;

  // header
  const name = data.profile.pseudo || (data.acct !== '' ? 'Compte #' + data.acct : 'Mon profil');
  $('name').textContent = name;
  document.title = name + ' · Profil';
  const h = hue(name);
  $('avatar').style.background = `linear-gradient(135deg, hsl(${h} 80% 72%), hsl(${(h + 60) % 360} 75% 60%))`;
  $('avatar').textContent = name.replace(/^Compte #/, '#')[0].toUpperCase();
  $('acct').textContent = data.acct !== '' ? `Lighter #${data.acct}${data.network ? ' · ' + data.network : ''}` : 'Compte Lighter non configuré';
  $('age').textContent = total.firstAt ? `🗓 ${Math.floor((now - total.firstAt) / 86400000)} j d'ancienneté` : '🗓 aucun trade';
  $('active').textContent = total.lastAt ? `actif il y a ${ago(now - total.lastAt)}` : 'inactif';
  $('tags').replaceChildren(...total.tags.map((t) => el('span', { textContent: t })));

  // boxes
  $('bCapital').textContent = usd(total.capital, false);
  $('bPos').textContent = String(total.positions);
  $('bTrades').textContent = total.trades.toLocaleString('fr-FR');
  const inTradeH = data.trades.filter((t) => t.closedAt > t.openedAt).reduce((a, t) => a + (t.closedAt - t.openedAt), 0) / 3600000;
  const level = 1 + Math.floor(Math.sqrt(total.trades / 5 + inTradeH));
  $('bLevel').textContent = 'Niv. ' + level;
  $('bars').replaceChildren(...[4, 6, 8, 10, 12].map((hh, i) => el('i', { className: i < Math.min(5, Math.ceil(level / 4)) ? 'on' : '', style: `height:${hh}px` })));

  // column 1
  $('realized').textContent = usd(s.realized);
  $('realized').className = cls(s.realized);
  $('roi').textContent = s.roi === null ? '' : pct(s.roi);
  $('roi').className = 'chip ' + cls(s.roi);
  $('winrate').textContent = s.winrate === null ? '—' : s.winrate.toFixed(1) + '%';
  $('upnl').textContent = usd(s.upnl);
  $('upnl').className = cls(s.upnl);
  renderCalendar();

  // column 2
  $('nTrades').textContent = s.trades;
  $('nW').textContent = s.wins + 'W'; $('nL').textContent = s.losses + 'L';
  $('vLong').textContent = big(s.volLong); $('vShort').textContent = big(s.volShort);
  $('vol').textContent = big(s.volLong + s.volShort);
  $('mHold').textContent = dur(s.medianHold);
  $('mHold').classList.toggle('warnTxt', s.medianHold !== null && s.medianHold < 30000);
  $('mLev').textContent = s.medianLev ? s.medianLev + 'x' : '—';
  $('mOpen').textContent = dur(s.medianOpen);
  $('nLim').textContent = String(s.limits);
  $('mRoi').textContent = pct(s.medianRoi); $('mRoi').className = cls(s.medianRoi);
  $('avgLS').textContent = `${s.avgLong === null ? '—' : usd(s.avgLong, false)} / ${s.avgShort === null ? '—' : usd(s.avgShort, false)}`;
  $('best').textContent = usd(s.best); $('best').className = cls(s.best);
  renderChart(s.curve);

  // column 3
  $('distN').textContent = s.dist.reduce((a, x) => a + x, 0);
  const n = Math.max(1, s.trades);
  const colors = ['#70f5b5', '#70f5b5', '#70f5b5', '#ff6872', '#ff6872'];
  $('dist').replaceChildren(...BUCKETS.map((b, i) => el('div', { className: 'r' },
    el('span', { className: 'tag', textContent: b }),
    el('div', { className: 'bar' }, el('i', { style: `width:${(s.dist[i] / n) * 100}%;background:${colors[i]};opacity:${i === 0 || i === 4 ? 1 : .85}` })),
    el('span', { className: 'n' }, el('u', { textContent: s.dist[i] }), ` (${((s.dist[i] / n) * 100).toFixed(1)}%)`))));
  $('mkN').textContent = s.markets.reduce((a, m) => a + m.n, 0);
  const dots = ['#b4b8ff', '#8f7cf7', '#5b6cff', '#6b7080'];
  $('markets').replaceChildren(...(s.markets.length ? s.markets.map((m, i) => el('div', {},
    el('span', {}, el('i', { style: `background:${dots[i]}` }), m.symbol),
    el('span', {}, el('u', { textContent: m.n }), ` (${((m.n / n) * 100).toFixed(1)}%)`))) : [el('div', { className: 'dimtxt', textContent: '—' })]));
  const warn = (txt, bad) => el('b', { className: bad ? 'warn' : '', textContent: txt + (bad ? ' ⚠' : '') });
  $('risk').replaceChildren(
    el('div', {}, el('span', { textContent: 'Trades de moins de 30 s' }), warn(`${s.risk.quick} - ${s.risk.quickPct.toFixed(1)}%`, s.risk.quickPct > 50)),
    el('div', {}, el('span', { textContent: 'Plus longue série de pertes' }), warn(String(s.risk.lossStreak), s.risk.lossStreak >= 5)),
    el('div', {}, el('span', { textContent: 'Pire trade (% du capital)' }), warn(pct(s.risk.worstPct), s.risk.worstPct !== null && s.risk.worstPct < -10)),
  );

  // per-market table
  $('rows').replaceChildren(...s.table.map((r) => el('tr', {},
    el('td', {}, el('div', { className: 'mk' }, el('i', { textContent: r.symbol.slice(0, 4), style: `background:hsl(${hue(r.symbol)} 70% 70%)` }), r.symbol)),
    el('td', {}, el('span', { className: cls(r.pnl), textContent: usd(r.pnl) }), el('small', { className: cls(r.roi), textContent: pct(r.roi) })),
    el('td', { className: r.upnl === null ? 'dimtxt' : cls(r.upnl), textContent: r.upnl === null ? '$0.00' : usd(r.upnl) }),
    el('td', {}, el('span', { className: 'up', textContent: big(r.volLong) }), el('small', { className: 'down', textContent: big(r.volShort) })),
    el('td', { textContent: r.position ? `${r.position.side === 'long' ? 'Long' : 'Short'} ${r.position.size}` : '-' , className: r.position ? '' : 'dimtxt' }),
    el('td', { textContent: fmtDate(r.firstAt) }),
    el('td', { textContent: fmtDate(r.lastAt) }),
    el('td', { textContent: r.trades.toLocaleString('fr-FR') }),
    el('td', { textContent: dur(r.hold) }))));
  $('empty').hidden = s.table.length > 0;

  // activity and positions tabs
  const inP = data.trades.filter((t) => t.closedAt >= from && t.closedAt <= to).sort((a, b) => b.closedAt - a.closedAt).slice(0, 300);
  $('feedRows').replaceChildren(...inP.map((t) => el('tr', {},
    el('td', { textContent: new Date(t.closedAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }),
    el('td', { textContent: t.symbol }), el('td', { className: t.side === 'long' ? 'up' : 'down', textContent: t.side === 'long' ? 'Long' : 'Short' }),
    el('td', { textContent: t.margin ? usd(t.margin, false) : '—' }), el('td', { textContent: t.leverage ? t.leverage + 'x' : '—' }),
    el('td', { textContent: dur(t.closedAt - t.openedAt) }),
    el('td', { className: cls(t.pnl), textContent: usd(t.pnl) }), el('td', { className: cls(tradeRoi(t)), textContent: pct(tradeRoi(t)) }))));
  const open = Object.values(data.openTrades);
  $('posRows').replaceChildren(...(open.length ? open.map((t) => el('tr', {},
    el('td', { textContent: t.symbol }), el('td', { className: t.side === 'long' ? 'up' : 'down', textContent: t.side === 'long' ? 'Long' : 'Short' }),
    el('td', { textContent: t.size }), el('td', { textContent: t.entry }), el('td', { textContent: t.leverage ? t.leverage + 'x' : '—' }),
    el('td', { textContent: dur(now - t.openedAt) }),
    el('td', { className: cls(data.live?.upnl?.[t.symbol]), textContent: usd(data.live?.upnl?.[t.symbol] ?? null) }))) : [el('tr', {}, el('td', { colSpan: 7, className: 'empty', textContent: 'Aucune position ouverte.' }))]));
}

// month calendar with the PnL of each day
function renderCalendar() {
  const days = dailyTotals(data.trades);
  const d0 = calMonth || new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  $('calTitle').textContent = `${monthName(d0.getMonth())} ${d0.getFullYear()}`;
  const cells = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => el('div', { className: 'dow', textContent: x }));
  const first = (d0.getDay() + 6) % 7;
  for (let i = 0; i < first; i++) cells.push(el('div', { className: 'd blank' }));
  const n = new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate();
  for (let d = 1; d <= n; d++) {
    const k = dayKey(new Date(d0.getFullYear(), d0.getMonth(), d).getTime());
    const info = days[k];
    const c = el('div', { className: 'd' + (info ? ' has ' + (cls(info.pnl) || 'flat') : '') });
    if (info) {
      c.textContent = (info.pnl < 0 ? '-' : '') + '$' + Math.abs(info.pnl).toFixed(Math.abs(info.pnl) >= 100 ? 0 : 2);
      c.dataset.tip = `${d} ${monthName(d0.getMonth())} · ${usd(info.pnl)}${info.pct !== null ? ' (' + pct(info.pct) + ')' : ''} · ${info.trades} trade(s)`;
    } else c.dataset.tip = `${d} ${monthName(d0.getMonth())}`;
    cells.push(c);
  }
  $('cal').replaceChildren(...cells);
}
$('calPrev').addEventListener('click', () => { const d = calMonth || new Date(new Date().getFullYear(), new Date().getMonth(), 1); calMonth = new Date(d.getFullYear(), d.getMonth() - 1, 1); renderCalendar(); });
$('calNext').addEventListener('click', () => { const d = calMonth || new Date(new Date().getFullYear(), new Date().getMonth(), 1); calMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1); renderCalendar(); });

// stepped area chart: cumulative PnL or capital after each trade
function renderChart(curve) {
  const pts = curve.map((c) => ({ at: c.at, v: chartMode === 'pnl' ? c.pnl : c.capital })).filter((p) => Number.isFinite(p.v));
  if (chartMode === 'pnl' && pts.length) pts.unshift({ at: pts[0].at, v: 0 });
  if (pts.length < 2) { $('chart').replaceChildren(el('div', { className: 'none', textContent: 'Pas assez de trades sur la période.' })); return; }
  const W = 400, H = 170;
  const vs = pts.map((p) => p.v), lo = Math.min(...vs, chartMode === 'pnl' ? 0 : Infinity), hi = Math.max(...vs, chartMode === 'pnl' ? 0 : -Infinity);
  const y = (v) => (hi === lo ? H / 2 : 6 + (1 - (v - lo) / (hi - lo)) * (H - 12));
  const x = (i) => (i / (pts.length - 1)) * W;
  let d = `M0 ${y(pts[0].v)}`;
  for (let i = 1; i < pts.length; i++) d += ` H${x(i)} V${y(pts[i].v)}`;
  const last = pts[pts.length - 1].v, up = chartMode === 'pnl' ? last >= 0 : last >= pts[0].v;
  const col = up ? '#70f5b5' : '#ff6872';
  const base = chartMode === 'pnl' ? y(0) : H;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  svg.innerHTML = `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".45"/><stop offset="1" stop-color="${col}" stop-opacity=".02"/></linearGradient></defs>
    <path d="${d} V${base} H0 Z" fill="url(#g)"/>
    ${chartMode === 'pnl' ? `<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="#3a3d4a" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>` : ''}
    <path d="${d}" fill="none" stroke="${col}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
  svg.addEventListener('mousemove', (e) => {
    const r = svg.getBoundingClientRect(), i = Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1));
    const p = pts[Math.max(0, Math.min(pts.length - 1, i))];
    showTip(e, `${new Date(p.at).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${chartMode === 'pnl' ? usd(p.v) : usd(p.v, false)}`);
  });
  svg.addEventListener('mouseleave', () => { $('tip').hidden = true; });
  $('chart').replaceChildren(svg);
}

function showTip(e, text) { const t = $('tip'); t.textContent = text; t.hidden = false; t.style.left = e.clientX + 12 + 'px'; t.style.top = e.clientY + 12 + 'px'; }
$('cal').addEventListener('mousemove', (e) => { const c = e.target.closest('.d'); if (c?.dataset.tip) showTip(e, c.dataset.tip); else $('tip').hidden = true; });
$('cal').addEventListener('mouseleave', () => { $('tip').hidden = true; });

// controls
for (const b of document.querySelectorAll('.periods button')) b.addEventListener('click', () => {
  period = b.dataset.p;
  for (const x of document.querySelectorAll('.periods button')) x.classList.toggle('on', x === b);
  $('custom').hidden = period !== 'custom';
  render();
});
const day = (v, end) => (v ? new Date(v + (end ? 'T23:59:59' : 'T00:00:00')).getTime() : null);
$('from').addEventListener('change', (e) => { custom.from = day(e.target.value); render(); });
$('to').addEventListener('change', (e) => { custom.to = day(e.target.value, true); render(); });
for (const b of document.querySelectorAll('.seg button')) b.addEventListener('click', () => {
  chartMode = b.dataset.c;
  for (const x of document.querySelectorAll('.seg button')) x.classList.toggle('on', x === b);
  render();
});
for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => {
  for (const x of document.querySelectorAll('.tab')) x.classList.toggle('on', x === b);
  for (const t of ['pnl', 'feed', 'positions']) $('tab-' + t).hidden = t !== b.dataset.tab;
});

// pseudo (for the leaderboard later)
$('editName').addEventListener('click', () => { $('nameInput').value = data.profile.pseudo || ''; $('name').hidden = true; $('editName').hidden = true; $('nameInput').hidden = false; $('nameInput').focus(); });
async function saveName() {
  const v = $('nameInput').value.trim().slice(0, 24);
  $('nameInput').hidden = true; $('name').hidden = false; $('editName').hidden = false;
  data.profile = { ...data.profile, pseudo: v };
  render();
  await chrome.storage.local.set({ profile: data.profile });
}
$('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { e.target.value = data.profile.pseudo || ''; e.target.blur(); } });
$('nameInput').addEventListener('blur', saveName);

$('copyId').addEventListener('click', () => { if (data.acct !== '') navigator.clipboard.writeText(String(data.acct)); });
$('refresh').addEventListener('click', load);
$('journal').addEventListener('click', () => window.open(chrome.runtime.getURL('journal.html'), '_blank'));
$('board').addEventListener('click', () => window.open(chrome.runtime.getURL('leaderboard.html'), '_blank'));
$('share').addEventListener('click', async () => {
  const { label, from, to } = range();
  const s = profileStats({ trades: data.trades, from, to });
  const txt = `${$('name').textContent} · ${label} : PnL ${usd(s.realized)} (${pct(s.roi)}) · winrate ${s.winrate === null ? '—' : s.winrate.toFixed(1) + '%'} · ${s.trades} trades (${s.wins}W/${s.losses}L)`;
  await navigator.clipboard.writeText(txt);
  $('share').textContent = '✓'; setTimeout(() => { $('share').textContent = '⇪'; }, 1200);
});
setInterval(() => { if (!document.hidden) render(); }, 30000); // "active Xs ago", open durations

load();
