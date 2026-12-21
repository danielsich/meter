import type { ProjectChart } from './project-rows.ts';
import { ordinal, ordinalToDateStr, type DateFilter } from './stats.ts';

export type Measure = 'minutes' | 'prompts' | 'tokens';

// Keep adjacent dates together and preserve empty intervals. Bound both the
// number of curves and their complexity independently of export size.
export function projectFlow(chart: ProjectChart, period: DateFilter | null, metric: Measure) {
  let start = period ? ordinal(period.startDate) : Infinity;
  let end = period ? ordinal(period.endDate) : -Infinity;
  let tokens = chart.showTokens;
  for (const { tracks } of chart.rows) {
    for (const track of tracks) {
      if (!track.daily?.length && (track.totals.minutes || track.totals.prompts)) return;
      for (const day of track.daily ?? []) {
        if (!day.tokens && (day.minutes || day.prompts)) tokens = false;
        const date = ordinal(day.date);
        if (!period && Number.isFinite(date)) {
          start = Math.min(start, date);
          end = Math.max(end, date);
        }
      }
    }
  }
  if (end < start || !chart.rows.length) return;
  const span = end - start + 1;
  const step = Math.ceil(span / 20);
  const count = Math.ceil(span / step);
  const dates = Array.from({ length: count }, (_, i) => ({
    from: ordinalToDateStr(start + step * i),
    to: ordinalToDateStr(Math.min(end, start + step * (i + 1) - 1)),
  }));
  const measure = metric === 'tokens' && !tokens ? 'minutes' : metric;
  const series = chart.rows.slice(0, 6).map(({ name }, i) => ({
    name: i === 5 && chart.rows.length > 6 ? 'Other projects' : name,
    values: Array<number>(count).fill(0),
    sum: 0,
  }));
  const totals = Array<number>(count).fill(0);
  chart.rows.forEach(({ tracks }, rank) => {
    const row = series[Math.min(rank, 5)];
    for (const track of tracks) {
      for (const day of track.daily ?? []) {
        const pos = Math.floor((ordinal(day.date) - start) / step);
        if (!(pos >= 0 && pos < count) || ordinal(day.date) > end) continue;
        const n = measure === 'tokens' ? (day.tokens?.total ?? 0) : day[measure];
        row.values[pos] += n;
        row.sum += n;
        totals[pos] += n;
      }
    }
  });
  return { dates, step, series, totals, tokens, measure };
}

// Shared horizontal Bézier handles preserve ordering even across zero values.
// Coordinates are normalized and scaled by the SVG viewport.
export function ribbons(rows: number[][], totals: number[]) {
  const peak = Math.max(1, ...totals);
  const dx = 1000 / totals.length;
  const round = (v: number) => +v.toFixed(2);
  function curve(values: number[], direction: number) {
    let path = (direction > 0 ? 'M0 ' : 'L1000 ') + round(values[0]);
    let x = direction > 0 ? dx / 2 : 1000 - dx / 2;
    path += 'H' + round(x);
    for (let i = 1; i < values.length; i++) {
      const mid = round(x + (direction * dx) / 2);
      x += direction * dx;
      path += 'C' + [mid, round(values[i - 1]), mid, round(values[i]), round(x), round(values[i])].join(' ');
    }
    return path + (direction > 0 ? 'H1000' : 'H0');
  }
  let edge = totals.map((v) => 150 * (1 - v / peak));
  return rows.map((values) => {
    const top = edge;
    const at = (fraction: number) => top.map((v, i) => v + (300 * fraction * values[i]) / peak);
    edge = at(1);
    return {
      area: curve(top, 1) + curve([...edge].reverse(), -1) + 'Z',
      lines: Array.from({ length: 9 }, (_, i) => curve(at((i + 1) / 10), 1)).join(''),
    };
  });
}
