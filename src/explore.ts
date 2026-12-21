import { enhanceChoices } from './explore-controls';
import './explore.css';
import { activityTimes, type ClockworkExport } from './clockwork.ts';
import { autonomyView, multitrack, network } from './explore-events';
import { timelines, tokenHistory } from './explore-history';
import { comparison, records } from './explore-art';
import { note, select } from './explore-ui';
import { reports, retryView } from './explore-reports';
import { reportKeys } from './report-data';

const groups = [
  ['Sessions', [0,1,2,7]],
  ['Usage', [4,5,6,8]],
  ['Diagnostics', [10,11,12,13,14]],
  ['Compare', [3,9]],
] as const;
const views = [
  ['Multitrack', 'Replay a day'],
  ['Autonomy', 'Between your prompts'],
  ['Switches', 'Where you went next'],
  ['Fingerprint', 'Compare work patterns'],
  ['Token anatomy', 'Inside token usage'],
  ['Project lifecycles', 'Projects over time'],
  ['Skill evolution', 'Who started each skill'],
  ['Prompt clock', 'Your day on vinyl'],
  ['Tool network', 'Projects and tools'],
  ['Then vs. now', 'Compare two periods'],
  ['File edits', 'Files and changed lines'],
  ['Context', 'Context and compactions'],
  ['Latency', 'Turn and response times'],
  ['Subagents', 'Claude subagents'],
  ['Tool retries', 'When Claude tried the same tool again'],
];
export function renderExplorer(
  host: HTMLElement,
  files: ClockworkExport[],
  minimum: number,
  hasRetries: boolean,
) {
  const active = Number(host.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.value ?? 0);
  const visible = views
    .map((_, i) => i)
    .filter(
      (i) =>
        i < 10 ||
        files.some((f) => {
          if (i === 14) return hasRetries;
          const key = reportKeys[i - 10];
          return f[key] || f.totals[key] || f.projects.some((p) => p[key] || p.daily?.some((d) => d[key]));
        }),
    );
  const previous = visible.includes(active) ? active : 0;
  const file = host.querySelector<HTMLSelectElement>('.ex-heading select')?.selectedIndex ?? 0;
  host.innerHTML = `<div class="ex-shell"><h2>Reports <span>${visible.length} views</span></h2>
    <div class="ex-layout"><nav aria-label="Workflow views">${groups.map(([group, indices]) => {
      const buttons = indices.filter(i => visible.includes(i));
      return buttons.length ? `<div><strong>${group}</strong>${buttons.map(i =>
        `<button type="button" value="${i}">${views[i][0]}</button>`).join('')}</div>` : '';
    }).join('')}</nav>
    <div class="ex-panel"><div class="ex-controls ex-heading"><h3></h3>${files.length > 1 ? select('File', ['Both', ...files.map((f) => f.provider)], file) : ''}</div>
    <div class="ex-chart"></div></div></div>
    ${visible.length < views.length ? '<p class="hint">Use Clockwork 0.6 or later with <code>--all</code> for file edits, context, latency, subagents and tool retries where reported.</p>' : ''}
    </div>`;
  const chart = host.querySelector<HTMLElement>('.ex-chart')!;
  const buttons = host.querySelectorAll<HTMLButtonElement>('nav button');
  const picker = host.querySelector('select');
  enhanceChoices(host);
  let chosen = previous;
  function show(index: number) {
    chosen = index;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.value) === index)));
    host.querySelector('h3')!.textContent = views[index][1];
    const selection = picker?.selectedIndex ?? 0;
    const sources = selection ? [files[selection - 1]] : files;
    const projects = sources.flatMap((f) =>
      f.projects.map((p) => (p.provider ? p : { ...p, provider: f.provider })),
    );
    const data = { ...sources[0], projects };
    const gap =
      Number.isFinite(data.idle_threshold_min) && data.idle_threshold_min! > 0
        ? data.idle_threshold_min!
        : 30;
    chart.replaceChildren();
    if (!projects.length) {
      chart.innerHTML = note('No matching projects. Try a longer range or a shorter minimum session.');
      return;
    }
    if (minimum && (index >= 10 || [4, 6, 8].includes(index))) {
      chart.innerHTML = note('Clockwork reports this by day. Choose All under Sessions.');
      return;
    }
    if ([2, 7].includes(index) && projects.some((p) => !p.prompts)) {
      chart.innerHTML = note('Open a raw export with prompt timestamps.');
      return;
    }
    if (index === 1 && projects.some((p) => !p[activityTimes])) {
      chart.innerHTML = note(
        'Autonomy needs raw Clockwork 0.4+ activity and human prompt timestamps for every track.',
      );
      return;
    }
    if (index === 4 && projects.some((p) => p.totals.minutes > 0 && !p.daily?.some((d) => d.tokens))) {
      chart.innerHTML = note(
        'This view needs daily token counts for every active track. Export with --tokens or choose a file with token data.',
      );
      return;
    }
    switch (index) {
      case 0:
        multitrack(chart, projects, gap);
        break;
      case 1:
        autonomyView(chart, projects, gap);
        break;
      case 2:
        network(chart, projects, gap, false);
        break;
      case 3:
        comparison(chart, data, true);
        break;
      case 4:
        tokenHistory(chart, projects);
        break;
      case 5:
        timelines(chart, projects, false);
        break;
      case 6:
        timelines(chart, projects, true);
        break;
      case 7:
        records(chart, projects);
        break;
      case 8:
        network(chart, projects, gap, true);
        break;
      case 9:
        comparison(chart, data, false);
        break;
      case 14:
        retryView(chart, projects);
        break;
      default:
        reports(chart, projects, reportKeys[index - 10], sources.length === 1 ? data.totals : {});
    }
    enhanceChoices(chart);
  }
  buttons.forEach((button) => (button.onclick = () => show(Number(button.value))));
  if (picker) picker.onchange = () => show(chosen);
  show(previous);
}
