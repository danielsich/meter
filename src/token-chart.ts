import type { ClockworkExport, TokenUsage } from './clockwork';
import { formatModel, formatNumber, formatTokens, shortDate, tokenAxis } from './display';
import { modelProvider, ordinalToDateStr, tokenDays, tokenWindow, type TokenPeriod } from './stats';
import { escapeHtml } from './validate';
import { mountZoom } from './token-zoom';

type Group = 'models' | 'providers';
const palette = ['var(--accent)', 'var(--patina)', '#c09afa', '#f0b575', '#ed88ad', '#77c9ea'];

function label(key: string | null, group: Group): string {
  if (key === null) return 'Unattributed';
  if (group === 'providers') return key === 'claude' ? 'Claude' : key === 'codex' ? 'Codex' : key;
  return formatModel(key);
}

function seriesFor(period: TokenPeriod, group: Group) {
  // Reserve each assistant's color for its leading model in either view.
  const used = new Set<number>();
  let extra = 2;
  return [...period[group]]
    .sort(([a, x], [b, y]) => Number(a === null) - Number(b === null) || y.total - x.total)
    .map(([key]) => {
      const provider = group === 'models' && key ? modelProvider(key) : key;
      const base = provider === 'claude' ? 0 : provider === 'codex' ? 1 : -1;
      const index = base >= 0 && !used.has(base) ? base : extra++;
      used.add(index);
      const color = key === null ? 'var(--muted)' : palette[index] ?? `hsl(${index * 137.5} 65% 70%)`;
      return { key, color, name: label(key, group) };
    });
}

const dayLabel = (day: number) => shortDate(ordinalToDateStr(day));
const xAt = (i: number, length: number) => length === 1 ? 50 : 100 * i / (length - 1);

/** Shape-preserving cubic interpolation. Flat tangents at extrema prevent invented peaks. */
function trace(heights: (number | null)[], color: string) {
  const x = (i: number) => xAt(i, heights.length);
  const tangent = (i: number) => {
    const before = heights[i - 1], current = heights[i], after = heights[i + 1];
    if (before == null || current == null || after == null) return 0;
    const a = current - before, b = after - current;
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  };
  let path = '', dots = '';
  heights.forEach((y, i) => {
    if (y === null) return;
    const previous = heights[i - 1];
    if (previous == null) path += `M${x(i)},${y}`;
    else {
      const dx = (x(i) - x(i - 1)) / 3;
      path += `C${x(i - 1) + dx},${previous + tangent(i - 1) / 3} ${x(i) - dx},${y - tangent(i) / 3} ${x(i)},${y}`;
    }
    if (heights.length <= 18 || previous == null || heights[i + 1] == null) {
      dots += `<circle cx="${x(i)}%" cy="${y}%" r="3"/>`;
    }
  });
  return `<g style="color:${color}">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${path}"/></svg>${dots}
  </g>`;
}

function dateTicks(periods: ReturnType<typeof tokenWindow>['periods']) {
  const count = Math.min(5, periods.length);
  return Array.from({ length: count }, (_, i) => {
    const index = Math.round(i * (periods.length - 1) / Math.max(1, count - 1));
    return `<span style="left:${xAt(index, periods.length)}%">${escapeHtml(dayLabel(periods[index].first))}</span>`;
  }).join('');
}

