import { esc, maximum, note, palette, shortDate } from './explore-ui.ts';
import { ordinal, ordinalToDateStr } from './stats.ts';

type Point = number | undefined;
export type Trend = { name: string; values: Point[]; color?: string };
type Options = {
  stacked?: boolean;
  percent?: boolean;
  detail?: (i: number) => string;
  step?: number;
  selected?: number;
  onInspect?: (i: number) => void;
};

export function countScale(peak: number) {
  const base = 10 ** Math.floor(Math.log10(Math.max(1, peak / 4)));
  const step =
    [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]
      .map((n) => n * base)
      .find((n) => Number.isInteger(n) && n * 4 >= peak) ?? base * 10;
  const ticks = Math.max(1, Math.ceil(peak / step));
  return { ticks, hi: ticks * step };
}

// Ratio series can vary by just a few hundredths of a percentage point.
// Pad the observed range and retain enough precision to distinguish ticks.
export function ratioScale(values: number[], full: boolean) {
  const min = values.reduce((a, b) => Math.min(a, b), 1),
    max = maximum(values);
  const pad = max === min ? 0.01 : Math.max(0.000001, (max - min) * 0.15);
  const span = max - min + 2 * pad;
  const power = 10 ** Math.floor(Math.log10(span / 4));
  const step = power * ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => 4 * n * power >= span) ?? 10);
  const lo = full ? 0 : Math.max(0, Math.floor((min - pad) / step) * step);
  const hi = full ? Math.max(1, max) : Math.min(Math.max(1, max), Math.ceil((max + pad) / step) * step);
  const ticks = full ? 4 : Math.max(1, Math.round((hi - lo) / step));
  const precision = Math.max(0, Math.ceil(-Math.log10(((hi - lo) * 100) / ticks)));
  const format = (n: number, digits = precision) => (100 * n).toFixed(digits) + '%';
  return {
    lo,
    hi,
    ticks,
    tick: (n: number) => format(n),
    read: (n: number) => format(n, Math.max(2, precision + 1)),
  };
}

