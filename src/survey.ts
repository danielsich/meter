/**
 * Pure data for the survey map. No DOM and no Three.js, so every number the
 * landscape is built from can be tested under `node --test`.
 *
 * Vocabulary:
 *   ridge  – one project entry (a project on one assistant). The largest
 *            ridges sit at the back of the block, small ones in front.
 *   column – one UTC day (`daily[].date`), running west to east.
 *   cell   – one ridge on one day: the thing a click reads out.
 */
import type {
  ClockworkExport,
  ClockworkProject,
  DailyEntry,
  SessionEntry,
  TokenUsage,
} from './clockwork.ts';
import { ordinal, ordinalToDateStr, sumTokenUsage } from './stats.ts';
import { sumUsage } from './usage.ts';
import { reportMetrics, retryMetrics } from './report-data.ts';

export type Metric = 'minutes' | 'prompts' | 'tokens';

/** Beyond this, the smallest projects merge into one "Other projects" ridge. */
export const MAX_RIDGES = 16;

export interface Ridge {
  key: string;
  name: string;
  provider: string | null;
  /** Number of project entries folded into this ridge (1 unless "other"). */
  members: number;
  other: boolean;
  /** Daily entries per column. Several only for the merged ridge. */
  days: DailyEntry[][];
  sessions: SessionEntry[];
  projects: ClockworkProject[];
  minutes: number;
  prompts: number;
}

export interface Survey {
  /** UTC day ordinal of column 0. */
  start: number;
  dates: string[];
  ridges: Ridge[];
  /** False when the export has no `daily[]` (detail summary): one column only. */
  daily: boolean;
}

/** Inclusive UTC date bounds, YYYY-MM-DD. */
export interface Span {
  start: string;
  end: string;
}

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** First and last UTC day that carries a daily entry, or null. */
export function exportSpan(data: ClockworkExport): Span | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of data.projects)
    for (const d of p.daily ?? []) {
      if (!isDate(d.date)) continue;
      const o = ordinal(d.date);
      if (o < lo) lo = o;
      if (o > hi) hi = o;
    }
  return hi >= lo ? { start: ordinalToDateStr(lo), end: ordinalToDateStr(hi) } : null;
}

/** The last `days` UTC days of the export, ending on its last recorded day. */
export function trailingSpan(span: Span, days: number): Span {
  const end = ordinal(span.end);
  const start = Math.max(ordinal(span.start), end - days + 1);
  return { start: ordinalToDateStr(start), end: span.end };
}

/** A day built from a project's totals, for exports without daily detail. */
function wholeProjectDay(p: ClockworkProject): DailyEntry {
  const { tools, skills, files, context, latency, agents } = p;
  return {
    date: '',
    minutes: p.totals.minutes,
    prompts: p.totals.prompts,
    ...(p.tokens && { tokens: p.tokens }),
    ...(tools && { tools }),
    ...(skills && { skills }),
    ...(files && { files }),
    ...(context && { context }),
    ...(latency && { latency }),
    ...(agents && { agents }),
  };
}

/**
 * Lay the (already filtered) export out as ridges × UTC days. `span` fixes the
 * columns, e.g. to keep empty days of a chosen range on the map.
 */
