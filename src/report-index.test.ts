import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportIndex } from './report-index.ts';
import type { ClockworkExport } from './clockwork.ts';

const empty: ClockworkExport = {
  schema: 'clockwork/v3', provider: 'claude', generated_at: '2026-07-01',
  projects: [], totals: { minutes: 0, sessions: 0, prompts: 0, projects: 0 },
};

test('report coverage distinguishes absent, empty, and partially available reports', () => {
  const skills = { uses: 0, by_skill: [] };
  const rows = reportIndex([
    { ...empty, tools: true, totals: { ...empty.totals, skills } },
    { ...empty, projects: [{
      name: 'local', id: 'test',
      totals: { ...empty.totals, active_days: 1 },
      daily: [{ date: '2026-07-01', minutes: 0, prompts: 0, skills }],
      files: { files: 0, edits: 0, lines_added: 0, lines_deleted: 0 },
    }] },
  ]);
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.filter(row => row.included).map(row => [row.key, row.included]),
    [['skills', 2], ['files', 1]]);
});
