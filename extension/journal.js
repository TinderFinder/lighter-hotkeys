import { sessionSummary, tradingTime, timeInTrade, monthTradeTime, dailyTotals, monthTotals, dayKey, monthName, workbookSheets } from './journal-core.js';
import { formatDuration } from './trades.js';
import { makeXlsx } from './xlsx.js';

const $ = (id) => document.getElementById(id);
const money = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2) + ' $');
const cls = (x) => (x > 0 ? 'up' : x < 0 ? 'down' : '');
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const fmtDate = (ms) => new Date(ms).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = (ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

let data = { sessions: [], flows: [], trades: [], session: null };
let year = new Date().getFullYear();
let selected = null; // { kind: 'day', key } | { kind: 'session', start }

async function load() {
  const s = await chrome.storage.local.get(['sessions', 'flows', 'trades', 'session']);
  data = { sessions: s.sessions || [], flows: s.flows || [], trades: s.trades || [], session: s.session || null };
  render();
}
chrome.storage.onChanged.addListener((c) => { if (c.sessions || c.flows || c.trades || c.session) load(); });

function render() {
  $('yearLabel').textContent = year;
  const days = dailyTotals(data.trades);
  renderKpis(days);
  renderCalendar(days);
  renderSessions();
  renderDetail();
}

function renderKpis(days) {
  const months = monthTotals(days, year);
  const yearPnl = months.reduce((a, m) => a + m.pnl, 0);
  const tradesY = data.trades.filter((t) => new Date(t.closedAt).getFullYear() === year && t.pnl !== null);
  const wins = tradesY.filter((t) => t.pnl > 0).length;
  const losses = tradesY.filter((t) => t.pnl < 0).length;
  const dayVals = Object.entries(days).filter(([k]) => k.startsWith(year + '-')).map(([, d]) => d.pnl);
  const thisMonth = new Date().getFullYear() === year ? months[new Date().getMonth()].pnl : null;
  const sessY = data.sessions.filter((s) => new Date(s.start).getFullYear() === year);
  const kpi = (label, value, c = '', sub = '') => el('div', { className: 'kpi' }, el('span', { textContent: label }), el('b', { className: c, textContent: value }), ...(sub ? [el('small', { textContent: sub })] : []));
  const durs = tradesY.filter((t) => t.closedAt > t.openedAt).map((t) => t.closedAt - t.openedAt);
  const longest = durs.length ? tradesY.find((t) => t.closedAt - t.openedAt === Math.max(...durs)) : null;
  $('kpis').replaceChildren(
    kpi(`Résultat ${year}`, money(yearPnl), cls(yearPnl)),
    kpi('Ce mois-ci', thisMonth === null ? '—' : money(thisMonth), cls(thisMonth)),
    kpi('Trades', String(tradesY.length)),
    kpi('% gagnants', tradesY.length ? Math.round((wins / tradesY.length) * 100) + ' %' : '—', '', tradesY.length ? `${wins} gagnant${wins > 1 ? 's' : ''} · ${losses} perdant${losses > 1 ? 's' : ''}` : ''),
    kpi('Plus long trade', longest ? formatDuration(longest.closedAt - longest.openedAt) : '—', '', longest ? `${longest.symbol} · ${fmtDate(longest.openedAt)}` : ''),
    kpi('Durée moyenne', durs.length ? formatDuration(durs.reduce((a, x) => a + x, 0) / durs.length) : '—'),
    kpi('Meilleur jour', dayVals.length ? money(Math.max(...dayVals)) : '—', dayVals.length ? cls(Math.max(...dayVals)) : ''),
    kpi('Pire jour', dayVals.length ? money(Math.min(...dayVals)) : '—', dayVals.length ? cls(Math.min(...dayVals)) : ''),
    kpi('Sessions', String(sessY.length) + (data.session ? ' + 1 en cours' : '')),
    kpi(`Temps de trading ${year}`, formatDuration(tradingTime([...sessY, ...(data.session && new Date(data.session.start).getFullYear() === year ? [data.session] : [])]))),
    kpi('Temps total', formatDuration(tradingTime([...data.sessions, ...(data.session ? [data.session] : [])]))),
    kpi(`Temps en trade ${year}`, formatDuration(timeInTrade(data.trades.filter((t) => new Date(t.closedAt).getFullYear() === year)))),
    kpi('Temps en trade total', formatDuration(timeInTrade(data.trades))),
  );
}

function renderCalendar(days) {
  const months = monthTotals(days, year);
  const inTrade = monthTradeTime(data.trades, year);
  const max = Math.max(0.01, ...Object.entries(days).filter(([k]) => k.startsWith(year + '-')).map(([, d]) => Math.abs(d.pnl)));
  const today = dayKey(Date.now());
  const cards = months.map((mt, m) => {
    const card = el('div', { className: 'month' + (new Date().getFullYear() === year && new Date().getMonth() === m ? ' current' : '') });
    card.append(el('div', { className: 'mhead' },
      el('b', { textContent: monthName(m) }, el('small', { textContent: mt.trades ? `${mt.trades} trade${mt.trades > 1 ? 's' : ''}` : '' })),
      el('span', { className: 'num ' + cls(mt.pnl), textContent: mt.trades ? money(mt.pnl) : '' })));
    if (mt.trades) card.append(el('div', { className: 'mtime' },
      el('span', { textContent: `⏱ ${formatDuration(inTrade[m])} en trade` }),
      el('span', { textContent: `${Math.round((mt.wins / mt.trades) * 100)} % gagnants · ${mt.wins} G / ${mt.losses} P`, title: `${mt.wins} gagnant(s), ${mt.losses} perdant(s) sur ${mt.trades} trade(s)` })));
    const grid = el('div', { className: 'days' });
    for (const d of ['L', 'M', 'M', 'J', 'V', 'S', 'D']) grid.append(el('div', { className: 'dow', textContent: d }));
    const first = (new Date(year, m, 1).getDay() + 6) % 7; // Monday first
    for (let i = 0; i < first; i++) grid.append(el('div', { className: 'day blank' }));
    const n = new Date(year, m + 1, 0).getDate();
    for (let d = 1; d <= n; d++) {
      const key = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const info = days[key];
      const cell = el('button', { className: 'day' + (info ? ' has' : '') + (key === today ? ' today' : '') + (selected?.kind === 'day' && selected.key === key ? ' sel' : '') }, String(d));
      if (info) {
        const a = 0.25 + 0.75 * Math.min(1, Math.abs(info.pnl) / max);
        cell.style.background = info.pnl > 0 ? `rgba(46,204,113,${a})` : info.pnl < 0 ? `rgba(255,77,79,${a})` : '#3a3f48';
        cell.append(el('span', { className: 'p', textContent: (info.pnl >= 0 ? '+' : '−') + Math.abs(info.pnl).toFixed(2) }));
        const pct = info.pct === null ? '' : (info.pct >= 0 ? '+' : '−') + Math.abs(info.pct).toFixed(1) + '%';
        if (pct) cell.append(el('span', { className: 'pp', textContent: pct }));
        cell.title = `${info.trades} trade(s) · ${money(info.pnl)}${pct ? ` · ${pct} du capital de départ (${info.startCap.toFixed(2)} $)` : ''}`;
        cell.addEventListener('click', () => { selected = { kind: 'day', key }; render(); $('detail').scrollIntoView({ behavior: 'smooth' }); });
      } else cell.disabled = true;
      grid.append(cell);
    }
    card.append(grid);
    return card;
  });
  $('calendar').replaceChildren(...cards);
}

function renderSessions() {
  const all = [...data.sessions.map((s) => ({ s, sum: sessionSummary(s, data.flows, data.trades) }))];
  if (data.session) all.push({ s: data.session, sum: sessionSummary(data.session, data.flows, data.trades, { capNow: NaN }) });
  const rows = all.filter(({ s }) => new Date(s.start).getFullYear() === year).sort((a, b) => b.s.start - a.s.start);
  const headRow = el('tr', {}, ...['Date', 'Début', 'Fin', 'Durée', 'Capital départ', 'Dépôts', 'Retraits', 'Capital fin', 'Résultat', '%', 'Trades', '% gagnants', 'Meilleur', 'Pire']
    .map((h) => el('th', { textContent: h })));
  const body = rows.map(({ s, sum }) => {
    const tr = el('tr', { className: 'click' + (selected?.kind === 'session' && selected.start === s.start ? ' sel' : '') },
      el('td', { textContent: fmtDate(sum.start) }),
      el('td', { textContent: fmtTime(sum.start) }),
      el('td', { textContent: sum.running ? 'en cours' : fmtTime(sum.end) }),
      el('td', { textContent: formatDuration(sum.end - sum.start) }),
      el('td', { className: 'num', textContent: sum.startCap.toFixed(2) + ' $' }),
      el('td', { className: 'num', textContent: sum.deposits ? '+' + sum.deposits.toFixed(2) + ' $' : '—' }),
      el('td', { className: 'num', textContent: sum.withdrawals ? '−' + sum.withdrawals.toFixed(2) + ' $' : '—' }),
      el('td', { className: 'num', textContent: Number.isFinite(sum.endCap) ? sum.endCap.toFixed(2) + ' $' : '—' }),
      el('td', { className: 'num ' + cls(sum.result), textContent: money(sum.result) }),
      el('td', { className: 'num ' + cls(sum.result), textContent: sum.pct === null ? '—' : (sum.pct >= 0 ? '+' : '−') + Math.abs(sum.pct).toFixed(1) + ' %' }),
      el('td', { textContent: String(sum.trades) }),
      el('td', { textContent: sum.winRate === null ? '—' : Math.round(sum.winRate) + ' %' }),
      el('td', { className: 'num up', textContent: sum.best === null ? '—' : money(sum.best) }),
      el('td', { className: 'num down', textContent: sum.worst === null ? '—' : money(sum.worst) }));
    tr.addEventListener('click', () => { selected = { kind: 'session', start: s.start }; render(); $('detail').scrollIntoView({ behavior: 'smooth' }); });
    return tr;
  });
  $('sessions').replaceChildren(el('thead', {}, headRow), el('tbody', {}, ...(body.length ? body
    : [el('tr', {}, el('td', { className: 'empty', colSpan: 14, textContent: 'Aucune session cette année. Démarre-en une avec ▶ dans l\'overlay.' }))])));
}

function tradesTable(trades) {
  if (!trades.length) return el('p', { className: 'empty', textContent: 'Aucun trade enregistré.' });
  const head = el('tr', {}, ...['Ouverture', 'Clôture', 'Durée', 'Marché', 'Sens', 'Taille', 'Prix entrée', 'Mise', 'Levier', 'PnL', 'PnL %'].map((h) => el('th', { textContent: h })));
  const rows = [...trades].sort((a, b) => a.closedAt - b.closedAt).map((t) => el('tr', {},
    el('td', { textContent: fmtTime(t.openedAt) }), el('td', { textContent: fmtTime(t.closedAt) }),
    el('td', { textContent: formatDuration(t.closedAt - t.openedAt) }), el('td', { textContent: t.symbol }),
    el('td', { className: t.side === 'long' ? 'L' : 'S', textContent: t.side === 'long' ? 'Long' : 'Short' }),
    el('td', { className: 'num', textContent: String(t.size) }), el('td', { className: 'num', textContent: String(t.entry) }),
    el('td', { className: 'num', textContent: t.margin === null ? '—' : t.margin.toFixed(2) + ' $' }),
    el('td', { textContent: t.leverage ? t.leverage + 'x' : '—' }),
    el('td', { className: 'num ' + cls(t.pnl), textContent: money(t.pnl) }),
    el('td', { className: 'num ' + cls(t.pnl), textContent: t.pnl !== null && t.margin ? ((t.pnl / t.margin) * 100).toFixed(1) + ' %' : '—' })));
  return el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, head), el('tbody', {}, ...rows)));
}

