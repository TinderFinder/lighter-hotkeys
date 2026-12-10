import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCounter } from '../extension/counter.js';

test('counts actions inside the window', () => {
  const c = createCounter();
  c.add(1, 0); c.add(1, 10); c.add(1, 20);
  assert.equal(c.count(30), 3);
});

test('drops actions older than 60 s', () => {
  const c = createCounter();
  c.add(1, 0);
  assert.equal(c.count(60001), 0);
});

test('add(n) counts n actions (sendTxBatch)', () => {
  const c = createCounter();
  c.add(5, 0);
  assert.equal(c.count(1), 5);
});

test('red at 50, ok at 49', () => {
  const c = createCounter();
  for (let i = 0; i < 49; i++) c.add(1, i);
  assert.equal(c.level(100), 'ok');
  c.add(1, 100);
  assert.equal(c.level(100), 'red');
});
