import {
  heatmapHTML,
  mountDailyChart,
} from './charts';
import type { ProjectChart } from './project-rows';
import type { ClockworkProject } from './clockwork';
import {
  buildScale,
  formatDate,
  formatMinutes,
  formatNumber,
  formatTick,
  formatTokens,
} from './display';
import { usageHTML } from './usage-view';
import { reportMetrics } from './report-data';
import { projectRange } from './stats';
import { escapeHtml } from './validate';

const LINK_ICON = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5a3.5 3.5 0 0 0 5 0l2-2a3.5 3.5 0 0 0-5-5L7 4"/><path d="M9.5 6.5a3.5 3.5 0 0 0-5 0l-2 2a3.5 3.5 0 0 0 5 5L9 12"/></svg>`;

/** Body of a project's expanded drill-down panel. */
function drillContent(
  project: ClockworkProject,
  showTokens: boolean,
  tracks: ClockworkProject[],
): string {
  const range = projectRange(project);
  const stat = (label: string, value: string) =>
    `<div class="ds"><span class="ds-v">${value}</span><span class="ds-l">${label}</span></div>`;

  // Per hour, not per minute: human-sent prompts (clockwork 0.4+) run well
  // under one a minute, which would round to 0.0–0.3.
  const promptsPerHour =
    project.totals.minutes > 0
      ? ((project.totals.prompts / project.totals.minutes) * 60).toFixed(1)
      : 'not available';
  const tokenUsage = showTokens ? project.tokens : undefined;
  const cacheBase = tokenUsage ? tokenUsage.input + tokenUsage.cache_read : 0;
  const tokenStats = tokenUsage
    ? `${stat('Tokens per response', tokenUsage.responses > 0
        ? formatTokens(tokenUsage.total / tokenUsage.responses) : '—')}
       ${stat('Cache reuse', cacheBase > 0
        ? `${((tokenUsage.cache_read / cacheBase) * 100).toFixed(1)}%` : '—')}`
    : '';
  const dates = [...new Set([range.first, range.last]
    .filter((date): date is number => date !== undefined)
    .map(date => formatDate(date)))].join(' – ');

  const { files, context, latency, agents } = reportMetrics(tracks);
  const stats = `
    <div class="drill-stats">
      ${stat('Active days', formatNumber(project.totals.active_days))}
      ${stat('Sessions', formatNumber(project.totals.sessions))}
      ${stat('Time per active day', project.totals.active_days
        ? formatMinutes(Math.round(project.totals.minutes / project.totals.active_days))
        : '—')}
      ${stat('Prompts per hour', promptsPerHour)}
      ${tokenStats}
      ${files ? stat('Edits', formatNumber(files.edits)) +
        stat('Lines changed', '+'+formatNumber(files.added)+' / −'+formatNumber(files.deleted)) : ''}
      ${context?.peak != null ? stat('Peak context', formatTokens(context.peak)) : ''}
      ${context ? stat('Compactions', formatNumber(context.compactions)) : ''}
      ${latency?.turn.mean != null ? stat('Mean turn', latency.turn.mean.toFixed(1)+'s') : ''}
      ${latency?.first.mean != null ? stat('Mean first response', latency.first.mean.toFixed(1)+'s') : ''}
      ${agents ? stat('Claude subagents spawned', formatNumber(agents.spawns)) : ''}
    </div>`;

  const copyButton = `<button class="copy-link" data-copy-link="${escapeHtml(project.id)}" type="button" title="Copy a link containing the project ID. The same export is needed to open it.">${LINK_ICON}<span class="copy-label">Copy link</span></button>`;

  const hasDailyData = !!(project.daily && project.daily.length);
  const days = hasDailyData
    ? '<div class="drill-days"></div>'
    : '<p class="hint">Use <code>--detail daily</code> for a daily breakdown.</p>';

  const heat =
    project.prompts && project.prompts.length
      ? `<div class="heat-wrap"><h4>Prompts by hour · Local time</h4>${heatmapHTML(project.prompts)}</div>`
      : `<p class="hint">Export with <code>--detail raw</code> to see hourly activity.</p>`;

  return `
    <div class="drill-header"><span>${dates}</span>${copyButton}</div>
    ${stats}
    ${usageHTML(project)}
    ${days}
    ${heat}`;

}

