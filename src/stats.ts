/**
 * Pure computation for the dashboard: streaks, calendar intensities, and
 * hour-of-day histograms. No DOM here — everything is testable in isolation.
 */
import { sumUsage } from './usage.ts';
import { activityTimes } from './clockwork.ts';
import { reportKeys } from './report-data.ts';
import type {
  ClockworkExport,
  ClockworkGrandTotals,
  ClockworkProject,
  DailyEntry,
  ModelUsage,
  ProviderTotals,
  SessionEntry,
  TokenUsage,
} from './clockwork';

const MS_PER_DAY = 86_400_000;

/** Days since the Unix epoch for a "YYYY-MM-DD" string, interpreted as UTC. */
export function ordinal(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

/** Inverse of {@link ordinal}: a day count back to "YYYY-MM-DD" (UTC). */
export function ordinalToDateStr(ord: number): string {
  const d = new Date(ord * MS_PER_DAY);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/** Today as a UTC day ordinal. */
export function todayOrdinalUTC(): number {
  const now = new Date();
  return Math.floor(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) /
      MS_PER_DAY,
  );
}

/** Union of every project's active dates (YYYY-MM-DD). */
export function activeDates(data: ClockworkExport): Set<string> {
  const dates = new Set<string>();
  for (const p of data.projects) {
    for (const d of p.daily ?? []) if (d.date) dates.add(d.date);
  }
  return dates;
}

export interface StreakInfo {
  current: number;
  longest: number;
  activeDays: number;
  /** True when the most recent active date is today or yesterday (UTC). */
  live: boolean;
  lastDate?: string;
}

export function computeStreaks(dates: Set<string>): StreakInfo {
  const ords = [...dates].map(ordinal).sort((a, b) => a - b);
  if (ords.length === 0) {
    return { current: 0, longest: 0, activeDays: 0, live: false };
  }

  let longest = 1;
  let run = 1;
  for (let i = 1; i < ords.length; i++) {
    run = ords[i] === ords[i - 1] + 1 ? run + 1 : 1;
    if (run > longest) longest = run;
  }

  let current = 1;
  for (let i = ords.length - 1; i > 0; i--) {
    if (ords[i] === ords[i - 1] + 1) current++;
    else break;
  }

  const last = ords[ords.length - 1];
  const today = todayOrdinalUTC();
  return {
    current,
    longest,
    activeDays: ords.length,
    live: last === today || last === today - 1,
    lastDate: ordinalToDateStr(last),
  };
}

/** Total minutes per calendar date, summed across all projects. */
export function minutesByDate(data: ClockworkExport): Map<string, number> {
  const map = new Map<string, number>();
  for (const p of data.projects) {
    for (const d of p.daily ?? []) {
      map.set(d.date, (map.get(d.date) ?? 0) + d.minutes);
    }
  }
  return map;
}

/** 0 (none) … 4 intensity bucket for a day's minutes. */
export function minuteLevel(minutes: number): number {
  if (minutes <= 0) return 0;
  if (minutes < 30) return 1;
  if (minutes < 90) return 2;
  if (minutes < 180) return 3;
  return 4;
}

export const activityRanges = {
  '7d': 'Last 7 days',
  '4w': 'Last 4 weeks',
  '30d': 'Last 30 days',
  '12w': 'Last 12 weeks',
  '90d': 'Last 90 days',
  '26w': 'Last 26 weeks',
  '52w': 'Last 52 weeks',
  all: 'All time',
} as const;
export type ActivityRange = keyof typeof activityRanges;

/** Rolling UTC dates, inclusive of today, even when the week is incomplete. */
export function activityFilter(range: ActivityRange, today = todayOrdinalUTC()): DateFilter | null {
  if (range === 'all') return null;
  const days = parseInt(range, 10) * (range.endsWith('w') ? 7 : 1);
  return { startDate: ordinalToDateStr(today - days + 1), endDate: ordinalToDateStr(today) };
}

/** For All time use the actual first and last dates, including archived exports. */
export function contributionGrid(data: ClockworkExport, period: DateFilter | null) {
  const byDate = minutesByDate(data);
  let start = period ? ordinal(period.startDate) : Infinity;
  let end = period ? ordinal(period.endDate) : -Infinity;
  if (!period) {
    for (const date of byDate.keys()) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const day = ordinal(date);
      start = Math.min(start, day);
      end = Math.max(end, day);
    }
  }
  if (end < start) return [];
  // Avoid allocating millions of blank cells for a sparse or malformed export.
  const dates = end - start > 36525
    ? [...byDate.keys()].filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort()
    : Array.from({ length: end - start + 1 }, (_, i) => ordinalToDateStr(start + i));
  return dates.map(dateStr => {
    const minutes = byDate.get(dateStr) ?? 0;
    return { dateStr, minutes, level: minuteLevel(minutes) };
  });
}

