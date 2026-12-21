import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport } from './clockwork.ts';
import { formatBytes, layerIds, measureLayers, layerDepths } from './anatomy.ts';

function fixture(): ClockworkExport {
  const tokens = { responses: 1, input: 2, output: 3, cache_read: 4, cache_write: 0, reasoning: 0, total: 9 };
  return {
    schema: 'clockwork/v3', generated_at: '2026-07-06T00:30:00+02:00', provider: 'claude', tokens: true,
    projects: [{
      id: 'a', name: 'alpha', provider: 'claude', path: '/Users/someone/alpha',
      totals: { minutes: 10, prompts: 4, sessions: 1, active_days: 1 }, tokens,
      daily: [{ date: '2026-07-05', minutes: 10, prompts: 4, tokens }],
      sessions: [{ start: 1783200000, end: 1783200600, minutes: 10, prompts: 4 }],
      prompts: [1783200000, 1783200100], human_prompts: [1783200000],
    }],
    totals: { projects: 1, minutes: 10, prompts: 4, sessions: 1, tokens },
  };
}

test('every byte of the compact JSON belongs to exactly one layer', () => {
  const data = fixture();
  const layers = measureLayers(data);
  assert.deepEqual(layers.map((l) => l.id), [...layerIds]);
  const sum = layers.reduce((s, l) => s + l.bytes, 0);
  assert.equal(sum, JSON.stringify(data).length);
  const by = Object.fromEntries(layers.map((l) => [l.id, l]));
  assert.equal(by.tokens.count, 3);
  assert.equal(by.timestamps.count, 3);
  assert.equal(by.sessions.count, 1);
  assert.equal(by.daily.count, 1);
  assert.equal(by.tools.present, false);
  assert.equal(by.files.present, false);
  assert.ok(by.timestamps.bytes >= '[1783200000,1783200100]'.length + '[1783200000]'.length);
  // Offsets run top to bottom without gaps.
  for (let i = 1; i < layers.length; i++) assert.equal(layers[i].offset, layers[i - 1].offset + layers[i - 1].bytes);
});

test('a summary-only export keeps the three structural layers and nothing else', () => {
  const data = fixture();
  const p = data.projects[0];
  delete p.daily; delete p.sessions; delete p.prompts; delete p.human_prompts; delete p.tokens;
  delete data.totals.tokens; data.tokens = false;
  const present = measureLayers(data).filter((l) => l.present).map((l) => l.id);
  assert.deepEqual(present, ['envelope', 'totals', 'projects']);
});

test('plate depth scales with bytes and missing layers have no depth', () => {
  const [layer] = measureLayers(fixture());
  assert.deepEqual(layerDepths([
    { ...layer, bytes: 100 }, { ...layer, bytes: 25 },
    { ...layer, bytes: 0 }, { ...layer, bytes: 0, present: false },
  ]), [18, 11, 4, 0]);
});

test('formats layer sizes', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(41_234), '41 KB');
  assert.equal(formatBytes(2_340_000), '2.34 MB');
});
