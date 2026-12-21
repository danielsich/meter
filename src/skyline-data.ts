import type { DailyEntry } from './clockwork.ts';
import type { ProjectChart } from './project-rows.ts';

export const measures = {
  minutes: 'Time logged',
  prompts: 'Prompts',
  tokens: 'Tokens',
  tools: 'Tool calls',
  files: 'File edits',
};
export type Measure = keyof typeof measures;

export type Scale = 'linear' | 'log';
export type Group = 'projects' | 'daily';

function readings(row: DailyEntry) {
  return {
    minutes: row.minutes, prompts: row.prompts,
    tokens: row.tokens?.total, tools: row.tools?.calls, files: row.files?.edits,
  };
}

type Values = ReturnType<typeof readings>;
type Part = Values & { provider: string };
export type Tower = Values & { project: number; name: string; date: string; parts: Part[] };

function sumKnown(values: (number | undefined)[]) {
  const reported = values.filter(v => v !== undefined);
  return reported.length ? reported.reduce((a, b) => a + b, 0) : undefined;
}

/** Start with the same filtered rows as Projects. Range filters strip full-history
 * reports, so use daily edits only when the project summary is absent. */
export function cityData(chart: ProjectChart, group: Group = 'projects') {
  const dailyAvailable = chart.rows.length > 0 &&
    chart.rows.every(row => row.tracks.every(track => !!track.daily?.length));
  const daily = group === 'daily' && dailyAvailable;
  const all: Tower[] = [];
  chart.rows.forEach(({ tracks, name, totalMinutes, totalPrompts }, project) => {
    const parts: Part[] = [];
    for (const track of tracks) {
      const provider = track.provider ?? chart.providerA;
      const days = track.daily ?? [];
      if (daily) {
        for (const day of days) {
          const values = readings(day);
          all.push({ project, name, date: day.date, ...values, parts: [{ provider, ...values }] });
        }
      } else {
        parts.push({
          provider, minutes: track.totals.minutes, prompts: track.totals.prompts,
          tokens: track.tokens?.total ?? sumKnown(days.map(d => d.tokens?.total)),
          tools: track.tools?.calls ?? sumKnown(days.map(d => d.tools?.calls)),
          files: track.files?.edits ?? sumKnown(days.map(d => d.files?.edits)),
        });
      }
    }
    if (!daily) all.push({
      project, name, date: '', parts, minutes: totalMinutes, prompts: totalPrompts,
      tokens: sumKnown(parts.map(p => p.tokens)),
      tools: sumKnown(parts.map(p => p.tools)),
      files: sumKnown(parts.map(p => p.files)),
    });
  });
  return { all, daily, dailyAvailable };
}

/** Bound the geometry and sort large values towards the centre for a readable skyline. */
export function skyline(data: Tower[], measure: Measure, scale: Scale = 'linear') {
  const active = data.filter(t => (t[measure] ?? 0) > 0);
  const top = active.sort((a,b) => b[measure]! - a[measure]!).slice(0, 192);
  const radius = Math.ceil(Math.sqrt(top.length)) + 1;
  const plots: { x: number; z: number; distance: number }[] = [];
  const street = (n: number) => n + Math.floor((n + 1) / 3) * .34;
  for (let i = -radius; i <= radius; i++) {
    for (let j = -radius; j <= radius; j++) {
      const x = street(i), z = street(j);
      // For small selections, keep the towers side by side at the initial angle.
      if (top.length <= 6 && i + j !== (top.length % 2 ? 0 : -1)) continue;
      const jitter = Math.sin(i * 32.2 - j * 148.8);
      plots.push({ x, z, distance: Math.hypot(x, z * 1.14) * (1 + jitter * .36) });
    }
  }
  plots.sort((a, b) => a.distance - b.distance);
  const height = (value: number) => scale === 'log' ? Math.log1p(value) : value;
  const towers = top.map((info, index) => {
    const value = info[measure]!;
    const codex = info.parts.find(part => part.provider === 'codex');
    return {
      ...plots[index], info, index,
      fraction: height(value) / height(top[0][measure]!),
      codexShare: (codex?.[measure] ?? 0) / value,
    };
  });
  return { towers, count: active.length };
}
export type Buildings = ReturnType<typeof skyline>['towers'];

/** One shared scale for both cameras. Zoom and screen size never change a lot's use. */
export const maxStories = 100;
export function stories(fraction: number) {
  const count = fraction * maxStories;
  return count < 1 ? 0 : Math.round(count);
}
