import { calendar, chooseOption } from './explore-controls';
import { activityTimes } from './clockwork.ts';
import {
  assistant,
  autonomy,
  concurrency,
  groups,
  localDay,
  median,
  ordered,
  periodGrid,
  projectNames,
  sessions,
  splitEvents,
  switches,
  type Edge,
  type Project,
} from './explore-data.ts';
import {
  clock,
  digits,
  duration,
  esc,
  facts,
  histogram,
  legend,
  maximum,
  note,
  num,
  select,
  shortDate,
  tint,
} from './explore-ui.ts';

export function multitrack(host: HTMLElement, projects: Project[], gap: number) {
  const name = projectNames(projects);
  const dates = new Map<string, number>();
  const full = projects.every((p) => p[activityTimes] && p.prompts);
  const tracks = projects.map((p) => {
    const stream = full ? splitEvents(p) : undefined;
    const times =
      stream?.times ?? (p.sessions ?? []).flatMap((s) => [s.start, s.end]).filter(Number.isFinite);
    const days = groups(times, localDay);
    for (const [date, list] of days) dates.set(date, (dates.get(date) ?? 0) + list.length);
    return { p, days, stream };
  });
  const days = [...dates.keys()].sort().reverse();
  if (!days.length) {
    host.innerHTML = note('Open an export with session detail to see tracks.');
    return;
  }
  const busy = [...dates].sort((a, b) => b[1] - a[1])[0][0];
  const detailed = tracks.every((t) => t.stream);
  host.innerHTML =
    `<div class="ex-controls"><div class="ex-day"></div>
    ${detailed ? `<label>Idle gap <output></output><input type="range" min="1" max="${Math.max(60, gap)}" value="${gap}" aria-label="Idle threshold in minutes"></label>` : ''}</div>
    <div class="ex-lanes"></div>
    <div class="ex-controls"><button type="button" class="btn ghost">Play</button>
    <label class="ex-grow"><output></output><input type="range" min="0" aria-label="Replay time"></label></div>
    <div class="ex-read"></div>` +
    note(
      detailed
        ? 'Tall black marks are your prompts. Short marks show other activity, including tool results. Shading groups records by idle gap within the day. Overlap counts simultaneous spans once.'
        : 'Showing session spans. A raw Clockwork 0.4+ export adds individual activity marks and an adjustable idle gap.',
    );
  let date = busy;
  const idle = host.querySelector<HTMLInputElement>('.ex-controls:first-child input');
  const lanes = host.querySelector<HTMLElement>('.ex-lanes')!;
  const slider = host.querySelector<HTMLInputElement>('.ex-grow input')!;
  const button = host.querySelector('button')!;
  const reading = host.querySelector<HTMLElement>('.ex-read')!;
  let frame = 0;
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    button.textContent = 'Play';
  }
  function render() {
    stop();
    const start = new Date(date + 'T00:00:00');
    const lo = start.getTime() / 1000,
      hi = start.setDate(start.getDate() + 1) / 1000;
    const within = (t: number) => t >= lo && t < hi;
    const threshold = idle?.valueAsNumber ?? gap;
    if (idle) host.querySelector('output')!.textContent = threshold + 'm';
    const rows = tracks
      .map(({ p, days, stream }) => {
        const times = days.get(date) ?? [];
        const spans = detailed
          ? sessions(times, threshold)
          : (p.sessions ?? [])
              .filter((s) => s.end >= lo && s.start < hi)
              .map((s) => ({ start: Math.max(lo, s.start), end: Math.min(hi, s.end) }));
        const human = (stream?.human ?? p.prompts ?? []).filter(within);
        return { p, spans, human, other: stream?.other.filter(within) ?? [] };
      })
      .filter((row) => row.spans.length)
      .sort((a, b) => a.spans[0].start - b.spans[0].start);
    const spans = rows.flatMap((r) => r.spans);
    if (!spans.length) return;
    const left = Math.max(lo, Math.floor(spans.reduce((n, s) => Math.min(n, s.start), hi) / 900) * 900 - 300);
    const right = Math.min(hi, Math.ceil(maximum(spans.map((s) => s.end)) / 900) * 900 + 300);
    const x = (t: number) => (100 * (t - left)) / (right - left);
    const { overlap, sum } = concurrency(spans);
    const ticks = Array.from({ length: 5 }, (_, i) => clock(left + ((right - left) * i) / 4));
    lanes.innerHTML =
      '<div></div><div class="ex-axis">' +
      ticks.map((t) => '<span>' + t + '</span>').join('') +
      '</div>' +
      rows
        .map(({ p, spans, human, other }) => {
          const color = tint(assistant(p));
          const marks = (list: number[], h: number) =>
            `<path stroke="${h === 16 ? '#151519' : color}" stroke-width="${h === 16 ? 2 : 1.4}" vector-effect="non-scaling-stroke" d="${list.map((t) => 'M' + x(t).toFixed(3) + ' ' + (20 - h) + 'v' + 2 * h).join('')}"/>`;
          const detail = p.prompts ? num(human.length) + ' prompts' : spans.length + ' spans';
          return `<div class="ex-track">${esc(name(p))}<small style="color:${color}">${esc(assistant(p))} · ${detail}</small></div>
          <div class="ex-roll"><svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
          ${spans.map((s) => `<rect x="${x(s.start)}" width="${Math.max(0.35, x(s.end) - x(s.start))}" height="40" fill="${color}" opacity=".21"/>`).join('')}
          ${marks(other, 7)}${marks(human, 16)}</svg></div>`;
        })
        .join('');
    slider.max = String(right - left);
    slider.value = slider.max;
    const human = rows.flatMap((r) => r.human).sort(ordered),
      other = rows.flatMap((r) => r.other).sort(ordered);
    function seek() {
      const t = left + slider.valueAsNumber;
      lanes.style.setProperty('--pos', x(t) + '%');
      host.querySelector('.ex-grow output')!.textContent = clock(t);
      slider.setAttribute('aria-valuetext', clock(t));
      const count = (a: number[]) => {
        let i = 0,
          j = a.length;
        while (i < j) {
          const mid = (i + j) >> 1;
          if (a[mid] <= t) i = mid + 1;
          else j = mid;
        }
        return num(i);
      };
      reading.textContent =
        (detailed ? count(human) + ' prompts · ' + count(other) + ' other records so far  /  ' : '') +
        'Full day · ' +
        spans.length +
        ' spans · ' +
        duration(sum / 60) +
        ' summed · ' +
        duration(overlap / 60) +
        ' overlap';
    }
    slider.oninput = () => {
      stop();
      seek();
    };
    button.onclick = () => {
      if (frame) {
        stop();
        return;
      }
      if (slider.value === slider.max) slider.value = '0';
      const begin = performance.now(),
        initial = slider.valueAsNumber;
      button.textContent = 'Pause';
      function tick(now: number) {
        if (!slider.isConnected || slider.closest('[hidden]')) {
          stop();
          return;
        }
        slider.value = String(initial + ((now - begin) / 16000) * (right - left));
        seek();
        if (slider.value === slider.max) stop();
        else frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    };
    seek();
  }
  if (idle) idle.oninput = render;
  calendar(host.querySelector('.ex-day')!, dates, busy, (day) => {
    date = day;
    render();
  });
}

