import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport, ClockworkProject, DailyEntry } from './clockwork.ts';
import {
  MAX_RIDGES,
  buildSurvey,
  busiestHour,
  cellSummary,
  columnShares,
  contourInterval,
  exportSpan,
  heightfield,
  ridgeProfile,
  smooth,
  strata,
  trailingSpan,
} from './survey.ts';
import { blockStatus } from './blocks.ts';

function project(name: string, provider: string, daily: DailyEntry[], minutes = 0): ClockworkProject {
  return {
    id: name,
    name,
    provider,
    totals: { minutes: minutes || daily.reduce((s, d) => s + d.minutes, 0), prompts: 1, sessions: 1, active_days: daily.length },
    daily,
  };
}

function file(projects: ClockworkProject[]): ClockworkExport {
  return {
    schema: 'clockwork/v3',
    generated_at: '2026-07-10T00:00:00Z',
    provider: 'both',
    providers: ['claude', 'codex'],
    projects,
    totals: { projects: projects.length, minutes: 0, prompts: 0, sessions: 0 },
  };
}

const tokens = (model: string, total: number) => ({
  responses: 1,
  input: total,
  output: 0,
  cache_read: 0,
  cache_write: 0,
  reasoning: 0,
  total,
  by_model: [{ model, responses: 1, input: total, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total }],
});

test('survey lays projects out by minutes with one column per UTC day, gaps included', () => {
  const data = file([
    project('small', 'codex', [{ date: '2026-07-03', minutes: 5, prompts: 1 }]),
    project('big', 'claude', [
      { date: '2026-07-01', minutes: 60, prompts: 4 },
      { date: '2026-07-04', minutes: 30, prompts: 2 },
    ]),
  ]);
  assert.deepEqual(exportSpan(data), { start: '2026-07-01', end: '2026-07-04' });
  const s = buildSurvey(data);
  assert.equal(s.daily, true);
  assert.deepEqual(s.dates, ['2026-07-01', '2026-07-02', '2026-07-03', '2026-07-04']);
  assert.deepEqual(s.ridges.map((r) => r.name), ['big', 'small']);
  assert.equal(s.ridges[0].days[1].length, 0);
  assert.equal(s.ridges[1].days[2][0].minutes, 5);
  assert.equal(s.ridges[0].key, 'claude:big');
});

test('a fixed span keeps empty days and drops entries outside it', () => {
  const data = file([project('a', 'claude', [{ date: '2026-07-01', minutes: 10, prompts: 1 }, { date: '2026-07-09', minutes: 10, prompts: 1 }])]);
  const s = buildSurvey(data, { start: '2026-07-05', end: '2026-07-09' });
  assert.equal(s.dates.length, 5);
  assert.equal(s.ridges[0].days.flat().length, 1);
  assert.deepEqual(trailingSpan({ start: '2026-07-01', end: '2026-07-09' }, 7), { start: '2026-07-03', end: '2026-07-09' });
  assert.deepEqual(trailingSpan({ start: '2026-07-08', end: '2026-07-09' }, 30), { start: '2026-07-08', end: '2026-07-09' });
});

test('the smallest projects merge into one ridge past the cap', () => {
  const projects = Array.from({ length: MAX_RIDGES + 3 }, (_, i) =>
    project('p' + i, 'claude', [{ date: '2026-07-01', minutes: 100 - i, prompts: 1 }]),
  );
  const s = buildSurvey(file(projects));
  assert.equal(s.ridges.length, MAX_RIDGES);
  const other = s.ridges.at(-1)!;
  assert.equal(other.other, true);
  assert.equal(other.members, 4);
  assert.equal(other.days[0].length, 4);
  assert.equal(cellSummary(other.days[0]).minutes, 100 - 15 + 100 - 16 + 100 - 17 + 100 - 18);
});

test('summary-only exports become a single all-time column built from totals', () => {
  const p: ClockworkProject = { id: 'x', name: 'x', totals: { minutes: 90, prompts: 7, sessions: 2, active_days: 3 } };
  const s = buildSurvey(file([p]));
  assert.equal(s.daily, false);
  assert.deepEqual(s.dates, ['']);
  assert.equal(cellSummary(s.ridges[0].days[0]).minutes, 90);
  const hf = heightfield(s, 'minutes', 9, 5);
  assert.ok(Math.max(...hf.heights) > 45);
});