/** Count prompts per local hour (0–23). */
export function hourHistogram(prompts: number[]): number[] {
  const hours = new Array<number>(24).fill(0);
  for (const sec of prompts) {
    const h = new Date(sec * 1000).getHours();
    if (h >= 0 && h < 24) hours[h]++;
  }
  return hours;
}

/** Every project's prompt timestamps, or null if no project exports them. */
export function allPrompts(data: ClockworkExport): number[] | null {
  const all: number[] = [];
  let any = false;
  for (const p of data.projects) {
    if (p.prompts && p.prompts.length) {
      any = true;
      all.push(...p.prompts);
    }
  }
  return any ? all : null;
}

/** 0 (none) … 4 intensity bucket for an hour's prompt count. */
export function hourLevel(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return Math.min(4, Math.ceil((count / max) * 4));
}

/** min/max over an array without spreading (safe for very large inputs). */
function extent(nums: number[]): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const n of nums) {
    if (n < min) min = n;
    if (n > max) max = n;
  }
  return { min, max };
}

/** Best-effort first/last activity (epoch seconds) for a project. */
export function projectRange(p: ClockworkProject): {
  first?: number;
  last?: number;
} {
  if (typeof p.totals.first === 'number' && typeof p.totals.last === 'number') {
    return { first: p.totals.first, last: p.totals.last };
  }
  if (typeof p.first === 'number' && typeof p.last === 'number') {
    return { first: p.first, last: p.last };
  }
  if (p.sessions && p.sessions.length) {
    return {
      first: extent(p.sessions.map((s) => s.start)).min,
      last: extent(p.sessions.map((s) => s.end)).max,
    };
  }
  if (p.prompts && p.prompts.length) {
    const { min, max } = extent(p.prompts);
    return { first: min, last: max };
  }
  if (p.daily && p.daily.length) {
    const ords = p.daily.map((d) => ordinal(d.date)).sort((a, b) => a - b);
    return { first: ords[0] * 86400, last: ords[ords.length - 1] * 86400 };
  }
  return {};
}

/** Aggregate every session across all projects. */
export function allSessions(data: ClockworkExport): SessionEntry[] {
  const result: SessionEntry[] = [];
  for (const p of data.projects) {
    if (p.sessions) result.push(...p.sessions);
  }
  return result;
}

/** Sort a project's daily entries chronologically (does not mutate input). */
export function sortedDaily(daily: DailyEntry[]): DailyEntry[] {
  return [...daily].sort((a, b) => ordinal(a.date) - ordinal(b.date));
}

type TokenCounters = Omit<ModelUsage, 'model'>;

function emptyTokenCounters(): TokenCounters {
  return {
    responses: 0,
    input: 0,
    output: 0,
    cache_read: 0,
    cache_write: 0,
    reasoning: 0,
    total: 0,
  };
}

/** Sum token blocks without ever double-counting reasoning or model totals. */
export function sumTokenUsage(
  usages: Iterable<TokenUsage | undefined>,
): TokenUsage | undefined {
  const total = emptyTokenCounters();
  const byModel = new Map<string, TokenCounters>();
  let found = false;
  let completeModelData = true;

  for (const usage of usages) {
    if (!usage) continue;
    found = true;
    if (!usage.by_model) completeModelData = false;
    total.responses += usage.responses;
    total.input += usage.input;
    total.output += usage.output;
    total.cache_read += usage.cache_read;
    total.cache_write += usage.cache_write;
    total.reasoning += usage.reasoning;

    for (const model of usage.by_model ?? []) {
      const current = byModel.get(model.model) ?? emptyTokenCounters();
      current.responses += model.responses;
      current.input += model.input;
      current.output += model.output;
      current.cache_read += model.cache_read;
      current.cache_write += model.cache_write;
      current.reasoning += model.reasoning;
      current.total = current.input + current.output + current.cache_read + current.cache_write;
      byModel.set(model.model, current);
    }
  }

  if (!found) return undefined;
  total.total = total.input + total.output + total.cache_read + total.cache_write;
  return {
    ...total,
    ...(completeModelData
      ? {
          by_model: [...byModel.entries()]
            .map(([model, counters]) => ({ model, ...counters }))
            .sort((a, b) => b.total - a.total || a.model.localeCompare(b.model)),
        }
      : {}),
  };
}

