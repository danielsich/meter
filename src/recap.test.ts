import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ClockworkExport } from './clockwork';
import { recapCards, recapTracklist } from './recap.ts';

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

test('tempo and the duet use logged hours and the current provider split', () => {
  const data = fixture();
  const cards = recapCards(data);
  assert.equal(cards.find(c => c.kind === 'tempo')?.value, '5');
  assert.equal(cards.find(c => c.kind === 'duet')?.value, '50% / 50%');
  data.projects.pop();
  data.totals.minutes = 60;
  assert.ok(!recapCards(data).some(c => c.kind === 'duet'));
  data.totals.minutes = 0;
  assert.ok(!recapCards(data).some(c => c.kind === 'tempo'));
});

test('the tracklist ranks merged paths, caps at five and never prints paths', () => {
  const data = fixture();
  const project = data.projects[0];
  for (let i = 0; i < 6; i++) {
    data.projects.push({ ...project, path: '/private/' + i, name: 'side-' + i,
      totals: { ...project.totals, minutes: 20 * i } });
  }
  data.totals.minutes = 420;
  const tracks = recapTracklist(data);
  assert.equal(tracks?.stats?.length, 5);
  assert.deepEqual(tracks?.stats?.slice(0, 2), [['meter', '2h 0m'], ['side-5', '1h 40m']]);
  assert.doesNotMatch(JSON.stringify(tracks), /private/);
  assert.ok(!recapCards(data).some(c => c.kind === 'tracklist'));
});

test('the longest session handles local midnight and repeated long sessions', () => {
  const data = fixture();
  const start = new Date(2026, 0, 1, 21).getTime() / 1000;
  data.projects[0].sessions = [180, 240, 190].map((minutes, i) => ({
    start: start + 86400 * i, end: start + 86400 * i + minutes * 60, minutes, prompts: 5,
  }));
  const cards = recapCards(data);
  const take = cards.find(c => c.kind === 'take');
  assert.equal(take?.value, '4h 0m');
  assert.match(take!.lines[1], /21:00.*01:00.*\+1 day/);
  assert.equal(cards.at(-1)?.value, 'Marathoner');
});

test('breakouts require activity in both windows and meaningful growth', () => {
  const data = fixture();
  data.projects.forEach((p, index) => {
    p.path = '/private/' + index;
    p.name = index ? 'new' : 'old';
    p.daily = Array.from({ length: 9 }, (_, i) => ({
      date: '2026-01-0' + (i + 1), minutes: (i < 3) === !index ? 90 : 10, prompts: 1,
    }));
  });
  const rising = recapCards(data).find(c => c.kind === 'breakout');
  assert.equal(rising?.value, 'new');
  assert.deepEqual(rising?.bars, [.1, .9]);
  data.projects[0].daily = [];
  assert.ok(!recapCards(data).some(c => c.kind === 'breakout'));
});

test('the cache percentage uses all input, and reasoning is part of output', () => {
  const data = fixture();
  data.totals.tokens = { input: 10, cache_write: 10, cache_read: 80, output: 100,
    responses: 10, reasoning: 0, total: 200 };
  const tokenCard = () => recapCards(data).find(c => c.kind === 'tokens')!;
  assert.match(tokenCard().lines[0], /80% of input/);
  data.totals.tokens.reasoning = 31;
  assert.match(tokenCard().lines[0], /31% of output/);
  assert.equal(tokenCard().value, '200 tokens');
});

test('rich exports keep their full set of highlights and finish on a name-free persona', () => {
  const data = fixture();
  const start = new Date(2026, 0, 1, 10).getTime() / 1000;
  data.projects.forEach((p, index) => {
    p.path = '/local/' + index;
    p.name = 'private-' + index;
    p.daily = Array.from({ length: 9 }, (_, i) => ({
      date: '2026-01-0' + (i + 1), minutes: (i < 3) === !index ? 90 : 10, prompts: 1,
    }));
    p.sessions = p.daily.map(({minutes}, i) => ({
      start: start + i * 86400, end: start + i * 86400 + minutes * 60, minutes, prompts: 1,
    }));
    p.totals.minutes = p.daily.reduce((sum, d) => sum + d.minutes, 0);
  });
  data.totals.minutes = 900;
  data.totals.tokens = { input: 20, cache_read: 0, cache_write: 0,
    output: 100, responses: 18, total: 120, reasoning: 0 };
  const cards = recapCards(data);
  assert.ok(cards.length > 9);
  assert.equal(cards.at(-1)?.kind, 'finale');
  assert.doesNotMatch(JSON.stringify(cards.at(-1)), /private-|local\//);
  assert.ok(cards.some(c => c.kind === 'breakout'));
});

test('weekend persona needs a majority of minutes and at least five active dates', () => {
  const data = fixture();
  data.projects[0].daily = [10, 10, 45, 45, 10].map((minutes, i) => ({
    date: '2026-01-0' + (i + 1), minutes, prompts: 1,
  }));
  assert.equal(recapCards(data).at(-1)?.value, 'Weekend Warrior');
  data.projects[0].daily.pop();
  assert.notEqual(recapCards(data).at(-1)?.value, 'Weekend Warrior');
});

test('fastest hour rolls across clock hours, excludes the endpoint and respects filters', () => {
  const d = fixture();
  d.projects[0].prompts = [3300, 3400, 3700, 4000, 4100];
  d.projects[1].prompts = [6900, 20000, 30000, 40000, 50000];
  assert.equal(recapCards(d).find(c => c.kind === 'rush')?.value, '5 prompts');
  d.projects[1].totals.prompts = 2;
  assert.ok(!recapCards(d).some(c => c.kind === 'rush'));
});

test('return day and one-hit highlights combine tools working on the same path', () => {
  const d = fixture();
  for (const p of d.projects) {
    p.daily = [1, 2, 8].map(n => ({ date: '2026-01-0' + n, minutes: n === 8 ? 80 : 5, prompts: 1 }));
  }
  d.projects.push({ ...d.projects[0], path: 'other', name: 'other',
    daily: [{ date: '2026-01-08', minutes: 110, prompts: 2 }] });
  const cards = recapCards(d);
  const comeback = cards.find(c => c.kind === 'comeback')!;
  assert.equal(comeback.value, '5 days away');
  assert.match(comeback.lines[1], /meter/);
  assert.equal(cards.find(c => c.kind === 'single')?.value, 'meter');
});

test('last call orders overnight finishes and the median resists an outlier', () => {
  const d = fixture();
  d.projects[0].sessions = [23, 1, 3, 5, 14].map((h,i) => {
    const end = new Date(2026, 0, 1, h, 47).getTime() / 1000;
    const minutes = [9, 14, 23, 26, 420][i];
    return {start: end - minutes * 60, end, minutes, prompts: 1};
  });
  const cards = recapCards(d);
  assert.equal(cards.find(c => c.kind === 'night')?.value, '03:47');
  assert.equal(cards.find(c => c.kind === 'length')?.value, '23m');
});
