import { test } from 'node:test';
import assert from 'node:assert/strict';
import { home, magnify, maxTilt, maxZoom, minTilt, minZoom, orbit } from './skyline-camera.ts';

test('orbit changes both axes and cannot pass through the ground or flip over', () => {
  const tilted = orbit(home, .3, .4);
  assert.equal(tilted.angle, home.angle + .3);
  assert.equal(tilted.tilt, .4);
  assert.equal(orbit(tilted, 0, 10).tilt, maxTilt);
  assert.equal(orbit(tilted, 0, -10).tilt, minTilt);
  assert.equal(tilted.zoom, 1);
});

test('pinching preserves the point under the moving midpoint, including after panning', () => {
  const anchor = { x: .2, y: -.1 };
  const zoomed = magnify(home, 2, anchor);
  const end = { x: .1, y: .2 };
  const moved = magnify(zoomed, 1.5, anchor, end);
  for (const axis of ['x', 'y'] as const) {
    assert.ok(Math.abs(zoomed[axis] + anchor[axis] * zoomed.zoom - anchor[axis]) < 1e-8);
    assert.ok(Math.abs(moved[axis] + anchor[axis] * moved.zoom - end[axis]) < 1e-8);
  }
  assert.deepEqual(magnify(moved, 1 / 3, end), home);
});

test('zoom and pan are bounded and zooming out recentres the skyline', () => {
  const point = { x: .1, y: -.2 };
  const zoomed = magnify(home, 10, point, { x: 99, y: -99 });
  assert.equal(zoomed.zoom, maxZoom);
  assert.equal(zoomed.x, (maxZoom - 1) / 2);
  assert.equal(zoomed.y, -(maxZoom - 1) / 2);
  assert.deepEqual(magnify(zoomed, .001, point), { ...home, zoom: minZoom });
});
