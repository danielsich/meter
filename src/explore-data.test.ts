import test from 'node:test';
import assert from 'node:assert/strict';
import { activityTimes, type ClockworkExport, type ClockworkProject, type TokenUsage } from './clockwork.ts';
import {
  anatomy,
  autonomy,
  concurrency,
  measures,
  periodGrid,
  projectHistory,
  sessions,
  splitEvents,
  switches,
} from './explore-data.ts';
import { normalizePrompts } from './normalize.ts';
import { filterByMinSession, filterExport } from './stats.ts';
import { recapCards } from './recap.ts';
import { structuralError } from './validate.ts';
import { reportSummary } from './explore-reports.ts';

function fixture(): ClockworkExport {
  const totals = { minutes: 21, sessions: 2, prompts: 8, human_prompts: 3, active_days: 2 };
  return {
    provider: 'claude',
    schema: 'clockwork/v3',
    generated_at: '2026-01-03',
    totals: { ...totals, projects: 1 },
    projects: [
      {
        id: '1',
        name: 'atlas',
        provider: 'claude',
        path: '/dev/atlas',
        totals,
        prompts: [100, 100, 200, 300, 1200, 1300, 87000, 87060],
        human_prompts: [100, 300, 87000],
        daily: [
          { date: '1970-01-01', minutes: 20, prompts: 6, human_prompts: 2 },
          { date: '1970-01-02', minutes: 1, prompts: 2, human_prompts: 1 },
        ],
        sessions: [
          { start: 100, end: 1300, minutes: 20, prompts: 6, human_prompts: 2 },
          { start: 87000, end: 87060, minutes: 1, prompts: 2, human_prompts: 1 },
        ],
      },
    ],
  };
}

test('raw normalization preserves simultaneous records, independently of filter order', () => {
  const data = normalizePrompts(fixture());
  const day = { startDate: '1970-01-01', endDate: '1970-01-01' };
  for (const d of [
    filterByMinSession(data, 5),
    filterExport(data, day),
    filterExport(filterByMinSession(data, 5), day),
  ]) {
    const stream = splitEvents(d.projects[0])!;
    assert.deepEqual(stream.human, [100, 300]);
    assert.deepEqual(stream.other, [100, 200, 1200, 1300]);
  }
  assert.equal(data.projects[0][activityTimes]?.length, 8);
});
test('unclassified or inconsistent timestamps never fabricate runs', () => {
  const p = fixture().projects[0];
  assert.equal(splitEvents(p), undefined);
  assert.equal(autonomy([p], 30).runs.length, 0);
  p[activityTimes] = [40];
  assert.equal(splitEvents(p), undefined);
  p.prompts = [Infinity];
  assert.match(structuralError({ ...fixture(), projects: [p] }) ?? '', /timestamp/);
});
test('idle gaps split strictly after the threshold and reset attribution', () => {
  assert.deepEqual(sessions([0, 300, 601, 601], 5), [
    { start: 0, end: 300 },
    { start: 601, end: 601 },
  ]);
  const data = normalizePrompts(fixture());
  const { runs, singles, total } = autonomy(data.projects, 30);
  assert.equal(total, 2);
  assert.equal(singles, 1);
  assert.deepEqual(
    runs.map((r) => [r.count, r.next]),
    [
      [2, 300],
      [2, undefined],
      [1, undefined],
    ],
  );
  assert.equal(recapCards(data).find((c) => c.kind === 'hands')?.value, '2 records');
  assert.equal(autonomy(data.projects, 5).runs[1].count, 0);
});
test('concurrency counts triple overlaps once and ignores touching intervals', () => {
  const spans = [
    [0, 10],
    [2, 8],
    [6, 9],
    [10, 14],
    [16, 16],
  ].map(([start, end]) => ({ start, end }));
  assert.deepEqual(concurrency(spans), { sum: 23, union: 14, overlap: 7 });
});
test('switches separate projects from handoffs, skip long breaks and avoid matching names alone', () => {
  const t = new Date(2026, 1, 1, 12).getTime() / 1000;
  const p = fixture().projects[0];
  const a = { ...p, prompts: [t, t + 100, t + 300, t + 4000] };
  const b = { ...p, id: '2', provider: 'codex', prompts: [t + 125] };
  const c = { ...p, id: '3', path: '/other/atlas', prompts: [t + 180] };
  const result = switches([a, b, c], 30);
  assert.equal(result.changes, 2);
  assert.equal(result.returns, 1);
  assert.equal(result.handoffs, 1);
  assert.equal(result.longest, 3);
  assert.equal(result.peak?.[1], 3);
  assert.equal(
    switches(
      [
        { ...a, path: undefined },
        { ...b, path: undefined },
      ],
      30,
    ).handoffs,
    0,
  );
});
test('periods preserve quiet weeks and bound the display for long histories', () => {
  const grid = periodGrid(['2026-07-07', '2026-07-21']);
  assert.deepEqual(grid.labels, ['2026-07-06', '2026-07-13', '2026-07-20']);
  assert.equal(grid.index('2026-07-19'), 1);
  const long = periodGrid(['2001-01-01', '2026-07-21']);
  assert.ok(long.labels.length <= 104);
  assert.equal(long.index('2026-07-21'), long.labels.length - 1);
});
test('token anatomy uses only Codex output for reasoning and includes unlabelled models', () => {
  const p = normalizePrompts(fixture()).projects[0];
  const tokens: TokenUsage = {
    input: 5,
    cache_read: 15,
    cache_write: 0,
    output: 10,
    total: 30,
    reasoning: 4,
    responses: 1,
  };
  const track = (provider: string): ClockworkProject => ({
    ...p,
    provider,
    daily: [{ ...p.daily![0], tokens: { ...tokens, reasoning: provider === 'codex' ? 4 : 0 } }],
  });
  const [bin] = anatomy([track('claude'), track('codex')]);
  assert.equal(bin.usage?.total, 60);
  assert.equal(bin.reasoning, 0.4);
  assert.equal(bin.reuse, 0.75);
  assert.equal(bin.perPrompt, 15);
  assert.equal(bin.models.get('Unattributed'), 60);
  assert.equal(anatomy([track('claude')])[0].reasoning, undefined);
});
test('project peaks combine assistants and longest breaks count only absent days', () => {
  const daily = [
    ['2026-01-01', 10],
    ['2026-01-01', 20],
    ['2026-01-10', 28],
  ] as const;
  const h = projectHistory(daily.map(([date, minutes]) => ({ date, minutes, prompts: 1 })));
  assert.equal(h.gap, 8);
  assert.equal(h.returnDate, '2026-01-10');
  assert.deepEqual(h.peak, ['2026-01-01', 30]);
});
test('fingerprint uses distinct projects and omits unavailable measurements', () => {
  const p = normalizePrompts(fixture()).projects[0];
  const rows = measures([p, { ...p, provider: 'codex' }]);
  const lookup = (key: string) => rows.find((r) => r.label === key)?.value;
  assert.equal(lookup('Median session'), 10.5);
  assert.equal(lookup('Overlapping time'), 1);
  assert.equal(lookup('Top project share'), 1);
  assert.equal(lookup('Days with skills'), undefined);
  assert.equal(lookup('Calls / prompt'), undefined);
});