function providerTotals(projects: ClockworkProject[], includeTokens: boolean): ProviderTotals {
  const tokens = includeTokens ? sumTokenUsage(projects.map((p) => p.tokens)) : undefined;
  return {
    projects: projects.length,
    minutes: projects.reduce((sum, p) => sum + p.totals.minutes, 0),
    prompts: projects.reduce((sum, p) => sum + p.totals.prompts, 0),
    sessions: projects.reduce((sum, p) => sum + p.totals.sessions, 0),
    ...(tokens ? { tokens } : {}),
    ...sumUsage(projects),
  };
}

/** Rebuild every grand-total layer from the surviving project entries. */
function grandTotals(projects: ClockworkProject[], includeTokens = true): ClockworkGrandTotals {
  const totals = providerTotals(projects, includeTokens);
  const groups = new Map<string, ClockworkProject[]>();
  for (const project of projects) {
    if (!project.provider) continue;
    const group = groups.get(project.provider) ?? [];
    group.push(project);
    groups.set(project.provider, group);
  }
  const byProvider = Object.fromEntries(
    [...groups.entries()].map(([provider, entries]) => [
      provider,
      providerTotals(entries, includeTokens),
    ]),
  );
  return {
    ...totals,
    ...(groups.size ? { by_provider: byProvider } : {}),
  };
}

/**
 * Distinct providers present in an export, in a stable display order.
 * Prefers the top-level `providers[]` (clockwork/v2); otherwise derives the set
 * from per-project `provider` fields. Returns [] when nothing is tagged (v1).
 */
export function providersOf(data: ClockworkExport): string[] {
  if (Array.isArray(data.providers) && data.providers.length) {
    return [...new Set(data.providers.filter((p): p is string => typeof p === 'string'))];
  }
  const seen: string[] = [];
  for (const p of data.projects) {
    if (typeof p.provider === 'string' && !seen.includes(p.provider)) seen.push(p.provider);
  }
  return seen.sort();
}

/**
 * A copy of the export narrowed to a single provider's projects, with grand
 * totals recomputed and `provider`/`providers` rewritten to match. Projects
 * without a `provider` tag (v1) match nothing, so a v1 export narrows to empty.
 */
export function filterByProvider(data: ClockworkExport, provider: string): ClockworkExport {
  const projects = data.projects.filter((p) => p.provider === provider);
  const totals = grandTotals(projects);
  // Exact provider quantiles and distinct file counts are exported separately.
  const reported = data.totals.by_provider?.[provider];
  if (reported) for (const key of reportKeys) {
    if (reported[key]) {
      const field = { [key]: reported[key] };
      Object.assign(totals, field);
      if (totals.by_provider?.[provider]) Object.assign(totals.by_provider[provider], field);
    }
  }
  return {
    ...data,
    provider,
    providers: [provider],
    projects,
    totals,
  };
}

export interface DateFilter {
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string;   // YYYY-MM-DD inclusive
}

export type RangePreset = '7d' | '30d' | '90d';

export function presetToFilter(preset: RangePreset): DateFilter {
  return activityFilter(preset)!;
}

/** Bound the number of bars, never the history represented by them. */
export function trendBuckets(data: ClockworkExport, preset: RangePreset | 'all') {
  const totals = minutesByDate(data);
  const filter = preset === 'all' ? null : presetToFilter(preset);
  let start = filter ? ordinal(filter.startDate) : Infinity;
  let end = filter ? ordinal(filter.endDate) : -Infinity;
  if (!filter) {
    for (const date of totals.keys()) {
      const day = ordinal(date);
      if (!Number.isFinite(day)) continue;
      start = Math.min(start, day);
      end = Math.max(end, day);
    }
  }
  if (end < start) return [];
  const length = end - start + 1;
  const step = length <= 90 ? 1 : 7 * Math.ceil(length / (90 * 7));
  const buckets = Array.from({ length: Math.ceil(length / step) }, (_, index) => {
    const first = start + index * step;
    return {
      first: ordinalToDateStr(first),
      last: ordinalToDateStr(Math.min(first + step - 1, end)),
      minutes: 0,
    };
  });
  for (const [date, minutes] of totals) {
    const bucket = buckets[Math.floor((ordinal(date) - start) / step)];
    if (bucket) bucket.minutes += minutes;
  }
  return buckets;
}

/** True if any project has daily-level data (required for date filtering). */
export function hasDateData(data: ClockworkExport): boolean {
  return data.projects.some((p) => p.daily && p.daily.length > 0);
}

/** True if any project has session-level data (required for session floor filter). */
export function hasSessionData(data: ClockworkExport): boolean {
  return data.projects.some((p) => p.sessions && p.sessions.length > 0);
}