export function autonomyView(host: HTMLElement, projects: Project[], gap: number) {
  const data = autonomy(projects, gap);
  if (!data.runs.length) {
    host.innerHTML = note(
      'This view needs raw activity and human prompt timestamps from Clockwork 0.4+ in this range.',
    );
    return;
  }
  const best = data.runs.reduce((a, b) => (a.count > b.count ? a : b));
  const delays = data.runs.flatMap((r) => (r.next === undefined ? [] : [(r.next - r.time) / 60]));
  const cuts = [1, 3, 5, 10, 20, Infinity];
  const bins = cuts.map((max, i): [string, number] => [
    i === 0 ? '<1m' : i === 5 ? '20m+' : cuts[i - 1] + '–' + max + 'm',
    delays.filter((n) => n >= (cuts[i - 1] ?? 0) && n < max).length,
  ]);
  const grid = periodGrid(data.runs.map((r) => new Date(r.time * 1000).toISOString().slice(0, 10)));
  const by = groups(data.runs, (r) => assistant(r.project));
  host.innerHTML =
    facts([
      ['Most records after one prompt', num(best.count)],
      ['One prompt + activity', data.singles + ' / ' + data.total + ' sessions'],
      ['Median prompt gap', delays.length ? duration(median(delays)!) : '—'],
    ]) +
    note(
      [
        best.project.name,
        assistant(best.project),
        localDay(best.time),
        clock(best.time),
        best.next !== undefined
          ? 'Next prompt after ' + duration((best.next - best.time) / 60)
          : 'Last record after ' + duration((best.last - best.time) / 60),
      ].join(' · '),
    ) +
    '<div class="ex-pair"><div><h4>Time to next prompt · count</h4>' +
    (delays.length ? histogram(bins) : note('No prompt pairs in these sessions.')) +
    '</div>' +
    '<div><h4>Other records per prompt · ' +
    (grid.step === 7 ? 'weekly' : grid.step + ' days') +
    '</h4>' +
    [...by]
      .map(([key, runs]) => {
        const buckets = groups(runs, (r) =>
          String(grid.index(new Date(r.time * 1000).toISOString().slice(0, 10))),
        );
        const values = grid.labels.map((_, i) => {
          const a = buckets.get(String(i)) ?? [];
          return a.reduce((s, r) => s + r.count, 0) / (a.length || 1);
        });
        const peak = maximum(values) || 1;
        return `<div class="ex-read">${esc(key)} · ${digits(runs.reduce((n, r) => n + r.count, 0) / runs.length)} avg · ${digits(maximum(values))} peak</div>
      <div class="ex-spark">${values.map((n, i) => `<i title="${grid.labels[i]} · ${digits(n)}" style="height:${(100 * n) / peak}%;background:${tint(key)}"></i>`).join('')}</div>`;
      })
      .join('') +
    `<div class="ex-axis"><span>${shortDate(grid.labels[0])}</span><span>${shortDate(grid.labels.at(-1)!)}</span></div></div></div>` +
    note(
      'Other records include tool results. Each run ends at the next prompt or the session boundary on that track. Gaps do not measure uninterrupted work.',
    );
}

