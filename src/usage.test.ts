import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssistantUsage, ClockworkExport } from './clockwork.ts';
import { recapCards } from './recap.ts';
import { filterByMinSession, filterByProvider, filterExport } from './stats.ts';
import { sumUsage } from './usage.ts';
import { usageHTML } from './usage-view.ts';
import { structuralError } from './validate.ts';

function usage(provider: string, time: number): AssistantUsage {
  const errors = provider === 'claude' ? 1 : null;
  const initiator = provider === 'claude' ? { by_claude: 1 } : { by_codex: 1 };
  return {
    tools: { calls: 5, errors, by_tool: [{ tool: 'read', calls: 5, errors }] },
    skills: { uses: 2, by_skill: [
      { skill: 'review', uses: 2, by_user: 1, ...initiator, first: time, last: time + 2 },
    ] },
  };
}

function fixture(): ClockworkExport {
  const providers = ['claude', 'codex'];
  const projects = providers.map(provider => {
    const daily = [1, 2].map(day => ({
      date: '2026-01-0' + day, minutes: day === 1 ? 10 : 0, prompts: day === 1 ? 2 : 0,
      ...usage(provider, Date.UTC(2026, 0, day) / 1000),
    }));
    return {
      provider, id: provider, name: 'fixture', daily, ...sumUsage(daily),
      totals: { minutes: 10, prompts: 2, sessions: 1, active_days: 1 },
      sessions: [{ start: 1767225600, end: 1767226200, minutes: 10, prompts: 2 }],
    };
  });
  return {
    schema: 'clockwork/v3', provider: 'both', providers, generated_at: '2026-01-03',
    tools: true, skills: true, projects,
    totals: { projects: 2, sessions: 2, minutes: 20, prompts: 4, ...sumUsage(projects) },
  };
}

test('date filters preserve usage after the last prompt and sum nullable errors and skill dates', () => {
  const data = fixture();
  assert.equal(structuralError(data), null);
  const filtered = filterExport(data, { startDate: '2026-01-02', endDate: '2026-01-02' });
  assert.equal(filtered.totals.minutes, 0);
  assert.deepEqual(filtered.totals.tools, { calls: 10, errors: 1, by_tool: [{ tool: 'read', calls: 10, errors: 1 }] });
  assert.equal(filtered.totals.by_provider?.codex.tools?.errors, null);
  assert.deepEqual(filtered.totals.skills?.by_skill[0], {
    skill: 'review', uses: 4, by_user: 2, by_codex: 1, by_claude: 1,
    first: 1767312000, last: 1767312002,
  });
  assert.equal(data.totals.tools?.calls, 20);
  assert.equal(data.totals.skills?.by_skill[0].first, 1767225600);
  assert.equal(data.totals.skills?.by_skill[0].last, 1767312002);
});

test('assistant filters rebuild credits and distinguish unknown errors from zero', () => {
  const data = filterByProvider(fixture(), 'codex');
  assert.equal(data.totals.tools?.errors, null);
  assert.equal(data.totals.tools?.by_tool[0].errors, null);
  assert.deepEqual(recapCards(data).find(c => c.kind === 'credits')?.stats, [['You', '2'], ['Codex (est.)', '2']]);
  assert.match(usageHTML(data.totals), /No error counts reported/);
  assert.deepEqual(sumUsage([{}, {}]), {});
  assert.equal(sumUsage([{ tools: { calls: 1, errors: 0, by_tool: [] } }]).tools?.errors, 0);
});

test('session filtering removes unassignable daily, project and recap usage', () => {
  const data = filterByMinSession(fixture(), 5);
  assert.equal(data.totals.tools, undefined);
  assert.equal(data.totals.skills, undefined);
  assert.equal(data.projects[0].daily?.[0].tools, undefined);
  assert.equal(data.projects[0].skills, undefined);
  assert.equal(data.totals.by_provider?.claude.tools, undefined);
  assert.ok(!recapCards(data).some(c => ['tools', 'signature', 'credits'].includes(c.kind)));
});

test('recap combines calls on the same UTC day and supports independent flags', () => {
  const data = fixture();
  const cards = recapCards(data);
  assert.match(cards.find(c => c.kind === 'tools')!.lines[1], /10 calls/);
  assert.equal(cards.find(c => c.kind === 'signature')?.value, 'review');
  assert.deepEqual(cards.find(c => c.kind === 'credits')?.bars, [.5, .25, .25]);
  assert.doesNotMatch(JSON.stringify(cards.at(-1)), /review|read/);
  delete data.totals.tools;
  assert.ok(!recapCards(data).some(c => c.kind === 'tools'));
  assert.ok(recapCards(data).some(c => c.kind === 'signature'));
  data.totals.skills = { uses: 0, by_skill: [] };
  assert.ok(!recapCards(data).some(c => c.kind === 'signature'));
});

test('tool and skill names are escaped and malformed usage is rejected at every level', () => {
  const data = fixture();
  data.totals.tools!.by_tool[0].tool = '<img src=x>';
  data.totals.skills!.by_skill[0].skill = '<script>';
  assert.doesNotMatch(usageHTML(data.totals), /<img|<script/);
  assert.match(structuralError({ ...data, tools: 'true' })!, /tools/);
  assert.match(structuralError({ ...data, totals: { skills: { uses: 1 } } })!, /skills/);
  assert.match(structuralError({ ...data, totals: { by_provider: { codex: { tools: {} } } } })!, /codex.tools/);
  data.projects[0].daily![0].skills!.by_skill[0].last = -1;
  assert.match(structuralError(data)!, /daily.*skills/);
  data.projects[0].tools!.by_tool[0].errors = -1;
  assert.match(structuralError(data)!, /projects.*tools/);
});
