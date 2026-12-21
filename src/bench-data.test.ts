import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  applyFilters,
  buildBench,
  buildCards,
  calendarDays,
  dateSpan,
  extensionGroups,
  punchGrid,
  punchSize,
  resolveRange,
  tokenRolls,
} from './bench-data.ts';
import type { ClockworkExport, ClockworkProject } from './clockwork.ts';
import { ordinal } from './stats.ts';

const day = (date: string, minutes: number, prompts = 1) => ({ date, minutes, prompts });

function project(id: string, provider: string, daily: ReturnType<typeof day>[], extra: Partial<ClockworkProject> = {}): ClockworkProject {
  return {
    id,
    provider,
    name: id,
    path: '/dev/' + id,
    totals: {
      minutes: daily.reduce((s, d) => s + d.minutes, 0),
      prompts: daily.reduce((s, d) => s + d.prompts, 0),
      sessions: daily.length,
      active_days: daily.length,
    },
    daily,
    ...extra,
  };
}

const base: ClockworkExport = {
  schema: 'clockwork/v3',
  generated_at: '2026-07-10T00:00:00Z',
  provider: 'both',
  providers: ['claude', 'codex'],
  projects: [
    project('alpha', 'claude', [day('2026-07-01', 30), day('2026-07-09', 60, 4)]),
    project('beta', 'codex', [day('2026-06-01', 10), day('2026-07-08', 20)]),
  ],
  totals: { projects: 2, minutes: 120, prompts: 7, sessions: 4 },
};

test('dateSpan covers every daily entry in UTC', () => {
  assert.deepEqual(dateSpan(base), { startDate: '2026-06-01', endDate: '2026-07-09' });
  assert.equal(dateSpan({ ...base, projects: [] }), null);
});

test('preset ranges end on the last exported day, not on today', () => {
  const today = ordinal('2026-12-01');
  assert.deepEqual(resolveRange(base, { provider: 'all', range: '7d' }, today), {
    startDate: '2026-07-03',
    endDate: '2026-07-09',
  });
  assert.equal(resolveRange(base, { provider: 'all', range: 'all' }, today), null);
});

test('custom ranges are reordered and rejected when malformed', () => {
  const custom = { startDate: '2026-07-09', endDate: '2026-07-01' };
  assert.deepEqual(resolveRange(base, { provider: 'all', range: 'custom', custom }), {
    startDate: '2026-07-01',
    endDate: '2026-07-09',
  });
  assert.equal(resolveRange(base, { provider: 'all', range: 'custom', custom: { startDate: 'x', endDate: 'y' } }), null);
});

test('applyFilters narrows by assistant and date', () => {
  const claude = applyFilters(base, { provider: 'claude', range: 'all' });
  assert.deepEqual(claude.projects.map((p) => p.id), ['alpha']);
  const june = applyFilters(base, { provider: 'all', range: 'custom', custom: { startDate: '2026-06-01', endDate: '2026-06-30' } });
  assert.deepEqual(june.projects.map((p) => p.id), ['beta']);
  assert.equal(june.totals.minutes, 10);
  // An unknown provider leaves the export unchanged instead of emptying it.
  assert.equal(applyFilters(base, { provider: 'nope', range: 'all' }).projects.length, 2);
});

test('punchGrid buckets local weekday and hour, Monday first', () => {
  const monday9 = new Date(2026, 6, 6, 9, 15).getTime() / 1000; // Mon 6 Jul 2026, local
  const sunday23 = new Date(2026, 6, 12, 23, 59).getTime() / 1000;
  const grid = punchGrid([monday9, monday9 + 60, sunday23]);
  assert.equal(grid.grid[0][9], 2);
  assert.equal(grid.grid[6][23], 1);
  assert.equal(grid.total, 3);
  assert.deepEqual(grid.peak, { day: 0, hour: 9, count: 2 });
});

