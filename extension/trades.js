// Trade journal built from what the overlay already receives (positions + collateral): no extra request.
// A trade = a position going from 0 to non-zero, then back to 0 on the same market.
// PnL = collateral after the close - collateral before the open: what really landed in the account.

export const KEEP = 5000; // trades kept in storage (the journal uses them all; the overlay shows the last 10)

// open: { [marketId]: { symbol, side, size, entry, leverage, openedAt, before } }
// Returns the trades that just closed (pnl still null: it is set by settle() once collateral has moved).
export function onPositions(open, positions, { now, collateral }) {
  const closed = [];
  for (const [id, p] of Object.entries(positions || {})) {
    const size = Math.abs(Number(p.position) || 0);
    const cur = open[id];
    if (size > 0) {
      const imf = Number(p.initial_margin_fraction);
      const leverage = imf > 0 ? Math.round(100 / imf) : null;
      const side = Number(p.sign) > 0 ? 'long' : 'short';
      if (!cur || cur.side !== side) {
        if (cur) closed.push(close(cur, now)); // flipped without passing through 0
        open[id] = { symbol: p.symbol || id, side, size, entry: Number(p.avg_entry_price), leverage, openedAt: now, before: collateral };
      } else {
        cur.size = Math.max(cur.size, size); // added to the position: keep the biggest size
        cur.entry = Number(p.avg_entry_price) || cur.entry;
        if (leverage) cur.leverage = leverage;
      }
    } else if (cur) {
      closed.push(close(cur, now));
      delete open[id];
    }
  }
  return closed;
}

function close(t, now) {
  const margin = t.leverage ? (t.size * t.entry) / t.leverage : null;
  return { symbol: t.symbol, side: t.side, size: t.size, entry: t.entry, leverage: t.leverage, margin, openedAt: t.openedAt, closedAt: now, before: t.before, pnl: null, ...(t.market !== undefined && { market: t.market }) };
}

// Called with the collateral once it has been updated after the close.
export function settle(trade, collateral) {
  if (trade.pnl === null && Number.isFinite(trade.before) && Number.isFinite(collateral)) trade.pnl = collateral - trade.before;
  return trade;
}

// Newest first, no duplicates (two Lighter tabs record the same trade), at most KEEP.
export function addTrades(list, trades) {
  const out = [...trades, ...list];
  const seen = [];
  return out.filter((t) => {
    const dup = seen.some((s) => s.symbol === t.symbol && s.side === t.side && s.size === t.size && Math.abs(s.closedAt - t.closedAt) < 5000);
    if (!dup) seen.push(t);
    return !dup;
  }).sort((a, b) => b.closedAt - a.closedAt).slice(0, KEEP);
}

export function formatDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')}`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
