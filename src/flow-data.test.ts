import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport, ClockworkProject } from './clockwork.ts';
import { projectChart } from './project-rows.ts';
import { projectFlow, ribbons } from './flow-data.ts';

const tokens = { input: 5, cache_write: 0, cache_read: 0, output: 1, total: 6, responses: 1, reasoning: 1 };
function file(size: number, provider = 'claude'): ClockworkExport {
  const projects = Array.from(
    { length: size },
    (_, i): ClockworkProject => ({
      id: provider + i,
      provider,
      path: '/dir/' + i,
      name: String(i),
      totals: { minutes: 5, sessions: 1, active_days: 1, prompts: 2 },
      tokens,
      daily: [{ date: '2026-03-01', minutes: 5, prompts: 2, tokens }],
    }),
  );
  return {
    projects,
    provider,
    schema: 'clockwork/v3',
    generated_at: '2026-03-02',
    totals: { projects: size, minutes: size * 5, sessions: size, prompts: size * 2, tokens },
  };
}

test('project flow combines shared paths across assistants and keeps empty dates', () => {
  const chart = projectChart(file(1), file(1, 'codex'), true);
  const period = { startDate: '2026-02-28', endDate: '2026-03-02' };
  const flow = projectFlow(chart, period, 'tokens')!;
  assert.equal(flow.series.length, 1);
  assert.deepEqual(flow.totals, [0, 12, 0]);
  assert.deepEqual(projectFlow(chart, period, 'prompts')?.totals, [0, 4, 0]);
  assert.deepEqual(projectFlow(chart, null, 'minutes')?.totals, [10]);
});

test('project flow groups extra rows and caps the interval count without padding the last interval', () => {
  const chart = projectChart(file(10), null, false);
  const period = { startDate: '2026-03-01', endDate: '2026-03-31' };
  const flow = projectFlow(chart, period, 'minutes')!;
  assert.equal(flow.series.length, 6);
  assert.equal(flow.series[5].sum, 25);
  assert.equal(flow.totals[0], 50);
  assert.equal(flow.dates.length, 16);
  assert.deepEqual(flow.dates[15], { from: '2026-03-31', to: '2026-03-31' });
});

test('project flow omits unavailable measurements', () => {
  const chart = projectChart(file(2), null, false);
  delete chart.rows[0].tracks[0].daily![0].tokens;
  assert.equal(projectFlow(chart, null, 'tokens')?.measure, 'minutes');
  delete chart.rows[1].tracks[0].daily;
  assert.equal(projectFlow(chart, null, 'minutes'), undefined);
});

test('ribbon outlines close on zero and singleton intervals', () => {
  for (const values of [[0], [4], [5, 0, 9]]) {
    const [shape] = ribbons([values], values);
    assert.match(shape.area, /^M0 .*H0Z$/);
    assert.doesNotMatch(shape.area + shape.lines, /NaN|Infinity|undefined/);
  }
});
