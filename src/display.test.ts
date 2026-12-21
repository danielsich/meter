import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatModel, formatTokens, tokenAxis } from './display.ts';

test('formatTokens matches clockwork compact token labels', () => {
  assert.equal(formatTokens(1_200_000), '1.2M');
  assert.equal(formatTokens(730_200_000), '730.2M');
  assert.equal(formatTokens(1_500_000_000), '1.5B');
  assert.equal(formatTokens(999), '999');
});

test('linear tokens use a zero baseline and log tokens space decades equally', () => {
  const values = [0, 10, 100, 1000];
  const linear = tokenAxis(values, false);
  assert.equal(linear.y(0), 100);
  assert.equal(linear.y(500), 50);
  const log = tokenAxis(values, true);
  assert.equal(log.ticks[0], 0);
  assert.equal(log.y(0), 100);
  assert.ok(log.y(10) < log.y(0));
  assert.equal(log.y(10) - log.y(100), log.y(100) - log.y(1000));
  assert.equal(log.y(1000), 0);
});

test('sparse log series reach zero even when the axis only receives positive counts', () => {
  const { y } = tokenAxis([100_000, 1_000_000, 70_000_000], true);
  const points = [0, 100_000, 0, 0, 70_000_000, 0].map(y);
  assert.ok(points.every(Number.isFinite));
  assert.deepEqual(points, [100, y(100_000), 100, 100, y(70_000_000), 100]);
  assert.ok(points[1] < 100 && points[1] > points[4]);
});

test('both scales handle empty ranges, a single point and wide spreads', () => {
  for (const log of [true, false]) {
    for (const values of [[], [0], [1], [1000], [1, 2e11]]) {
      const { ticks, y } = tokenAxis(values, log);
      assert.ok(ticks.length >= 2 && ticks.length <= 8);
      for (const t of [...ticks, ...values]) {
        const pos = y(t);
        assert.ok(Number.isFinite(pos) && pos >= 0 && pos <= 100);
      }
    }
  }
});

test('model labels retain GPT variants and never infer one for a bare version', () => {
  assert.equal(formatModel('gpt-6.2-astra'), 'GPT-6.2 Astra');
  assert.equal(formatModel('gpt-6.2-sol'), 'GPT-6.2 Sol');
  assert.equal(formatModel('gpt-6-sol'), 'GPT-6 Sol');
  assert.equal(formatModel('gpt-5.6-terra'), 'GPT-5.6 Terra');
  assert.equal(formatModel('gpt-5.3-codex'), 'GPT-5.3 Codex');
  assert.equal(formatModel('gpt-5.5'), 'GPT-5.5');
  assert.equal(formatModel('custom-foo-bar'), 'custom-foo-bar');
  assert.equal(formatModel('claude-opus-4-8'), 'Claude Opus 4.8');
});
