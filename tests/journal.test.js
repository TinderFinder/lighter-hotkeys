import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flowAmount, addFlow, sessionSummary, dailyTotals, monthTotals, dayKey } from '../extension/journal-core.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('collateral change while flat = deposit / withdrawal; not while in a trade or just after a close', () => {
  assert.equal(flowAmount({ prev: 10, next: 15, flat: true, now: 100000 }), 5);
  assert.equal(flowAmount({ prev: 15, next: 12, flat: true, now: 100000 }), -3);
  assert.equal(flowAmount({ prev: 10, next: 15, flat: false, now: 100000 }), 0);
  assert.equal(flowAmount({ prev: 10, next: 9.9, flat: true, lastCloseAt: 95000, now: 100000 }), 0); // trade just closed
  assert.equal(flowAmount({ prev: 10, next: 10.004, flat: true, now: 100000 }), 0); // noise
  assert.equal(flowAmount({ prev: NaN, next: 10, flat: true, now: 100000 }), 0); // first reading
});

test('same flow seen by two tabs is kept once', () => {
  const f = addFlow(addFlow([], { at: 1000, amount: 5 }), { at: 4000, amount: 5 });
  assert.equal(f.length, 1);
});

test('session result ignores deposits and withdrawals', () => {
  // start 10 $, +1.5 trading, deposit 20, withdraw 8, -0.5 trading => end 23
  const flows = [{ at: 2000, amount: 20 }, { at: 3000, amount: -8 }, { at: 99999, amount: 50 } /* after the session */];
  const trades = [{ closedAt: 1500, pnl: 1.5 }, { closedAt: 4000, pnl: -0.5 }, { closedAt: 4500, pnl: null }];
  const s = sessionSummary({ start: 1000, end: 5000, startCap: 10, endCap: 23 }, flows, trades);
  near(s.deposits, 20); near(s.withdrawals, 8); near(s.result, 1);
  near(s.pct, (1 / 30) * 100);
  assert.equal(s.trades, 3); assert.equal(s.wins, 1); assert.equal(s.losses, 1); near(s.winRate, 50);
  near(s.best, 1.5); near(s.worst, -0.5);
  assert.equal(s.running, false);
});

test('running session uses the current capital', () => {
  const s = sessionSummary({ start: 0, startCap: 10 }, [], [], { now: 60000, capNow: 10.4 });
  assert.equal(s.running, true); near(s.result, 0.4);
});

test('day and month totals', () => {
  const d1 = new Date(2026, 11, 11, 10).getTime(), d2 = new Date(2026, 11, 11, 22).getTime(), d3 = new Date(2026, 0, 3, 9).getTime();
  const days = dailyTotals([{ closedAt: d1, pnl: 1 }, { closedAt: d2, pnl: -0.25 }, { closedAt: d3, pnl: 2 }, { closedAt: d3, pnl: null }]);
  near(days['2026-12-11'].pnl, 0.75); assert.equal(days['2026-12-11'].trades, 2);
  assert.equal(dayKey(d3), '2026-01-03');
  const m = monthTotals(days, 2026);
  near(m[11].pnl, 0.75); near(m[0].pnl, 2); assert.equal(m[0].days, 1); assert.equal(m[5].trades, 0);
});

test('Excel sheets: calendar grid, sessions with total, trades', async () => {
  const { workbookSheets } = await import('../extension/journal-core.js');
  const t1 = new Date(2026, 11, 11, 10).getTime();
  const sheets = workbookSheets({
    sessions: [{ start: t1 - 60000, end: t1 + 60000, startCap: 10, endCap: 11.5 }],
    flows: [{ at: t1 + 1000, amount: 1 }],
    trades: [{ symbol: 'ETH', side: 'long', size: 0.3, entry: 1500, margin: 9, leverage: 50, openedAt: t1 - 5000, closedAt: t1, pnl: 0.5 }],
  }, 2026);
  assert.deepEqual(sheets.map((s) => s.name), ['Calendrier 2026', 'Sessions', 'Jours 2026', 'Trades', 'Dépôts et retraits']);
  const dec = sheets[0].rows[12]; // header + 11 months before
  assert.equal(dec[0].v, 'Décembre');
  assert.equal(dec[11].v, 0.5);       // day 11
  assert.equal(sheets[0].rows[2][30], null); // 30 February does not exist
  near(sheets[1].rows[1][8].v, 0.5);  // 11.5 - 10 - 1 deposit
});

