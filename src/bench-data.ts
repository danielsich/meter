/**
 * Pure model behind the workbench. Turns a validated, normalized export plus
 * the active filters into everything the 3D bench and the readout docket need.
 * No DOM and no Three.js here, so it runs under `node --test`.
 *
 * Time basis: calendar days, streaks and daily totals use UTC (Clockwork's
 * `daily_tz`). The punch grid and session clock times use the viewer's local
 * time, because they describe when a person was at the keyboard.
 */
import type { ClockworkExport, ClockworkProject, ModelUsage, TokenUsage, ToolCount, SkillCount } from './clockwork.ts';
import {
  activeDates,
  computeStreaks,
  contributionGrid,
  filterByProvider,
  filterExport,
  hasDateData,
  modelProvider,
  ordinal,
  ordinalToDateStr,
  providersOf,
  todayOrdinalUTC,
  type DateFilter,
  type StreakInfo,
} from './stats.ts';
import { sumUsage } from './usage.ts';
import { reportMetrics, retryMetrics } from './report-data.ts';
import { isSample } from './upload.ts';

export type StationId =
  | 'overview'
  | 'cards'
  | 'calendar'
  | 'tools'
  | 'skills'
  | 'tokens'
  | 'files'
  | 'context'
  | 'latency'
  | 'agents';

export interface Station {
  id: StationId;
  /** The physical object on the bench. */
  object: string;
  /** What the object holds, in plain words. */
  label: string;
  available: boolean;
  /** When unavailable: what to re-export with. */
  missing?: string;
  count?: string;
}

/** Time cards that fit in the wall rack; the docket lists the rest. */
export const RACK_SIZE = 12;

export type RangeKey = '7d' | '30d' | '90d' | 'all' | 'custom';

export interface Filters {
  provider: string; // 'all' or a provider name
  range: RangeKey;
  custom?: DateFilter;
}

/** Span of UTC dates with daily data, or null for summary-only exports. */
export function dateSpan(data: ClockworkExport): DateFilter | null {
  let min = Infinity;
  let max = -Infinity;
  for (const date of activeDates(data)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const d = ordinal(date);
    if (d < min) min = d;
    if (d > max) max = d;
  }
  if (!Number.isFinite(min)) return null;
  return { startDate: ordinalToDateStr(min), endDate: ordinalToDateStr(max) };
}

