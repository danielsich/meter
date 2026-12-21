import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport } from './clockwork.ts';
import { exposureFindings, mask, mcpServers, utcOffset } from './exposure.ts';

const utcHour = (s: number) => new Date(s * 1000).getUTCHours();

function fixture(): ClockworkExport {
  return {
    schema: 'clockwork/v3', generated_at: '2026-07-06T00:30:00+02:00', provider: 'claude', tools: true, skills: true,
    projects: [{
      id: 'a', name: 'acme-billing', provider: 'claude', path: '/Users/danielle/work/acme-billing',
      totals: { minutes: 10, prompts: 2, sessions: 1, active_days: 1 },
      tools: { calls: 3, errors: 0, by_tool: [{ tool: 'mcp__slack__post_message', calls: 1, errors: 0 }, { tool: 'Bash', calls: 2, errors: 0 }] },
      skills: { uses: 1, by_skill: [{ skill: 'invoice-run', uses: 1, by_user: 1, first: 1, last: 2 }] },
      sessions: [{ start: 1783292400, end: 1783296000, minutes: 60, prompts: 2 }],
      // 23:30 UTC and 10:00 UTC
      human_prompts: [1783294200, 1783245600],
    }],
    totals: { projects: 1, minutes: 10, prompts: 2, sessions: 1 },
  };
}

test('findings are specific, masked and ordered by how identifying they are', () => {
  const findings = exposureFindings(fixture(), utcHour);
  const ids = findings.map((f) => f.id);
  assert.equal(findings[0].level, 'identifies');
  assert.equal(ids.at(-1), 'content');
  const paths = findings.find((f) => f.id === 'paths')!;
  assert.match(paths.detail, /d••••••e/);
  assert.doesNotMatch(JSON.stringify(findings), /danielle/);
  assert.match(findings.find((f) => f.id === 'tools')!.detail, /slack/);
  assert.match(findings.find((f) => f.id === 'timestamps')!.detail, /1 message between 23:00 and 05:00/);
  assert.match(findings.find((f) => f.id === 'generated')!.detail, /\+02:00/);
});

test('anonymized names and hashed files are described, not flagged', () => {
  const data = fixture();
  data.anonymized = true;
  data.projects[0].name = 'project-1';
  delete data.projects[0].path;
  data.projects[0].files = { files: 1, edits: 1, lines_added: 1, lines_deleted: 0, by_file: [{ path: 'c09b9a88.ts', edits: 1, lines_added: 1, lines_deleted: 0 }] };
  const findings = exposureFindings(data, utcHour);
  assert.equal(findings.find((f) => f.id === 'names')!.level, 'describes');
  assert.equal(findings.find((f) => f.id === 'files')!.level, 'describes');
  assert.equal(findings.find((f) => f.id === 'paths'), undefined);
});

test('helpers', () => {
  assert.equal(mask('ab'), 'a•');
  assert.equal(utcOffset('2026-01-01T00:00:00Z'), 'UTC');
  assert.equal(utcOffset('2026-01-01'), null);
  assert.deepEqual(mcpServers(['mcp__github__create_issue', 'mcp__slack__post', 'Read']), ['github', 'slack']);
});
