import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport, ClockworkProject, Reports, AssistantUsage } from './clockwork.ts';
import {
  reportMetrics,
  retryMetrics,
  reportComparisons,
  unknownTriggers,
  projectDays,
} from './report-data.ts';
import { sumUsage } from './usage.ts';
import { usageHTML } from './usage-view.ts';
import { structuralError } from './validate.ts';
import { reportCards } from './recap.ts';
import { extensions } from './explore-reports.ts';
import { filterByProvider, filterExport, filterByMinSession } from './stats.ts';

function tool(calls: number, errors: number | null, retries?: number | null): AssistantUsage {
  const counts = { calls, errors, ...(retries !== undefined && { retries }) };
  return { tools: { ...counts, by_tool: [{ tool: 'Bash', ...counts }] } };
}
function reports(n: number, seconds: number): Reports {
  const dist = { mean: seconds, max: seconds + 10, p50: seconds - 1, p90: seconds + 5 };
  return {
    latency: {
      turns: n,
      responses: 1,
      turn_seconds: dist,
      first_response_seconds: { ...dist, mean: seconds / 2 },
    },
    context: {
      responses: n,
      mean_tokens: seconds * 100,
      peak_tokens: seconds * 200,
      window: null,
      mean_utilization: null,
      peak_utilization: null,
      compactions: 1,
      auto: 1,
      manual: 0,
      unknown: 0,
    },
    files: { files: 1, edits: n, lines_added: 3, lines_deleted: 1 },
    agents: {
      spawns: n,
      runs: 1,
      errors: 0,
      nested: 0,
      max_depth: 1,
      tokens: 61,
      by_type: [{ type: 'private-name', spawns: n, runs: 1, errors: 0, tokens: 61 }],
    },
  };
}
function fixture(): ClockworkExport {
  const days = [
    { date: '2026-07-01', minutes: 20, prompts: 4, ...reports(1, 10), ...tool(5, 2, 1) },
    { date: '2026-07-02', minutes: 60, prompts: 8, ...reports(3, 30), ...tool(10, 0, 1) },
  ];
  const totals = { minutes: 80, prompts: 12, sessions: 2, active_days: 2 };
  const claude: ClockworkProject = {
    id: 'a',
    name: 'a',
    provider: 'claude',
    daily: days,
    totals,
    ...reports(4, 25),
    ...sumUsage(days),
  };
  claude.files!.by_file = [{ path: 'secret-path.ts', edits: 4, lines_added: 3, lines_deleted: 1 }];
  const other: ClockworkProject = { id: 'b', name: 'b', provider: 'codex', totals, ...tool(35, null, null) };
  return {
    schema: 'clockwork/v3',
    provider: 'both',
    generated_at: '2026-07-04',
    projects: [claude, other],
    totals: {
      minutes: 160,
      prompts: 24,
      projects: 2,
      sessions: 4,
      ...sumUsage([claude, other]),
      by_provider: {
        claude: { ...totals, projects: 1, ...reports(4, 25) },
        codex: { ...totals, projects: 1 },
      },
    },
  };
}
test('0.6 retries keep unknown, missing and measured zero distinct', () => {
  const legacy = tool(8, 1);
  assert.ok(!('retries' in sumUsage([legacy]).tools!));
  assert.doesNotMatch(usageHTML(legacy), /Retries/);
  const unknown = tool(30, null, null);
  assert.equal(sumUsage([unknown]).tools!.retries, null);
  assert.equal(retryMetrics([unknown]), undefined);
  assert.equal(sumUsage([unknown, tool(3, 0, 0)]).tools!.by_tool[0].retries, 0);
  assert.equal(retryMetrics([tool(3, 0, 0)])?.rate, 0);
});
test('retry shares use calls with observed retries, including a retry on a new day', () => {
  const data = fixture();
  assert.equal(data.totals.tools?.retries, 2);
  assert.equal(data.totals.tools?.by_tool[0].retries, 2);
  assert.match(usageHTML(data.totals), /2 retries/);
  assert.deepEqual(retryMetrics(data.projects, 'Bash'), { calls: 15, retries: 2, errors: 2, rate: 2 / 15 });
  const day = filterExport(filterByProvider(data, 'claude'), {
    startDate: '2026-07-02',
    endDate: '2026-07-02',
  });
  assert.equal(day.totals.tools?.errors, 0);
  assert.equal(day.totals.tools?.retries, 1);
  assert.equal(structuralError(day), null);
  assert.equal(reportComparisons(day.projects).find((m) => m.label === 'Claude retry share')?.value, 0.1);
});
test('validation checks optional report fields at all levels', () => {
  const file = fixture();
  assert.equal(structuralError(file), null);
  file.totals.tools!.retries = -1;
  assert.match(structuralError(file)!, /totals.tools/);
  file.totals.tools!.retries = 2;
  file.projects[0].daily![0].tools!.by_tool[0].retries = 10;
  assert.match(structuralError(file)!, /daily.*tools/);
  file.projects[0].daily![0].tools!.by_tool[0].retries = 1;
  file.totals.by_provider!.claude.context!.unknown = -1;
  assert.match(structuralError(file)!, /claude.context/);
});
test('project summaries and daily fallbacks never mix or average percentiles', () => {
  const data = filterByProvider(fixture(), 'claude');
  assert.equal(data.totals.latency?.turn_seconds?.p90, 30);
  const exact = reportMetrics(data.projects, data.totals);
  assert.equal(exact.latency?.turn.p50, 24);
  assert.equal(exact.files?.distinct, 1);
  const range = filterExport(data, { startDate: '2026-07-01', endDate: '2026-07-02' });
  const metrics = reportMetrics(range.projects, range.totals);
  assert.equal(metrics.files?.edits, 4);
  assert.equal(metrics.files?.distinct, undefined);
  assert.equal(metrics.context?.mean, 2500);
  assert.equal(metrics.context?.peak, 6000);
  assert.deepEqual(metrics.latency?.turn, { mean: 25, p50: undefined, p90: undefined, max: 40, count: 4 });
  assert.equal(metrics.latency?.first.mean, 10);
  assert.equal(metrics.agents?.types[0].tokens, 122);
});
test('explicit unknown compactions and older exports use the correct trigger count', () => {
  const c = reports(2, 20).context!;
  assert.equal(unknownTriggers({ ...c, compactions: 4, unknown: 3 }), 3);
  assert.equal(unknownTriggers({ ...c, compactions: 4, unknown: undefined }), 3);
  assert.equal(unknownTriggers(c), 0);
});
test('extensions count edits for hashed and plain paths without leaking basenames', () => {
  const rows = ['secret/path/main.TS', 'c09b9a88.ts', '.gitignore'].map((path) => ({
    path,
    edits: 1,
    lines_added: 3,
    lines_deleted: 2,
  }));
  const output = extensions(rows);
  assert.deepEqual(output[0], { path: '.ts', edits: 2, lines_added: 6, lines_deleted: 4 });
  assert.doesNotMatch(JSON.stringify(output), /secret|gitignore/);
});
test('report cards omit identifying paths and agent types and respect session limits', () => {
  const data = fixture();
  const cards = reportCards(data);
  assert.deepEqual(
    cards.map((c) => c.kind),
    ['edits', 'context', 'latency', 'agents', 'retries'],
  );
  assert.doesNotMatch(JSON.stringify(cards), /secret-path|private-name/);
  assert.deepEqual(reportCards(filterByMinSession(data, 5)), []);
  assert.deepEqual(reportCards(filterByProvider(data, 'codex')), []);
});
test('daily project metrics pool both tracks without inventing unknown values', () => {
  const { projects } = fixture();
  projects[1].daily = [
    { date: '2026-07-01', minutes: 30, prompts: 5, ...reports(2, 40), ...tool(4, null, null) },
    { date: '2026-07-03', minutes: 5, prompts: 1, ...tool(2, null, null) },
  ];
  const daily = projectDays(projects);
  assert.equal(daily.get('2026-07-01')?.files?.edits, 3);
  assert.equal(daily.get('2026-07-01')?.latency?.turn.mean, 30);
  assert.equal(daily.get('2026-07-01')?.latency?.turn.p50, undefined);
  assert.equal(daily.get('2026-07-01')?.retry?.rate, 0.2);
  assert.equal(daily.get('2026-07-03')?.retry, undefined);
});
