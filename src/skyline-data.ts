import type { ProjectChart } from './project-rows.ts';

export const measures = {
  minutes: 'Time logged',
  prompts: 'Prompts',
  tokens: 'Tokens',
  tools: 'Tool calls',
  files: 'File edits',
};
export type Measure = keyof typeof measures;

export function cityData(chart: ProjectChart) {
  const daily = chart.rows.every(row => row.tracks.every(track => !!track.daily?.length));
  const all = chart.rows.flatMap(({ tracks, name }, project) =>
    tracks.flatMap(track => {
      const provider = track.provider ?? chart.providerA;
      const days = daily ? track.daily ?? [] : [{ ...track, ...track.totals, date: '' }];
      return days.map(({ date, minutes, prompts, tokens, tools, files }) => ({
        project, name, provider, date, minutes, prompts,
        tokens: tokens?.total, tools: tools?.calls, files: files?.edits,
      }));
    }),
  );
  return { all, daily };
}
export type Tower = ReturnType<typeof cityData>['all'][number];

/** Bound the geometry and sort large values towards the centre for a readable skyline. */
export function skyline(data: Tower[], measure: Measure) {
  const active = data.filter(t => (t[measure] ?? 0) > 0);
  const top = active.sort((a,b) => b[measure]! - a[measure]!).slice(0, 192);
  const radius = Math.ceil(Math.sqrt(top.length)) + 1;
  const plots: { x: number; z: number; distance: number }[] = [];
  const street = (n: number) => n + Math.floor((n + 1) / 3) * .34;
  for (let i = -radius; i <= radius; i++) {
    for (let j = -radius; j <= radius; j++) {
      const x = street(i), z = street(j);
      const jitter = Math.sin(i * 32.2 - j * 148.8);
      plots.push({ x, z, distance: Math.hypot(x, z * 1.14) * (1 + jitter * .36) });
    }
  }
  plots.sort((a, b) => a.distance - b.distance);
  const towers = top.map((info, index) => ({
    ...plots[index], info, index, fraction: info[measure]! / top[0][measure]!,
  }));
  return { towers, count: active.length };
}
export type Buildings = ReturnType<typeof skyline>['towers'];