/** True only when this view carries an actual token block; absent is not zero. */
export function hasTokenData(data: ClockworkExport): boolean {
  return data.tokens === true && data.totals.tokens !== undefined;
}

// A filtered period cannot reproduce distinct paths or combined quantiles
// from day summaries. Only keep the day blocks that actually matched.
function withoutReports<T extends DailyEntry | ClockworkProject>(item:T) {
  const { files, context, latency, agents, ...rest } = item;
  return rest;
}

function withoutSessionlessUsage(project: ClockworkProject): ClockworkProject {
  const { tokens: _tokens, tools: _tools, skills: _skills, ...rest } = project;
  const daily = project.daily?.map(({ tokens: _dayTokens, tools: _tools, skills: _skills, ...day }) => day);
  return { ...withoutReports(rest), ...(daily ? { daily: daily.map(d => withoutReports(d)) } : {}) };
}

/**
 * Return a copy of the export keeping only sessions ≥ minMinutes long.
 * Per-project totals and daily entries are rebuilt from the surviving sessions.
 * Projects with no qualifying sessions are dropped.
 * Projects without session data are kept as-is.
 */
export function filterByMinSession(
  data: ClockworkExport,
  minMinutes: number,
): ClockworkExport {
  if (minMinutes <= 0) return data;

  const projects = data.projects.flatMap<ClockworkProject>((p) => {
    if (!p.sessions || p.sessions.length === 0) return [p];

    const sessions = p.sessions.filter((s) => s.minutes >= minMinutes).sort((a, b) => a.start - b.start);
    if (!sessions.length) return [];

    // Keep the hourly chart and recap on the same sessions as the readout.
    function withinSession(times?: number[]) {
      let index = 0;
      return times?.slice().sort((a, b) => a - b).filter(ts => {
        while (index < sessions.length && ts > sessions[index].end) index++;
        return index < sessions.length && ts >= sessions[index].start;
      });
    }
    const prompts = withinSession(p.prompts);

    // Rebuild daily from surviving sessions
    const dailyMap = new Map<string, { minutes: number; prompts: number }>();
    for (const s of sessions) {
      const dateStr = ordinalToDateStr(Math.floor(s.start / 86400));
      const cur = dailyMap.get(dateStr) ?? { minutes: 0, prompts: 0 };
      cur.minutes += s.minutes;
      cur.prompts += s.prompts;
      dailyMap.set(dateStr, cur);
    }
    const daily = [...dailyMap.entries()]
      .map(([date, d]) => ({ date, minutes: d.minutes, prompts: d.prompts }))
      .sort((a, b) => ordinal(a.date) - ordinal(b.date));

    const filteredMinutes = sessions.reduce((s, v) => s + v.minutes, 0);
    const filteredPrompts = sessions.reduce((s, v) => s + v.prompts, 0);

    return [
      {
        ...p,
        sessions,
        prompts,
        ...(p[activityTimes] && { [activityTimes]: withinSession(p[activityTimes]) }),
        daily: p.daily ? daily : p.daily,
        totals: {
          ...p.totals,
          first: sessions[0].start,
          last: sessions[sessions.length - 1].end,
          minutes: filteredMinutes,
          prompts: filteredPrompts,
          sessions: sessions.length,
          active_days: daily.length,
        },
      },
    ];
  }).map(withoutSessionlessUsage);

  return {
    ...data,
    projects,
    totals: grandTotals(projects, false),
  };
}

/**
 * Return a copy of the export filtered to the given date range.
 * Projects with no activity in the range are dropped.
 * Projects without daily data are kept as-is (can't be filtered accurately).
 */
export function filterExport(
  data: ClockworkExport,
  filter: DateFilter,
): ClockworkExport {
  const startOrd = ordinal(filter.startDate);
  const endOrd = ordinal(filter.endDate);

  const inRange = (dayOrd: number) => dayOrd >= startOrd && dayOrd <= endOrd;

  const projects = data.projects.flatMap((p) => {
    if (!p.daily || p.daily.length === 0) return [p];

    const daily = p.daily.filter((d) => inRange(ordinal(d.date)));
    const filteredMinutes = daily.reduce((s, d) => s + d.minutes, 0);
    // A call or skill can land after midnight, beyond the last prompt.
    const { tools, skills } = sumUsage(daily);
    if (!filteredMinutes && !tools?.calls && !skills?.uses && !daily.some(d =>
      d.tokens?.total || d.prompts || d.files?.edits || d.context?.responses || d.context?.compactions ||
      d.latency?.turns || d.latency?.responses || d.agents?.spawns || d.agents?.runs)) return [];

    const sessions = p.sessions?.filter((s) =>
      inRange(Math.floor(s.start / 86400)),
    );
    const prompts = p.prompts?.filter((ts) =>
      inRange(Math.floor(ts / 86400)),
    );
    const tokens = sumTokenUsage(daily.map((d) => d.tokens));

    return [
      {
        ...withoutReports(p),
        daily,
        sessions,
        prompts,
        ...(p[activityTimes] && { [activityTimes]: p[activityTimes]?.filter(t => inRange(Math.floor(t / 86400))) }),
        tokens,
        tools,
        skills,
        totals: {
          ...p.totals,
          minutes: filteredMinutes,
          prompts: daily.reduce((s, d) => s + d.prompts, 0),
          sessions: sessions?.length ?? p.totals.sessions,
          active_days: daily.length,
        },
      },
    ];
  });

  return {
    ...data,
    projects,
    totals: grandTotals(projects),
  };
}

