// Sessions, deposits / withdrawals and day / month totals. Pure functions, shared by the overlay and the journal page.
//
// Deposits and withdrawals ("flows") are spotted from the collateral: with no position open and no trade
// closing, nothing in trading moves the collateral, so any change is money coming in or going out.

export const FLOW_MIN = 0.01;      // smaller changes are rounding noise
export const QUIET_MS = 15000;     // after a close, wait this long before reading a change as a flow

// Collateral moved from `prev` to `next`: is it a deposit (+) / withdrawal (-)? Returns the amount or 0.
export function flowAmount({ prev, next, flat, lastCloseAt, now }) {
  if (!Number.isFinite(prev) || !Number.isFinite(next) || !flat) return 0;
  if (lastCloseAt && now - lastCloseAt < QUIET_MS) return 0;
  const d = next - prev;
  return Math.abs(d) >= FLOW_MIN ? d : 0;
}

// Two Lighter tabs see the same flow: keep one.
export function addFlow(flows, f) {
  if (flows.some((x) => Math.abs(x.amount - f.amount) < 1e-6 && Math.abs(x.at - f.at) < 20000)) return flows;
  return [...flows, f].sort((a, b) => a.at - b.at);
}

const inRange = (t, s, e) => t >= s && t <= e;

// Summary of a session (s.end missing = still running, use `now` and `capNow`).
// Result = capital at the end - capital at the start - deposits + withdrawals: money in or out is not a gain or a loss.
// A session is cut after this long with nobody there (asleep, away, computer off).
export const IDLE_MS = 30 * 60 * 1000;

// Last thing that happened in a session: a market trade closing or money moving (else its start).
export function lastEventAt(s, flows, trades) {
  const end = s.end ?? Infinity;
  let t = s.start;
  for (const x of trades) if (x.market !== false && inRange(x.closedAt, s.start, end)) t = Math.max(t, x.closedAt);
  for (const f of flows) if (inRange(f.at, s.start, end)) t = Math.max(t, f.at);
  return t;
}

// A finished session left running long after its last trade ends at that trade: the idle time was not trading.
// Capital does not move with no position open, so the result stays the same.
export function trimIdle(s, flows, trades, idle = IDLE_MS) {
  if (s.end === undefined || s.end === null) return s;
  const last = lastEventAt(s, flows, trades);
  return s.end - last > idle ? { ...s, end: last, idleCut: true } : s;
}

// Time spent trading: all session durations added up (a running session counts until now).
export function tradingTime(sessions, now = Date.now()) {
  return sessions.reduce((a, s) => a + Math.max(0, (s.end ?? now) - s.start), 0);
}

// Time spent in a position: trade durations added up, overlaps (two markets at once) counted once.
export function timeInTrade(trades) {
  const iv = trades.filter((t) => t.closedAt > t.openedAt).map((t) => [t.openedAt, t.closedAt]).sort((a, b) => a[0] - b[0]);
  let total = 0, end = -Infinity;
  for (const [a, b] of iv) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total;
}

// Time in trade per month of one year (index 0 = January), by closing date like the month totals.
export function monthTradeTime(trades, year) {
  return Array.from({ length: 12 }, (_, m) => timeInTrade(trades.filter((t) => { const d = new Date(t.closedAt); return d.getFullYear() === year && d.getMonth() === m; })));
}

