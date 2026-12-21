import type { ClockworkExport, ClockworkProject, DailyEntry } from './clockwork';
import { projectRange, sumTokenUsage } from './stats.ts';
import { sumUsage } from './usage.ts';

/** Use both sides for drill-downs as well as the headline numbers. */
function combine(a: ClockworkProject, b: ClockworkProject): ClockworkProject {
  const days = new Map<string, DailyEntry>();
  for (const entry of [...(a.daily ?? []), ...(b.daily ?? [])]) {
    const prev = days.get(entry.date);
    days.set(entry.date, !prev ? entry : {
      date: entry.date,
      minutes: prev.minutes + entry.minutes,
      prompts: prev.prompts + entry.prompts,
      tokens: sumTokenUsage([prev.tokens, entry.tokens]),
      ...sumUsage([prev, entry]),
    });
  }
  const rangeA = projectRange(a), rangeB = projectRange(b);
  return {
    id: a.id, name: a.name, path: a.path,
    totals: {
      minutes: a.totals.minutes + b.totals.minutes,
      prompts: a.totals.prompts + b.totals.prompts,
      sessions: a.totals.sessions + b.totals.sessions,
      active_days: days.size || Math.max(a.totals.active_days, b.totals.active_days),
      first: rangeA.first != null && rangeB.first != null
        ? Math.min(rangeA.first, rangeB.first) : rangeA.first ?? rangeB.first,
      last: rangeA.last != null && rangeB.last != null
        ? Math.max(rangeA.last, rangeB.last) : rangeA.last ?? rangeB.last,
    },
    daily: [...days.values()],
    prompts: [...(a.prompts ?? []), ...(b.prompts ?? [])],
    tokens: sumTokenUsage([a.tokens, b.tokens]),
    ...sumUsage([a, b]),
  };
}

/** Build once from the filtered exports. The screen and PNG share the same rows. */
export function projectChart(data: ClockworkExport, compare: ClockworkExport | null, mergeByPath: boolean) {
  const groups = new Map<string, { first?: ClockworkProject; second?: ClockworkProject }>();
  const key = (p: ClockworkProject) => mergeByPath ? p.path ?? p.name : p.id;
  for (const first of data.projects) groups.set(key(first), { first });
  for (const second of compare?.projects ?? []) {
    const id = key(second);
    groups.set(id, { ...groups.get(id), second });
  }
  const rows = [...groups.values()].map(({ first, second }) => {
    const project = first && second ? combine(first, second) : (first ?? second)!;
    const minutesA = first?.totals.minutes ?? 0;
    const minutesB = second?.totals.minutes ?? 0;
    return {
      id: project.id, name: project.name, minutesA, minutesB,
      totalMinutes: project.totals.minutes,
      totalPrompts: project.totals.prompts,
      totalTokens: project.tokens?.total,
      tracks: [first, second].flatMap((p, index) => {
        if (!p) return [];
        const provider = index === 0 ? data.provider : compare?.provider;
        return [p.provider ? p : { ...p, provider }];
      }),
      project,
    };
  }).sort((a, b) => b.totalMinutes - a.totalMinutes);
  const showTokens = compare
    ? !!data.totals.tokens && !!compare.totals.tokens
    : rows.some(row => row.totalTokens !== undefined);
  return { rows, showTokens, providerA: data.provider, providerB: compare?.provider };
}

export type ProjectChart = ReturnType<typeof projectChart>;