/** Preset ranges end on the export's last day, not today, so old exports still show something. */
export function resolveRange(data: ClockworkExport, filters: Filters, today = todayOrdinalUTC()): DateFilter | null {
  if (filters.range === 'all') return null;
  if (filters.range === 'custom') {
    const c = filters.custom;
    if (!c || !/^\d{4}-\d{2}-\d{2}$/.test(c.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(c.endDate)) return null;
    return c.startDate <= c.endDate ? c : { startDate: c.endDate, endDate: c.startDate };
  }
  const span = dateSpan(data);
  const end = span ? Math.min(ordinal(span.endDate), today) : today;
  const days = parseInt(filters.range, 10);
  return { startDate: ordinalToDateStr(end - days + 1), endDate: ordinalToDateStr(end) };
}

export function applyFilters(raw: ClockworkExport, filters: Filters): ClockworkExport {
  let data = raw;
  if (filters.provider !== 'all' && providersOf(raw).includes(filters.provider)) {
    data = filterByProvider(data, filters.provider);
  }
  const range = resolveRange(raw, filters);
  if (range && hasDateData(data)) data = filterExport(data, range);
  return data;
}

/** The assistant behind a project entry, falling back to the file's provider. */
export function assistantOf(p: ClockworkProject, data: ClockworkExport): string {
  const tag = p.provider ?? data.provider;
  return tag === 'both' || tag === 'sample' || !tag ? 'unknown' : tag;
}

export interface Punch {
  /** [weekday Monday=0][local hour] → human prompts. */
  grid: number[][];
  total: number;
  max: number;
  /** Busiest weekday/hour cell. */
  peak: { day: number; hour: number; count: number } | null;
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Bucket epoch-second timestamps by local weekday (Monday first) and local hour. */
export function punchGrid(times: number[]): Punch {
  const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  let total = 0;
  let max = 0;
  let peak: Punch['peak'] = null;
  for (const t of times) {
    const d = new Date(t * 1000);
    if (Number.isNaN(d.getTime())) continue;
    const day = (d.getDay() + 6) % 7;
    const hour = d.getHours();
    const n = ++grid[day][hour];
    total++;
    if (n > max) {
      max = n;
      peak = { day, hour, count: n };
    }
  }
  return { grid, total, max, peak };
}

/** 0 = no hole, 1–3 = small, medium, large punch. */
export function punchSize(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return Math.min(3, Math.max(1, Math.ceil((count / max) * 3)));
}

export interface Card {
  key: string;
  id: string;
  name: string;
  path?: string;
  assistant: string;
  minutes: number;
  prompts: number;
  sessions: number;
  activeDays: number;
  first?: number;
  last?: number;
  firstDate?: string;
  lastDate?: string;
  punch: Punch | null;
  /** Most recent sessions first, epoch seconds. */
  recent: { start: number; end: number; minutes: number; prompts: number }[];
  /** UTC days, oldest first. */
  daily: { date: string; minutes: number; prompts: number }[];
  tokens?: number;
  toolCalls?: number;
  edits?: number;
}

export function buildCards(data: ClockworkExport): Card[] {
  const seen = new Map<string, number>();
  return data.projects
    .map((p) => {
      const assistant = assistantOf(p, data);
      let key = assistant + ':' + p.id;
      const n = seen.get(key) ?? 0;
      seen.set(key, n + 1);
      if (n) key += ':' + n;
      const daily = [...(p.daily ?? [])]
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((d) => ({ date: d.date, minutes: d.minutes, prompts: d.prompts }));
      const sessions = [...(p.sessions ?? [])].sort((a, b) => b.start - a.start);
      const first = sessions.length ? sessions[sessions.length - 1].start : p.totals.first ?? p.first;
      const last = sessions.length ? Math.max(...sessions.slice(0, 50).map((s) => s.end)) : p.totals.last ?? p.last;
      const tools = p.tools ?? sumUsage(p.daily ?? []).tools;
      const edits = p.files?.edits ?? (p.daily?.some((d) => d.files) ? p.daily.reduce((s, d) => s + (d.files?.edits ?? 0), 0) : undefined);
      return {
        key,
        id: p.id,
        name: p.name,
        path: p.path,
        assistant,
        minutes: p.totals.minutes,
        prompts: p.totals.prompts,
        sessions: p.totals.sessions,
        activeDays: p.totals.active_days,
        first,
        last,
        firstDate: daily[0]?.date,
        lastDate: daily[daily.length - 1]?.date,
        punch: p.prompts?.length ? punchGrid(p.prompts) : null,
        recent: sessions.slice(0, 8).map((s) => ({ start: s.start, end: s.end, minutes: s.minutes, prompts: s.prompts })),
        daily,
        tokens: p.tokens?.total,
        toolCalls: tools?.calls,
        edits,
      };
    })
    .sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
}

export interface ModelRoll extends ModelUsage {
  assistant: 'claude' | 'codex' | null;
  share: number;
}

export function tokenRolls(tokens: TokenUsage | undefined): ModelRoll[] {
  if (!tokens?.by_model?.length) return [];
  const total = tokens.total || 1;
  return tokens.by_model
    .filter((m) => m.total > 0)
    .map((m) => ({ ...m, assistant: modelProvider(m.model), share: m.total / total }));
}

export interface ExtensionGroup {
  ext: string;
  files: number;
  edits: number;
  added: number;
  deleted: number;
}

/** File edits grouped by extension. Only project-level blocks list files. */
export function extensionGroups(projects: ClockworkProject[]): ExtensionGroup[] {
  const groups = new Map<string, ExtensionGroup>();
  for (const p of projects) {
    for (const f of p.files?.by_file ?? []) {
      const base = f.path.split(/[\\/]/).pop() ?? f.path;
      const dot = base.lastIndexOf('.');
      const ext = dot > 0 && dot < base.length - 1 ? base.slice(dot).toLowerCase() : '(none)';
      const g = groups.get(ext) ?? { ext, files: 0, edits: 0, added: 0, deleted: 0 };
      g.files++;
      g.edits += f.edits;
      g.added += f.lines_added;
      g.deleted += f.lines_deleted;
      groups.set(ext, g);
    }
  }
  return [...groups.values()].sort((a, b) => b.edits - a.edits || a.ext.localeCompare(b.ext));
}

export interface CalendarDay {
  date: string;
  minutes: number;
  prompts: number;
  level: number;
}

export function calendarDays(data: ClockworkExport, range: DateFilter | null): CalendarDay[] {
  const prompts = new Map<string, number>();
  for (const p of data.projects) for (const d of p.daily ?? []) prompts.set(d.date, (prompts.get(d.date) ?? 0) + d.prompts);
  return contributionGrid(data, range).map((d) => ({
    date: d.dateStr,
    minutes: d.minutes,
    prompts: prompts.get(d.dateStr) ?? 0,
    level: d.level,
  }));
}

export interface Bench {
  sample: boolean;
  providers: string[];
  range: DateFilter | null;
  span: DateFilter | null;
  summary: {
    projects: number;
    minutes: number;
    prompts: number;
    sessions: number;
    activeDays: number;
    streaks: StreakInfo;
  };
  stations: Station[];
  cards: Card[];
  calendar: CalendarDay[];
  tokens?: TokenUsage;
  rolls: ModelRoll[];
  tools?: { calls: number; errors: number | null; retries: number | null | undefined; rows: ToolCount[] };
  retry?: ReturnType<typeof retryMetrics>;
  skills?: { uses: number; rows: SkillCount[] };
  reports: ReturnType<typeof reportMetrics>;
  extensions: ExtensionGroup[];
  /** True when per-file lists apply (All time only). */
  fileListsApply: boolean;
}

const FLAG_HINT = (flag: string) => `Re-export with --${flag} (included in --all).`;

export function buildBench(raw: ClockworkExport, filters: Filters, today = todayOrdinalUTC()): Bench {
  const data = applyFilters(raw, filters);
  const range = resolveRange(raw, filters, today);
  const cards = buildCards(data);
  const usage = sumUsage(data.projects.map((p) => (p.tools || p.skills ? p : sumUsage(p.daily ?? []))));
  const tokens = raw.tokens === true ? data.totals.tokens : undefined;
  const rolls = tokenRolls(tokens);
  const reports = reportMetrics(data.projects, data.totals);
  const fileListsApply = range === null;
  const extensions = fileListsApply ? extensionGroups(data.projects) : [];
  const streaks = computeStreaks(activeDates(data));
  const hasPunch = cards.some((c) => c.punch);
  const daily = hasDateData(data);

  const stations: Station[] = [
    { id: 'overview', object: 'Docket', label: 'Export summary', available: true },
    {
      id: 'cards',
      object: 'Time cards',
      label: 'Projects, sessions and prompt hours',
      available: cards.length > 0,
      missing: raw.projects.length ? 'No project has activity in this range. Widen the date range.' : 'This export lists no projects.',
      count: String(cards.length),
    },
    {
      id: 'calendar',
      object: 'Desk blotter',
      label: 'Time logged per UTC day',
      available: daily,
      missing: 'Daily totals need --detail daily or richer. Clockwork exports raw detail by default.',
      count: streaks.activeDays ? streaks.activeDays + ' d' : undefined,
    },
    {
      id: 'tokens',
      object: 'Adding-machine rolls',
      label: 'Tokens by model',
      available: !!tokens,
      missing: FLAG_HINT('tokens'),
      count: rolls.length ? String(rolls.length) : undefined,
    },
    {
      id: 'tools',
      object: 'Rubber stamps',
      label: 'Tool calls, errors and retries',
      available: !!usage.tools,
      missing: FLAG_HINT('tools') + ' Needs Clockwork 0.5 or later.',
      count: usage.tools ? String(usage.tools.by_tool.length) : undefined,
    },
    {
      id: 'skills',
      object: 'Brass tags',
      label: 'Skill uses',
      available: !!usage.skills,
      missing: FLAG_HINT('skills') + ' Needs Clockwork 0.5 or later.',
      count: usage.skills ? String(usage.skills.by_skill.length) : undefined,
    },
    {
      id: 'files',
      object: 'Paper spike',
      label: 'File edits and lines changed',
      available: !!reports.files,
      missing: FLAG_HINT('files') + ' Needs Clockwork 0.6 or later.',
    },
    {
      id: 'context',
      object: 'Pressure gauge',
      label: 'Context size and compactions',
      available: !!reports.context,
      missing: FLAG_HINT('context') + ' Needs Clockwork 0.6 or later.',
    },
    {
      id: 'latency',
      object: 'Stopwatch',
      label: 'Turn and first-response times',
      available: !!reports.latency,
      missing: FLAG_HINT('latency') + ' Needs Clockwork 0.6 or later.',
    },
    {
      id: 'agents',
      object: 'Dispatch envelopes',
      label: 'Subagent spawns by type',
      available: !!reports.agents,
      missing: FLAG_HINT('agents') + ' Needs Clockwork 0.6 or later. Codex does not report subagents.',
    },
  ];
  // The punch grid itself needs raw timestamps; the cards still work without them.
  if (!hasPunch && cards.length) stations[1].label = 'Projects and sessions';

  return {
    sample: isSample(raw),
    providers: providersOf(raw),
    range,
    span: dateSpan(raw),
    summary: {
      projects: cards.length,
      minutes: data.totals.minutes,
      prompts: data.totals.prompts,
      sessions: data.totals.sessions,
      activeDays: streaks.activeDays,
      streaks,
    },
    stations,
    cards,
    calendar: daily ? calendarDays(data, range) : [],
    tokens,
    rolls,
    tools: usage.tools
      ? {
          calls: usage.tools.calls,
          errors: usage.tools.errors,
          retries: usage.tools.retries,
          rows: usage.tools.by_tool,
        }
      : undefined,
    retry: retryMetrics(data.projects.map((p) => (p.tools ? p : sumUsage(p.daily ?? [])))),
    skills: usage.skills ? { uses: usage.skills.uses, rows: usage.skills.by_skill } : undefined,
    reports,
    extensions,
    fileListsApply,
  };
}