function renderDetail() {
  if (!selected) { $('detail').hidden = true; return; }
  $('detail').hidden = false;
  let title, trades;
  if (selected.kind === 'day') {
    trades = data.trades.filter((t) => dayKey(t.closedAt) === selected.key);
    const pnl = trades.reduce((a, t) => a + (t.pnl || 0), 0);
    title = `${fmtDate(new Date(selected.key + 'T12:00').getTime())} · ${money(pnl)}`;
  } else {
    const s = data.sessions.find((x) => x.start === selected.start) || data.session;
    const sum = sessionSummary(s, data.flows, data.trades, { capNow: NaN });
    trades = data.trades.filter((t) => t.closedAt >= sum.start && t.closedAt <= sum.end);
    title = `Session du ${fmtDate(sum.start)} ${fmtTime(sum.start)} → ${sum.running ? 'en cours' : fmtTime(sum.end)} · ${money(sum.result)}`;
  }
  $('detailTitle').textContent = title;
  $('detailBody').replaceChildren(tradesTable(trades));
}

$('prevYear').addEventListener('click', () => { year--; selected = null; render(); });
$('nextYear').addEventListener('click', () => { year++; selected = null; render(); });
$('export').addEventListener('click', () => {
  const bytes = makeXlsx(workbookSheets(data, year));
  const a = el('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), download: `Journal-trading-${year}.xlsx` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});

load();
$('profile').addEventListener('click', () => window.open(chrome.runtime.getURL('profile.html'), '_blank'));
