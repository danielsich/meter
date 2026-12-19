import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport, ClockworkProject, SkillCount } from './clockwork';
import { recapCards } from './recap.ts';
import { lineup, overdub, promptEvents, promptHighlights, response, stage } from './recap-insights.ts';
import { score, synthesize } from './recap-sound.ts';
import { filterExport, ordinal, ordinalToDateStr } from './stats.ts';
import { sumUsage } from './usage.ts';

function project(name: string, minutes = 60, provider = 'claude'): ClockworkProject {
  return { name, id: name + provider, path: '/private/' + name, provider,
    totals: { minutes, prompts: 0, sessions: 0, active_days: 1 } };
}

function file(...projects: ClockworkProject[]): ClockworkExport {
  return { schema: 'clockwork/v3', provider: 'both', generated_at: '2026-03-01', projects,
    totals: { projects: projects.length, minutes: projects.reduce((n, p) => n + p.totals.minutes, 0),
      prompts: projects.reduce((n, p) => n + p.totals.prompts, 0), sessions: 0 } };
}

test('overdub counts triple overlap once, accumulates the top pair and ignores touching endpoints', () => {
  const a = project('a'), b = project('b'), c = project('c');
  const session = (start: number, end: number) => ({ start: start * 60, end: end * 60, minutes: end - start, prompts: 2 });
  a.sessions = [session(0, 40), session(60, 90)];
  b.sessions = [session(10, 30), session(70, 90)];
  c.sessions = [session(20, 50), session(90, 100)];
  const card = overdub(file(a, b, c))!;
  assert.equal(card.value, '50m');
  assert.match(card.lines[1], /a \+ b · 40m/);
  assert.equal(overdub(file(a)), undefined);
});

test('call and response averages totals and aggregates each UTC day before picking the peak', () => {
  const a = project('a'), b = project('b');
  const daily = (date: string, calls: number, prompts: number) => ({
    date, prompts, minutes: 1, tools: { calls, errors: null, by_tool: [] },
  });
  a.daily = [daily('2026-01-01', 10, 1), daily('2026-01-02', 6, 2)];
  b.daily = [daily('2026-01-01', 0, 7), daily('2026-01-03', 4, 0)];
  const data = file(a, b);
  data.totals.tools = sumUsage([...a.daily, ...b.daily]).tools;
  assert.equal(response(data), undefined);
  data.totals.prompts = 10;
  assert.equal(response(data)?.value, '2');
  assert.match(response(data)!.lines[1], /Peak · 3 on/);
});

test('medley splices follow the real sequence, merging paths and preserving returns', () => {
  const projects = [project('a'), project('b'), project('a', 1, 'codex'), project('c')];
  const times = [[70, 10], [50], [20], [60]];
  projects.forEach((p, i) => { p.prompts = times[i]; p.totals.prompts = times[i].length; });
  const [card] = promptHighlights(promptEvents(file(...projects)));
  assert.equal(card.value, '3 projects');
  assert.deepEqual(card.bars, [0, 1, 2, 0]);
  assert.deepEqual(card.stats?.map(s => s[0]), ['a', 'b', 'c']);
});

test('gold record uses sorted human timestamps and skips mismatched counts', () => {
  const a = project('early'), b = project('late');
  a.prompts = Array.from({ length: 99 }, (_, i) => i);
  a.totals.prompts = 99;
  b.prompts = [800];
  b.totals.prompts = 1;
  const data = file(b, a);
  const gold = recapCards(data).find(c => c.kind === 'gold')!;
  assert.equal(gold.value, '100th prompt');
  assert.equal(gold.lines[1], 'On late');
  b.totals.prompts = 2;
  assert.equal(promptEvents(data).length, 0);
});

