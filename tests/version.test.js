import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cmpVersion, notesBetween } from '../extension/version.js';

test('compares versions numerically', () => {
  assert.equal(cmpVersion('0.10.0', '0.9.9'), 1);
  assert.equal(cmpVersion('0.2.0', '0.2.0'), 0);
  assert.equal(cmpVersion('0.2', '0.2.1'), -1);
});

test('notes after an update: only versions newer than the old one', () => {
  const log = [{ version: '0.3.0' }, { version: '0.2.0' }, { version: '0.1.0' }];
  assert.deepEqual(notesBetween(log, '0.1.0', '0.3.0').map((e) => e.version), ['0.3.0', '0.2.0']);
  assert.deepEqual(notesBetween(log, '0.3.0', '0.3.0'), []);
});

test('changelog top entry matches the manifest version', () => {
  const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url)));
  const log = JSON.parse(readFileSync(new URL('../extension/changelog.json', import.meta.url)));
  assert.equal(log[0].version, manifest.version);
});
