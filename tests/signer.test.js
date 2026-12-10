// Offline check of the WASM signer: signs the exact txs the extension sends, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const dir = new URL('../extension/signer/', import.meta.url);
const wasmPath = new URL('lighter-signer.wasm', dir);

test('signer signs OTO entry+SL, close and leverage', { skip: !existsSync(wasmPath) && 'wasm not built' }, async () => {
  await import(new URL('wasm_exec.js', dir));
  const go = new globalThis.Go();
  const { instance } = await WebAssembly.instantiate(await readFile(wasmPath), go.importObject);
  go.run(instance);

  const key = globalThis.GenerateAPIKey();
  assert.ok(!key.error, key.error);
  assert.ok(!globalThis.CreateClient('', key.privateKey, 300, 4, 1).error);

  const orders = [
    { MarketIndex: 0, ClientOrderIndex: 1, BaseAmount: 245000, Price: 202000, IsAsk: 0, Type: 1, TimeInForce: 0, ReduceOnly: 0, TriggerPrice: 0, OrderExpiry: 0 },
    { MarketIndex: 0, ClientOrderIndex: 2, BaseAmount: 0, Price: 197960, IsAsk: 1, Type: 2, TimeInForce: 0, ReduceOnly: 1, TriggerPrice: 199960, OrderExpiry: -1 },
  ];
  const oto = globalThis.SignCreateGroupedOrders(1, orders, 0, 0, 0, 0, 0, 0, 7, 4, 1);
  assert.ok(!oto.error, oto.error);
  assert.equal(oto.txType, 28);
  assert.equal(JSON.parse(oto.txInfo).Nonce, 7);

  const close = globalThis.SignCreateOrder(0, 3, 245000, 198000, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 8, 4, 1);
  assert.ok(!close.error, close.error);
  assert.equal(close.txType, 14);

  const lev = globalThis.SignUpdateLeverage(0, 200, 0, 0, 9, 4, 1);
  assert.ok(!lev.error, lev.error);
  assert.equal(lev.txType, 20);

  assert.ok(globalThis.CreateAuthToken(0, 4, 1).authToken);

  // ECDSA key id = 20-byte address, as GET /api/v1/apikeys returns it
  assert.match(globalThis.GetApiKeyPublic(4, 1).publicKey, /^[0-9a-f]{40}$/);
});
