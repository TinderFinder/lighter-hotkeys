// Profile stats (the profile page), from the trade journal. Pure functions: the same page will show friends'
// profiles later, built from the same kind of data.

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const sum = (xs) => xs.reduce((a, x) => a + x, 0);
const done = (t) => t.pnl !== null && t.pnl !== undefined;
export const tradeRoi = (t) => (t.margin > 0 ? (t.pnl / t.margin) * 100 : null); // % of the margin put in
const notional = (t) => (Number(t.size) || 0) * (Number(t.entry) || 0);

// ROI buckets, like a memecoin profile but on the margin of each trade
export const BUCKETS = ['> 500%', '200% ~ 500%', '0% ~ 200%', '-50% ~ 0%', '< -50%'];
const bucketOf = (roi) => (roi > 500 ? 0 : roi > 200 ? 1 : roi >= 0 ? 2 : roi >= -50 ? 3 : 4);

// Style tags from the trading habits
export function tags({ medianHold, firstAt, now, trades }) {
  const out = [];
  if (firstAt && now - firstAt < 30 * 86400000) out.push('Nouveau');
  if (medianHold !== null) out.push(medianHold < 60000 ? 'Scalpeur' : medianHold < 3600000 ? 'Day trader' : 'Swing trader');
  if (trades >= 1000) out.push('1000+ trades');
  return out;
}

// Longest run of losing trades (in closing order)
function lossStreak(ts) {
  let best = 0, cur = 0;
  for (const t of ts) { cur = t.pnl < 0 ? cur + 1 : 0; best = Math.max(best, cur); }
  return best;
}

// All stats of a period. trades: the journal (closed trades); open: open trades { id: { symbol, side, size, entry, leverage, openedAt } }
// live: { capital, upnl: { symbol: usd } } as last seen by the overlay.
export function profileStats({ trades, open = {}, live = null, from = 0, to = Infinity, now = Date.now() }) {
  const all = trades.filter(done).sort((a, b) => a.closedAt - b.closedAt);
  const ts = all.filter((t) => t.closedAt >= from && t.closedAt <= to);
  const wins = ts.filter((t) => t.pnl > 0).length, losses = ts.filter((t) => t.pnl < 0).length;
  const realized = sum(ts.map((t) => t.pnl));
  const first = [...ts].sort((a, b) => a.openedAt - b.openedAt)[0];
  const capStart = first && Number.isFinite(first.before) ? first.before : null;
  const holds = ts.filter((t) => t.closedAt > t.openedAt).map((t) => t.closedAt - t.openedAt);
  const rois = ts.map(tradeRoi).filter((x) => x !== null);
  const longs = ts.filter((t) => t.side === 'long'), shorts = ts.filter((t) => t.side !== 'long');
  const openList = Object.values(open);
  const upnl = live?.upnl ? sum(Object.values(live.upnl).filter(Number.isFinite)) : null;

  const dist = BUCKETS.map(() => 0);
  for (const r of rois) dist[bucketOf(r)]++;

  // markets: share of trades, top 3 + others
  const byMarket = {};
  for (const t of ts) (byMarket[t.symbol] ||= []).push(t);
  const mk = Object.entries(byMarket).map(([symbol, list]) => ({ symbol, n: list.length })).sort((a, b) => b.n - a.n);
  const markets = mk.slice(0, 3);
  if (mk.length > 3) markets.push({ symbol: 'Autres', n: sum(mk.slice(3).map((m) => m.n)) });

  // per-market table (with open positions even without closed trades in the period)
  const symbols = new Set([...Object.keys(byMarket), ...openList.map((t) => t.symbol)]);
  const table = [...symbols].map((symbol) => {
    const list = byMarket[symbol] || [];
    const margin = sum(list.map((t) => t.margin || 0));
    const pnl = sum(list.map((t) => t.pnl));
    const pos = openList.find((t) => t.symbol === symbol) || null;
    const hs = list.filter((t) => t.closedAt > t.openedAt).map((t) => t.closedAt - t.openedAt);
    return {
      symbol, pnl, roi: margin > 0 ? (pnl / margin) * 100 : null,
      upnl: live?.upnl?.[symbol] ?? null,
      volLong: sum(list.filter((t) => t.side === 'long').map(notional)), volShort: sum(list.filter((t) => t.side !== 'long').map(notional)),
      position: pos, firstAt: list.length ? Math.min(...list.map((t) => t.openedAt)) : null, lastAt: list.length ? Math.max(...list.map((t) => t.closedAt)) : null,
      trades: list.length, hold: hs.length ? sum(hs) / hs.length : null,
    };
  }).sort((a, b) => b.lastAt - a.lastAt);

  // cumulative PnL and capital curve, trade by trade
  let run = 0;
  const curve = ts.map((t) => ({ at: t.closedAt, pnl: (run += t.pnl), capital: Number.isFinite(t.before) ? t.before + t.pnl : null }));

  const worstPct = ts.filter((t) => t.before > 0).map((t) => (t.pnl / t.before) * 100);
  const quick = ts.filter((t) => t.closedAt - t.openedAt < 30000).length;
  const medianHold = median(holds);
  const firstAt = all.length ? Math.min(...all.map((t) => t.openedAt)) : null;
  const lastAt = Math.max(all.length ? all[all.length - 1].closedAt : 0, ...openList.map((t) => t.openedAt));

  return {
    realized, roi: capStart > 0 ? (realized / capStart) * 100 : null, upnl,
    trades: ts.length, wins, losses, winrate: ts.length ? (wins / ts.length) * 100 : null,
    volLong: sum(longs.map(notional)), volShort: sum(shorts.map(notional)),
    medianHold, medianOpen: median(openList.map((t) => now - t.openedAt)),
    medianLev: median(ts.map((t) => t.leverage).filter((x) => x > 0)), medianRoi: median(rois),
    best: ts.length ? Math.max(...ts.map((t) => t.pnl)) : null, limits: ts.filter((t) => t.market === false).length,
    avgLong: longs.length ? sum(longs.map((t) => t.margin || 0)) / longs.length : null, avgShort: shorts.length ? sum(shorts.map((t) => t.margin || 0)) / shorts.length : null,
    dist, markets, table, curve,
    risk: { quick, quickPct: ts.length ? (quick / ts.length) * 100 : 0, lossStreak: lossStreak(ts), worstPct: worstPct.length ? Math.min(...worstPct) : null },
    capital: live?.capital ?? (all.length && Number.isFinite(all[all.length - 1].before) ? all[all.length - 1].before + all[all.length - 1].pnl : null),
    positions: openList.length, firstAt, lastAt: lastAt || null,
    tags: tags({ medianHold, firstAt, now, trades: all.length }),
  };
}
