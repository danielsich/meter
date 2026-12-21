import { chooseOption, enhanceChoices } from './explore-controls.ts';
import { trend } from './explore-trend.ts';
import type { DailyEntry, Reports, Edits } from './clockwork.ts';
import { assistant, groups, projectKey, projectNames, type Project } from './explore-data.ts';
import {
  digits,
  esc,
  facts,
  formatTokens,
  legend,
  maximum,
  note,
  num,
  palette,
  select,
  value,
} from './explore-ui.ts';
import { reportMetrics, retryMetrics, projectDays, type ReportKey } from './report-data.ts';
import { sumUsage } from './usage.ts';

type Metric = ReturnType<typeof reportMetrics>;
type Plot<T> = [string, (v: number) => string, [string, (day: T) => number | undefined, string?][]];
const sec = (n: number) => digits(n) + 's';
const pct = (n: number) => value(n, '%');
const tokens = (n?: number) => (n == null ? '—' : formatTokens(Math.round(n)));
const plots: Record<ReportKey, Plot<Metric>[]> = {
  files: [
    [
      'Line changes',
      num,
      [
        ['Added', (d) => d.files?.added, palette[1]],
        ['Deleted', (d) => d.files?.deleted, palette[2]],
      ],
    ],
    [
      'Activity',
      num,
      [
        ['Edits', (d) => d.files?.edits],
        ['Files touched', (d) => d.files?.distinct],
      ],
    ],
  ],
  context: [
    [
      'Context size',
      tokens,
      [
        ['Peak tokens', (d) => d.context?.peak],
        ['Mean tokens', (d) => d.context?.mean],
      ],
    ],
    [
      'Window use',
      pct,
      [
        ['Peak use', (d) => d.context?.peakUse],
        ['Mean use', (d) => d.context?.meanUse],
      ],
    ],
    [
      'Compactions',
      num,
      [
        ['Auto', (d) => d.context?.auto],
        ['Manual', (d) => d.context?.manual],
        ['Unknown', (d) => d.context?.unknown],
      ],
    ],
  ],
  latency: [
    [
      'Average',
      sec,
      [
        ['Turn', (d) => d.latency?.turn.mean],
        ['First response', (d) => d.latency?.first.mean],
      ],
    ],
    [
      'Turn',
      sec,
      [
        ['Median', (d) => d.latency?.turn.p50],
        ['p90', (d) => d.latency?.turn.p90],
      ],
    ],
    [
      'First response',
      sec,
      [
        ['Median', (d) => d.latency?.first.p50],
        ['p90', (d) => d.latency?.first.p90],
      ],
    ],
    [
      'Longest',
      sec,
      [
        ['Turn', (d) => d.latency?.turn.max],
        ['First response', (d) => d.latency?.first.max],
      ],
    ],
  ],
  agents: [
    [
      'Activity',
      num,
      [
        ['Spawns', (d) => d.agents?.spawns],
        ['Runs', (d) => d.agents?.runs],
        ['Nested', (d) => d.agents?.nested],
        ['Errors', (d) => d.agents?.errors],
      ],
    ],
    ['Tokens', tokens, [['Agent tokens', (d) => d.agents?.tokens]]],
    ['Depth', num, [['Max depth', (d) => d.agents?.depth]]],
  ],
};