test('a session left running all night ends at its last trade, result unchanged', async () => {
  const { trimIdle, lastEventAt, sessionSummary, IDLE_MS } = await import('../extension/journal-core.js');
  const H = 3600e3, t0 = Date.UTC(2026, 11, 11, 20);
  const trades = [{ closedAt: t0 + 0.5 * H, pnl: 2 }, { closedAt: t0 + 1 * H, pnl: -1 }];
  const night = { start: t0, end: t0 + 10 * H, startCap: 100, endCap: 101 };
  const cut = trimIdle(night, [], trades);
  assert.equal(cut.end, t0 + 1 * H);
  assert.equal(cut.idleCut, true);
  assert.equal(sessionSummary(cut, [], trades).result, sessionSummary(night, [], trades).result);
  // a deposit after the last trade keeps the session open until then
  assert.equal(lastEventAt(night, [{ at: t0 + 2 * H, amount: 50 }], trades), t0 + 2 * H);
  // short pause: untouched; running session: untouched
  const ok = { ...night, end: t0 + 1 * H + IDLE_MS - 1 };
  assert.equal(trimIdle(ok, [], trades), ok);
  const running = { start: t0, startCap: 100 };
  assert.equal(trimIdle(running, [], trades), running);
});

test('total trading time adds up every session, the running one until now', async () => {
  const { tradingTime } = await import('../extension/journal-core.js');
  const H = 3600e3;
  assert.equal(tradingTime([{ start: 0, end: 2 * H }, { start: 5 * H, end: 5.5 * H }, { start: 10 * H }], 11 * H), 3.5 * H);
  assert.equal(tradingTime([]), 0);
});

test('limit / stop fills do not count in a session', async () => {
  const { lastEventAt, sessionSummary } = await import('../extension/journal-core.js');
  const H = 3600e3;
  const trades = [{ closedAt: 1 * H, pnl: 1 }, { closedAt: 5 * H, pnl: 3, market: false }, { closedAt: 2 * H, pnl: -1, market: true }];
  const s = { start: 0, startCap: 100 };
  assert.equal(lastEventAt(s, [], trades), 2 * H);
  assert.equal(sessionSummary({ ...s, end: 6 * H, endCap: 103 }, [], trades).trades, 2);
});

test('timeInTrade adds trade durations, overlaps counted once; monthTradeTime splits by closing month', async () => {
  const { timeInTrade, monthTradeTime } = await import('../extension/journal-core.js');
  const M = 60000;
  const t0 = new Date(2026, 2, 10, 12).getTime(); // March
  const trades = [
    { openedAt: t0, closedAt: t0 + 10 * M },
    { openedAt: t0 + 5 * M, closedAt: t0 + 20 * M }, // overlaps the first: +10 min only
    { openedAt: t0 + 30 * M, closedAt: t0 + 35 * M },
    { openedAt: t0 + 40 * M, closedAt: t0 + 45 * M - 1 * M }, // inside nothing: +4
  ];
  assert.equal(timeInTrade(trades), (20 + 5 + 4) * M);
  assert.equal(timeInTrade([]), 0);
  const apr = new Date(2026, 3, 2, 9).getTime();
  const m = monthTradeTime([...trades, { openedAt: apr, closedAt: apr + 7 * M }], 2026);
  assert.equal(m[2], 29 * M); assert.equal(m[3], 7 * M); assert.equal(m[0], 0);
});

test('day % is PnL over the capital before the day\'s first trade; months add wins / losses', () => {
  const t = (h, pnl, before) => ({ openedAt: new Date(2026, 4, 3, h).getTime(), closedAt: new Date(2026, 4, 3, h, 30).getTime(), pnl, before });
  const days = dailyTotals([t(15, -2, 104), t(9, 4, 100), t(12, 2, 104)]);
  const d = days['2026-05-03'];
  assert.equal(d.startCap, 100); assert.equal(d.pnl, 4); assert.equal(d.pct, 4);
  const m = monthTotals(days, 2026)[4];
  assert.equal(m.wins, 2); assert.equal(m.losses, 1);
});
