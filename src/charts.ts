import { enhanceChoices } from './explore-controls';
import type { ClockworkExport, ClockworkProject, DailyEntry, SessionEntry } from './clockwork';
import { projectDays } from './report-data';
import {
  buildScale,
  formatDayLabel,
  formatMinutes,
  formatNumber,
  formatTick,
  formatTokens,
  shortDate,
} from './display';
import {
  activeDates,
  activityRanges,
  type ActivityRange,
  type DateFilter,
  allPrompts,
  allSessions,
  computeStreaks,
  contributionGrid,
  hourHistogram,
  hourLevel,
  providersOf,
  sortedDaily,
  sumTokenUsage,
} from './stats';
import { escapeHtml } from './validate';
import { mountTokenChart } from './token-chart';

export type ChartMetric = 'minutes' | 'prompts' | 'tokens';
type DaySort = 'recent' | 'date' | 'asc' | 'desc';

/** 24-cell hour-of-day heatmap from a prompt-timestamp list. */
export function heatmapHTML(prompts: number[]): string {
  const hist = hourHistogram(prompts);
  const max = Math.max(...hist);
  const cells = hist
    .map((count, h) => {
      const label = `${String(h).padStart(2, '0')}:00: ${count} ${
        count === 1 ? 'prompt' : 'prompts'
      }`;
      return `<span class="cell lvl-${hourLevel(
        count,
        max,
      )}" style="--height:${max ? 100 * count / max : 0}%" title="${label}"></span>`;
    })
    .join('');
  const axis = [0, 6, 12, 18, 23]
    .map((h) => `<span style="grid-column:${h + 1}">${h}</span>`)
    .join('');
  return `<div class="heat">${cells}</div><div class="heat-axis">${axis}</div>`;
}

/** Short windows use a single strip. Longer windows fill one column per week. */
function contributionHTML(data: ClockworkExport, period: DateFilter | null): string {
  const days = contributionGrid(data, period);
  if (!days.length) return '';
  const strip = days.length <= 7;
  const rows = strip ? 1 : 7;
  const columns = Math.ceil(days.length / rows);
  const cells = days.map(({ dateStr, minutes, level }) => {
    const time = minutes > 0 ? formatMinutes(minutes) : 'no activity';
    const label = formatDayLabel(dateStr) + ', ' + dateStr.slice(0, 4) + ' · ' + time;
    return `<span class="cell lvl-${level}" title="${escapeHtml(label)}"></span>`;
  }).join('');
  const first = days[0].dateStr;
  const last = days[days.length - 1].dateStr;
  const years = first.slice(0, 4) !== last.slice(0, 4);
  const label = (date: string) => shortDate(date) + (years ? ', ' + date.slice(0, 4) : '');
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
  const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
  let axis = `<span>${escapeHtml(label(first))}</span><span>${escapeHtml(label(last))}</span>`;
  if (strip) {
    axis = days.map(d => `<span>${weekday.format(new Date(d.dateStr + 'T00:00:00Z'))}</span>`).join('');
  } else if (columns >= 12) {
    axis = days.map(({ dateStr }, i) => {
      if (i % 7 || (i && dateStr.slice(5, 7) === days[i - 7].dateStr.slice(5, 7))) return '';
      // Leave space for a full label near both edges.
      if (!i && dateStr.slice(5, 7) !== days[14].dateStr.slice(5, 7)) return '';
      if (i / 7 > columns - (columns >= 26 ? 3 : 1)) return '';
      const name = years && (i === 0 || dateStr.slice(5, 7) === '01')
        ? dateStr.slice(0, 4) : month.format(new Date(dateStr + 'T00:00:00Z'));
      return `<span style="grid-column:${1 + i / 7}">${name}</span>`;
    }).join('');
  }
  return `<div class="calendar-scroll">
    <div class="calendar-grid${strip ? ' week-strip' : columns >= 12 ? ' month-grid' : ''}" style="--columns:${columns};--rows:${rows}">
      <div class="contrib">${cells}</div>
      <div class="calendar-axis">${axis}</div>
    </div>
  </div>`;
}