/** The assistant a model belongs to, from its name; null when it can't be told. */
export function modelProvider(model: string): 'claude' | 'codex' | null {
  if (/claude|opus|sonnet|haiku|fable/i.test(model)) return 'claude';
  if (/gpt|codex|^o\d/i.test(model)) return 'codex';
  return null;
}

/** The UTC Monday that starts the week holding `day` (a day ordinal). */
export function weekStart(day: number): number {
  // Day 0 (1970-01-01) was a Thursday.
  return day - ((day % 7 + 10) % 7);
}

type TokenCount = Pick<TokenUsage, 'total' | 'responses'>;
type Breakdown = Map<string | null, TokenCount>;

export interface TokenPeriod {
  total: number;
  providers: Breakdown;
  models: Breakdown;
}

function emptyPeriod(): TokenPeriod {
  return { total: 0, providers: new Map(), models: new Map() };
}

function addCount(group: Breakdown, key: string | null, count: TokenCount): void {
  if (count.total <= 0) return;
  const entry = group.get(key) ?? { total: 0, responses: 0 };
  entry.total += count.total;
  entry.responses += count.responses;
  group.set(key, entry);
}

/** One timeline for both views. Null keeps unattributed usage separate from real model IDs. */
export function tokenDays(files: ClockworkExport[]) {
  const byDay = new Map<number, TokenPeriod>();
  let first = Infinity;
  let last = -Infinity;
  for (const file of files) {
    for (const project of file.projects) {
      const tag = project.provider ?? file.provider;
      const provider = tag && tag !== 'both' && tag !== 'sample' ? tag : null;
      for (const { date, tokens } of project.daily ?? []) {
        if (!tokens || !(tokens.total > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const start = ordinal(date);
        first = Math.min(first, start);
        last = Math.max(last, start);
        const day = byDay.get(start) ?? emptyPeriod();
        byDay.set(start, day);
        day.total += tokens.total;
        if (provider) addCount(day.providers, provider, tokens);

        // Older daily blocks may omit some or all model counts. Never infer
        // a daily split from project totals or add model counts to the total.
        const remaining = { total: tokens.total, responses: tokens.responses };
        for (const model of tokens.by_model ?? []) {
          addCount(day.models, model.model || null, model);
          if (!provider) addCount(day.providers, modelProvider(model.model), model);
          remaining.total -= model.total;
          remaining.responses -= model.responses;
        }
        addCount(day.models, null, remaining);
        if (!provider) addCount(day.providers, null, remaining);
      }
    }
  }

  if (!byDay.size) return [];
  // Avoid allocating centuries of empty days for malformed exports.
  const dates = last - first > 36525
    ? [...byDay.keys()].sort((a, b) => a - b)
    : Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return dates.map(date => ({ date, ...(byDay.get(date) ?? emptyPeriod()) }));
}

function addPeriod(target: TokenPeriod, source: TokenPeriod): void {
  target.total += source.total;
  for (const [key, count] of source.providers) addCount(target.providers, key, count);
  for (const [key, count] of source.models) addCount(target.models, key, count);
}

/** Clip before grouping so neither edge of a zoomed week includes out-of-range days. */
export function tokenWindow(days: ReturnType<typeof tokenDays>, weekly = days.length > 31) {
  const overall = emptyPeriod();
  const periods: (TokenPeriod & { first: number; last: number })[] = [];
  for (const day of days) {
    addPeriod(overall, day);
    const previous = periods[periods.length - 1];
    if (weekly && previous && weekStart(previous.first) === weekStart(day.date)) {
      previous.last = day.date;
      addPeriod(previous, day);
    } else {
      const period = { first: day.date, last: day.date, ...emptyPeriod() };
      addPeriod(period, day);
      periods.push(period);
    }
  }
  return { periods, overall, weekly };
}
