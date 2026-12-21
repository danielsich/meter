import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport } from './clockwork.ts';
import { projectChart } from './project-rows.ts';
import { cityData, skyline } from './skyline-data.ts';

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

test('a project shared by two files keeps one tower per assistant on the same UTC day', () => {
  const { all, daily } = cityData(projectChart(file('claude'), file('codex'), false));
  assert.equal(daily, true);
  assert.deepEqual(all.map(t => [t.project, t.provider, t.date, t.minutes]), [
    [0, 'claude', '2026-07-12', 45], [0, 'codex', '2026-07-12', 45],
  ]);
  assert.equal(skyline(all, 'tokens').count, 0);
});

test('one summary-only file switches both files to the same period basis', () => {
  const { all, daily } = cityData(projectChart(file('claude'), file('codex', false), false));
  assert.equal(daily, false);
  assert.deepEqual(all.map(t => [t.date, t.prompts]), [['', 4], ['', 4]]);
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