export function trend(
  host: HTMLElement,
  dates: string[],
  series: Trend[],
  format: (n: number) => string,
  options: Options = {},
) {
  const { step = 1, stacked = false, percent = false } = options;
  const times = dates.map(ordinal);
  const span = times.at(-1)! - times[0];
  const values = series.flatMap((s) => s.values.filter((v): v is number => v != null));
  if (!values.length) {
    host.innerHTML = note('No measurements in this range.');
    return;
  }
  let index = options.selected ?? dates.length - 1;
  const color = (i: number) => series[i].color ?? palette[i % palette.length];
  const unit = step === 1 ? 'Daily' : step === 7 ? 'Weekly' : step + ' days';
  const canZoom = percent && !stacked && span > 0 && maximum(values) <= 1;
  host.innerHTML = `<div class="ex-trend-head"><span>${unit} · UTC</span>
    ${canZoom ? '<div class="ex-segments" role="group" aria-label="Percentage scale"><button type="button">Detail</button><button type="button">0–100%</button></div>' : ''}</div>
    <div class="ex-graph" tabindex="0" role="slider" aria-label="Inspect ${esc(series.map((s) => s.name).join(', '))}" aria-valuemin="0" aria-valuemax="${dates.length - 1}"></div><div class="ex-inspect"></div>`;
  const graph = host.querySelector<HTMLElement>('.ex-graph')!;
  const readout = host.querySelector<HTMLElement>('.ex-inspect')!;
  const scales = host.querySelectorAll('button');
  const width = Math.min(8, (78 * step) / (span + step));
  const pad = stacked ? width * 0.65 : 0;
  const x = (t: number) => (span ? pad + ((100 - 2 * pad) * (t - times[0])) / span : 50);
  function draw(full: boolean) {
    scales.forEach((b, i) => b.setAttribute('aria-pressed', String(i === Number(full))));
    const ratio = ratioScale(percent ? values : [0], full);
    const peak = stacked
      ? maximum(dates.map((_, i) => series.reduce((n, s) => n + (s.values[i] ?? 0), 0)))
      : maximum(values);
    const counts = countScale(peak);
    const lo = percent ? ratio.lo : 0;
    const hi = percent ? ratio.hi : counts.hi;
    const tick = percent ? ratio.tick : (n: number) => format(n).replace(/\.0([KMB])$/, '$1');
    const read = percent ? ratio.read : format;
    const y = (n: number) => (100 * (hi - n)) / (hi - lo);
    const ticks = percent ? ratio.ticks : counts.ticks;
    const grid = Array.from(
      { length: ticks + 1 },
      (_, i) =>
        `<span style="top:${(i * 100) / ticks}%">${tick(i === ticks ? lo : hi - ((hi - lo) * i) / ticks)}</span>`,
    ).join('');
    const count = Math.min(5, Math.round(span / step) + 1);
    const axis = Array.from({ length: count }, (_, i) => {
      const t = times[0] + Math.round((i * span) / (Math.max(1, count - 1) * step)) * step;
      return `<span style="left:${x(t)}%">${esc(shortDate(ordinalToDateStr(t)))}</span>`;
    }).join('');
    const bases = dates.map(() => 0);
    const marks = series
      .map(({ values }, j) => {
        let path = '',
          points = '';
        values.forEach((v, i) => {
          if (v == null) return;
          const cx = x(times[i]);
          if (stacked) {
            bases[i] += v;
            points += `<rect x="${cx - width / 2}%" y="${y(bases[i])}%" width="${width}%" height="${(100 * v) / hi}%" />`;
          } else {
            const join = values[i - 1] != null && times[i] - times[i - 1] === step;
            path += (join ? 'L' : 'M') + cx + ' ' + y(v);
            if (values.length <= 45 || !join || values[i + 1] == null || times[i + 1] - times[i] !== step)
              points += `<circle cx="${cx}%" cy="${y(v)}%" r="3" />`;
          }
        });
        return `<g style="color:${color(j)}"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${path}"/></svg>${points}</g>`;
      })
      .join('');
    graph.hidden = !span;
    graph.innerHTML = `<div class="wk-grid">${grid}</div><svg aria-hidden="true">${marks}</svg><div class="wk-dates">${axis}</div><div class="ex-marker"></div>`;
    const marker = graph.querySelector<HTMLElement>('.ex-marker')!;
    function inspect(i: number) {
      index = Math.max(0, Math.min(dates.length - 1, i));
      options.onInspect?.(index);
      marker.style.left = x(times[index]) + '%';
      marker.innerHTML = '';
      const labels = series.map(({ name, values }, j) => {
        const v = values[index];
        if (v != null && !stacked) marker.innerHTML += `<i style="top:${y(v)}%;background:${color(j)}"></i>`;
        return `<span><i style="background:${color(j)}"></i>${esc(name)} <b>${v == null ? '—' : read(v)}</b></span>`;
      });
      const detail = options.detail?.(index);
      readout.innerHTML = `<time>${esc(dates[index])}</time> ${labels.join(' ')}${detail ? ' <small>' + esc(detail) + '</small>' : ''}`;
      graph.setAttribute('aria-valuenow', String(index));
      graph.setAttribute('aria-valuetext', readout.textContent!);
    }
    function pointer(e: PointerEvent) {
      const rect = graph.getBoundingClientRect();
      const p = (100 * (e.clientX - rect.left)) / rect.width;
      const i = times.reduce(
        (best, t, i) => (Math.abs(x(t) - p) < Math.abs(x(times[best]) - p) ? i : best),
        0,
      );
      if (i !== index) inspect(i);
    }
    graph.onpointerdown = pointer;
    graph.onpointermove = (e) => {
      if (e.pointerType === 'mouse' || e.buttons) pointer(e);
    };
    graph.onkeydown = (e) => {
      const keys: Record<string, number> = {
        ArrowLeft: index - 1,
        ArrowDown: index - 1,
        ArrowRight: index + 1,
        ArrowUp: index + 1,
        Home: 0,
        End: dates.length - 1,
        Escape: options.selected ?? dates.length - 1,
      };
      if (typeof keys[e.key] !== 'number') return;
      e.preventDefault();
      inspect(keys[e.key]);
    };
    inspect(index);
  }
  scales.forEach((button, i) => (button.onclick = () => draw(i === 1)));
  draw(!canZoom);
}