function dayChart<T extends { date: string }>(
  host: HTMLElement,
  days: T[],
  plots: Plot<T>[],
  detail?: (day: T) => string,
) {
  if (!days.length) return;
  const tabs = plots
    .map(([label, format, fields]) => ({
      label,
      format,
      series: fields
        .map(([name, get, color], i) => ({ name, values: days.map(get), color: color ?? palette[i] }))
        .filter((s) => s.values.some((v) => v != null && v > 0)),
    }))
    .filter((tab) => tab.series.length);
  if (days.length === 1) {
    host.innerHTML = note('Recorded on ' + days[0].date + ' UTC. ' + (detail?.(days[0]) ?? ''));
    return;
  }
  if (!tabs.length) return;
  host.innerHTML =
    '<div class="ex-tabs">' +
    (tabs.length === 1
      ? '<b>' + esc(tabs[0].label) + '</b>'
      : '<div class="ex-segments" role="group" aria-label="Daily measure">' +
        tabs.map((t) => '<button type="button">' + esc(t.label) + '</button>').join('') +
        '</div>') +
    '</div><div class="ex-series"></div>';
  const buttons = host.querySelectorAll('button');
  let selected = days.length - 1;
  function show(index: number) {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
    const { series, format } = tabs[index];
    if (series.every((s) => s.values[selected] == null))
      selected = days.findIndex((_, i) => series.some((s) => s.values[i] != null));
    trend(
      host.querySelector('.ex-series')!,
      days.map((d) => d.date),
      series,
      format,
      {
        percent: format === pct,
        selected,
        onInspect: (i) => {
          selected = i;
        },
        detail: (i) => detail?.(days[i]) ?? '',
      },
    );
  }
  buttons.forEach((b, i) => (b.onclick = () => show(i)));
  show(0);
}

