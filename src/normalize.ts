/**
 * Prompt-count normalization for clockwork 0.4+ exports.
 *
 * From clockwork 0.4 (still schema clockwork/v3), every `prompts` field counts
 * all user-side records, tool results included — an activity count. The
 * messages a person actually sent are in a sibling `human_prompts` field.
 * meter shows "prompts" everywhere, so it reads `human_prompts` when present
 * and falls back to `prompts` for older bundles that don't carry it.
 *
 * Normalizing once at load keeps every renderer and filter unchanged: after
 * this, `prompts` means "messages a person sent" wherever the export could say
 * so. Runs after structuralError(), so field types are already checked.
 */

import { activityTimes, type ClockworkExport } from './clockwork.ts';

interface Counted {
  prompts: number;
  human_prompts?: number;
}

function pickCount<T extends Counted>(entry: T): T {
  if (typeof entry.human_prompts !== 'number') return entry;
  const { human_prompts, ...rest } = entry;
  return { ...rest, prompts: human_prompts } as T;
}

/** True when the export carries clockwork 0.4+ `human_prompts` counts. */
export function hasHumanPrompts(data: ClockworkExport): boolean {
  return (
    typeof data.totals.human_prompts === 'number' ||
    data.projects.some((p) => typeof p.totals.human_prompts === 'number')
  );
}

/** Return a copy whose `prompts` counts and timestamps are human-sent where available. */
export function normalizePrompts(data: ClockworkExport): ClockworkExport {
  if (!hasHumanPrompts(data)) return data;

  const projects = data.projects.map(({ human_prompts, ...p }) => ({
    ...p,
    totals: pickCount(p.totals),
    daily: p.daily?.map(pickCount),
    sessions: p.sessions?.map(pickCount),
    ...(human_prompts && p.prompts && { [activityTimes]: p.prompts }),
    // At --detail raw, the hour heatmap should show when a person typed.
    prompts: human_prompts ?? p.prompts,
  }));

  const { by_provider, ...totals } = data.totals;
  return {
    ...data,
    projects,
    totals: {
      ...pickCount(totals),
      ...(by_provider && {
        by_provider: Object.fromEntries(
          Object.entries(by_provider).map(([name, t]) => [name, pickCount(t)]),
        ),
      }),
    },
  };
}
