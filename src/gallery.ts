import { galleryData } from './gallery-data';
import type { ClockworkExport } from './clockwork';
import type { RangePreset } from './stats';
import { formatMinutes, formatNumber, formatTokens, shortDate } from './display';
import { renderRing, ringColor } from './ring';

type Metric = 'minutes' | 'prompts' | 'tokens';
const metrics = {
  minutes: ['Time logged', formatMinutes],
  prompts: ['Prompts', formatNumber],
  tokens: ['Tokens', formatTokens],
} as const;
let metric: Metric = 'minutes';

export function renderGallery(files: ClockworkExport[], preset: RangePreset | 'all', projects: number) {
  const data = galleryData(files, preset);
  const totals = {
    minutes: files.reduce((total, file) => total + file.totals.minutes, 0),
    sessions: files.reduce((total, file) => total + file.totals.sessions, 0),
    prompts: files.reduce((total, file) => total + file.totals.prompts, 0),
    tokens: files.reduce((total, file) => total + (file.totals.tokens?.total ?? 0), 0),
  };
  const hasTokens = files.every((file) => !file.projects.length || file.totals.tokens);
  const measures: Metric[] = ['minutes', 'prompts'];
  if (data?.tokens && hasTokens) measures.push('tokens');
  if (!data || !measures.includes(metric)) metric = 'minutes';
  const timeline = document.getElementById('timeline')!;
  const readout = document.getElementById('readout')!;
  const stage = document.getElementById('stage')!;
  stage.replaceChildren();
  timeline.replaceChildren();
  const stat = (label: string, value: string, page: string) =>
    `<button data-visit="${page}"><span>${label}</span><b>${value}</b><span aria-hidden="true">↗</span></button>`;
  readout.innerHTML = `
    <div class="measures" role="group" aria-label="Ring height">
      ${data ? measures.map((key) => `<button type="button" value="${key}">${metrics[key][0]}</button>`).join('') : metrics.minutes[0]}
    </div>
    <div class="total-value" aria-live="polite"></div>
    <div class="stats">
      ${stat('Projects', formatNumber(projects), 'projects')}
      ${stat('Sessions', formatNumber(totals.sessions), 'activity')}
      ${stat('Prompts', formatNumber(totals.prompts), 'reports')}
      ${hasTokens && totals.tokens ? stat('Tokens', formatTokens(totals.tokens), 'tokens') : ''}
    </div>`;
  const switches = readout.querySelectorAll<HTMLButtonElement>('.measures button');
  function display() {
    switches.forEach((button) => button.setAttribute('aria-pressed', String(button.value === metric)));
    const [label, format] = metrics[metric];
    const total = format(totals[metric]);
    readout.querySelector('.total-value')!.innerHTML =
      metric === 'minutes' ? total.replace(/([hm])/g, '<small>$1</small>') : total;
    if (!data) {
      stage.innerHTML = `<p class="hint">${projects ? 'The ring needs daily activity. Export with <code>--detail daily</code> or <code>--detail raw</code>.' : 'No activity here. Try a longer period or include shorter sessions.'}</p>`;
      return;
    }
    const { buckets, step } = data;
    const period = step === 1 ? 'Daily' : step === 7 ? 'Weekly' : 'Every ' + step / 7 + ' weeks';
    const values = buckets.map((b) => b[metric]);
    const peak = Math.max(...values);
    const n = values.length;
    const start = buckets[0].first;
    const end = buckets[n - 1].last;
    const years = start.slice(0, 4) !== end.slice(0, 4);
    const date = (d: string) => shortDate(d) + (years ? ', ' + d.slice(0, 4) : '');
    stage.innerHTML = `
      <canvas width="1620" height="1200" tabindex="0" role="img"
        aria-label="${period} activity ring, ${label.toLowerCase()} by height. Colors follow the timeline clockwise. Drag or use left and right arrows to rotate. Escape to reset. Use the timeline below for values."></canvas>
      <div class="ring-value" aria-hidden="true"></div>
      <div class="spin-note"><svg width="20" height="16" viewBox="0 0 22 17" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 12a10 4 0 1 1 6-1M9 9l3 3-3 3"/></svg>Drag to rotate</div>`;
    timeline.innerHTML = `
      <figure class="trend">
        <figcaption><span>${period} ${label.toLowerCase()} · UTC</span><strong></strong></figcaption>
        <div>${values
          .map(
            (v, i) =>
              `<span style="height:${(100 * v) / (peak || 1)}%;--color:${v ? ringColor(i, n) : 'var(--line)'}"></span>`,
          )
          .join('')}
          <input type="range" min="0" max="${n - 1}" aria-label="${label} by date">
        </div>
        <footer><span>${date(start) + (years ? '' : ', ' + start.slice(0, 4))}</span>${n > 8 ? '<span>' + date(buckets[Math.floor(n / 2)].first) + '</span>' : ''}<span>${n > 1 ? date(end) : ''}</span></footer>
      </figure>`;

    const slider = timeline.querySelector('input')!;
    slider.style.setProperty('--bucket', 100 / n + '%');
    const reading = timeline.querySelector('strong')!;
    const columns = timeline.querySelectorAll('.trend div span');
    let selected = values.indexOf(peak);
    const tooltip = stage.querySelector<HTMLElement>('.ring-value')!;
    const canvas = stage.querySelector('canvas')!;
    const mark = renderRing(canvas, values, (index) => {
      select(index);
      tooltip.textContent = reading.textContent + ' UTC';
      tooltip.classList.add('visible');
    });
    canvas.onpointerleave = (event) => {
      if (event.pointerType === 'mouse') tooltip.classList.remove('visible');
    };
    function select(index: number) {
      tooltip.classList.remove('visible');
      columns[selected].classList.remove('selected');
      selected = index;
      columns[index].classList.add('selected');
      const { first, last } = buckets[index];
      const range = first === last ? date(first) : date(first) + ' – ' + date(last);
      const text = range + ' · ' + format(values[index]);
      slider.value = String(index);
      slider.setAttribute('aria-valuetext', text);
      reading.textContent = (peak && values[index] === peak ? 'Peak · ' : '') + text;
      mark(index);
    }
    select(selected);
    slider.oninput = () => select(slider.valueAsNumber);
    slider.onkeydown = (e) => {
      if (e.key === 'Escape') select(values.indexOf(peak));
    };
    slider.onpointermove = (event) => {
      if (event.pointerType !== 'mouse' || event.buttons) return;
      const rect = slider.getBoundingClientRect();
      const i = Math.floor(((event.clientX - rect.left) / rect.width) * n);
      if (i >= 0 && i < n) select(i);
    };
  }
  switches.forEach((button) => {
    button.onclick = () => {
      metric = button.value as Metric;
      display();
    };
  });
  display();
}