test('punchSize maps counts to three hole sizes', () => {
  assert.equal(punchSize(0, 10), 0);
  assert.equal(punchSize(1, 10), 1);
  assert.equal(punchSize(5, 10), 2);
  assert.equal(punchSize(10, 10), 3);
  assert.equal(punchSize(3, 0), 0);
});

test('buildCards sorts by time, keeps duplicate ids apart and handles missing detail', () => {
  const data: ClockworkExport = {
    ...base,
    projects: [
      ...base.projects,
      { id: 'alpha', provider: 'claude', name: 'alpha-2', totals: { minutes: 500, prompts: 1, sessions: 1, active_days: 1 } },
    ],
  };
  const cards = buildCards(data);
  assert.deepEqual(cards.map((c) => c.name), ['alpha-2', 'alpha', 'beta']);
  assert.equal(new Set(cards.map((c) => c.key)).size, 3);
  assert.equal(cards[0].punch, null);
  assert.deepEqual(cards[0].daily, []);
  assert.equal(cards[1].lastDate, '2026-07-09');
});

test('tokenRolls attributes models and shares', () => {
  const m = (model: string, total: number) => ({ model, responses: 1, input: total, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total });
  const rolls = tokenRolls({ responses: 2, input: 100, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total: 100, by_model: [m('claude-opus-4-8', 75), m('gpt-6-sol', 25), m('empty', 0)] });
  assert.deepEqual(rolls.map((r) => [r.assistant, r.share]), [['claude', 0.75], ['codex', 0.25]]);
  assert.deepEqual(tokenRolls(undefined), []);
});

test('extensionGroups works on anonymized hashes that keep extensions', () => {
  const files = (paths: string[]) => ({
    files: paths.length,
    edits: paths.length,
    lines_added: 0,
    lines_deleted: 0,
    by_file: paths.map((path) => ({ path, edits: 1, lines_added: 2, lines_deleted: 1 })),
  });
  const groups = extensionGroups([
    project('a', 'claude', [], { files: files(['3f9a1c.ts', 'src/app.TS', 'Makefile']) }),
    project('b', 'claude', [], { files: files(['b7e2.css']) }),
  ]);
  assert.deepEqual(groups.map((g) => [g.ext, g.edits, g.added]), [['.ts', 2, 4], ['.css', 1, 2], ['(none)', 1, 2]]);
});

test('calendarDays fills gaps in the selected UTC range', () => {
  const days = calendarDays(base, { startDate: '2026-07-07', endDate: '2026-07-09' });
  assert.deepEqual(days.map((d) => [d.date, d.minutes, d.prompts]), [
    ['2026-07-07', 0, 0],
    ['2026-07-08', 20, 1],
    ['2026-07-09', 60, 4],
  ]);
});

test('buildBench names the missing flag for every absent block', () => {
  const bench = buildBench(base, { provider: 'all', range: 'all' });
  const missing = Object.fromEntries(bench.stations.filter((s) => !s.available).map((s) => [s.id, s.missing]));
  assert.match(missing.tokens!, /--tokens/);
  assert.match(missing.tools!, /--tools/);
  assert.match(missing.skills!, /--skills/);
  assert.match(missing.files!, /--files/);
  assert.match(missing.context!, /--context/);
  assert.match(missing.latency!, /--latency/);
  assert.match(missing.agents!, /--agents/);
  assert.equal(bench.summary.minutes, 120);
  assert.equal(bench.summary.activeDays, 4);
  assert.ok(bench.stations.find((s) => s.id === 'cards')!.available);
});

test('buildBench keeps token data only when the export says it was collected', () => {
  const usage = { responses: 1, input: 1, output: 1, cache_read: 0, cache_write: 0, reasoning: 0, total: 2 };
  const withTokens = { ...base, tokens: true, totals: { ...base.totals, tokens: usage } };
  assert.ok(buildBench(withTokens, { provider: 'all', range: 'all' }).tokens);
  assert.equal(buildBench({ ...withTokens, tokens: false }, { provider: 'all', range: 'all' }).tokens, undefined);
});
