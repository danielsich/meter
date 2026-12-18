import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ClockworkExport } from './clockwork';
import { recapCards } from './recap.ts';

function fixture(): ClockworkExport {
  return {
    schema: 'clockwork/v2', provider: 'both', generated_at: '2026-01-04',
    totals: { minutes: 120, prompts: 10, sessions: 2, projects: 2 },
    projects: ['claude', 'codex'].map(provider => ({
      id: provider, name: 'meter', provider, path: '/private/meter',
      totals: { minutes: 60, prompts: 5, sessions: 1, active_days: 1 },
    })),
  };
}

test('summary merges projects by path and omits unavailable detail and private paths', () => {
  const cards = recapCards(fixture());
  assert.equal(cards[0].lines[0], '2 sessions across 1 project');
  assert.equal(cards[1].value, 'meter');
  assert.equal(cards[1].lines[0], '2h 0m logged here');
  assert.doesNotMatch(JSON.stringify(cards), /private|busiest|streak|tokens|start time/);
});

test('daily highlights aggregate providers and omit unfiltered session counts', () => {
  const data = fixture();
  const day = (date: string, minutes: number) => ({ date, minutes, prompts: 1 });
  data.projects[0].daily = [day('2026-01-01', 40), day('2026-01-02', 20)];
  data.projects[1].daily = [day('2026-01-02', 30), day('2026-01-03', 30)];
  const cards = recapCards(data, true);
  assert.equal(cards.find(c => c.title.includes('busiest'))?.value, '50m');
  assert.equal(cards.find(c => c.title.includes('streak'))?.value, '3 days');
  assert.doesNotMatch(JSON.stringify(cards), /session/);
});

test('empty filter has no story', () => {
  const data = fixture();
  data.projects = [];
  data.totals = { minutes: 0, sessions: 0, prompts: 0, projects: 0 };
  assert.deepEqual(recapCards(data), []);
});

test('night owl uses local session starts and the finale leaves out project names', () => {
  const data = fixture();
  data.projects[0].name = 'secret-project';
  const start = new Date(2026, 0, 3, 23).getTime() / 1000;
  data.projects[0].sessions = [0, 1, 2].map(i => ({
    start: start - i * 86400, end: start - i * 86400 + 60, minutes: 1, prompts: 1,
  }));
  const cards = recapCards(data);
  assert.equal(cards.find(card => card.kind === 'hour')?.value, '23:00');
  const finale = cards.at(-1)!;
  assert.equal(finale.value, 'Night Owl');
  assert.doesNotMatch(JSON.stringify(finale), /secret-project|private/);
});

test('one week of consecutive activity earns the regular persona', () => {
  const data = fixture();
  data.projects[0].daily = Array.from({ length: 7 }, (_, i) => ({
    date: '2026-01-0' + (i + 1), minutes: 5, prompts: 1,
  }));
  assert.equal(recapCards(data).at(-1)?.value, 'The Regular');
});
