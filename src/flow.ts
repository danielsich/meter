import { duration, formatNumber, formatTokens, shortDate } from './display';
import { projectFlow, ribbons, type Measure } from './flow-data';
import type { DateFilter } from './stats';
import type { ProjectChart } from './project-rows';
import { escapeHtml } from './validate';

const colors = ['#fa4522', '#253bf3', '#ffbc00', '#f082be', '#138968', '#6323a5'];
const options = { minutes: 'Time', prompts: 'Prompts', tokens: 'Tokens' };
const format = { minutes: duration, prompts: formatNumber, tokens: formatTokens };

export function renderFlow(
  host: HTMLElement,
  chart: ProjectChart,
  period: DateFilter | null,
  requested: Measure,
  change: (metric: Measure) => void,
) {
  const flow = projectFlow(chart, period, requested);
  host.onkeydown = null;
  if (!flow) {
    host.innerHTML = chart.rows.length
      ? '<p class="hint">Export with <code>--detail daily</code> or richer to see the project timeline.</p>'
      : '<p class="hint">No projects in this selection. Try a wider date range or shorter minimum session.</p>';
    return;
  }
  const { dates, totals, series, tokens, measure, step } = flow;
  const n = dates.length;
  const fmt = format[measure];
  const unit = measure === 'minutes' ? '' : ' ' + measure;
  const date = (i: number) =>
    dates[i].from === dates[i].to ? dates[i].from : dates[i].from + ' – ' + dates[i].to;
  const tick = (i: number) =>
    n === 1 ? shortDate(dates[0].from) : shortDate(i === n - 1 ? dates[i].to : dates[i].from);
  const ticks = Array.from({ length: Math.min(7, n) }, (_, i) =>
    Math.round((i * (n - 1)) / Math.min(6, n - 1 || 1)),
  );
  const shapes = ribbons(
    series.map((s) => s.values),
    totals,
  );
  const hasData = totals.some((t) => t > 0);
  const metrics = (Object.keys(options) as Measure[]).filter((key) => key !== 'tokens' || tokens);
  host.innerHTML = `
    <div class="flow-head">
      <h2>Project flow</h2>
      <span>${step === 1 ? 'Daily' : step + '-day'} totals · UTC</span>
      <div role="group" aria-label="Project flow measure">${metrics
        .map((key) => `<button data-unit="${key}" aria-pressed="${measure === key}">${options[key]}</button>`)
        .join('')}</div>
    </div>
    <div class="flow-grid">
      <div class="flow-plot">
        <div class="flow-area" role="slider" tabindex="0" aria-label="Project flow by date in UTC"
          aria-valuemin="0" aria-valuemax="${n - 1}" aria-describedby="flow-help">
          <div class="flow-axis" aria-hidden="true">${ticks
            .map(
              (i) =>
                `<span style="left:${n === 1 ? 0 : i === 0 ? 0 : i === n - 1 ? 100 : (100 * (i + 0.5)) / n}%"><b>${tick(i)}</b></span>`,
            )
            .join('')}</div>
          <svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">
            ${shapes
              .map(({ area, lines }, i) =>
                series[i].sum > 0
                  ? `
              <g data-layer="${i}"><path fill="${colors[i]}" d="${area}"/>
              <path class="contours" d="${lines}" fill="none" stroke="#fff" vector-effect="non-scaling-stroke"/></g>`
                  : '',
              )
              .join('')}
          </svg>
          ${!hasData ? '<p>No recorded ' + options[measure].toLowerCase() + ' in this period.</p>' : ''}
          <div class="flow-pointer" hidden></div>
        </div>
      </div>
      <div class="flow-key">
        <div class="key-title"><span></span><button aria-label="Clear selection" hidden>Reset</button></div>
        ${series
          .map(
            ({ name }, i) => `<button data-band="${i}" aria-pressed="false">
          <i style="background:${colors[i]}"></i><span title="${escapeHtml(name)}">${escapeHtml(name)}</span><b></b>
        </button>`,
          )
          .join('')}
        <div class="flow-total">Total <b></b></div>
      </div>
    </div>
    <div id="flow-help">Band thickness shows ${measure === 'minutes' ? 'time logged' : measure}. Select a date to pin its totals or a project to highlight it.</div>`;

  const area = host.querySelector<HTMLElement>('.flow-area')!;
  const pointer = area.querySelector<HTMLElement>('.flow-pointer')!;
  const title = host.querySelector('.key-title span')!;
  const reset = host.querySelector<HTMLButtonElement>('.key-title button')!;
  const bands = [...host.querySelectorAll<HTMLButtonElement>('[data-band]')];
  let selected = totals.indexOf(Math.max(...totals));
  let pinned = false;
  let band = -1;
  function show(index: number | null) {
    const all = index === null;
    if (!all) selected = index;
    pointer.hidden = all;
    pointer.style.left = ((selected + 0.5) * 100) / n + '%';
    reset.hidden = !pinned && band < 0;
    title.textContent = all ? 'All dates in view' : date(selected);
    const reading = [date(selected) + ' UTC', fmt(totals[selected]) + unit];
    bands.forEach((button, i) => {
      const s = series[i];
      reading.push(s.name + ' ' + fmt(s.values[selected]));
      button.querySelector('b')!.textContent = fmt(all ? s.sum : s.values[selected]);
    });
    host.querySelector('.flow-total b')!.textContent = fmt(
      all ? totals.reduce((a, b) => a + b, 0) : totals[selected],
    );
    area.setAttribute('aria-valuenow', String(selected));
    area.setAttribute('aria-valuetext', reading.join(', '));
  }
  function highlight(index: number) {
    area.querySelectorAll<SVGGElement>('g').forEach((g) => {
      g.style.opacity = index < 0 || Number(g.dataset.layer) === index ? '1' : '.13';
    });
    bands.forEach((b, i) => b.setAttribute('aria-pressed', String(i === band)));
    reset.hidden = !pinned && band < 0;
  }
  function clear() {
    pinned = false;
    band = -1;
    highlight(-1);
    show(null);
  }
  clear();
  reset.onclick = () => {
    clear();
    area.focus({ preventScroll: true });
  };
  host.querySelectorAll<HTMLButtonElement>('[data-unit]').forEach((button) => {
    button.onclick = () => change(button.dataset.unit as Measure);
  });
  bands.forEach((button, i) => {
    button.onclick = () => {
      band = i === band ? -1 : i;
      highlight(band);
    };
    button.onpointerenter = (e) => {
      if (e.pointerType === 'mouse') highlight(i);
    };
    button.onpointerleave = () => highlight(band);
  });
  const position = (x: number) => {
    const bounds = area.getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.floor((n * (x - bounds.left)) / bounds.width)));
  };
  area.onpointermove = (event) => {
    if (!pinned && event.pointerType === 'mouse') show(position(event.clientX));
  };
  area.onpointerleave = () => {
    if (!pinned) show(null);
  };
  area.onclick = (event) => {
    const next = position(event.clientX);
    pinned = !pinned || selected !== next;
    show(pinned ? next : null);
  };
  area.onkeydown = (event) => {
    const keys: Record<string, number> = {
      ArrowRight: selected + 1,
      ArrowLeft: selected - 1,
      ArrowUp: selected + 1,
      ArrowDown: selected - 1,
      Home: 0,
      End: n - 1,
    };
    if (!Object.prototype.hasOwnProperty.call(keys, event.key)) return;
    event.preventDefault();
    pinned = true;
    show(Math.max(0, Math.min(n - 1, keys[event.key])));
  };
  host.onkeydown = (e) => {
    if (e.key === 'Escape') clear();
  };
}