const CHEVRON = `<svg class="chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export function renderProjects(meter: HTMLElement | null, chart: ProjectChart): void {
  if (!meter) return;
  // Keep the open row through filters without writing project IDs to browser history.
  const expandedId = meter.querySelector<HTMLElement>('.row-item.open')?.dataset.projectId;
  const { rows, showTokens, providerB } = chart;
  const isSplit = providerB !== undefined;
  if (!rows.length) {
    meter.innerHTML = '<div class="notice"><p class="notice-head">No projects in this view.</p><p class="notice-detail">Try a longer date range or choose All under Sessions.</p></div>';
    return;
  }

  const { axisMax, ticks } = buildScale(rows[0].totalMinutes);
  const pctOf = (minutes: number) => Math.min(100, (minutes / axisMax) * 100).toFixed(2);
  const leftPct = (tick: number) => ((tick / axisMax) * 100).toFixed(2);

  const scale = ticks
    .map((tick) => `<span class="tick" style="left:${leftPct(tick)}%">${formatTick(tick)}</span>`)
    .join('');
  const grid = ticks
    .map((tick) => `<span class="grid" style="left:${leftPct(tick)}%"></span>`)
    .join('');

  const rowsHTML = rows
    .map((row, index) => {
      const totalPct = pctOf(row.totalMinutes);

      const barHTML = isSplit
        ? (() => {
            const pctA = row.totalMinutes > 0
              ? ((row.minutesA / row.totalMinutes) * 100).toFixed(2)
              : '0';
            return `<span class="bar bar-split" aria-hidden="true"><span class="bar-a" style="width:${pctA}%"></span><span class="bar-b" style="width:calc(100% - ${pctA}%)"></span></span>`;
          })()
        : `<span class="bar" aria-hidden="true"></span>`;

      const nameHTML = isSplit
        ? `<span class="pname pname--split">
            <span class="pname-text" title="${escapeHtml(row.name)}">${escapeHtml(row.name)}</span>
            <span class="split-sub">
              <span class="sub-a">${formatMinutes(row.minutesA)}</span>
              <span class="sub-sep">·</span>
              <span class="sub-b">${formatMinutes(row.minutesB)}</span>
            </span>
          </span>`
        : `<span class="pname" title="${escapeHtml(row.name)}">${escapeHtml(row.name)}</span>`;

      const drillHTML = drillContent(row.project, showTokens, row.tracks);

      return `
      <li class="row-item" data-project-id="${escapeHtml(row.id)}" style="--w:${totalPct}%;--i:${index}">
        <button class="row" type="button" aria-expanded="false" aria-controls="drill-${index}">
          ${barHTML}
          ${nameHTML}
          <span class="reading">${formatMinutes(row.totalMinutes)}</span>
          <span class="pcount">${formatNumber(row.totalPrompts)}<span class="unit">prompts</span></span>
          ${showTokens ? `<span class="tcount">${formatTokens(row.totalTokens ?? 0)}<span class="unit">tokens</span></span>` : ''}
          ${CHEVRON}
        </button>
        <div class="drill" id="drill-${index}" role="region" inert aria-hidden="true">
          <div class="drill-inner">${drillHTML}</div>
        </div>
      </li>`;
    })
    .join('');

  meter.innerHTML = `
    <div class="scale" aria-hidden="true">${scale}</div>
    <div class="chart">
      <div class="graticule" aria-hidden="true">${grid}</div>
      <ol class="rows${isSplit ? ' rows--split' : ''}${showTokens ? ' rows--tokens' : ''}">${rowsHTML}</ol>
    </div>`;

  meter.querySelectorAll('.row-item').forEach((item, index) => {
    const daily = rows[index].project.daily;
    const chart = item.querySelector<HTMLElement>('.drill-days');
    if (chart && daily?.length) {
      item.querySelector('.row')?.addEventListener('click', () => mountDailyChart(chart, daily, rows[index].tracks), { once: true });
    }
  });
  wireDrilldowns(meter);
  if (expandedId) projectRow(expandedId, meter)?.click();
}

/** Expand/collapse project rows — one open at a time, keyboard-accessible. */
function wireDrilldowns(container: HTMLElement): void {
  const buttons = Array.from(
    container.querySelectorAll<HTMLButtonElement>('.row'),
  );

  const setOpen = (button: HTMLButtonElement, open: boolean) => {
    const item = button.closest<HTMLElement>('.row-item');
    const panel = document.getElementById(
      button.getAttribute('aria-controls') ?? '',
    );
    item?.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
    panel?.setAttribute('aria-hidden', String(!open));

    panel?.toggleAttribute('inert', !open);
  };

  let expanded: HTMLButtonElement | undefined;
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const willOpen = button.getAttribute('aria-expanded') !== 'true';
      if (expanded && expanded !== button) setOpen(expanded, false);
      expanded = willOpen ? button : undefined;
      setOpen(button, willOpen);
    });
  }

  container.querySelectorAll<HTMLButtonElement>('[data-copy-link]').forEach(copyButton => {
    copyButton.onclick = () => {
      const id = copyButton.dataset.copyLink ?? '';
      const url = new URL(location.href);
      url.hash = `project=${encodeURIComponent(id)}`;
      const label = copyButton.querySelector<HTMLElement>('.copy-label')!;
      if (!navigator.clipboard) {
        label.textContent = 'Clipboard unavailable';
        return;
      }
      navigator.clipboard.writeText(url.href).then(() => {
        label.textContent = 'Copy link';
        copyButton.classList.add('copied');
        setTimeout(() => copyButton.classList.remove('copied'), 1600);
      }).catch(() => { label.textContent = 'Copy failed'; });
    };
  });
}

function projectRow(id: string, root: ParentNode): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>(`.row-item[data-project-id="${CSS.escape(id)}"] .row`);
}

/** Follow a deliberately shared link once the matching export is available. */
export function initProjectDeepLink(): void {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get('project');
  if (!id) return;
  const button = projectRow(id, document);
  if (!button) return;
  params.delete('project');
  const hash = params.toString();
  history.replaceState(history.state, '', location.pathname + location.search + (hash ? '#' + hash : ''));
  if (button.getAttribute('aria-expanded') !== 'true') button.click();
  requestAnimationFrame(() => button.scrollIntoView({ block: 'center' }));
}