/** Scatter plot: session start time-of-day (X) vs duration or prompts (Y). */
function sessionRhythmHTML(sessions: SessionEntry[], metric: ChartMetric): string {
  if (!sessions.length) return '';

  const sessionMetric = metric === 'tokens' ? 'minutes' : metric;
  const usePrompts = sessionMetric === 'prompts';
  const yVal = (session: SessionEntry) => usePrompts ? session.prompts : session.minutes;
  // Iterate rather than spread: `Math.max(...bigArray)` overflows the call
  // stack on very large session lists.
  let maxY = usePrompts ? 10 : 60;
  for (const session of sessions) {
    const value = yVal(session);
    if (value > maxY) maxY = value;
  }

  // Position data in percentages while keeping labels and dots at CSS pixel sizes.
  const { axisMax, ticks } = buildScale(maxY);
  const xOf = (date: Date) => 100 * (date.getHours() + date.getMinutes() / 60) / 24;
  const yOf = (value: number) => 100 * (1 - Math.min(1, value / axisMax));
  const xAxis = [0, 6, 12, 18, 24].map(hour => {
    const x = hour / 24 * 100 + '%';
    const anchor = hour === 24 ? 'end' : hour ? 'middle' : 'start';
    return `<line x1="${x}" y1="0" x2="${x}" y2="100%"/>
      <text x="${x}" y="100%" dy="22" text-anchor="${anchor}">${String(hour).padStart(2, '0')}:00</text>`;
  }).join('');
  const yAxis = ticks.map(tick => {
    const y = yOf(tick) + '%';
    return `<line x1="0" y1="${y}" x2="100%" y2="${y}"/>
      <text x="-9" y="${y}" dy="4" text-anchor="end">${usePrompts ? tick : formatTick(tick)}</text>`;
  }).join('');

  const dots = sessions
    .map((session) => {
      const start = new Date(session.start * 1000);
      const cx = xOf(start).toFixed(2);
      const cy = yOf(yVal(session)).toFixed(1);
      const tip = usePrompts
        ? `${formatNumber(session.prompts)} prompts · ${formatMinutes(session.minutes)}`
        : `${formatMinutes(session.minutes)} · ${formatNumber(session.prompts)} prompts`;
      return `<circle cx="${cx}%" cy="${cy}%" r="3.5" fill="var(--accent)" opacity="0.52"><title>${escapeHtml(start.toLocaleString('en-US'))} · ${escapeHtml(tip)}</title></circle>`;
    })
    .join('');

  const subLabel = usePrompts
    ? 'Each dot is a session. Its position shows the start time and number of prompts.'
    : 'Each dot is a session. Its position shows the start time and duration.';

  const toggle = (value: ChartMetric, label: string) =>
    `<button class="toggle-btn${sessionMetric === value ? ' active' : ''}" aria-pressed="${sessionMetric === value}" data-metric="${value}" type="button">${label}</button>`;

  return `
    <div class="scatter-wrap card">
      <div class="chart-header">
        <h3>Session rhythm <small>Local time</small></h3>
        <div class="chart-toggle" role="group" aria-label="Y axis metric">
          ${toggle('minutes', 'Duration')}${toggle('prompts', 'Prompts')}
        </div>
      </div>
      <p class="chart-sub">${subLabel}</p>
      <div class="scatter-plot">
        <svg class="scatter" role="img" aria-label="Session start in local time versus ${usePrompts ? 'prompts' : 'duration'}">
          ${xAxis}${yAxis}${dots}
        </svg>
      </div>
    </div>`;
}

type DailyMetric = {
  label: string;
  read: (day: DailyEntry) => number | undefined;
  format: (n: number) => string;
};

