import type { ClockworkExport } from './clockwork.ts';
import { assistant, groups, localDay, measures, type Project } from './explore-data.ts';
import { esc, legend, maximum, note, num, palette, saveCanvas, select, tint, value } from './explore-ui.ts';
import { filterExport, ordinal, weekStart } from './stats.ts';

type Pen = CanvasRenderingContext2D;
const tau = Math.PI * 2;
const point = (i: number, n: number, r: number) =>
  [r * Math.sin((tau * i) / n), -r * Math.cos((tau * i) / n)] as const;
function poster(pen: Pen, title: string, subtitle: string) {
  pen.setTransform(2, 0, 0, 2, 0, 0);
  pen.fillStyle = '#f7f7f3';
  pen.fillRect(0, 0, 640, 700);
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = '#3835b6';
  pen.font = '500 14px "JetBrains Mono", monospace';
  pen.fillText('M E T E R    /    ' + title.toUpperCase(), 320, 33, 600);
  pen.fillStyle = '#1b1b19';
  pen.fillText(subtitle, 320, 668, 594);
  pen.translate(320, 345);
}
function ring(c: Pen, r: number, color: string, width = 1, start = 0, end = tau) {
  c.beginPath();
  c.arc(0, 0, r, start, end);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
function canvasMarkup(name: string) {
  return `<canvas width="1280" height="1400" role="img" aria-label="${esc(name)}"></canvas>`;
}

export function records(host: HTMLElement, projects: Project[]) {
  const events = projects
    .flatMap((p) => (p.prompts ?? []).map((t) => ({ t, who: assistant(p) })))
    .sort((a, b) => a.t - b.t);
  if (!events.length) {
    host.innerHTML = note('Open a raw export with prompt timestamps to see your record.');
    return;
  }
  const modes = ['Vinyl', 'Spiral', 'Dual clock', 'Constellation', 'Weekdays'];
  const start = localDay(events[0].t),
    end = localDay(events.at(-1)!.t);
  const a = ordinal(start),
    b = ordinal(end);
  const names = [...new Set(events.map((e) => e.who))].sort();
  const hours = Array<number>(24).fill(0);
  const dots = events.map(({ t, who }) => {
    const d = new Date(t * 1000),
      day = ordinal(localDay(t));
    hours[d.getHours()]++;
    return {
      day,
      person: names.indexOf(who),
      time: (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400,
      weekday: (d.getDay() + 6) % 7,
    };
  });
  const peak = hours.indexOf(maximum(hours));
  host.innerHTML =
    '<div class="ex-pair ex-art"><div>' +
    canvasMarkup('Prompt clock in local time') +
    '</div><div>' +
    select('Style', modes) +
    `<h3>${num(events.length)} prompts</h3>` +
    legend(names, names.map(tint)) +
    '<div class="ex-copy"></div>' +
    note('Peak local hour · ' + String(peak).padStart(2, '0') + ':00 · ' + num(hours[peak]) + ' prompts') +
    '<button type="button" class="btn">Save PNG</button></div></div>';
  const choice = host.querySelector('select')!;
  const canvas = host.querySelector('canvas')!;
  const c = canvas.getContext('2d')!;
  function paint() {
    const mode = choice.selectedIndex;
    const descriptions = [
      'Each groove is a week, beginning on Monday. Older weeks sit near the center.',
      'One revolution per local day. Follow the line clockwise from the center to the latest day.',
      'Each assistant has a ring. Brighter, taller marks show more prompts in that quarter hour. Inner to outer · ' +
        names.join(', '),
      'Each point is a prompt. Distance from the center follows the date, with the latest day at the edge.',
      'Seven rings run from Monday inside to Sunday outside. Taller marks show busier quarter hours.',
    ];
    host.querySelector('.ex-copy')!.innerHTML = note(descriptions[mode]);
    canvas.setAttribute(
      'aria-label',
      modes[mode] + ' · ' + descriptions[mode] + ' Peak hour ' + peak + ':00.',
    );
    poster(
      c,
      modes[mode] + '  ·  local time',
      start + '   —   ' + end + '    /    ' + num(dots.length) + ' prompts',
    );
    const weeks = 1 + (weekStart(b) - weekStart(a)) / 7,
      days = b - a + 1;
    const count = [weeks, days, names.length, days, 7][mode];
    const step = 194 / count;
    for (let i = 0; i < 24; i++) {
      const [x, y] = point(i, 24, 280);
      c.fillStyle = i % 3 ? '#656660' : '#1b1b19';
      c.font = (i % 3 ? '13' : '18') + 'px "JetBrains Mono", monospace';
      c.fillText(String(i).padStart(2, '0'), x, y);
      const [sx, sy] = point(i, 24, 252);
      c.strokeStyle = '#d1d2cd';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(sx * 0.26, sy * 0.26);
      c.lineTo(sx, sy);
      c.stroke();
    }
    for (let i = 0; i < Math.min(96, count); i++)
      ring(c, 59 + ((i + 0.5) * 194) / Math.min(96, count), '#dbdcd7', mode === 0 ? 2 : 1);
    if (mode === 1) {
      c.beginPath();
      for (let j = 0; j <= Math.min(days, 366) * 100; j++) {
        const f = j / (Math.min(days, 366) * 100);
        c.lineTo(...point(f * days, 1, 59 + 194 * f));
      }
      c.strokeStyle = '#bbbcb7';
      c.stroke();
    }
    if (mode === 2 || mode === 4) {
      const bins = new Map<number, number[]>();
      for (const d of dots) {
        const index = (mode === 2 ? d.person : d.weekday) * 96 + Math.floor(d.time * 96);
        const row = bins.get(index) ?? names.map(() => 0);
        row[d.person]++;
        bins.set(index, row);
      }
      const peak = maximum([...bins.values()].map((v) => v.reduce((sum, n) => sum + n, 0)));
      for (const [index, row] of bins) {
        const t = tau * ((index % 96) / 96 - 0.25);
        let r = 59 + step * Math.floor(index / 96);
        for (const [i, n] of row.entries())
          if (n) {
            const width = (n / peak) * step * 0.94;
            ring(c, r + width / 2, tint(names[i]), Math.max(1.5, width), t, t + tau / 101);
            r += width;
          }
      }
    } else
      for (const [i, d] of dots.entries()) {
        const f =
          mode === 0
            ? (weekStart(d.day) - weekStart(a)) / 7 + 0.5
            : d.day - a + (mode === 1 ? d.time : (i * 0.618034) % 1);
        const r = 59 + step * f,
          t = (d.time - 0.25) * tau;
        c.fillStyle = tint(names[d.person]);
        if (mode === 3) {
          c.beginPath();
          c.arc(...point(d.time, 1, r), dots.length > 5000 ? 1 : 1.9, 0, tau);
          c.fill();
        } else ring(c, r, c.fillStyle, Math.max(1.3, Math.min(8, step * 0.76)), t, t + 0.012);
      }
    ring(c, 256, '#777872', 1.5);
    ring(c, 47, '#4746df', 9);
    ring(c, 31, '#007f6d', 4);
    ring(c, 12, '#1b1b19', 5);
  }
  choice.onchange = paint;
  host.querySelector('button')!.onclick = () => saveCanvas(canvas, 'record');
  paint();
  void document.fonts.ready.then(() => {
    if (canvas.isConnected) paint();
  });
}

type Measures = ReturnType<typeof measures>;
function radar(canvas: HTMLCanvasElement, rows: Measures[], labels: string[]) {
  const c = canvas.getContext('2d')!;
  const indices = rows[0]
    .slice(0, 8)
    .map((_, i) => i)
    .filter((i) => rows.every((r) => r[i].value !== undefined));
  const n = indices.length;
  poster(c, 'Workflow fingerprint', 'Percentages to 100%   /   Other axes relative to pair');
  const polygon = (radii: number[], color: string, fill = false) => {
    c.beginPath();
    radii.forEach((r, i) => c.lineTo(...point(i, n, r)));
    c.closePath();
    c.strokeStyle = color;
    c.lineWidth = fill ? 3 : 1.5;
    if (fill) {
      c.fillStyle = color + '33';
      c.fill();
    }
    c.stroke();
  };
  for (let j = 1; j <= 4; j++)
    polygon(
      indices.map(() => j * 42),
      '#cccdc8',
    );
  indices.forEach((idx, j) => {
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(...point(j, n, 168));
    c.stroke();
    const [x, y] = point(j, n, 230);
    c.fillStyle = '#1b1b19';
    c.font = '19px "Space Grotesk",sans-serif';
    const words = rows[0][idx].label.split(' ');
    c.fillText(words[0], x, y - 11, 120);
    c.fillText(words.slice(1).join(' '), x, y + 11, 115);
  });
  rows.forEach((row, k) => {
    polygon(
      indices.map((idx) => {
        const limit = row[idx].unit === '%' ? 1 : maximum(rows.map((r) => r[idx].value!)) || 1;
        return 168 * Math.min(1, row[idx].value! / limit);
      }),
      palette[k],
      true,
    );
    c.fillStyle = palette[k];
    c.font = '16px "JetBrains Mono",monospace';
    c.fillText(labels[k], (k - 0.5) * 285, 281, 265);
  });
}

export function comparison(host: HTMLElement, data: ClockworkExport, fingerprint: boolean) {
  const projects = data.projects;
  const dates = [
    ...new Set(projects.flatMap((p) => (p.daily ?? []).filter((d) => d.minutes > 0).map((d) => d.date))),
  ].sort();
  const providers = [...groups(projects, assistant)];
  const modes: string[] = [];
  if (fingerprint && providers.length === 2) modes.push('Assistants');
  if (dates.length >= 2) modes.push('First vs latest active days', 'Custom dates');
  if (!modes.length) {
    host.innerHTML = note(
      'Select a range with at least two active days' + (fingerprint ? ' or two assistants' : '') + '.',
    );
    return;
  }
  const size = Math.min(30, Math.floor(dates.length / 2));
  host.innerHTML =
    '<div class="ex-controls">' +
    select('Compare', modes) +
    '</div><div class="ex-dates"></div><div class="ex-results"></div>';
  const choice = host.querySelector('select')!,
    controls = host.querySelector<HTMLElement>('.ex-dates')!,
    results = host.querySelector<HTMLElement>('.ex-results')!;
  const defaults = [dates[0], dates[size - 1], dates[dates.length - size], dates.at(-1)];
  function setMode() {
    const mode = modes[choice.selectedIndex];
    const custom = mode === 'Custom dates';
    controls.innerHTML = custom
      ? ['Then from', 'Through', 'Now from', 'Through']
          .map(
            (s, i) =>
              `<label>${s}<input aria-label="${i === 1 ? 'Then through' : i === 3 ? 'Now through' : s}" type="date" min="${esc(dates[0])}" max="${esc(dates.at(-1))}" value="${esc(defaults[i])}"></label>`,
          )
          .join('')
      : '';
    function compare() {
      let labels: string[], rows: Measures[];
      const same = mode === 'Assistants';
      if (same) {
        labels = providers.map(([name]) => name);
        rows = providers.map(([, ps]) => measures(ps));
      } else {
        const bounds = custom
          ? [...controls.querySelectorAll('input')].map((i) => (i.validity.valid ? i.value : ''))
          : defaults;
        if (bounds.some((d) => !d) || bounds[0]! > bounds[1]! || bounds[2]! > bounds[3]!) {
          results.innerHTML = note('Choose valid date ranges within the selected history.');
          return;
        }
        const slices = [0, 2].map((i) =>
          filterExport(data, { startDate: bounds[i]!, endDate: bounds[i + 1]! }),
        );
        if (slices.some((s) => !s.projects.some((p) => p.totals.minutes > 0))) {
          results.innerHTML = note('Choose two periods with logged time.');
          return;
        }
        labels = ['Then', 'Now'];
        rows = slices.map((s) => measures(s.projects));
      }
      const chart =
        fingerprint &&
        rows[0].slice(0, 8).filter((r, i) => r.value !== undefined && rows[1][i].value !== undefined)
          .length >= 3;
      const table =
        `<table><thead><tr><th>Measure</th>${labels.map((l) => '<th>' + esc(l) + '</th>').join('')}</tr></thead><tbody>` +
        rows[0]
          .map((r, i) => {
            const a = r.value,
              b = rows[1][i].value;
            if ((a === undefined && b === undefined) || (fingerprint && i >= 8)) return '';
            return `<tr><td>${esc(r.label)}</td><td>${value(a, r.unit)}</td><td>${value(b, r.unit)}</td></tr>`;
          })
          .join('') +
        '</tbody></table>';
      results.innerHTML =
        (!custom && !same
          ? note(
              size +
                ' active days each · ' +
                defaults.slice(0, 2).join(' – ') +
                ' vs ' +
                defaults.slice(2).join(' – ') +
                ' UTC',
            )
          : '') +
        (chart
          ? '<div class="ex-pair ex-art"><div>' +
            canvasMarkup('Radar chart of the measures listed alongside') +
            '</div><div>' +
            legend(labels) +
            table +
            '<button type="button" class="btn ghost">Save PNG</button></div></div>'
          : table) +
        note(
          (chart ? 'Percentages use a 100% scale. Other axes use the higher value in each pair. ' : '') +
            'Overlap is the share of unique session time with several tracks. Night runs from 23:00 to 05:00 local time. Daily measures use UTC.',
        );
      if (chart) {
        const canvas = results.querySelector('canvas')!;
        radar(canvas, rows, labels);
        results.querySelector('button')!.onclick = () => saveCanvas(canvas, 'fingerprint');
      }
    }
    controls.onchange = compare;
    compare();
  }
  choice.onchange = setMode;
  setMode();
}
