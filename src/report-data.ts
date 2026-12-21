import type {
  ClockworkProject,
  Reports,
  AssistantUsage,
  AgentType,
  ToolCount,
  DailyEntry,
} from './clockwork.ts';

export const reportKeys = ['files', 'context', 'latency', 'agents'] as const;
export type ReportKey = (typeof reportKeys)[number];

function sum<T>(rows: T[], read: (row: T) => number | null | undefined) {
  return rows.reduce((s, row) => s + (read(row) ?? 0), 0);
}
function highest<T>(rows: T[], read: (row: T) => number | null | undefined) {
  let peak: number | undefined;
  for (const row of rows) {
    const n = read(row);
    if (n != null && (peak === undefined || n > peak)) peak = n;
  }
  return peak;
}
function weighted<T>(rows: T[], read: (row: T) => number | null | undefined, weight: (row: T) => number) {
  let total = 0,
    count = 0;
  for (const row of rows) {
    const n = read(row);
    if (n != null) {
      total += n * weight(row);
      count += weight(row);
    }
  }
  return count ? total / count : undefined;
}

export function unknownTriggers(context: NonNullable<Reports['context']>) {
  return context.unknown ?? Math.max(0, context.compactions - context.auto - context.manual);
}

// Prefer an exact Clockwork summary when one covers the entire selection.
// Otherwise take each project's block OR its filtered days exactly once.
// Percentiles, distinct files and window utilization cannot be pooled from
// daily summaries. Weighted means may differ by the exporter’s rounding.
export function reportMetrics(projects: (Reports & { daily?: DailyEntry[] })[], exact: Reports = {}) {
  function rows<K extends ReportKey>(key: K): NonNullable<Reports[K]>[] {
    const whole = exact[key];
    if (whole) return [whole];
    const out: NonNullable<Reports[K]>[] = [];
    for (const project of projects) {
      const block = project[key];
      if (block) out.push(block);
      else
        for (const day of project.daily ?? []) {
          const entry = day[key];
          if (entry) out.push(entry);
        }
    }
    return out;
  }
  const files = rows('files'),
    context = rows('context'),
    latency = rows('latency');
  const agents = rows('agents').filter((a) => a.spawns != null);
  const knownWindows = context.filter((c) => c.mean_utilization != null);
  const types = new Map<string, AgentType>();
  for (const block of agents)
    for (const row of block.by_type) {
      const t = types.get(row.type) ?? { type: row.type, spawns: 0, errors: 0, runs: 0, tokens: 0 };
      t.spawns += row.spawns;
      t.errors += row.errors;
      t.runs += row.runs;
      t.tokens += row.tokens;
      types.set(row.type, t);
    }
  const distribution = (name: 'turn_seconds' | 'first_response_seconds', count: 'turns' | 'responses') => {
    const observed = latency.filter((l) => l[name] != null);
    const single = observed.length === 1 ? observed[0][name] : null;
    return {
      count: sum(latency, (r) => r[count]),
      mean: weighted(
        observed,
        (r) => r[name]?.mean,
        (r) => r[count],
      ),
      max: highest(observed, (r) => r[name]?.max),
      p50: single?.p50,
      p90: single?.p90,
    };
  };
  return {
    files: files.length
      ? {
          edits: sum(files, (r) => r.edits),
          added: sum(files, (r) => r.lines_added),
          deleted: sum(files, (r) => r.lines_deleted),
          distinct: files.length === 1 ? files[0].files : undefined,
        }
      : undefined,
    context: context.length
      ? {
          responses: sum(context, (c) => c.responses),
          peak: highest(context, (c) => c.peak_tokens),
          mean: weighted(
            context,
            (c) => c.mean_tokens,
            (c) => c.responses,
          ),
          window: highest(context, (c) => c.window),
          meanUse: knownWindows.length === 1 ? (knownWindows[0].mean_utilization ?? undefined) : undefined,
          peakUse: highest(context, (c) => c.peak_utilization),
          compactions: sum(context, (c) => c.compactions),
          auto: sum(context, (c) => c.auto),
          manual: sum(context, (c) => c.manual),
          unknown: sum(context, unknownTriggers),
        }
      : undefined,
    latency: latency.length
      ? {
          turn: distribution('turn_seconds', 'turns'),
          first: distribution('first_response_seconds', 'responses'),
        }
      : undefined,
    agents: agents.length
      ? {
          spawns: sum(agents, (a) => a.spawns),
          errors: sum(agents, (a) => a.errors),
          nested: sum(agents, (a) => a.nested),
          depth: highest(agents, (a) => a.max_depth),
          runs: sum(agents, (a) => a.runs),
          tokens: sum(agents, (a) => a.tokens),
          types: [...types.values()].sort((a, b) => b.spawns - a.spawns || b.tokens - a.tokens),
        }
      : undefined,
  };
}

export function retryMetrics(entries: AssistantUsage[], tool?: string) {
  const blocks = entries
    .flatMap<Omit<ToolCount, 'tool'>>((entry) => {
      if (!entry.tools) return [];
      return tool === undefined ? [entry.tools] : entry.tools.by_tool.filter((t) => t.tool === tool);
    })
    .filter((b) => b.retries != null);
  if (!blocks.length) return;
  const calls = sum(blocks, (r) => r.calls),
    retries = sum(blocks, (r) => r.retries);
  return {
    calls,
    retries,
    errors: blocks.every((b) => b.errors != null) ? sum(blocks, (r) => r.errors) : undefined,
    rate: calls ? retries / calls : undefined,
  };
}

export function reportComparisons(projects: ClockworkProject[]) {
  const { files, context, latency, agents } = reportMetrics(projects);
  const retry = retryMetrics(projects);
  return [
    { label: 'Edits', value: files?.edits },
    { label: 'Lines added', value: files?.added },
    { label: 'Lines deleted', value: files?.deleted },
    { label: 'Claude retries', value: retry?.retries },
    { label: 'Claude retry share', value: retry?.rate, unit: '%' },
    { label: 'Mean context', value: context?.mean === undefined ? undefined : Math.round(context.mean) },
    { label: 'Peak context', value: context?.peak },
    { label: 'Peak window use', value: context?.peakUse, unit: '%' },
    { label: 'Compactions', value: context?.compactions },
    { label: 'Mean turn', value: latency?.turn.mean, unit: 's' },
    { label: 'Mean first response', value: latency?.first.mean, unit: 's' },
    { label: 'Claude subagent spawns', value: agents?.spawns },
    { label: 'Subagent tokens', value: agents?.tokens },
  ];
}

// Keep the two original daily rows for a shared project. A combined day
// has no single latency distribution or distinct file count.
export function projectDays(tracks: ClockworkProject[]) {
  const days = new Map<string, DailyEntry[]>();
  for (const p of tracks)
    for (const day of p.daily ?? []) {
      const list = days.get(day.date) ?? [];
      list.push(day);
      days.set(day.date, list);
    }
  return new Map(
    [...days].map(([date, entries]) => [date, { ...reportMetrics(entries), retry: retryMetrics(entries) }]),
  );
}
