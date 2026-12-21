import test from 'node:test';
import assert from 'node:assert/strict';
import { countScale, ratioScale } from './explore-trend.ts';

test('detail scale exposes small changes in cache reuse without rounding away adjacent labels', () => {
  const scale = ratioScale([0.997105, 0.997107, 0.99711], false);
  assert.ok(scale.lo < 0.997105 && scale.hi > 0.99711 && scale.hi - scale.lo < 0.00002);
  assert.notEqual(scale.read(0.997105), scale.read(0.997107));
  const labels = Array.from({ length: scale.ticks + 1 }, (_, i) =>
    scale.tick(scale.lo + (i * (scale.hi - scale.lo)) / scale.ticks),
  );
  assert.equal(new Set(labels).size, labels.length);
});

test('flat, zero, and saturated ratios have valid bounds and a full-scale alternative', () => {
  for (const n of [0, 0.5, 0.99999, 1]) {
    const { lo, hi } = ratioScale([n, n], false);
    assert.ok(0 <= lo && lo <= n && n <= hi && hi <= 1 && hi > lo);
    const full = ratioScale([n], true);
    assert.equal(full.lo, 0);
    assert.equal(full.hi, 1);
    assert.equal(full.tick(1), '100%');
  }
});

test('count axes use whole steps and include the largest observation', () => {
  for (const n of [0, 1, 3, 5, 13, 30, 79, 183900, 1.4e9]) {
    const { ticks, hi } = countScale(n);
    assert.ok(hi >= n && ticks >= 1 && ticks <= 4);
    assert.equal(hi % ticks, 0);
  }
});
