import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport } from './clockwork.ts';
import { filterExport, filterByMinSession } from './stats.ts';
import { projectChart } from './project-rows.ts';
import { cityData, skyline, stories } from './skyline-data.ts';

function file(provider: string, daily = true): ClockworkExport {
  const totals = { minutes: 45, sessions: 1, prompts: 4, active_days: 1 };
  return {
    provider, schema: 'clockwork/v1', generated_at: '2026-07-12',
    totals: { ...totals, projects: 1 },
    projects: [{
      id: 'alpha', name: 'Alpha', totals,
      daily: daily ? [{ date: '2026-07-12', minutes: 45, prompts: 4 }] : undefined,
    }],
  };
}

test('daily mode keeps one tower per assistant on the same UTC day', () => {
  const { all, daily } = cityData(projectChart(file('claude'), file('codex'), false), 'daily');
  assert.equal(daily, true);
  assert.deepEqual(all.map(t => [t.project, t.parts[0].provider, t.date, t.minutes]), [
    [0, 'claude', '2026-07-12', 45], [0, 'codex', '2026-07-12', 45],
  ]);
  assert.equal(skyline(all, 'tokens').count, 0);
});

test('one summary-only file switches both files to the same period basis', () => {
  const { all, daily } = cityData(projectChart(file('claude'), file('codex', false), false), 'daily');
  assert.equal(daily, false);
  assert.deepEqual(all.map(t => [t.date, t.prompts]), [['', 8]]);
});

test('towers keep linear proportions, omit zeros, use unique lots and bound rendering work', () => {
  const { all } = cityData(projectChart(file('claude'), null, false));
  const days = Array.from({ length: 241 }, (_, i) => ({ ...all[0], files: i }));
  const { count, towers } = skyline(days, 'files');
  assert.equal(count, 240);
  assert.equal(towers.length, 192);
  assert.equal(new Set(towers.map(t => t.x + ':' + t.z)).size, 192);
  assert.equal(towers[0].info.files, 240);
  assert.equal(towers[0].fraction, 1);
  assert.equal(towers[120].fraction, .5);
  assert.equal(days[0].files, 0);
  assert.deepEqual(skyline([], 'minutes'), { count: 0, towers: [] });
});

test('All time and Both match the Projects row even when one day is the peak', () => {
  const a = file('claude'), b = file('codex');
  const first = a.projects[0], second = b.projects[0];
  first.id = 'a';
  second.id = 'b';
  first.path = second.path = '/work/alpha';
  first.totals.minutes = 54 * 60 + 8;
  second.totals.minutes = 12 * 60 + 33;
  const edits = (n: number) => ({ files: 1, edits: n, lines_added: n, lines_deleted: 0 });
  first.files = edits(27);
  first.daily = [
    { date: '2026-06-29', minutes: 453, prompts: 2, files: edits(7) },
    { date: '2026-06-30', minutes: 63, prompts: 2, files: edits(20) },
  ];
  second.daily = [{ date: '2026-06-29', minutes: 15, prompts: 1, files: edits(3) }];
  const chart = projectChart(a, b, true);
  const { all } = cityData(chart);
  assert.equal(all.length, 1);
  assert.equal(all[0].minutes, 66 * 60 + 41);
  assert.equal(all[0].minutes, chart.rows[0].totalMinutes);
  assert.equal(all[0].files, 30);
  assert.equal(skyline(all, 'minutes').towers[0].codexShare, 753 / 4001);
  assert.equal(skyline(all, 'files').towers[0].codexShare, .1);
  const range = { startDate: '2026-06-29', endDate: '2026-06-29' };
  const filtered = cityData(projectChart(filterExport(a, range), filterExport(b, range), true)).all;
  assert.equal(filtered[0].minutes, 468);
  assert.equal(filtered[0].files, 10);
  assert.equal(filtered[0].prompts, 3);
  assert.equal(cityData(projectChart(a, null, false)).all[0].minutes, 3248);
  assert.equal(skyline(cityData(chart, 'daily').all, 'minutes').towers[0].info.minutes, 453);
});

test('project heights use only the sessions that pass the minimum', () => {
  const data = file('claude');
  data.projects[0].sessions = [
    { start: 0, end: 240, minutes: 4, prompts: 1 },
    { start: 900, end: 3360, minutes: 41, prompts: 3 },
  ];
  const { all } = cityData(projectChart(filterByMinSession(data, 15), null, false));
  assert.equal(all[0].minutes, 41);
  assert.equal(all[0].prompts, 3);
});

test('log height reveals small projects without changing ranks, raw values or lots', () => {
  const { all } = cityData(projectChart(file('codex'), null, false));
  const rows = [1, 0, 100, 2].map(minutes => ({ ...all[0], minutes }));
  const linear = skyline(rows, 'minutes');
  const log = skyline(rows, 'minutes', 'log');
  assert.deepEqual(log.towers.map(t => t.info.minutes), [100, 2, 1]);
  assert.equal(log.towers[0].fraction, 1);
  assert.ok(log.towers[2].fraction > linear.towers[2].fraction);
  assert.deepEqual(log.towers.map(({fraction, ...rest}) => rest),
    linear.towers.map(({fraction, ...rest}) => rest));
});

test('sub-story lots become parks without changing rank or raw readings', () => {
  const source = cityData(projectChart(file('claude'), null, false)).all[0];
  const lots = [1000, 10, 9, 0].map(minutes => ({ ...source, minutes }));
  const linear = skyline(lots, 'minutes').towers;
  assert.deepEqual(linear.map(t => stories(t.fraction)), [100, 1, 0]);
  const log = skyline(lots, 'minutes', 'log').towers;
  assert.ok(log.every(t => stories(t.fraction) >= 1));
  assert.deepEqual(linear.map(t => t.info.minutes), [1000, 10, 9]);
  assert.deepEqual(log.map(t => t.info), linear.map(t => t.info));
});