test('optional reports respect date and session limits without reusing full-history paths or quantiles', () => {
  const data = normalizePrompts(fixture());
  const p = data.projects[0];
  const file = { edits: 3, lines_added: 100, lines_deleted: 2 };
  p.files = { ...file, files: 1, by_file: [{ ...file, path: '<a>.ts' }] };
  const timing = { p50: 20, p90: 50, mean: 30, max: 60 };
  p.latency = { turns: 3, responses: 0, turn_seconds: timing, first_response_seconds: null };
  p.daily![0].files = { ...file, files: 1 };
  p.daily![0].latency = p.latency;
  assert.equal(structuralError(data), null);
  assert.match(reportSummary(p, 'files', p.daily!), /&lt;a&gt;\.ts/);
  const filtered = filterExport(data, { startDate: '1970-01-01', endDate: '1970-01-01' }).projects[0];
  assert.equal(filtered.files, undefined);
  assert.equal(filtered.latency, undefined);
  assert.equal(filtered.daily![0].files?.edits, 3);
  assert.match(reportSummary(filtered, 'latency', filtered.daily!), /cannot be combined/);
  const limited = filterByMinSession(data, 5).projects[0];
  assert.equal(limited.daily![0].files, undefined);
  assert.equal(limited.files, undefined);
  assert.equal(limited.latency, undefined);
});
test('Codex null agent reports and Claude null window ratios validate, malformed rows fail', () => {
  const data = fixture();
  const p = data.projects[0];
  p.agents = {
    spawns: null,
    runs: null,
    nested: null,
    errors: null,
    tokens: null,
    max_depth: null,
    by_type: [],
  };
  p.context = {
    responses: 1,
    mean_tokens: 450,
    peak_tokens: 450,
    window: null,
    mean_utilization: null,
    peak_utilization: null,
    compactions: 1,
    auto: 1,
    manual: 0,
  };
  assert.equal(structuralError(data), null);
  assert.doesNotMatch(reportSummary(p, 'context', p.daily!), /window/i);
  // A known agent breakdown is emitted only on the Claude side.
  p.agents = {
    spawns: 1,
    runs: 1,
    errors: 0,
    tokens: 45,
    nested: 0,
    max_depth: 1,
    by_type: [{ type: '<image>', spawns: 1, runs: 1, errors: 0, tokens: 45 }],
  };
  assert.match(reportSummary(p, 'agents', p.daily!), /&lt;image&gt;/);
  p.agents.by_type[0].tokens = -1;
  assert.match(structuralError(data) ?? '', /agents/);
});
test('optional reports retain report-only days and sum observed activity by agent type', () => {
  const data = fixture();
  const agents = {
    spawns: 1,
    runs: 1,
    nested: 0,
    errors: 0,
    tokens: 200,
    max_depth: 1,
    by_type: [{ type: 'Review', spawns: 1, runs: 1, errors: 0, tokens: 200 }],
  };
  data.projects[0].daily!.push({ date: '1970-01-03', minutes: 0, prompts: 0, agents });
  const p = filterExport(data, { startDate: '1970-01-03', endDate: '1970-01-03' }).projects[0];
  assert.ok(p);
  assert.match(reportSummary(p, 'agents', [...p.daily!, ...p.daily!]), /2 runs · 400 tokens/);
});