export function sessionSummary(s, flows, trades, { now = Date.now(), capNow } = {}) {
  const end = s.end ?? now;
  const endCap = s.endCap ?? capNow;
  const fl = flows.filter((f) => inRange(f.at, s.start, end));
  const deposits = fl.filter((f) => f.amount > 0).reduce((a, f) => a + f.amount, 0);
  const withdrawals = -fl.filter((f) => f.amount < 0).reduce((a, f) => a + f.amount, 0);
  const tr = trades.filter((t) => t.market !== false && inRange(t.closedAt, s.start, end)); // limit / stop fills are not session trades
  const done = tr.filter((t) => t.pnl !== null && t.pnl !== undefined);
  const wins = done.filter((t) => t.pnl > 0).length;
  const result = Number.isFinite(endCap) && Number.isFinite(s.startCap) ? endCap - s.startCap - deposits + withdrawals : null;
  const invested = s.startCap + deposits;
  return {
    start: s.start, end, running: s.end === undefined || s.end === null,
    startCap: s.startCap, endCap, deposits, withdrawals, result,
    pct: result !== null && invested > 0 ? (result / invested) * 100 : null,
    trades: tr.length, wins, losses: done.filter((t) => t.pnl < 0).length,
    winRate: done.length ? (wins / done.length) * 100 : null,
    best: done.length ? Math.max(...done.map((t) => t.pnl)) : null,
    worst: done.length ? Math.min(...done.map((t) => t.pnl)) : null,
    tradesPnl: done.reduce((a, t) => a + t.pnl, 0),
  };
}

// Local calendar day key, e.g. "2026-12-11".
export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// { "2026-12-11": { pnl, trades, wins, losses, startCap, pct } } from closed trades.
// startCap = capital just before the day's first trade; pct = day PnL in % of it.
export function dailyTotals(trades) {
  const days = {};
  for (const t of trades) {
    if (t.pnl === null || t.pnl === undefined) continue;
    const k = dayKey(t.closedAt);
    const d = (days[k] ||= { pnl: 0, trades: 0, wins: 0, losses: 0, firstOpen: Infinity, startCap: null });
    d.pnl += t.pnl; d.trades++;
    if (t.pnl > 0) d.wins++; else if (t.pnl < 0) d.losses++;
    if (t.openedAt < d.firstOpen && Number.isFinite(t.before)) { d.firstOpen = t.openedAt; d.startCap = t.before; }
  }
  for (const d of Object.values(days)) { d.pct = d.startCap > 0 ? (d.pnl / d.startCap) * 100 : null; delete d.firstOpen; }
  return days;
}

// Month totals of one year: index 0 = January.
export function monthTotals(days, year) {
  const months = Array.from({ length: 12 }, () => ({ pnl: 0, trades: 0, days: 0, wins: 0, losses: 0 }));
  for (const [k, d] of Object.entries(days)) {
    const [y, m] = k.split('-').map(Number);
    if (y !== year) continue;
    const mt = months[m - 1];
    mt.pnl += d.pnl; mt.trades += d.trades; mt.days++; mt.wins += d.wins; mt.losses += d.losses;
  }
  return months;
}

