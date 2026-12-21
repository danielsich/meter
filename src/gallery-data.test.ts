import { test } from 'node:test';
import assert from 'node:assert/strict';
import { galleryData } from './gallery-data.ts';
import type { ClockworkExport, DailyEntry } from './clockwork.ts';

function file(daily?: DailyEntry[]): ClockworkExport {
  const totals = { minutes: 60, prompts: 2, sessions: 1, active_days: 1 };
  return {
    schema: 'clockwork/v3',
    provider: 'claude',
    generated_at: '2026-03-01T22:00:00Z',
    totals: { ...totals, projects: 1 },
    projects: [{ id: 'x', name: 'x', totals, daily }],
  };
}
const day: DailyEntry = {
  date: '2026-01-01',
  minutes: 60,
  prompts: 2,
  tokens: { total: 100, input: 80, output: 20, cache_read: 0, cache_write: 0, reasoning: 0, responses: 2 },
};
test('ring combines provider files and preserves calendar gaps', () => {
  const view = galleryData([file([day]), file([day, { ...day, date: '2026-01-03' }])], 'all')!;
  assert.equal(view.tokens, true);
  assert.deepEqual(
    view.buckets.map((b) => [b.minutes, b.prompts, b.tokens]),
    [
      [120, 4, 200],
      [0, 0, 0],
      [60, 2, 100],
    ],
  );
});
test('incomplete comparisons omit unreported metrics', () => {
  assert.equal(galleryData([file(), file([day])], 'all'), null);
  assert.equal(galleryData([file([day]), file([{ ...day, tokens: undefined }])], 'all')!.tokens, false);
});
test('ring keeps long histories bounded and includes the partial final week', () => {
  const view = galleryData([file([day, { ...day, date: '2026-04-04' }])], 'all')!;
  assert.equal(view.step, 7);
  assert.equal(view.buckets.length, 14);
  assert.deepEqual(view.buckets.at(-1), {
    first: '2026-04-02',
    last: '2026-04-04',
    minutes: 60,
    prompts: 2,
    tokens: 100,
  });
});