export function buildSurvey(data: ClockworkExport, span: Span | null = exportSpan(data)): Survey {
  const sorted = [...data.projects].sort(
    (a, b) => b.totals.minutes - a.totals.minutes || b.totals.prompts - a.totals.prompts || a.name.localeCompare(b.name),
  );
  const daily = span !== null && sorted.some((p) => p.daily?.length);
  const start = daily ? ordinal(span.start) : 0;
  const length = daily ? Math.max(1, ordinal(span.end) - start + 1) : 1;
  const dates = daily ? Array.from({ length }, (_, i) => ordinalToDateStr(start + i)) : [''];

  const keep = sorted.length > MAX_RIDGES ? sorted.slice(0, MAX_RIDGES - 1) : sorted;
  const rest = sorted.length > MAX_RIDGES ? sorted.slice(MAX_RIDGES - 1) : [];
  const groups: ClockworkProject[][] = keep.map((p) => [p]);
  if (rest.length) groups.push(rest);

  const ridges = groups.map((projects, index): Ridge => {
    const other = index === keep.length;
    const days: DailyEntry[][] = Array.from({ length }, () => []);
    for (const p of projects) {
      if (!daily) {
        days[0].push(wholeProjectDay(p));
        continue;
      }
      for (const d of p.daily ?? []) {
        if (!isDate(d.date)) continue;
        const i = ordinal(d.date) - start;
        if (i >= 0 && i < length) days[i].push(d);
      }
    }
    const first = projects[0];
    return {
      key: other ? 'other' : `${first.provider ?? ''}:${first.id}`,
      name: other ? `Other projects (${projects.length})` : first.name,
      provider: other ? null : first.provider ?? data.provider ?? null,
      members: projects.length,
      other,
      days,
      sessions: projects.flatMap((p) => p.sessions ?? []).sort((a, b) => a.start - b.start),
      projects,
      minutes: projects.reduce((s, p) => s + p.totals.minutes, 0),
      prompts: projects.reduce((s, p) => s + p.totals.prompts, 0),
    };
  });
  return { start, dates, ridges, daily };
}

/** The value a metric reads from one cell. Absent token blocks count as 0. */
export function cellValue(entries: DailyEntry[], metric: Metric): number {
  let total = 0;
  for (const d of entries) {
    if (metric === 'minutes') total += d.minutes;
    else if (metric === 'prompts') total += d.prompts;
    else total += d.tokens?.total ?? 0;
  }
  return total;
}

/** Everything a readout needs for a set of daily entries. Unknown stays undefined. */
export function cellSummary(entries: DailyEntry[]) {
  const usage = sumUsage(entries);
  return {
    minutes: cellValue(entries, 'minutes'),
    prompts: cellValue(entries, 'prompts'),
    tokens: sumTokenUsage(entries.map((d) => d.tokens)) as TokenUsage | undefined,
    tools: usage.tools,
    skills: usage.skills,
    retries: retryMetrics(entries),
    ...reportMetrics(entries),
  };
}
export type CellSummary = ReturnType<typeof cellSummary>;

/** Column values per ridge for a metric. */
export function ridgeSeries(survey: Survey, metric: Metric): Float32Array[] {
  return survey.ridges.map((r) => Float32Array.from(r.days, (entries) => cellValue(entries, metric)));
}

/** Gaussian smoothing along the time axis. Keeps the total, not the peak. */
export function smooth(series: Float32Array, sigma = 0.55): Float32Array {
  if (sigma <= 0 || series.length < 2) return series.slice();
  const radius = Math.ceil(sigma * 3);
  const kernel: number[] = [];
  for (let k = -radius; k <= radius; k++) kernel.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  const out = new Float32Array(series.length);
  for (let i = 0; i < series.length; i++) {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = i + k;
      if (j < 0 || j >= series.length) continue;
      sum += series[j] * kernel[k + radius];
      weight += kernel[k + radius];
    }
    out[i] = sum / weight;
  }
  return out;
}

/** A 1/2/5 × 10ⁿ step giving about `count` contour lines up to `max`. */
export function contourInterval(max: number, count = 8): number {
  if (!(max > 0)) return 1;
  const raw = max / count;
  const exp = Math.floor(Math.log10(raw));
  const f = raw / 10 ** exp;
  const nice = f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10;
  return Math.max(1, nice * 10 ** exp);
}

/** Cross-section of a ridge: 1 on its crest line, 0 from `half` rows away. */
export function ridgeProfile(dz: number, half = 0.44): number {
  const d = Math.abs(dz);
  return d >= half ? 0 : 0.5 * (1 + Math.cos((Math.PI * d) / half));
}