function dayExtra(day: Metric, key: ReportKey) {
  if (key === 'context' && day.context) {
    const c = day.context;
    return [
      num(c.responses) + ' responses',
      c.compactions ? num(c.compactions) + ' compactions' : '',
      c.window ? 'Window ' + tokens(c.window) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }
  if (key === 'files' && day.files) return num(day.files.edits) + ' edits';
  if (key === 'latency' && day.latency)
    return num(day.latency.turn.count) + ' turns · ' + num(day.latency.first.count) + ' first responses';
  if (key === 'agents' && day.agents)
    return day.agents.types
      .map((t) => t.type + ' · ' + num(t.runs) + ' runs · ' + tokens(t.tokens) + ' tokens')
      .join(' / ');
  return '';
}

const captions = {
  files:
    'Recorded edits are a lower bound. Shell edits may be missing, and line changes can include later reversals.',
  context: 'Main-thread responses only. Codex reports window use. Its compaction triggers are unknown.',
  latency:
    'Seconds per main-thread turn and time to first response. Turns belong to the UTC day they started.',
  agents:
    'Claude reports spawns and subagent logs separately. Token counts are already included in usage. The export has no parent links.',
};

type FileEntry = Edits & { path: string };
export function extensions(list: FileEntry[]) {
  const map = new Map<string, Edits>();
  for (const row of list) {
    const file = row.path.split(/[\\/]/).at(-1)!;
    const dot = file.lastIndexOf('.');
    const key = dot > 0 && dot < file.length - 1 ? file.slice(dot).toLowerCase() : 'No extension';
    const item = map.get(key) ?? { edits: 0, lines_added: 0, lines_deleted: 0 };
    item.edits += row.edits;
    item.lines_added += row.lines_added;
    item.lines_deleted += row.lines_deleted;
    map.set(key, item);
  }
  return [...map].map(([path, counts]) => ({ path, ...counts })).sort((a, b) => b.edits - a.edits);
}
function fileTable(list: FileEntry[], label: string) {
  const peak = maximum(list.map((f) => f.lines_added + f.lines_deleted)) || 1;
  return `<details ${label === 'Files' && list.length <= 12 ? 'open' : ''}><summary>${label} by edit count · ${num(list.length)}</summary>${list.map((r) => `<div class="ex-line"><span>${esc(r.path)}</span><b>${num(r.edits)} edits · +${num(r.lines_added)} / −${num(r.lines_deleted)}</b></div><div class="ex-changes"><i style="width:${(100 * r.lines_added) / peak}%"></i><i style="width:${(100 * r.lines_deleted) / peak}%"></i></div>`).join('')}</details>`;
}

function summary(metrics: ReturnType<typeof reportMetrics>, key: ReportKey) {
  const { files, context, latency, agents } = metrics;
  if (key === 'files' && files) {
    const rows: [string, string][] = [
      ['Edits', num(files.edits)],
      ['Added', '+' + num(files.added)],
      ['Deleted', '−' + num(files.deleted)],
      ['Net lines', num(files.added - files.deleted)],
    ];
    if (files.distinct != null) rows.unshift(['Files', num(files.distinct)]);
    return facts(rows);
  }
  if (key === 'context' && context) {
    const c = context;
    const rows: [string, string][] = [
      ['Responses', num(c.responses)],
      ['Mean tokens', tokens(c.mean)],
      ['Peak tokens', tokens(c.peak)],
    ];
    if (c.window != null) rows.push(['Largest window', tokens(c.window)]);
    if (c.meanUse != null) rows.push(['Mean window use', value(c.meanUse, '%')]);
    if (c.peakUse != null) rows.push(['Peak window use', value(c.peakUse, '%')]);
    const triggers = [c.auto, c.manual, c.unknown];
    const breakdown = c.compactions
      ? '<div class="ex-compactions"><b>' +
        num(c.compactions) +
        ' compactions</b>' +
        '<div>' +
        triggers.map((n, i) => `<i style="flex:${n};background:${palette[i]}"></i>`).join('') +
        '</div>' +
        legend(['Auto', 'Manual', 'Unknown'].map((s, i) => s + ' ' + num(triggers[i]))) +
        '</div>'
      : note('No compactions recorded.');
    return facts(rows) + breakdown;
  }
  if (key === 'latency' && latency) {
    const { turn, first } = latency;
    return (
      facts([
        ['Recorded turns', num(turn.count)],
        ['First responses', num(first.count)],
      ]) +
      '<table><thead><tr><th>Seconds</th><th>Turn</th><th>First response</th></tr></thead><tbody>' +
      (['p50', 'p90', 'mean', 'max'] as const)
        .filter((k) => turn[k] != null || first[k] != null)
        .map((k) => `<tr><td>${k}</td><td>${value(turn[k], 's')}</td><td>${value(first[k], 's')}</td></tr>`)
        .join('') +
      '</tbody></table>'
    );
  }
  if (key === 'agents' && agents) {
    return (
      facts([
        ['Spawns', num(agents.spawns)],
        ['Nested', num(agents.nested)],
        ['Max depth', num(agents.depth ?? 0)],
        ['Errors', num(agents.errors)],
        ['Runs', num(agents.runs)],
        ['Tokens', formatTokens(agents.tokens)],
      ]) +
      agents.types
        .map(
          (t) =>
            `<div class="ex-line"><span>${esc(t.type)}</span><b>${num(t.spawns)} spawns · ${num(t.errors)} errors · ${num(t.runs)} runs · ${formatTokens(t.tokens)} tokens</b></div>`,
        )
        .join('')
    );
  }
  return '';
}

export function reportSummary(p: Project, key: ReportKey, days: DailyEntry[]) {
  return summary(reportMetrics([{ ...p, daily: days }]), key) + reportDetails(p, key);
}
function reportDetails(p: Project, key: ReportKey) {
  if (key === 'files') {
    const list = p.files?.by_file;
    return list?.length
      ? fileTable(extensions(list), 'Extensions') + fileTable(list, 'Files')
      : note(
          p.files
            ? 'No file breakdown in this track.'
            : 'Choose All time to see individual files. Clockwork exports paths only at project level.',
        );
  }
  if (key === 'latency' && !p.latency)
    return note(
      'Choose All time for project percentiles. Daily quantiles cannot be combined into an exact range percentile. Means use rounded daily values.',
    );
  return '';
}

export function reports(host: HTMLElement, projects: Project[], key: ReportKey, exact: Reports = {}) {
  const name = projectNames(projects);
  const options = projects.filter(
    (p) =>
      (p[key] || p.daily?.some((d) => d[key])) &&
      (key !== 'agents' || p.agents?.spawns != null || p.daily?.some((d) => d.agents?.spawns != null)),
  );
  if (!options.length) {
    host.innerHTML =
      summary(reportMetrics([], exact), key) ||
      note(key === 'agents' ? 'Subagent reports require Claude data.' : 'No matching reports on this track.');
    return;
  }
  const projectsByName = [...groups(options, projectKey).values()].sort((a, b) =>
    name(a[0]).localeCompare(name(b[0])),
  );
  const scopes = [
    { label: 'All projects', tracks: options },
    ...projectsByName.flatMap((tracks) => {
      const project = name(tracks[0]);
      const singles = tracks.map((p) => ({ label: project + ' · ' + assistant(p), tracks: [p] }));
      return tracks.length > 1 ? [{ label: project, tracks }, ...singles] : singles;
    }),
  ];
  host.innerHTML =
    '<div class="ex-controls">' +
    select(
      'Project',
      scopes.map((s) => s.label),
    ) +
    '<button type="button" class="ex-reset" hidden>All projects</button></div><div class="ex-report"></div>';
  const track = host.querySelector('select')!;
  const reset = host.querySelector<HTMLButtonElement>('.ex-reset')!;
  const body = host.querySelector<HTMLElement>('.ex-report')!;
  reset.onclick = () => chooseOption(track, 0);

  const byTrack = new Map<Project, number>();
  const byProject = new Map<string, number>();
  scopes.forEach(({ tracks }, i) => {
    if (!i) return;
    const project = projectKey(tracks[0]);
    if (!byProject.has(project)) byProject.set(project, i);
    if (tracks.length === 1) byTrack.set(tracks[0], i);
  });
  const score = (m: Metric) =>
    ({
      files: m.files?.edits,
      context: m.context?.peak,
      latency: m.latency?.turn.mean,
      agents: m.agents?.tokens,
    })[key];
  const title = {
    files: 'Edits',
    context: 'Peak context',
    latency: 'Mean turn duration',
    agents: 'Subagent tokens',
  }[key];
  function ranking(rows: Project[][], group: string) {
    const scores = rows
      .map((tracks) => {
        const index = tracks.length === 1 ? byTrack.get(tracks[0])! : byProject.get(projectKey(tracks[0]))!;
        const n = score(reportMetrics(tracks));
        return { index, n, label: scopes[index].label };
      })
      .sort((a, b) => (b.n ?? -1) - (a.n ?? -1));
    const max = scores[0]?.n || 1;
    return (
      '<h4>' +
      title +
      ' by ' +
      group +
      '</h4><div class="ex-scores">' +
      scores
        .map(
          ({ index, n, label }) =>
            `<button type="button" class="ex-rank" data-track="${index}" style="--share:${(100 * (n ?? 0)) / max}%"><span>${esc(label)}</span><b>${n == null ? '—' : key === 'latency' ? sec(n) : key === 'files' ? num(n) : tokens(n)} ›</b></button>`,
        )
        .join('') +
      '</div>'
    );
  }
  function render() {
    const all = track.selectedIndex === 0;
    const { tracks } = scopes[track.selectedIndex];
    reset.hidden = all;
    const m = reportMetrics(tracks, all ? exact : {});
    const days = [...projectDays(tracks)]
      .filter(([, d]) => d[key])
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, d]) => ({ date, ...d }));
    if (
      key === 'files' &&
      m.files &&
      !(m.files.edits || m.files.added || m.files.deleted || m.files.distinct)
    ) {
      body.innerHTML =
        note(
          'No file edits recorded ' +
            (all
              ? 'in this period. Try a wider date range.'
              : 'for this selection. Choose All projects to compare activity.'),
        ) + note(captions.files);
      return;
    }
    const p = tracks.length === 1 ? tracks[0] : undefined;
    const list = key === 'files' ? tracks.flatMap((p) => p.files?.by_file ?? []) : [];
    let extra = '';
    if (p) extra = reportDetails(p, key);
    else if (key === 'files' && list.length) extra = fileTable(extensions(list), 'Extensions');
    else if (key === 'files' && tracks.every((p) => !p.files))
      extra = note('Choose All time to see files by extension.');
    else if (key === 'latency' && m.latency?.turn.p50 == null)
      extra = note('Percentiles require a single distribution. Means use rounded source values.');
    const ranks =
      all && options.length > 1
        ? ranking(projectsByName, 'project')
        : !all && tracks.length > 1
          ? ranking(
              tracks.map((p) => [p]),
              'assistant',
            )
          : '';
    body.innerHTML = summary(m, key) + '<div class="ex-days"></div>' + ranks + extra + note(captions[key]);
    dayChart(body.querySelector('.ex-days')!, days, plots[key], (day) => dayExtra(day, key));
    body
      .querySelectorAll<HTMLButtonElement>('[data-track]')
      .forEach((b) => (b.onclick = () => chooseOption(track, Number(b.dataset.track))));
  }
  track.onchange = render;
  render();
}