// ---------- Excel export: sheets for makeXlsx() ----------
const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
export const monthName = (i) => MONTHS[i];
const fmtDate = (ms) => new Date(ms).toLocaleDateString('fr-FR');
const fmtTime = (ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const minutes = (ms) => Math.round(ms / 600) / 100; // duration in minutes, 2 decimals
const pnlCell = (x) => (x === null || x === undefined ? null : { v: x, s: x > 0 ? 'up' : x < 0 ? 'down' : 'money' });
const head = (...h) => h.map((v) => ({ v, s: 'head' }));

export function workbookSheets({ sessions, flows, trades }, year) {
  const sums = sessions.map((s) => sessionSummary(s, flows, trades)).sort((a, b) => a.start - b.start);
  const sessionRows = sums.map((s) => [
    fmtDate(s.start), fmtTime(s.start), fmtTime(s.end), minutes(s.end - s.start),
    { v: s.startCap, s: 'money' }, { v: s.deposits, s: 'money' }, { v: s.withdrawals, s: 'money' }, { v: s.endCap, s: 'money' },
    pnlCell(s.result), s.pct === null ? null : Math.round(s.pct * 100) / 100,
    s.trades, s.winRate === null ? null : Math.round(s.winRate), pnlCell(s.best), pnlCell(s.worst),
  ]);
  const total = sums.reduce((a, s) => a + (s.result || 0), 0);

  const sorted = [...trades].sort((a, b) => a.closedAt - b.closedAt);
  const tradeRows = sorted.map((t) => [
    fmtDate(t.closedAt), fmtTime(t.openedAt), fmtTime(t.closedAt), minutes(t.closedAt - t.openedAt), t.symbol,
    t.side === 'long' ? 'Long' : 'Short', t.size, t.entry, t.margin === null ? null : { v: t.margin, s: 'money' }, t.leverage, pnlCell(t.pnl),
    t.pnl !== null && t.margin ? Math.round((t.pnl / t.margin) * 10000) / 100 : null,
  ]);

  const days = dailyTotals(trades);
  const months = monthTotals(days, year);
  const inTrade = monthTradeTime(trades, year);
  const calRows = MONTHS.map((name, m) => {
    const row = [{ v: name, s: 'head' }];
    for (let d = 1; d <= 31; d++) {
      const k = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      row.push(d > new Date(year, m + 1, 0).getDate() ? null : pnlCell(days[k]?.pnl));
    }
    row.push(months[m].trades ? pnlCell(months[m].pnl) : null, months[m].trades || null, inTrade[m] ? minutes(inTrade[m]) : null);
    return row;
  });
  const yearTotal = months.reduce((a, m) => a + m.pnl, 0);

  const dayRows = Object.entries(days).filter(([k]) => k.startsWith(year + '-')).sort()
    .map(([k, d]) => [k.split('-').reverse().join('/'), pnlCell(d.pnl), d.pct === null ? null : Math.round(d.pct * 100) / 100, d.trades, d.wins, d.losses]);

  const flowRows = [...flows].sort((a, b) => a.at - b.at).map((f) => [fmtDate(f.at), fmtTime(f.at), f.amount > 0 ? 'Dépôt' : 'Retrait', { v: f.amount, s: 'money' }]);

  return [
    { name: `Calendrier ${year}`, cols: [12, ...Array(31).fill(7), 11, 8, 12],
      rows: [[{ v: 'Mois', s: 'head' }, ...Array.from({ length: 31 }, (_, i) => ({ v: i + 1, s: 'head' })), ...head('Total', 'Trades', 'En trade (min)')],
        ...calRows, [{ v: `Total ${year}`, s: 'head' }, ...Array(31).fill(null), { v: yearTotal, s: 'total' }, months.reduce((a, m) => a + m.trades, 0), minutes(inTrade.reduce((a, x) => a + x, 0))]] },
    { name: 'Sessions', cols: [11, 7, 7, 10, 11, 10, 10, 11, 11, 10, 8, 11, 10, 10],
      rows: [head('Date', 'Début', 'Fin', 'Durée (min)', 'Capital départ', 'Dépôts', 'Retraits', 'Capital fin', 'Résultat $', 'Résultat %', 'Trades', '% gagnants', 'Meilleur', 'Pire'),
        ...sessionRows, ...(sums.length ? [['Total', null, null, minutes(tradingTime(sessions)), null, null, null, null, { v: total, s: 'total' }]] : [])] },
    { name: `Jours ${year}`, cols: [12, 11, 11, 8, 9, 9], rows: [head('Jour', 'PnL $', 'PnL % capital', 'Trades', 'Gagnants', 'Perdants'), ...dayRows] },
    { name: 'Trades', cols: [11, 8, 8, 10, 8, 7, 9, 10, 9, 7, 10, 9],
      rows: [head('Date', 'Ouverture', 'Clôture', 'Durée (min)', 'Marché', 'Sens', 'Taille', 'Prix entrée', 'Mise $', 'Levier', 'PnL $', 'PnL %'), ...tradeRows] },
    { name: 'Dépôts et retraits', cols: [11, 8, 9, 10], rows: [head('Date', 'Heure', 'Type', 'Montant $'), ...flowRows] },
  ];
}
