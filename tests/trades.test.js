import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onPositions, settle, addTrades, formatDuration } from '../extension/trades.js';

const pos = (position, sign = 1, entry = 1500) => ({ 0: { symbol: 'ETH', position: String(position), sign, avg_entry_price: String(entry), initial_margin_fraction: '2.00' } });

test('open then close gives one trade with margin, leverage, duration and pnl', () => {
  const open = {};
  assert.deepEqual(onPositions(open, pos(0), { now: 0, collateral: 10 }), []);
  assert.deepEqual(onPositions(open, pos(0.35), { now: 1000, collateral: 10 }), []);
  assert.deepEqual(onPositions(open, pos(0.35), { now: 2000, collateral: 10 }), []); // same position again
  const [t] = onPositions(open, pos(0), { now: 61000, collateral: 10 });
  assert.equal(t.side, 'long');
  assert.equal(t.leverage, 50);
  assert.equal(t.margin, (0.35 * 1500) / 50);
  assert.equal(t.closedAt - t.openedAt, 60000);
  assert.equal(t.pnl, null);
  settle(t, 10.5);
  assert.ok(Math.abs(t.pnl - 0.5) < 1e-9);
  assert.deepEqual(open, {});
});

test('short side and flip long -> short closes the long', () => {
  const open = {};
  onPositions(open, pos(0.1, 1), { now: 0, collateral: 10 });
  const closed = onPositions(open, pos(0.1, -1), { now: 5000, collateral: 9.9 });
  assert.equal(closed.length, 1);
  assert.equal(closed[0].side, 'long');
  assert.equal(open[0].side, 'short');
});

test('journal: newest first, duplicates from two tabs removed', () => {
  const a = { symbol: 'ETH', side: 'long', size: 0.3, closedAt: 1000 };
  const b = { symbol: 'ETH', side: 'long', size: 0.3, closedAt: 2500 }; // same trade seen by another tab
  const c = { symbol: 'ETH', side: 'short', size: 0.3, closedAt: 9000 };
  assert.deepEqual(addTrades(addTrades([], [a]), [b, c]).map((t) => t.closedAt), [9000, 2500]);
});

test('durations', () => {
  assert.equal(formatDuration(4200), '4 s');
  assert.equal(formatDuration(185000), '3 min 05');
  assert.equal(formatDuration(3_725_000), '1 h 02');
});