test('lineup needs adjacent Monday weeks, complete model totals and untied leaders', () => {
  const a = project('a');
  const counters = { input: 0, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, responses: 0 };
  const day = (date: string, x: number, y: number) => ({ date, minutes: 1, prompts: 1,
    tokens: { ...counters, total: x + y, by_model: [
      { ...counters, model: 'X', total: x }, { ...counters, model: 'Y', total: y },
    ] } });
  a.daily = [day('2026-01-04', 6, 2), day('2026-01-05', 1, 7)];
  assert.equal(lineup(file(a))?.value, 'Y');
  a.daily[1].date = '2026-01-12';
  assert.equal(lineup(file(a)), undefined);
  a.daily[1] = day('2026-01-05', 7, 7);
  assert.equal(lineup(file(a)), undefined);
  a.daily[1].tokens!.by_model = undefined;
  assert.equal(lineup(file(a)), undefined);
});

test('who plays where requires opposite majorities and shares time across paths', () => {
  const data = file(project('a', 90), project('a', 10, 'codex'), project('b', 20), project('b', 80, 'codex'));
  assert.deepEqual(stage(data)?.stats, [['a', '90% Claude'], ['b', '80% Codex']]);
  data.projects[3].totals.minutes = 20;
  assert.equal(stage(data), undefined);
});

test('filtered skill debuts and remastered use history outside the selection without changing the recap totals', () => {
  const p = project('private', 90);
  const start = ordinal('2026-01-01');
  const date = (n: number) => ordinalToDateStr(start + n);
  p.daily = [0, 29, 30, 59].map(n => {
    const names = n < 30 ? ['existing'] : ['existing', 'new'];
    const time = (start + n) * 86400;
    const by_skill: SkillCount[] = names.map(skill => ({ skill, uses: 1, first: time, last: time, by_user: 1 }));
    return { date: date(n), minutes: n < 30 ? 15 : 30, prompts: 1, skills: { uses: names.length, by_skill } };
  });
  const source = file(p);
  source.totals.skills = sumUsage(p.daily).skills;
  const period = { startDate: date(30), endDate: date(59) };
  const view = filterExport(source, period);
  const cards = recapCards(view, true, { source, period });
  assert.equal(cards[0].value, '1h 0m');
  const debut = cards.find(c => c.kind === 'debut')!;
  assert.equal(debut.value, '1 skill');
  assert.match(debut.lines[1], /new returned on 1 more day/);
  assert.equal(cards.find(c => c.kind === 'remastered')?.value, '+100% time');
  assert.ok(!recapCards(view, true).some(c => c.kind === 'debut' || c.kind === 'remastered'));
  period.startDate = date(53);
  assert.ok(!recapCards(filterExport(source, period), true, { source, period }).some(c => c.kind === 'remastered'));
});

test('the cover carries a local weekday and hour fingerprint without names', () => {
  const p = project('secret');
  p.totals.prompts = 1;
  p.prompts = [new Date(2026, 0, 5, 14).getTime() / 1000];
  const cover = recapCards(file(p)).at(-1)!;
  assert.equal(cover.bars?.length, 168);
  assert.equal(cover.bars?.[14], 1);
  assert.doesNotMatch(JSON.stringify(cover), /secret|private/);
  p.prompts[0] += 3600;
  assert.notDeepEqual(cover.bars, recapCards(file(p)).at(-1)?.bars);
});

test('the mix keeps rests silent, merges voices and bounds playback length and gain', () => {
  const a = project('a'), b = project('a', 1, 'codex'), c = project('b');
  const day = (date: string, minutes: number) => ({ date, minutes, prompts: 1 });
  a.daily = [day('2026-01-01', 100), day('2026-03-01', 1), day('2026-03-03', 3)];
  b.daily = [day('2026-03-01', 1)];
  c.daily = [day('2026-03-03', 5)];
  const beats = score(file(a, b, c));
  assert.deepEqual(beats.map(b => b.level), [.5, 0, 1]);
  assert.deepEqual(beats.map(b => b.voices.length), [1, 0, 2]);
  assert.equal(beats[0].voices[0].instrument, beats[2].voices[1].instrument);
  const samples = synthesize(beats);
  const n = samples.length / 3;
  assert.ok(samples.every(x => Math.abs(x) < 1));
  assert.ok(samples.slice(0, n).some(x => x > .05));
  assert.ok(samples.slice(n, 2 * n).every(x => x === 0));
  assert.ok(samples.slice(2 * n).some(x => x > .05));
  assert.deepEqual(score(file(project('summary'))), []);
});
