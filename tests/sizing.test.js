import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeOrder, positionPnl } from '../extension/sizing.js';

test('PnL long uses bid, % on margin', () => {
  const p = positionPnl({ sign: 1, size: 2, entry: 2000, bid: 2010, ask: 2011, leverage: 50 });
  assert.equal(p.usd, 20);                 // 2 * (2010 - 2000)
  assert.equal(p.pct, 25);                 // 20 / (2*2000/50 = 80) = 25 %
});

test('PnL short uses ask, negative when price rises', () => {
  const p = positionPnl({ sign: -1, size: 1, entry: 2000, bid: 2004, ask: 2005, leverage: 10 });
  assert.equal(p.usd, -5);
  assert.equal(p.pct, -2.5);
});

test('PnL null without position', () => {
  assert.equal(positionPnl({ sign: 1, size: 0, entry: 2000, bid: 1, ask: 1, leverage: 50 }), null);
});

const base = { bid: 2000, ask: 2000, balance: 1000, leverage: 50, sizeDecimals: 4, priceDecimals: 2, minBase: 0.001 };

test('long, SL 1% of capital', () => {
  const o = computeOrder({ ...base, side: 'long', slMode: 'capitalPct', slValue: 1 });
  assert.equal(o.ok, true);
  assert.equal(o.baseAmount, 245000);      // 24.5 ETH = 1000*50*0.98/2000
  assert.equal(o.slTrigger, 199960);       // 2000 - 2000*1%/50 = 1999.6
  assert.equal(o.entryLimit, 202000);      // ask * 1.01
  assert.equal(o.slPrice, 197960);         // 1999.6 * 0.99 = 1979.604 -> floor
});

test('short, SL 5 $ away', () => {
  const o = computeOrder({ ...base, side: 'short', slMode: 'usd', slValue: 5 });
  assert.equal(o.slTrigger, 200500);
  assert.equal(o.entryLimit, 198000);      // bid * 0.99
});

test('uses ask for long and bid for short', () => {
  const l = computeOrder({ ...base, bid: 1999, ask: 2001, side: 'long', slMode: 'usd', slValue: 1 });
  const s = computeOrder({ ...base, bid: 1999, ask: 2001, side: 'short', slMode: 'usd', slValue: 1 });
  assert.equal(l.slTrigger, 200000);
  assert.equal(s.slTrigger, 200000);
});

test('refuses zero balance, bad leverage, tiny size, negative SL', () => {
  assert.equal(computeOrder({ ...base, side: 'long', slMode: 'usd', slValue: 5, balance: 0 }).ok, false);
  assert.equal(computeOrder({ ...base, side: 'long', slMode: 'usd', slValue: 5, leverage: 0 }).ok, false);
  assert.equal(computeOrder({ ...base, side: 'long', slMode: 'usd', slValue: 5, balance: 0.00001 }).ok, false);
  assert.equal(computeOrder({ ...base, side: 'long', slMode: 'usd', slValue: 5000 }).ok, false);
  assert.equal(computeOrder({ ...base, side: 'long', slMode: 'usd', slValue: 0 }).ok, false);
});

test('size follows the % of capital put in; SL in % cap still means % of the whole capital', async () => {
  const { computeOrder } = await import('../extension/sizing.js');
  const base = { side: 'long', bid: 999, ask: 1000, balance: 100, leverage: 10, slMode: 'capitalPct', slValue: 1, sizeDecimals: 4, priceDecimals: 2, minBase: 0.001 };
  const full = computeOrder(base), half = computeOrder({ ...base, sizePct: 50 });
  assert.equal(full.baseAmount, 9800);   // 100 * 10 * 0.98 / 1000 = 0.98
  assert.equal(half.baseAmount, 4900);   // half the size
  // loss if SL hit = size * gap ≈ 1 % of 100 $ in both cases
  const loss = (o) => (o.baseAmount / 1e4) * (1000 - o.slTrigger / 100);
  assert.ok(Math.abs(loss(full) - 0.98) < 0.02 && Math.abs(loss(half) - 0.98) < 0.02);
  assert.equal(computeOrder({ ...base, sizePct: 0 }).ok, false);
  assert.equal(computeOrder({ ...base, sizePct: 150 }).ok, false);
});

test('fastSlHit: long closes when bid reaches the SL, short when ask does; wrong side or no tick: no', async () => {
  const { fastSlHit } = await import('../extension/sizing.js');
  const L = { side: 'long', trigger: 100 }, S = { side: 'short', trigger: 100 };
  assert.equal(fastSlHit(L, 1, { bid: 100.5, ask: 100.6 }), false);
  assert.equal(fastSlHit(L, 1, { bid: 100, ask: 100.1 }), true);
  assert.equal(fastSlHit(L, 1, { bid: 99, ask: 99.1 }), true);
  assert.equal(fastSlHit(S, -1, { bid: 99.8, ask: 99.9 }), false);
  assert.equal(fastSlHit(S, -1, { bid: 99.9, ask: 100 }), true);
  assert.equal(fastSlHit(L, -1, { bid: 50, ask: 50 }), false); // position is now a short: not ours
  assert.equal(fastSlHit(L, 1, null), false);
  assert.equal(fastSlHit(null, 1, { bid: 1, ask: 1 }), false);
});