// Weighted two-column ribbons. Render only the top links, with a selector for
// every source so even a small project's links can be inspected.
export function network(host: HTMLElement, projects: Project[], gap: number, tools: boolean) {
  const label = projectNames(projects);
  let edges: Edge[] = [];
  let summary = '';
  if (tools) {
    edges = projects.flatMap((p) =>
      (p.tools?.by_tool ?? [])
        .filter((t) => t.calls)
        .map((t) => ({
          from: label(p) + ' · ' + assistant(p),
          to: t.tool,
          count: t.calls,
          errors: t.errors,
          retries: t.retries,
          provider: assistant(p),
        })),
    );
  } else {
    const s = switches(projects, gap);
    edges = s.edges;
    summary =
      facts([
        ['Project changes', s.changes],
        ['Assistant changes in project', s.handoffs],
        ['Returns within 10m', s.returns],
      ]) +
      note(
        'Longest project run · ' +
          s.longest +
          ' prompts on ' +
          s.longestProject +
          (s.peak ? '  /  Most switches · ' + s.peak[1] + ' on ' + s.peak[0] : ''),
      );
  }
  if (!edges.length) {
    host.innerHTML =
      summary +
      note(
        tools
          ? 'No tool calls here. Export with --tools and choose All sessions.'
          : 'No track changes between nearby prompts in this range.',
      );
    return;
  }
  const sources = [...new Set(edges.map((e) => e.from))],
    targets = [...new Set(edges.map((e) => e.to))];
  host.innerHTML =
    summary +
    '<div class="ex-controls">' +
    select('From', ['All tracks', ...sources]) +
    select('To', [tools ? 'All tools' : 'All tracks', ...targets]) +
    '</div><div class="ex-network"></div>' +
    note(
      tools
        ? 'Ribbon width and node height show calls. Claude flags include declined calls. Codex errors are unknown, and exec combines many actions.'
        : 'Ribbons follow consecutive prompts on different tracks within ' +
            gap +
            ' minutes on the same local day. A change does not establish a task handoff.',
    );
  const [a, b] = host.querySelectorAll('select');
  const plot = host.querySelector<HTMLElement>('.ex-network')!;
  function render() {
    const links = edges
      .filter(
        (e) =>
          (!a.selectedIndex || e.from === sources[a.selectedIndex - 1]) &&
          (!b.selectedIndex || e.to === targets[b.selectedIndex - 1]),
      )
      .sort((x, y) => y.count - x.count);
    if (!links.length) {
      plot.innerHTML = note('No links for this pair.');
      return;
    }
    const visible = links.slice(0, 12);
    const left = groups(visible, (e) => e.from),
      right = groups(visible, (e) => e.to);
    const n = Math.max(left.size, right.size);
    const height = Math.max(140, n * 48);
    const total = visible.reduce((s, e) => s + e.count, 0);
    const scale = (height * 0.36) / total;
    const offsets = new Map<Edge, number[]>();
    function nodes(map: Map<string, Edge[]>, end: boolean) {
      const spacing = (height - total * scale) / map.size;
      let y = spacing / 2;
      return [...map]
        .map(([name, list]) => {
          const count = list.reduce((s, e) => s + e.count, 0);
          const mid = y + (count * scale) / 2;
          for (const e of list) {
            offsets.set(e, [...(offsets.get(e) ?? []), y + (e.count * scale) / 2]);
            y += e.count * scale;
          }
          y += spacing;
          return `<button type="button" title="${esc(name)}" style="top:${mid}px;--size:${Math.max(3, count * scale)}px" data-side="${Number(end)}" data-index="${(end ? targets : sources).indexOf(name) + 1}"><span>${esc(name)}</span><b>${num(count)}</b></button>`;
        })
        .join('');
    }
    const l = nodes(left, false),
      r = nodes(right, true);
    plot.innerHTML =
      `<div class="ex-links" style="height:${height}px"><div>${l}</div><svg viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true">
      ${visible
        .map((e) => {
          const [u, v] = offsets.get(e)!;
          return `<path d="M0 ${u} C45 ${u} 55 ${v} 100 ${v}" fill="none" stroke="${tint(e.provider)}" opacity=".66" stroke-width="${Math.max(1, e.count * scale)}"/>`;
        })
        .join('')}</svg><div>${r}</div></div>` +
      legend(
        [...new Set(visible.map((e) => e.provider))],
        [...new Set(visible.map((e) => e.provider))].map(tint),
      ) +
      `<details><summary>${visible.length < links.length ? 'Showing top 12 · ' : ''}Inspect ${links.length} links</summary>${links.map((e) => `<div class="ex-line"><span>${esc(e.from)} → ${esc(e.to)}</span><b>${num(e.count)}${tools ? (e.errors == null ? ' · flags unknown' : ' · ' + digits((100 * e.errors) / e.count) + '% flagged') : ''}${e.retries == null ? '' : ' · ' + num(e.retries) + (e.retries === 1 ? ' retry' : ' retries')}</b></div>`).join('')}</details>`;
    plot.querySelectorAll('button').forEach(
      (button) =>
        (button.onclick = () => {
          const sel = button.dataset.side === '1' ? b : a;
          chooseOption(sel, Number(button.dataset.index));
        }),
    );
  }
  a.onchange = b.onchange = render;
  render();
}