test('cell summaries keep unknown values undefined and pool tools', () => {
  const days: DailyEntry[] = [
    { date: '2026-07-01', minutes: 10, prompts: 2, tools: { calls: 4, errors: 1, retries: 1, by_tool: [{ tool: 'Bash', calls: 4, errors: 1, retries: 1 }] } },
    { date: '2026-07-01', minutes: 5, prompts: 1, tools: { calls: 6, errors: null, by_tool: [{ tool: 'exec', calls: 6, errors: null }] } },
  ];
  const c = cellSummary(days);
  assert.equal(c.minutes, 15);
  assert.equal(c.tokens, undefined);
  assert.equal(c.files, undefined);
  assert.equal(c.tools?.calls, 10);
  assert.equal(c.tools?.errors, 1);
  assert.equal(c.retries?.retries, 1);
});

test('height samples reach the crest on the ridge line and vanish between ridges', () => {
  const data = file([
    project('a', 'claude', [{ date: '2026-07-01', minutes: 100, prompts: 1 }, { date: '2026-07-02', minutes: 100, prompts: 1 }, { date: '2026-07-03', minutes: 100, prompts: 1 }]),
    project('b', 'claude', [{ date: '2026-07-02', minutes: 10, prompts: 1 }]),
  ]);
  const s = buildSurvey(data);
  const pad = 0.5;
  // x samples at -0.5..3.5 step 0.5; z samples -0.5..1.5 step 0.5.
  const hf = heightfield(s, 'minutes', 9, 5, pad);
  assert.equal(hf.max, 100);
  assert.equal(hf.interval, 10);
  const at = (i: number, j: number) => hf.heights[j * hf.cols + i];
  assert.ok(at(4, 1) > 95, 'crest of a, day 2');
  assert.ok(at(4, 2) < hf.interval, 'valley between the ridges stays below one contour');
  assert.ok(at(4, 3) > 3 && at(4, 3) < 12, 'small ridge b');
});

test('smoothing preserves totals and profile and contour helpers behave', () => {
  const s = smooth(Float32Array.from([0, 0, 10, 0, 0]));
  assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) - 10) < 0.6);
  assert.ok(s[2] < 10 && s[2] > 5);
  assert.equal(ridgeProfile(0), 1);
  assert.equal(ridgeProfile(0.5), 0);
  assert.equal(contourInterval(0), 1);
  assert.equal(contourInterval(240), 20);
  assert.equal(contourInterval(3_000_000), 500_000);
  assert.equal(busiestHour(new Array(24).fill(0)), null);
  const hours = new Array(24).fill(0);
  hours[14] = 3;
  assert.equal(busiestHour(hours), 14);
});

test('strata order models by volume and fall back to categories', () => {
  const data = file([
    project('a', 'claude', [
      { date: '2026-07-01', minutes: 1, prompts: 1, tokens: tokens('claude-opus-4-8', 30) },
      { date: '2026-07-02', minutes: 1, prompts: 1, tokens: tokens('claude-sonnet-4-6', 90) },
    ]),
  ]);
  const st = strata(buildSurvey(data));
  assert.equal(st.byModel, true);
  assert.deepEqual(st.layers, ['claude-sonnet-4-6', 'claude-opus-4-8']);
  assert.deepEqual(columnShares(st.columns[0], st.layers, true), [0, 1]);
  const { by_model: _drop, ...plain } = tokens('x', 10);
  data.projects[0].daily![0].tokens = plain;
  const fallback = strata(buildSurvey(data));
  assert.equal(fallback.byModel, false);
  assert.deepEqual(columnShares(fallback.columns[0], fallback.layers, false), [0, 0, 1, 0]);
  assert.deepEqual(columnShares(undefined, fallback.layers, false), []);
});

test('block status names the clockwork flag for each missing block', () => {
  const data = file([project('a', 'claude', [{ date: '2026-07-01', minutes: 1, prompts: 1 }])]);
  const status = blockStatus(data);
  assert.equal(status.daily.present, true);
  assert.equal(status.sessions.present, false);
  assert.match(status.sessions.hint, /--detail sessions/);
  assert.equal(status.tokens.present, false);
  assert.match(status.tokens.hint, /--tokens/);
  assert.match(status.agents.hint, /--agents/);
  data.tokens = true;
  data.totals.tokens = tokens('m', 1);
  data.totals.files = { files: 1, edits: 1, lines_added: 1, lines_deleted: 0 };
  assert.equal(blockStatus(data).tokens.present, true);
  assert.equal(blockStatus(data).files.present, true);
});
