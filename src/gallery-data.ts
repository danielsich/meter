import type { ClockworkExport } from './clockwork.ts';
import { ordinal, trendBuckets, type RangePreset } from './stats.ts';

export function galleryData(files: ClockworkExport[], preset: RangePreset | 'all') {
  const projects = files.flatMap((file) => file.projects);
  const buckets = trendBuckets({ ...files[0], projects }, preset).map((bucket) => ({
    ...bucket,
    prompts: 0,
    tokens: 0,
  }));
  if (!buckets.length) return null;
  const start = ordinal(buckets[0].first);
  const step = ordinal(buckets[0].last) - start + 1;
  let tokens = true;
  let dated = false;
  for (const project of projects) {
    // Don't mistake absent days in summary-only comparisons for zero observations.
    if (!project.daily?.length && (project.totals.minutes || project.totals.prompts)) return null;
    for (const day of project.daily ?? []) {
      const bucket = buckets[Math.floor((ordinal(day.date) - start) / step)];
      if (!bucket) continue;
      dated = true;
      bucket.prompts += day.prompts;
      if (day.tokens) bucket.tokens += day.tokens.total;
      else tokens = false;
    }
  }
  return dated ? { buckets, step, tokens } : null;
}
