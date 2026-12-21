/**
 * Time aggregations for the deepest layers: days (UTC), sessions and raw
 * timestamps (local time). Pure; the local clock is injectable for tests.
 */
import type { ClockworkExport, SessionEntry } from './clockwork.ts';
import { ordinal, ordinalToDateStr, type DateFilter } from './stats.ts';

export interface Clock {
  /** Local calendar day as "YYYY-MM-DD". */
  day(epochSeconds: number): string;
  /** Minutes since local midnight, 0…1439.99. */
  minuteOfDay(epochSeconds: number): number;
  /** Monday = 0 … Sunday = 6, local. */
  weekday(epochSeconds: number): number;
}

const pad = (n: number) => String(n).padStart(2, '0');

export const localClock: Clock = {
  day(s) {
    const d = new Date(s * 1000);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  },
  minuteOfDay(s) {
    const d = new Date(s * 1000);
    return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  },
  weekday(s) {
    return (new Date(s * 1000).getDay() + 6) % 7;
  },
};

/** UTC clock, used by tests and as a fixed reference. */
export const utcClock: Clock = {
  day: (s) => ordinalToDateStr(Math.floor(s / 86400)),
  minuteOfDay: (s) => (((s % 86400) + 86400) % 86400) / 60,
  weekday: (s) => (((Math.floor(s / 86400) + 3) % 7) + 7) % 7,
};

export interface DayCell {
  date: string;
  minutes: number;
  prompts: number;
}

/** First and last UTC day with any daily row, or null without daily data. */
export function dayExtent(data: ClockworkExport): { first: string; last: string } | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of data.projects)
    for (const d of p.daily ?? []) {
      const o = ordinal(d.date);
      if (!Number.isFinite(o)) continue;
      if (o < lo) lo = o;
      if (o > hi) hi = o;
    }
  return Number.isFinite(lo) ? { first: ordinalToDateStr(lo), last: ordinalToDateStr(hi) } : null;
}

/** The last `days` days of the export, ending on its latest day (not today). */
export function trailingRange(data: ClockworkExport, days: number): DateFilter | null {
  const extent = dayExtent(data);
  if (!extent) return null;
  const end = ordinal(extent.last);
  return { startDate: ordinalToDateStr(end - days + 1), endDate: extent.last };
}

/**
 * Monday-first calendar weeks covering `first…last`, each with 7 cells (null
 * outside the range). Minutes and prompts are summed across projects.
 */
export function calendarWeeks(data: ClockworkExport, first: string, last: string): (DayCell | null)[][] {
  const totals = new Map<string, DayCell>();
  for (const p of data.projects)
    for (const d of p.daily ?? []) {
      const cell = totals.get(d.date) ?? { date: d.date, minutes: 0, prompts: 0 };
      cell.minutes += d.minutes;
      cell.prompts += d.prompts;
      totals.set(d.date, cell);
    }
  const lo = ordinal(first);
  const hi = ordinal(last);
  if (!(hi >= lo)) return [];
  const monday = (o: number) => o - ((((o + 3) % 7) + 7) % 7);
  const weeks: (DayCell | null)[][] = [];
  for (let w = monday(lo); w <= hi; w += 7) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const o = w + i;
        if (o < lo || o > hi) return null;
        const date = ordinalToDateStr(o);
        return totals.get(date) ?? { date, minutes: 0, prompts: 0 };
      }),
    );
  }
  return weeks;
}

export interface ActogramRow {
  day: string;
  /** Segments in local minutes since midnight. */
  segments: { from: number; to: number; session: SessionEntry; project: string }[];
}

/**
 * Sessions drawn as a sleep-log style actogram: one row per local day, the
 * latest `maxDays` days with activity, sessions split at local midnight.
 */
export function actogram(
  data: ClockworkExport,
  maxDays = 42,
  clock: Clock = localClock,
): ActogramRow[] {
  const rows = new Map<string, ActogramRow>();
  const add = (day: string, from: number, to: number, session: SessionEntry, project: string) => {
    const row = rows.get(day) ?? { day, segments: [] };
    row.segments.push({ from, to, session, project });
    rows.set(day, row);
  };
  for (const p of data.projects)
    for (const s of p.sessions ?? []) {
      if (!(s.end >= s.start)) continue;
      let start = s.start;
      // Walk midnight boundaries; cap at 3 days so a broken session can't loop long.
      for (let guard = 0; guard < 4 && start <= s.end; guard++) {
        const day = clock.day(start);
        const from = clock.minuteOfDay(start);
        const untilMidnight = (1440 - from) * 60;
        const stop = Math.min(s.end, start + untilMidnight);
        add(day, from, Math.max(from + 0.5, from + (stop - start) / 60), s, p.name);
        if (stop >= s.end) break;
        start = stop;
      }
    }
  return [...rows.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-maxDays);
}

/** 7 × 24 counts by local weekday (Mon first) and hour. */
export function punchcard(stamps: number[], clock: Clock = localClock): number[][] {
  const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const t of stamps) grid[clock.weekday(t)][Math.floor(clock.minuteOfDay(t) / 60)]++;
  return grid;
}

/** The local day with the most stamps, with every stamp's minute of day. */
export function busiestDay(stamps: number[], clock: Clock = localClock): { day: string; minutes: number[] } | null {
  const days = new Map<string, number[]>();
  for (const t of stamps) {
    const day = clock.day(t);
    const list = days.get(day) ?? [];
    list.push(clock.minuteOfDay(t));
    days.set(day, list);
  }
  let best: { day: string; minutes: number[] } | null = null;
  for (const [day, minutes] of days)
    if (!best || minutes.length > best.minutes.length || (minutes.length === best.minutes.length && day > best.day))
      best = { day, minutes };
  return best;
}

/** Median of a numeric list, or 0 for an empty one. */
export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Group file rows by extension so hashed paths still say something. */
export function extensions<T extends { path: string; edits: number; lines_added: number; lines_deleted: number }>(rows: T[]) {
  const groups = new Map<string, { path: string; edits: number; lines_added: number; lines_deleted: number }>();
  for (const row of rows) {
    const base = row.path.split(/[\\/]/).pop() ?? '';
    const dot = base.lastIndexOf('.');
    const ext = dot > 0 ? base.slice(dot).toLowerCase() : 'no extension';
    const g = groups.get(ext) ?? { path: ext, edits: 0, lines_added: 0, lines_deleted: 0 };
    g.edits += row.edits;
    g.lines_added += row.lines_added;
    g.lines_deleted += row.lines_deleted;
    groups.set(ext, g);
  }
  return [...groups.values()].sort((a, b) => b.edits - a.edits || a.path.localeCompare(b.path));
}