function dayMetrics(tracks: ClockworkProject[]) {
  const byDay = projectDays(tracks);
  const seconds = (n: number) => n.toFixed(1) + 's';
  return {
    minutes: { label: 'Time', read: (d) => d.minutes, format: formatMinutes },
    prompts: { label: 'Prompts', read: (d) => d.prompts, format: formatNumber },
    tokens: { label: 'Tokens', read: (d) => d.tokens?.total, format: formatTokens },
    calls: { label: 'Tool calls', read: (d) => d.tools?.calls, format: formatNumber },
    retries: {
      label: 'Claude retries',
      read: (d) => byDay.get(d.date)?.retry?.retries,
      format: formatNumber,
    },
    edits: { label: 'Edits', read: (d) => byDay.get(d.date)?.files?.edits, format: formatNumber },
    added: { label: 'Lines added', read: (d) => byDay.get(d.date)?.files?.added, format: formatNumber },
    deleted: { label: 'Lines deleted', read: (d) => byDay.get(d.date)?.files?.deleted, format: formatNumber },
    context: { label: 'Peak context', read: (d) => byDay.get(d.date)?.context?.peak, format: formatTokens },
    window: {
      label: 'Peak window use',
      read: (d) => byDay.get(d.date)?.context?.peakUse,
      format: (n) => (100 * n).toFixed(1) + '%',
    },
    compactions: {
      label: 'Compactions',
      read: (d) => byDay.get(d.date)?.context?.compactions,
      format: formatNumber,
    },
    turn: { label: 'Mean turn', read: (d) => byDay.get(d.date)?.latency?.turn.mean, format: seconds },
    first: {
      label: 'Mean first response',
      read: (d) => byDay.get(d.date)?.latency?.first.mean,
      format: seconds,
    },
    spawns: { label: 'Claude spawns', read: (d) => byDay.get(d.date)?.agents?.spawns, format: formatNumber },
    agentTokens: {
      label: 'Subagent tokens',
      read: (d) => byDay.get(d.date)?.agents?.tokens,
      format: formatTokens,
    },
  } satisfies Record<string, DailyMetric>;
}

/** Per-day horizontal bar chart for one project's daily breakdown. */
function dayBarsHTML(daily: DailyEntry[], metric: DailyMetric, daySort: DaySort, expanded: boolean): string {
  const byDate = sortedDaily(daily);
  const valueOf = (day: DailyEntry) => metric.read(day) ?? 0;
  function order(a: DailyEntry, b: DailyEntry) {
    const x = metric.read(a),
      y = metric.read(b);
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
    return daySort === 'asc' ? x - y : y - x;
  }
  const days =
    daySort === 'asc' || daySort === 'desc'
      ? [...byDate].sort(order)
      : daySort === 'recent'
        ? byDate.reverse()
        : byDate;
  let max = 0;
  for (const day of days) {
    const value = valueOf(day);
    if (value > max) max = value;
  }
  const visible = expanded ? days : days.slice(0, 5);
  return visible
    .map((day) => {
      const width = ((valueOf(day) / (max || 1)) * 100).toFixed(1);
      const value = metric.read(day) === undefined ? '—' : metric.format(valueOf(day));
      const detail =
        metric.label === 'Tokens'
          ? `${formatNumber(day.tokens?.responses ?? 0)} responses`
          : metric.label === 'Prompts'
            ? formatMinutes(day.minutes)
            : `${formatNumber(day.prompts)} prompts`;
      return `<div class="daybar">
      <time title="${escapeHtml(day.date)}">${escapeHtml(formatDayLabel(day.date))}</time>
      <span class="db-track"><span style="width:${width}%"></span></span>
      <span class="db-value">${value}</span>
      <span class="db-detail">${detail}</span>
    </div>`;
    })
    .join('');
}

