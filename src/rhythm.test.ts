import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClockworkExport } from './clockwork.ts';
import { actogram, busiestDay, calendarWeeks, dayExtent, extensions, median, punchcard, trailingRange, utcClock } from './rhythm.ts';

const day = (d: string) => Date.parse(d + 'T00:00:00Z') / 1000;

function fixture(): ClockworkExport {
  return {
    schema: 'clockwork/v3', generated_at: '', provider: 'claude',
    projects: [{
      id: 'a', name: 'a', totals: { minutes: 0, prompts: 0, sessions: 0, active_days: 0 },
      daily: [{ date: '2026-07-01', minutes: 30, prompts: 2 }, { date: '2026-07-08', minutes: 5, prompts: 1 }],
      // 23:00 → 01:00 across midnight
      sessions: [{ start: day('2026-07-01') + 23 * 3600, end: day('2026-07-02') + 3600, minutes: 120, prompts: 3 }],
    }],
    totals: { projects: 1, minutes: 0, prompts: 0, sessions: 0 },
  };
}

test('ranges end on the export’s latest day and calendars start on Monday', () => {
  const data = fixture();
  assert.deepEqual(dayExtent(data), { first: '2026-07-01', last: '2026-07-08' });
  assert.deepEqual(trailingRange(data, 7), { startDate: '2026-07-02', endDate: '2026-07-08' });
  const weeks = calendarWeeks(data, '2026-07-01', '2026-07-08');
  // 2026-07-01 is a Wednesday.
  assert.equal(weeks[0][0], null);
  assert.equal(weeks[0][2]?.minutes, 30);
  assert.equal(weeks[1][2]?.date, '2026-07-08');
});

test('actogram splits sessions at midnight', () => {
  const rows = actogram(fixture(), 10, utcClock);
  assert.deepEqual(rows.map((r) => r.day), ['2026-07-01', '2026-07-02']);
  assert.equal(rows[0].segments[0].from, 1380);
  assert.equal(rows[0].segments[0].to, 1440);
  assert.equal(rows[1].segments[0].to, 60);
});

test('punchcard, busiest day, median and extensions', () => {
  const stamps = [day('2026-07-06') + 9 * 3600, day('2026-07-06') + 9 * 3600 + 60, day('2026-07-07') + 3600];
  const grid = punchcard(stamps, utcClock);
  assert.equal(grid[0][9], 2); // Monday 09:00
  assert.equal(grid[1][1], 1);
  assert.equal(busiestDay(stamps, utcClock)?.day, '2026-07-06');
  assert.equal(median([3, 1, 2, 10]), 2.5);
  const rows = ['secret/path/main.TS', 'c09b9a88.ts', '.gitignore'].map((path) => ({ path, edits: 1, lines_added: 3, lines_deleted: 2 }));
  const output = extensions(rows);
  assert.deepEqual(output[0], { path: '.ts', edits: 2, lines_added: 6, lines_deleted: 4 });
  assert.doesNotMatch(JSON.stringify(output), /secret|gitignore/);
});
