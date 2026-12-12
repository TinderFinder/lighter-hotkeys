import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Runs page-hook.js with a fake page and returns what it reports for one request.
function run(url, body) {
  const posted = [];
  const win = { location: { origin: 'x' }, postMessage: (m) => posted.push(m), fetch: async () => 'ok' };
  class XMLHttpRequest { open() {} send() {} }
  class WebSocket { send() {} }
  win.window = win;
  vm.runInNewContext(fs.readFileSync('extension/page-hook.js', 'utf8'), { window: win, location: win.location, XMLHttpRequest, WebSocket, URLSearchParams, FormData: class {}, JSON });
  win.fetch(url, { body });
  return JSON.parse(JSON.stringify(posted)); // out of the vm realm
}

test('page hook flags market / IOC opening orders, not limits or reduce-only', () => {
  const one = (info) => run('https://x/api/v1/sendTx', new URLSearchParams({ tx_type: '14', tx_info: JSON.stringify(info) }).toString())[0];
  assert.deepEqual(one({ MarketIndex: 1, Type: 1, TimeInForce: 0, ReduceOnly: 0 }).market, [1]);
  assert.deepEqual(one({ MarketIndex: 1, Type: 0, TimeInForce: 0, ReduceOnly: 0 }).market, [1]); // aggressive IOC limit = fills now
  assert.deepEqual(one({ MarketIndex: 1, Type: 0, TimeInForce: 1, ReduceOnly: 0 }).market, []); // resting limit
  assert.deepEqual(one({ MarketIndex: 1, Type: 2, TimeInForce: 0, ReduceOnly: 1 }).market, []); // stop loss
  // grouped entry + attached stop loss (what Lighter sends with a TP/SL)
  assert.deepEqual(one({ GroupingType: 1, Orders: [{ MarketIndex: 3, Type: 1, TimeInForce: 0, ReduceOnly: 0 }, { MarketIndex: 3, Type: 2, TimeInForce: 0, ReduceOnly: 1 }] }).market, [3]);
  assert.deepEqual(one({ GroupingType: 1, Orders: [{ MarketIndex: 3, Type: 0, TimeInForce: 1, ReduceOnly: 0 }] }).market, []);
  const batch = run('https://x/api/v1/sendTxBatch', new URLSearchParams({ tx_types: '[14,14]', tx_infos: JSON.stringify([JSON.stringify({ MarketIndex: 0, Type: 1, TimeInForce: 0, ReduceOnly: 0 }), JSON.stringify({ MarketIndex: 0, Type: 2, TimeInForce: 0, ReduceOnly: 1 })]) }).toString())[0];
  assert.equal(batch.n, 2);
  assert.deepEqual(batch.market, [0]);
});