/** Keep project controls local so changing the chart preserves focus and scroll. */
export function mountDailyChart(
  container: HTMLElement,
  daily: DailyEntry[],
  tracks: ClockworkProject[],
): void {
  const metrics = dayMetrics(tracks);
  const choices = Object.entries(metrics).filter(([, m]) => daily.some((day) => m.read(day) !== undefined));
  container.innerHTML = `
    <div class="chart-header">
      <h4>Daily activity</h4>
      <div class="chart-controls">
        <select aria-label="Daily metric">
          ${choices.map(([key, m]) => `<option value="${key}">${m.label}</option>`).join('')}
        </select>
        <select aria-label="Sort days">
          <option value="recent">Newest first</option>
          <option value="date">Oldest first</option>
          <option value="desc">Highest first</option>
          <option value="asc">Lowest first</option>
        </select>
      </div>
    </div>
    <div class="daybars"></div>
    <button class="more-days" type="button" aria-expanded="false" ${daily.length <= 5 ? 'hidden' : ''}></button>`;
  const [metric, sort] = container.querySelectorAll('select');
  const more = container.querySelector('button')!;
  const bars = container.querySelector<HTMLElement>('.daybars')!;
  let expanded = false;
  function draw() {
    bars.innerHTML = dayBarsHTML(
      daily,
      metrics[metric.value as keyof typeof metrics],
      sort.value as DaySort,
      expanded,
    );
    more.textContent = expanded ? 'Show fewer days' : `Show all ${daily.length} days`;
    more.setAttribute('aria-expanded', String(expanded));
  }
  container.addEventListener('change', draw);
  enhanceChoices(container);
  more.addEventListener('click', () => {
    expanded = !expanded;
    draw();
    if (!expanded) more.scrollIntoView({ block: 'nearest' });
  });
  draw();
}

function tokenField(label: string, value: number): string {
  return `<div class="token-field"><span>${escapeHtml(label)}</span><strong>${formatTokens(value)}</strong></div>`;
}

/** Keep cache and response metrics scoped to the dashboard's full date filter. */
export function renderTokenUsage(
  container: HTMLElement | null,
  data: ClockworkExport,
  compare: ClockworkExport | null = null,
  sessionFilter = false,
): void {
  if (!container) return;

  const total = container.closest('details')?.querySelector('summary span');
  if (total) total.textContent = '';
  const files = compare ? [data, compare] : [data];
  const usage = sumTokenUsage(files.map(file => file.totals.tokens));
  // An assistant may have no activity in this window while the other has tokens.
  if (!usage || files.some(file => file.projects.length && !file.totals.tokens)) {
    let hint = 'Export with <code>--tokens</code> to see model usage.';
    if (files.every(file => file.tokens)) {
      hint = sessionFilter
        ? 'Clockwork reports tokens by day. Choose <strong>All</strong> under Sessions to see them.'
        : 'No token data in this range. Try a longer date range.';
    }
    container.innerHTML = `<div class="hint card">${hint}</div>`;
    return;
  }

  if (total) total.textContent = formatTokens(usage.total);
  const reusableInput = usage.input + usage.cache_read;
  const cachePct = reusableInput > 0 ? (usage.cache_read / reusableInput) * 100 : 0;
  const freshPct = reusableInput > 0 ? 100 - cachePct : 0;
  const perResponse = usage.responses > 0 ? usage.total / usage.responses : 0;
  const fields = [
    tokenField('fresh input', usage.input),
    tokenField('output', usage.output),
    tokenField('cache read', usage.cache_read),
    usage.cache_write > 0 ? tokenField('cache write', usage.cache_write) : '',
    usage.reasoning > 0 ? tokenField('reasoning · in output', usage.reasoning) : '',
  ].join('');
  container.innerHTML = `<div class="token-card">
    <div class="weekly"></div>
    <div class="token-head">
      <span><strong>${formatNumber(usage.responses)}</strong> responses · <strong>${formatTokens(perResponse)}</strong> per response</span>
      <span class="cache-score"><strong>${cachePct.toFixed(1)}%</strong> cache reuse</span>
    </div>
    <div class="cache-rail" title="Fresh input ${formatTokens(usage.input)} · cache read ${formatTokens(usage.cache_read)}">
      <span class="cache-fresh" style="width:${freshPct.toFixed(3)}%"></span><span class="cache-read" style="width:${cachePct.toFixed(3)}%"></span>
    </div>
    <div class="token-fields">${fields}</div>
    ${showsClaude(data) || (compare && showsClaude(compare)) ? STATS_GAP_NOTE : ''}
  </div>`;
  mountTokenChart(container, files, usage);
}