/** Deterministic value noise in [0, 1], for ground texture only. */
export function grain(x: number, z: number): number {
  const hash = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash(xi, zi);
  const b = hash(xi + 1, zi);
  const c = hash(xi, zi + 1);
  const d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export interface Heightfield {
  /** Samples along time (x) and across ridges (z). */
  cols: number;
  rows: number;
  /** Row-major heights in metric units (before vertical scaling). */
  heights: Float32Array;
  /** Tallest smoothed crest, which the heights are measured against. */
  max: number;
  interval: number;
}

/**
 * Sample the landscape on a grid spanning x ∈ [-pad, days + pad] (column i is
 * centred on i + 0.5) and z ∈ [-pad, ridges - 1 + pad] (ridge r on z = r).
 * Ridges take the maximum, not the sum, so a crest is never lifted by its
 * neighbour. Grain stays below one contour interval so it never draws a
 * contour of its own on empty ground.
 */
/**
 * The smoothed ridge lines a surface is built from. Wider sheets smooth more,
 * so a ridge reads as terrain rather than a row of spikes. `max` is the
 * tallest smoothed crest, which is what the contours are counted against.
 */
export function surface(survey: Survey, metric: Metric) {
  const sigma = survey.daily ? Math.max(0.7, Math.min(2.5, survey.dates.length / 55)) : 0;
  const series = ridgeSeries(survey, metric).map((s) => smooth(s, sigma));
  let max = 0;
  for (const s of series) for (const v of s) if (v > max) max = v;
  return { series, max, interval: contourInterval(max), sigma };
}

export function heightfield(
  survey: Survey,
  metric: Metric,
  cols: number,
  rows: number,
  pad = 0.9,
  /** Grain frequency per day and per ridge; match the world aspect so it doesn't streak. */
  grainScale: [number, number] = [1.7, 2.3],
): Heightfield {
  const { series, max, interval } = surface(survey, metric);
  const days = survey.dates.length;
  const count = Math.max(1, survey.ridges.length);
  const heights = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    const z = -pad + ((count - 1 + 2 * pad) * j) / (rows - 1);
    for (let i = 0; i < cols; i++) {
      const x = -pad + ((days + 2 * pad) * i) / (cols - 1);
      const t = x - 0.5;
      const i0 = Math.floor(t);
      const f = t - i0;
      let h = 0;
      for (let r = 0; r < series.length; r++) {
        const p = ridgeProfile(z - r);
        if (!p) continue;
        const s = series[r];
        const a = i0 >= 0 && i0 < days ? s[i0] : 0;
        const b = i0 + 1 >= 0 && i0 + 1 < days ? s[i0 + 1] : 0;
        // A single-column survey is a plateau that eases off at both ends.
        const v = days === 1 ? s[0] * ridgeProfile((x - 0.5) / Math.max(days, 1), 0.62) : a + (b - a) * f;
        h = Math.max(h, v * p);
      }
      heights[j * cols + i] = h + grain(x * grainScale[0], z * grainScale[1]) * interval * 0.35;
    }
  }
  return { cols, rows, heights, max, interval };
}

/** Day-level token mix across every ridge: the layers of the cut face. */
export function strata(survey: Survey) {
  const models = new Map<string, number>();
  const columns = survey.dates.map((_, i) => {
    const usage = sumTokenUsage(survey.ridges.flatMap((r) => r.days[i].map((d) => d.tokens)));
    for (const m of usage?.by_model ?? []) models.set(m.model, (models.get(m.model) ?? 0) + m.total);
    return usage;
  });
  const byModel = columns.every((c) => !c || c.by_model);
  return {
    columns,
    byModel,
    /** Layer names from the bottom up: most-used model or cache reads at the base. */
    layers: byModel
      ? [...models.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m)
      : ['cache_read', 'cache_write', 'input', 'output'],
  };
}

/** Each layer's share of one column, in `layers` order; empty for no tokens. */
export function columnShares(usage: TokenUsage | undefined, layers: string[], byModel: boolean): number[] {
  if (!usage || !usage.total) return [];
  return layers.map((layer) => {
    const value = byModel
      ? usage.by_model?.find((m) => m.model === layer)?.total ?? 0
      : usage[layer as 'cache_read' | 'cache_write' | 'input' | 'output'];
    return value / usage.total;
  });
}

/** The local hour with most prompts, or null without raw timestamps. */
export function busiestHour(hours: number[]): number | null {
  let best = -1;
  let peak = 0;
  hours.forEach((n, h) => {
    if (n > peak) {
      peak = n;
      best = h;
    }
  });
  return best < 0 ? null : best;
}