export function retryView(host: HTMLElement, projects: Project[]) {
  const name = projectNames(projects);
  const tracks = projects.filter((p) => p.tools?.retries != null);
  if (!tracks.length) {
    host.innerHTML = note('No retry counts here. Clockwork 0.6 reports retries for Claude calls only.');
    return;
  }
  host.innerHTML =
    '<div class="ex-controls">' +
    select('Track', ['All projects', ...tracks.map((p) => name(p) + ' · ' + assistant(p))]) +
    '<div class="ex-tools"></div></div><div class="ex-report"></div>';
  const track = host.querySelector('select')!,
    body = host.querySelector<HTMLElement>('.ex-report')!;
  function selectTrack() {
    const chosen = track.selectedIndex ? [tracks[track.selectedIndex - 1]] : tracks;
    const tools = (sumUsage(chosen).tools?.by_tool ?? [])
      .filter((t) => t.retries != null && t.calls > 0)
      .sort((a, b) => b.retries! - a.retries!);
    const target = host.querySelector<HTMLElement>('.ex-tools')!;
    target.innerHTML = select('Tool', ['All tools', ...tools.map((t) => t.tool)]);
    enhanceChoices(target);
    const tool = target.querySelector('select')!;
    function render() {
      const selected = tools[tool.selectedIndex - 1]?.tool;
      const total = retryMetrics(chosen, selected)!;
      const days = [
        ...groups(
          chosen.flatMap((p) => p.daily ?? []),
          (d) => d.date,
        ),
      ]
        .sort(([a], [b]) => a.localeCompare(b))
        .flatMap(([date, list]) => {
          const row = retryMetrics(list, selected);
          return row ? [{ date, ...row }] : [];
        });
      body.innerHTML =
        facts([
          ['Reported calls', num(total.calls)],
          ['Flagged errors', value(total.errors)],
          ['Retries', num(total.retries)],
          ['Retry share', value(total.rate, '%')],
        ]) +
        note(
          'A retry is a call to the same tool immediately after a flagged error in one Claude log. The count includes repeats after declined calls. It does not show whether a retry succeeded.',
        ) +
        '<div class="ex-days"></div>' +
        (selected === undefined
          ? '<h4>Retries by tool</h4>' +
            tools
              .map(
                (t, i) =>
                  `<button type="button" class="ex-rank" data-tool="${i + 1}" style="--share:${(100 * t.retries!) / (tools[0].retries || 1)}%"><span>${esc(t.tool)}</span><b>${num(t.retries!)} / ${num(t.calls)} · ${pct(t.retries! / t.calls)}</b></button>`,
              )
              .join('')
          : '');
      dayChart(body.querySelector('.ex-days')!, days, [
        [
          'Calls',
          num,
          [
            ['Flagged errors', (r) => r.errors],
            ['Retries', (r) => r.retries],
          ],
        ],
        ['Retry share', pct, [['Retry share', (r) => r.rate]]],
      ]);
      body
        .querySelectorAll<HTMLButtonElement>('[data-tool]')
        .forEach((button) => (button.onclick = () => chooseOption(tool, Number(button.dataset.tool))));
    }
    tool.onchange = render;
    render();
  }
  track.onchange = selectTrack;
  selectTrack();
}