function showsClaude(data: ClockworkExport): boolean {
  return data.provider === 'claude' || providersOf(data).includes('claude');
}

const STATS_GAP_NOTE = `<details class="token-why">
  <summary>Why Claude Desktop can show fewer tokens than CLI <code>/stats</code></summary>
  <div class="token-why-body">
    <p>In one example, Claude Desktop showed 517.2M tokens for Opus 4.8, or
    50.6% of all tokens. That puts the app total at about <strong>1.02B</strong>.
    The CLI showed <strong>2.5B</strong>. Both included cache reads.</p>
    <p><strong>One response can appear on several log lines.</strong> Text and
    tool calls can each repeat the same token counts. Some versions of Claude
    Code have reportedly <a href="https://github.com/anthropics/claude-code/issues/91775">counted each line</a>.
    If three lines repeat a 1,000-token response, that adds up to 3,000 tokens.
    Clockwork counts that message ID once, so meter shows 1,000.</p>
    <p><strong>The app can also have less history.</strong> Desktop counts sessions
    saved on this computer and excludes cloud sessions. Users have also reported
    <a href="https://github.com/anthropics/claude-code/issues/85509">gaps in Desktop’s daily records</a>
    even with “All time” selected.</p>
    <p>To compare, select Claude alone and match the dates and sessions across
    views. The totals alone can’t tell you which records differ.</p>
  </div>
</details>`;

/** Activity summary: streaks, calendar, and the global hour heatmap. */
export function renderActivity(
  activity: HTMLElement | null,
  data: ClockworkExport,
  metric: ChartMetric,
  range: ActivityRange,
  period: DateFilter | null,
  dated: boolean,
): void {
  if (!activity) return;
  const options = Object.entries(activityRanges).map(([key, name]) =>
    `<option value="${key}"${range === key ? ' selected' : ''}>${name}</option>`).join('');
  const header = `<div class="activity-header">
    <h2>Activity</h2>
    ${dated ? `<select aria-label="Activity timeframe">${options}</select>` : ''}
  </div>`;

  const streaks = computeStreaks(activeDates(data));
  const prompts = allPrompts(data);

  if (streaks.activeDays === 0) {
    if (dated) {
      activity.innerHTML = header + '<p class="hint" role="status">No activity in this range. Try a longer timeframe or change the session filter.</p>';
      return;
    }
    activity.innerHTML = header + (prompts
      ? `<div class="heat-wrap card"><h3>When you work <small>Prompts · Local time</small></h3>${heatmapHTML(
          prompts,
        )}</div>`
      : `<div class="hint card">Export with <code>--detail daily</code> or richer to see streaks and the calendar.</div>`);
    return;
  }

  const days = (n: number) => `<strong>${n}</strong> ${n === 1 ? 'day' : 'days'}`;
  const streakCards = `
    <div class="streaks">
      <span><b>${streaks.live ? 'Current streak' : 'Last streak'}</b> ${days(streaks.current)}</span>
      <span><b>Longest streak</b> ${days(streaks.longest)}</span>
      <span><b>Active days</b> <strong>${streaks.activeDays}</strong></span>
    </div>`;

  const heat = prompts
    ? `<div class="heat-wrap"><h3>When you work <small>Prompts · Local time</small></h3>${heatmapHTML(prompts)}</div>`
    : `<div class="hint">Export with <code>clockwork both export --detail raw</code> to see hourly activity.</div>`;

  const sessions = allSessions(data);
  const scatter = sessions.length
    ? sessionRhythmHTML(sessions, metric)
    : '';

  activity.innerHTML = `
    ${header}
    ${streakCards}
    <div class="cal-heat">
      <div class="calendar"><h3>Time logged <small>UTC</small></h3>${contributionHTML(data, period)}</div>
      ${heat}
    </div>
    ${scatter}`;
  const scroll = activity.querySelector('.calendar-scroll');
  if (scroll) scroll.scrollLeft = scroll.scrollWidth;
}