export function mountTokenChart(host: HTMLElement, files: ClockworkExport[], usage: TokenUsage): void {
  const container = host.querySelector<HTMLElement>('.weekly')!;
  const days = tokenDays(files);
  const full = tokenWindow(days);
  const { overall } = full;
  const hasModels = [...overall.models.keys()].some(key => key !== null);
  const summary = !hasModels || overall.total !== usage.total || overall.models.has(null)
    ? usage.by_model : undefined;
  if (!days.length && !summary?.length) {
    container.textContent = 'This export has no model breakdown for the selected dates.';
    return;
  }
  let group: Group = hasModels && host.dataset.group !== 'providers' ? 'models' : 'providers';
  let log = host.dataset.scale === 'log';
  let shareView = host.dataset.view === 'share';
  container.innerHTML = days.length ? `
    <div class="wk-head">
      <h3><span></span> <small>UTC</small></h3>
      <div class="wk-controls">
        <div class="wk-switch" role="group" aria-label="Token view">
          <button type="button" data-view="trend">Trend</button>
          <button type="button" data-view="share">Share</button>
        </div>
        ${hasModels ? `<div class="wk-switch" role="group" aria-label="Group tokens by">
          <button type="button" data-group="models">Model</button>
          <button type="button" data-group="providers">Provider</button>
        </div>` : '<small>By provider</small>'}
        <div class="wk-switch" role="group" aria-label="Token scale">
          <button type="button" data-scale="linear" title="Equal distances show equal token differences">Linear</button>
          <button type="button" data-scale="log" title="Equal distances show equal ratios. Zeros appear as gaps.">Log</button>
        </div>
      </div>
    </div>
    <div class="wk-body">
      <div class="wk-chart">
        <div class="wk-plot">
          <div class="wk-grid" aria-hidden="true"></div>
          <div class="wk-lines" tabindex="0" role="slider" aria-label="Inspect token usage" aria-valuemin="0">
            <svg aria-hidden="true"></svg>
            <div class="wk-cursor" hidden></div>
            <div class="wk-selection" hidden></div>
          </div>
          <div class="wk-dates" aria-hidden="true"></div>
        </div>
        <div class="wk-share" hidden></div>
        <div class="wk-zoom"></div>
      </div>
      <div class="wk-detail">
        <div class="wk-nav">
          <span class="wk-when"></span>
          <button type="button" aria-label="Show range total" title="Show range total">×</button>
          <button type="button" aria-label="Previous point" title="Previous point">‹</button>
          <button type="button" aria-label="Next point" title="Next point">›</button>
        </div>
        <strong class="wk-total"></strong>
        <div class="wk-list"></div>
        <button type="button" class="wk-more" hidden></button>
      </div>
    </div>
    ${overall.total !== usage.total ? '<p class="model-note">Only tokens with daily records appear in the chart.</p>' : ''}
    ${!hasModels ? '<p class="model-note">This export has no daily model breakdown.</p>' : ''}` : '';

  if (summary?.length) {
    container.insertAdjacentHTML('beforeend', `<h3>Model totals</h3>${[...summary].sort((a, b) => b.total - a.total).map(m =>
      `<div class="wk-summary"><span title="${escapeHtml(m.model)}">${escapeHtml(formatModel(m.model))}</span><small>${formatNumber(m.responses)} responses</small><strong>${formatTokens(m.total)}</strong></div>`
    ).join('')}`);
  }
  if (!days.length) return;

  const find = (selector: string) => container.querySelector<HTMLElement>(selector)!;
  const plot = find('.wk-lines');
  const svg = plot.querySelector('svg')!;
  const cursor = find('.wk-cursor');
  const selection = find('.wk-selection');
  const list = find('.wk-list');
  const ring = find('.wk-share');
  const more = find('.wk-more');
  const when = find('.wk-when');
  const total = find('.wk-total');
  const [reset, prev, next] = container.querySelectorAll<HTMLButtonElement>('.wk-nav button');
  const buttons = container.querySelectorAll<HTMLButtonElement>('.wk-switch button');
  const spansYears = ordinalToDateStr(days[0].date).slice(0, 4) !== ordinalToDateStr(days[days.length - 1].date).slice(0, 4);
  const date = (d: number) => dayLabel(d) + (spansYears ? ', ' + ordinalToDateStr(d).slice(0, 4) : '');
  const range = (a: number, b: number) => a === b ? date(a) : dayLabel(a) + ' – ' + date(b);
  let view = full;
  const dayIndex = new Map(days.map((day, i) => [day.date, i]));
  let highlighted: string | null | undefined;
  let selected = -1;
  let shown = -1;
  let series: ReturnType<typeof seriesFor>;
  let ranked: typeof series;
  let axis: ReturnType<typeof tokenAxis>;
  const zoom = mountZoom(find('.wk-zoom'), days, (first, last) => {
    view = first === 0 && last === days.length - 1 ? full : tokenWindow(days.slice(first, last + 1));
    selected = -1;
    draw();
  });

  const zoomWeek = find('.wk-zoom-week');
  const hint = find('.wk-hint');
  function zoomTo(a: number, b: number) {
    const first = dayIndex.get(view.periods[Math.min(a, b)].first)!;
    const last = dayIndex.get(view.periods[Math.max(a, b)].last)!;
    zoom(first, last);
  }
  zoomWeek.onclick = () => zoomTo(selected, selected);

  function highlight(key: typeof highlighted) {
    series.forEach((s, i) => {
      svg.children[i].classList.toggle('muted', key !== undefined && s.key !== key);
    });
    if (!shareView) return;
    const active = ranked.findIndex(s => s.key === key);
    ring.querySelectorAll('circle').forEach(slice =>
      slice.classList.toggle('muted', active >= 0 && Number(slice.dataset.index) !== active));
    const row = list.children[active];
    ring.querySelector('strong')!.textContent = row ? row.querySelector('em')!.textContent : total.textContent;
    ring.querySelector('span')!.textContent = row ? row.querySelector('span')!.textContent : 'Total tokens';
  }

  function show(index: number) {
    shown = index;
    const { periods } = view;
    const point = periods[index];
    const period = point ?? view.overall;
    const caption = point ? range(point.first, point.last) : range(periods[0].first, periods[periods.length - 1].last);
    when.textContent = caption;
    total.textContent = formatTokens(period.total);
    total.title = formatNumber(period.total) + ' tokens';
    const pinned = periods[selected];
    zoomWeek.hidden = !view.weekly || !pinned || pinned.first === pinned.last;
    hint.hidden = !zoomWeek.hidden;
    reset.disabled = selected < 0;
    prev.disabled = selected === 0;
    next.disabled = selected === periods.length - 1;
    const counts = period[group];
    cursor.hidden = !point;
    if (point) {
      cursor.style.left = xAt(index, periods.length) + '%';
      cursor.innerHTML = series.map(({ key, color }) => {
        const y = axis.y(counts.get(key)?.total ?? 0);
        return y === null ? '' : `<i style="top:${y}%;background:${color}"></i>`;
      }).join('');
    }
    ranked = [...series].sort((a, b) =>
      (counts.get(b.key)?.total ?? 0) - (counts.get(a.key)?.total ?? 0));
    if (ranked.findIndex(s => s.key === highlighted) >= 4) expand(true);
    const values = ranked.map(({ key, name, color }, i) => {
      const { total, responses } = counts.get(key) ?? { total: 0, responses: 0 };
      const row = list.children[i] as HTMLElement;
      const share = period.total ? total / period.total * 100 : 0;
      row.style.setProperty('--key', color);
      row.querySelector('span')!.textContent = name;
      row.querySelector('strong')!.textContent = formatTokens(total);
      row.querySelector('small')!.textContent = `${formatNumber(responses)} ${responses === 1 ? 'response' : 'responses'}`;
      row.querySelector('em')!.textContent = share > 0 && share < .1 ? '<0.1%' : share.toFixed(1) + '%';
      row.title = `${key ?? name} · ${formatNumber(total)} tokens`;
      row.setAttribute('aria-pressed', String(key === highlighted));
      row.onpointerenter = e => { if (e.pointerType === 'mouse') highlight(key); };
      row.onpointerleave = () => highlight(highlighted);
      row.onfocus = () => highlight(key);
      row.onblur = () => highlight(highlighted);
      row.onclick = () => {
        highlighted = highlighted === key ? undefined : key;
        show(shown);
      };
      return `${name} ${formatTokens(total)}`;
    });
    if (shareView) {
      let offset = 0;
      const arcs = ranked.map(({ key, color }, i) => {
        const size = period.total ? 100 * (counts.get(key)?.total ?? 0) / period.total : 0;
        if (!size) return '';
        const start = offset;
        offset += size;
        return `<circle data-index="${i}" cx="60" cy="60" r="49" pathLength="100" stroke="${color}"
          stroke-dasharray="${size} 100" stroke-dashoffset="${-start}" />`;
      });
      ring.classList.toggle('empty', !period.total);
      ring.innerHTML = `<svg viewBox="0 0 120 120" aria-hidden="true">${arcs.join('')}</svg>
        <div><strong></strong><span></span></div>`;
      ring.querySelectorAll('circle').forEach(slice => {
        const i = Number(slice.dataset.index);
        slice.onpointerenter = () => highlight(ranked[i].key);
        slice.onpointerleave = () => highlight(highlighted);
        slice.onclick = () => (list.children[i] as HTMLButtonElement).click();
      });
    }
    highlight(highlighted);
    plot.setAttribute('aria-valuenow', String(index + 1));
    plot.setAttribute('aria-valuetext', [caption, total.title, ...values].join(', '));
  }

  function expand(all: boolean) {
    list.classList.toggle('expanded', all);
    more.setAttribute('aria-expanded', String(all));
    more.textContent = all ? 'Show fewer' : `Show all ${series.length} ${group}`;
  }
  more.onclick = () => expand(!list.classList.contains('expanded'));

  function draw() {
    const { periods, weekly } = view;
    find('h3 span').textContent = shareView ? 'Token share' : weekly ? 'Weekly tokens' : 'Daily tokens';
    find('.wk-plot').hidden = shareView;
    ring.hidden = !shareView;
    find('[data-scale]').parentElement!.hidden = shareView;
    hint.textContent = shareView ? 'Drag to adjust range' : log ? 'Zeros appear as gaps' : 'Drag to zoom';
    buttons.forEach(button => button.setAttribute('aria-pressed', String(
      button.dataset.view ? button.dataset.view === (shareView ? 'share' : 'trend') :
      button.dataset.group ? button.dataset.group === group : button.dataset.scale === (log ? 'log' : 'linear')
    )));
    // Keep colors stable when a different model leads the selected window.
    series = seriesFor(overall, group).filter(s => view.overall[group].has(s.key));
    if (!series.some(s => s.key === highlighted)) highlighted = undefined;
    axis = tokenAxis(periods.flatMap(p => [...p[group].values()].map(c => c.total)), log);
    find('.wk-grid').innerHTML = axis.ticks.map(t =>
      `<span style="top:${axis.y(t)}%">${formatTokens(t).replace('.0', '')}</span>`).join('');
    find('.wk-dates').innerHTML = dateTicks(periods);
    plot.setAttribute('aria-valuemax', String(periods.length));
    svg.innerHTML = series.map(({ key, color }) =>
      trace(periods.map(p => axis.y(p[group].get(key)?.total ?? 0)), color)
    ).join('');
    list.innerHTML = series.length ? `<button type="button" class="wk-row">
      <span></span><strong></strong><small></small><em></em>
    </button>`.repeat(series.length) : '<p>No tokens in this range. Widen the selection to see more days.</p>';
    more.hidden = series.length <= 4;
    expand(list.classList.contains('expanded'));
    show(selected);
  }

  function select(index: number) {
    selected = Math.max(-1, Math.min(view.periods.length - 1, index));
    show(selected);
  }
  buttons.forEach(button => button.onclick = () => {
    if (button.dataset.view) {
      shareView = button.dataset.view === 'share';
      host.dataset.view = button.dataset.view;
    } else if (button.dataset.group) {
      highlighted = undefined;
      group = button.dataset.group as Group;
      host.dataset.group = group;
      expand(false);
    } else {
      log = button.dataset.scale === 'log';
      host.dataset.scale = button.dataset.scale;
    }
    draw();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      (shareView ? ring : svg).animate([{ opacity: .35 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
    }
  });
  reset.onclick = () => select(-1);
  prev.onclick = () => select(selected < 0 ? view.periods.length - 1 : selected - 1);
  next.onclick = () => select(selected + 1);
  plot.onkeydown = event => {
    const keys: Record<string, number> = {
      ArrowLeft: selected < 0 ? view.periods.length - 1 : selected - 1, ArrowDown: selected - 1,
      ArrowRight: selected + 1, ArrowUp: selected + 1, Home: 0, End: view.periods.length - 1, Escape: -1,
    };
    if (typeof keys[event.key] !== 'number') return;
    event.preventDefault();
    if (event.key === 'Escape' && selected === -1) zoom();
    else select(keys[event.key]);
  };

  function pointAt(event: PointerEvent) {
    const rect = plot.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    return Math.round(fraction * (view.periods.length - 1));
  }
  let anchor = 0;
  plot.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    plot.setPointerCapture(event.pointerId);
    anchor = pointAt(event);
    show(anchor);
  };
  plot.onpointermove = event => {
    const dragging = plot.hasPointerCapture(event.pointerId);
    if (!dragging && (selected >= 0 || event.pointerType !== 'mouse')) return;
    const index = pointAt(event);
    if (index === shown) return;
    show(index);
    if (!dragging) return;
    selection.hidden = anchor === index;
    selection.style.left = xAt(Math.min(anchor, index), view.periods.length) + '%';
    selection.style.width = xAt(Math.abs(index - anchor), view.periods.length) + '%';
  };
  plot.onpointerup = event => {
    if (!plot.hasPointerCapture(event.pointerId)) return;
    const index = pointAt(event);
    selection.hidden = true;
    if (index === anchor) {
      select(index === selected ? -1 : index);
      return;
    }
    zoomTo(anchor, index);
    if (shown !== selected) show(selected);
  };
  plot.onpointercancel = plot.onpointerleave = () => {
    selection.hidden = true;
    if (shown !== selected) show(selected);
  };
  draw();
}
