import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profileStats } from '../extension/profile-core.js';

const M = 60000;
const T = (o) => ({ symbol: 'BTC', side: 'long', size: 0.01, entry: 100000, leverage: 50, margin: 20, before: 100, ...o });

test('profile stats: pnl, roi, winrate, holds, buckets, markets, curve', () => {
  const trades = [
    T({ openedAt: 0, closedAt: 10 * M, pnl: 10, before: 100 }), // ROI 50 %
    T({ openedAt: 20 * M, closedAt: 21 * M, pnl: -5, before: 110, side: 'short' }), // -25 %
    T({ openedAt: 30 * M, closedAt: 30 * M + 10000, pnl: 120, before: 105, symbol: 'ETH', margin: 20 }), // 600 %, < 30 s
    T({ openedAt: 40 * M, closedAt: 50 * M, pnl: null }), // not settled: ignored
  ];
  const s = profileStats({ trades, now: 60 * M });
  assert.equal(s.trades, 3); assert.equal(s.wins, 2); assert.equal(s.losses, 1);
  assert.equal(s.realized, 125); assert.equal(s.roi, 125); // over the capital before the first trade (100)
  assert.equal(s.medianHold, M);
  assert.deepEqual(s.dist, [1, 0, 1, 1, 0]);
  assert.deepEqual(s.markets, [{ symbol: 'BTC', n: 2 }, { symbol: 'ETH', n: 1 }]);
  assert.deepEqual(s.curve.map((c) => c.pnl), [10, 5, 125]);
  assert.equal(s.capital, 225);
  assert.equal(s.risk.quick, 1); assert.equal(s.risk.lossStreak, 1);
  const btc = s.table.find((r) => r.symbol === 'BTC');
  assert.equal(btc.pnl, 5); assert.equal(btc.trades, 2); assert.equal(btc.roi, 12.5);
});

test('profile stats: period filter and open positions', () => {
  const trades = [T({ openedAt: 0, closedAt: M, pnl: 1 }), T({ openedAt: 5 * M, closedAt: 6 * M, pnl: 2, before: 101 })];
  const s = profileStats({ trades, from: 2 * M, open: { 1: { symbol: 'SOL', side: 'long', size: 1, entry: 200, openedAt: 8 * M } }, live: { capital: 103, upnl: { SOL: 1.5 } }, now: 10 * M });
  assert.equal(s.trades, 1); assert.equal(s.realized, 2); assert.equal(s.upnl, 1.5); assert.equal(s.capital, 103);
  assert.equal(s.medianOpen, 2 * M); assert.equal(s.positions, 1);
  assert.ok(s.table.some((r) => r.symbol === 'SOL' && r.position && r.upnl === 1.5));
});
