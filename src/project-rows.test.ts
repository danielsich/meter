import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport, ClockworkProject } from './clockwork.ts';
import { projectChart } from './project-rows.ts';
import { filterByMinSession, filterByProvider, filterExport } from './stats.ts';

function project(id: string, provider: string, path: string): ClockworkProject {
  const start = Date.UTC(2026, 8, 1, 10) / 1000;
  const sessions = [40, 10, 60].map((minutes, i) => {
    const time = start + [0, 3600, 86400][i];
    return { start: time, end: time + minutes * 60, minutes, prompts: 2 };
  });
  return {
    id, name: path.slice(1), path, provider,
    totals: { minutes: 110, sessions: 3, prompts: 6, active_days: 2 },
    sessions, prompts: sessions.flatMap(s => [s.start, s.end]),
    daily: [{ date: '2026-09-01', minutes: 50, prompts: 4 }, { date: '2026-09-02', minutes: 60, prompts: 2 }],
  };
}

function file(provider: string, projects: ClockworkProject[]): ClockworkExport {
  return {
    provider, schema: 'clockwork/v3', generated_at: '2026-09-03', projects,
    totals: { projects: projects.length, minutes: projects.length * 110, sessions: projects.length * 3, prompts: projects.length * 6 },
  };
}

const a = project('a', 'claude', '/first');
const b = project('b', 'codex', '/first');
const c = project('c', 'codex', '/second');

test('the project chart and PNG receive only the selected assistant, date and qualifying sessions', () => {
  const single = filterByProvider(file('both', [a, b]), 'codex');
  const day = filterExport(single, { startDate: '2026-09-01', endDate: '2026-09-01' });
  const chart = projectChart(filterByMinSession(day, 30), null, false);
  assert.equal(chart.providerA, 'codex');
  assert.equal(chart.rows.length, 1);
  assert.equal(chart.rows[0].id, 'b');
  assert.equal(chart.rows[0].totalMinutes, 40);
  assert.equal(chart.rows[0].totalPrompts, 2);
  assert.deepEqual(chart.rows[0].project.prompts, b.prompts!.slice(0, 2));
});

test('split rows merge shared paths and preserve projects unique to either assistant', () => {
  const chart = projectChart(file('claude', [a]), file('codex', [b, c]), true);
  assert.equal(chart.providerB, 'codex');
  assert.deepEqual(chart.rows.map(r => [r.minutesA, r.minutesB, r.totalMinutes]), [[110, 110, 220], [0, 110, 110]]);
  assert.equal(chart.rows[0].project.totals.active_days, 2);
  assert.equal(chart.rows[0].project.daily![0].minutes, 100);
  assert.equal(chart.rows[0].project.prompts!.length, 12);
  assert.equal(chart.rows[1].totalPrompts, 6);
  assert.equal(a.daily![0].minutes, 50);
});

test('two uploaded files preserve distinct project ids even for the same path', () => {
  const chart = projectChart(file('claude', [a]), file('codex', [b]), false);
  assert.deepEqual(chart.rows.map(r => [r.id, r.minutesA, r.minutesB]), [['a', 110, 0], ['b', 0, 110]]);
  assert.equal(projectChart(file('claude', []), file('codex', []), false).rows.length, 0);
});
