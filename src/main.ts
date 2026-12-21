import './styles.css';
import { renderExplorer } from './explore';
import { usageHTML } from './usage-view';
import { updateCassette, seekCassette } from './cassette';
import { renderRecapActions } from './recap-view';
import {
  renderActivity,
  renderTokenUsage,
  type ChartMetric,
} from './charts';
import type { ClockworkExport } from './clockwork';
import {
  formatGeneratedAt,
  formatMinutes,
  formatNumber,
} from './display';
export { formatMinutes } from './display';
import { projectChart } from './project-rows';
import { exportMeterPNG } from './export-png';
import { initProjectDeepLink, renderProjects } from './projects';
import {
  trendBuckets,
  ordinal,
  filterByMinSession,
  filterByProvider,
  filterExport,
  hasDateData,
  hasSessionData,
  activityFilter,
  type ActivityRange,
  providersOf,
  type DateFilter,
  type RangePreset,
} from './stats';
import {
  ACCEPTED_SCHEMAS_LABEL,
  MAX_FILE_BYTES,
  escapeHtml,
  isSchemaSupported,
  structuralError,
} from './validate';
import { isSample, shouldCompareUpload } from './upload';
import { normalizePrompts } from './normalize';

const el = (id: string) => document.getElementById(id);

/** Where the currently displayed data came from. */
type Source = { kind: 'published' } | { kind: 'upload'; filename: string };

let _rawData: ClockworkExport | null = null;
let _compareData: ClockworkExport | null = null;
let _currentSource: Source | null = null;
let _activePreset: RangePreset | 'all' = 'all';
let _activityRange: ActivityRange = '12w';
let _providerFilter: string = 'all';
let _minSession: number = 0;
let _yMetric: ChartMetric = 'minutes';

function applyFilter(data: ClockworkExport, filter: DateFilter | null): ClockworkExport {
  return filter ? filterExport(data, filter) : data;
}

function renderRangeBar(data: ClockworkExport): void {
  const bar = el('range-bar');
  if (!bar) return;
  const hasDates = hasDateData(data);
  const presets: Array<{ key: RangePreset | 'all'; label: string }> = [
    { key: 'all', label: 'All time' },
    { key: '7d', label: '7d' },
    { key: '30d', label: '30d' },
    { key: '90d', label: '90d' },
  ];
  const buttons = presets
    .map((p) => {
      const active = p.key === _activePreset;
      const disabled = !hasDates && p.key !== 'all';
      return `<button class="range-btn${active ? ' active' : ''}" aria-pressed="${active}" data-preset="${p.key}"${disabled ? ' disabled' : ''} type="button">${p.label}</button>`;
    })
    .join('');
  const hint = !hasDates
    ? `<span class="range-hint">use <code>--detail daily</code> to filter</span>`
    : '';
  bar.innerHTML = buttons + hint;
  bar.querySelectorAll<HTMLButtonElement>('.range-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      _activePreset = (btn.dataset.preset ?? 'all') as RangePreset | 'all';
      _activityRange = _activePreset;
      if (_rawData) rerender(_rawData);
      bar.querySelector<HTMLButtonElement>('[data-preset].active')?.focus();
    });
  });
}

const SESSION_PRESETS: Array<{ label: string; value: number }> = [
  { label: 'All', value: 0 },
  { label: '5m+', value: 5 },
  { label: '15m+', value: 15 },
  { label: '30m+', value: 30 },
];

function renderSessionBar(data: ClockworkExport): void {
  const bar = el('session-bar');
  if (!bar) return;
  const hasSessions = hasSessionData(data);
  bar.innerHTML = hasSessions
    ? `<label>Sessions <select>${SESSION_PRESETS.map(({ label, value }) =>
        `<option value="${value}" ${value === _minSession ? 'selected' : ''}>${label}</option>`,
      ).join('')}</select></label>`
    : '<span class="range-hint">Session filter needs <code>--detail sessions</code></span>';
  const select = bar.querySelector('select');
  select?.addEventListener('change', () => {
    _minSession = Number(select.value);
    if (_rawData) rerender(_rawData);
    bar.querySelector('select')?.focus();
  });
}

/**
 * Provider filter for a combined clockwork/v2 export. Hidden entirely unless the
 * loaded file spans more than one provider (and we're not already in file-vs-file
 * comparison, which owns the same visual channel).
 */
function renderProviderBar(providers: string[]): void {
  const bar = el('provider-bar');
  if (!bar) return;

  if (_compareData || providers.length < 2) {
    bar.innerHTML = '';
    bar.hidden = true;
    return;
  }
  bar.hidden = false;

  const choices = ['all', ...providers];
  const buttons = choices.map((key, i) => {
    const active = _providerFilter === key;
    const label = i === 0 ? 'Both' : key === 'claude' ? 'Claude' : key === 'codex' ? 'Codex' : key;
    const dot = i && providers.length === 2 && _providerFilter === 'all'
      ? `<span class="prov-dot prov-dot-${i === 1 ? 'a' : 'b'}"></span>` : '';
    return `<button class="range-btn${active ? ' active' : ''}" aria-pressed="${active}" data-provider="${escapeHtml(key)}" type="button">${dot}${escapeHtml(label)}</button>`;
  });
  bar.innerHTML = buttons.join('');
  bar.querySelectorAll<HTMLButtonElement>('[data-provider]').forEach((btn) => {
    btn.addEventListener('click', () => {
      _providerFilter = btn.dataset.provider ?? 'all';
      if (_rawData) rerender(_rawData);
      bar.querySelector<HTMLButtonElement>('[data-provider].active')?.focus();
    });
  });
}

function applyAllFilters(data: ClockworkExport, filter: DateFilter | null = activityFilter(_activePreset)): ClockworkExport {
  const view = applyFilter(data, filter);
  return _minSession > 0 ? filterByMinSession(view, _minSession) : view;
}

// Local changes rebuild just Activity. Keep the assistant and session constraints.
function updateActivity(source: ClockworkExport): void {
  const section = el('activity')!;
  const period = activityFilter(_activityRange);
  const dated = hasDateData(source);
  const view = applyAllFilters(source, dated ? period : null);
  renderActivity(section, view, _yMetric, _activityRange, period, dated);
  const select = section.querySelector('select');
  if (select) select.onchange = () => {
    _activityRange = select.value as ActivityRange;
    updateActivity(source);
    section.querySelector('select')?.focus({ preventScroll: true });
  };
  section.querySelectorAll<HTMLButtonElement>('[data-metric]').forEach(button => {
    button.onclick = () => {
      _yMetric = button.dataset.metric === 'prompts' ? 'prompts' : 'minutes';
      updateActivity(source);
      section.querySelector<HTMLButtonElement>('[data-metric].active')?.focus({ preventScroll: true });
    };
  });
}

function rerender(data: ClockworkExport): void {
  const providers = providersOf(data);
  const multi = !_compareData && providers.length > 1;
  // Reset a stale selection if the newly loaded file doesn't carry that provider.
  if (_providerFilter !== 'all' && !providers.includes(_providerFilter)) {
    _providerFilter = 'all';
  }

  let view: ClockworkExport;
  let compareView: ClockworkExport | null;
  let activitySource: ClockworkExport;
  let mergeByPath = false;

  if (_compareData) {
    // File-vs-file comparison (two uploaded exports) — unchanged.
    view = applyAllFilters(data);
    compareView = applyAllFilters(_compareData);
    activitySource = data;
  } else if (multi && _providerFilter !== 'all') {
    // Narrowed to a single tool within a combined export.
    activitySource = filterByProvider(data, _providerFilter);
    view = applyAllFilters(activitySource);
    compareView = null;
  } else if (multi && providers.length === 2) {
    // Combined "Both" view: split each project's bar into its two tools.
    view = applyAllFilters(filterByProvider(data, providers[0]));
    compareView = applyAllFilters(filterByProvider(data, providers[1]));
    activitySource = data;
    mergeByPath = true;
  } else {
    view = applyAllFilters(data);
    compareView = null;
    activitySource = data;
  }

  document.querySelector('.section-head')?.removeAttribute('hidden');
  renderProviderBar(providers);
  renderRangeBar(data);
  renderSessionBar(data);
  const chart = projectChart(view, compareView, mergeByPath);
  renderReadout(view, chart.rows.length, compareView);
  renderTokenUsage(el('token-usage'), view, compareView, _minSession > 0);
  const activity = applyAllFilters(activitySource);
  const usage = el('usage')!;
  const files = _compareData && compareView ? [activity, compareView] : [activity];
  const hasRetries = [data, _compareData].some(f => f?.totals.tools?.retries !== undefined ||
    f?.projects.some(p => p.tools?.retries !== undefined));
  renderExplorer(el('explore')!, files, _minSession, hasRetries);
  usage.innerHTML = files.map(file => {
    const mix = usageHTML(file.totals);
    if (!mix || files.length === 1) return mix;
    return `<h2>${escapeHtml(file.provider)}</h2>${mix}`;
  }).join('');
  if (_minSession && [data, _compareData].some(file => file?.tools || file?.skills)) {
    usage.innerHTML = '<p class="hint">Clockwork reports tools and skills by day. Choose All under Sessions to see them.</p>';
  }
  const recaps = [{ view: activity, source: activitySource }];
  if (_compareData && compareView) recaps.push({ view: compareView, source: _compareData });
  renderRecapActions(recaps, _currentSource?.kind === 'published' || isSample(data), _activePreset, _minSession);
  updateActivity(activitySource);
  clear('timeline');
  const duration = view.totals.minutes + (compareView?.totals.minutes ?? 0);
  updateCassette(duration, _activePreset);
  if (!_compareData) renderTrend(activity);
  document.querySelector('.tokens')?.removeAttribute('hidden');
  renderProjects(el('meter'), chart);
  const download = document.querySelector<HTMLButtonElement>('#export')!;
  download.disabled = !chart.rows.length;
  const scope = [
    isSample(data) ? 'Sample data' : '',
    _activePreset === 'all' ? 'All time' : 'Last ' + _activePreset.slice(0, -1) + ' days',
    _minSession ? _minSession + 'm+ sessions' : '',
  ].filter(Boolean).join(' · ');
  download.onclick = () => exportMeterPNG(chart, scope);
  initProjectDeepLink();
}

function clear(...ids: string[]): void {
  for (const id of ids) {
    const node = el(id);
    if (node) node.innerHTML = '';
  }
}

function renderError(headline: string, detail: string): void {
  updateCassette(0, 'all');
  clear('timeline');
  clear('explore', 'usage', 'recap-actions', 'meta', 'readout', 'token-usage', 'activity', 'range-bar', 'session-bar', 'provider-bar');
  document.querySelector('.section-head')?.setAttribute('hidden', '');
  document.querySelector('.tokens')?.setAttribute('hidden', '');
  const meter = el('meter');
  if (!meter) return;
  meter.innerHTML = `
    <div class="notice">
      <p class="notice-head">${escapeHtml(headline)}</p>
      <p class="notice-detail">${escapeHtml(detail)}</p>
    </div>`;
}

function renderMeta(data: ClockworkExport, source: Source, compare?: ClockworkExport | null): void {
  const meta = el('meta');
  if (!meta) return;
  const sample = source.kind === 'published' || isSample(data);
  const src =
    !sample && source.kind === 'upload'
      ? `<span class="src" title="${escapeHtml(source.filename)}">your file</span>`
      : '';
  const providerChips = compare
    ? `<span class="chip chip-a">${escapeHtml(data.provider)}</span><span class="chip-vs">vs</span><span class="chip chip-b">${escapeHtml(compare.provider)}</span><button class="clear-compare" id="clear-compare" type="button" title="Exit comparison mode">✕ compare</button>`
    : `<span class="chip">${sample ? 'Sample data' : escapeHtml(data.provider)}</span>`;
  meta.innerHTML = `
    ${providerChips}
    <span class="gen">updated ${escapeHtml(formatGeneratedAt(data.generated_at))}</span>
    ${src}`;
}

function renderReadout(data: ClockworkExport, projects: number, compare?: ClockworkExport | null): void {
  const readout = el('readout');
  if (!readout) return;
  const t = data.totals;
  const c = compare?.totals;
  const minutes  = t.minutes  + (c?.minutes  ?? 0);
  const prompts  = t.prompts  + (c?.prompts  ?? 0);
  const sessions = t.sessions + (c?.sessions ?? 0);
  readout.innerHTML = `
    <div class="total">
      <span class="total-label">Time logged</span>
      <span class="total-value">${formatMinutes(minutes).replace(/([hm])/g, '<small>$1</small>')}</span>
    </div>
    <dl class="secondary">
      <div class="metric">
        <dt>Prompts</dt><dd>${formatNumber(prompts)}</dd>
      </div>
      <div class="metric">
        <dt>Sessions</dt><dd>${formatNumber(sessions)}</dd>
      </div>
      <div class="metric">
        <dt>Projects</dt><dd>${formatNumber(projects)}</dd>
      </div>
    </dl>`;
}

/** Show a bounded UTC timeline even when an export spans years. */
function renderTrend(data: ClockworkExport): void {
  const buckets = trendBuckets(data, _activePreset);
  const peak = Math.max(0, ...buckets.map(bucket => bucket.minutes));
  if (!peak) return;
  const { first, last } = buckets[0];
  const step = ordinal(last) - ordinal(first) + 1;
  const period = step === 1 ? 'Daily' : step === 7 ? 'Weekly' : `Every ${step / 7} weeks`;
  const range = (from: string, to: string) => from === to ? from : `${from} – ${to}`;
  const caption = _activePreset === 'all'
    ? `${range(first, buckets[buckets.length - 1].last)} · ${period}`
    : `Last ${buckets.length} days`;
  const timeline = el('timeline')!;
  const bars = buckets.map(({ minutes }) =>
    `<span style="height:${100 * minutes / peak}%"></span>`,
  ).join('');
  timeline.innerHTML = `
    <figure class="trend">
      <figcaption><span>${caption} · UTC</span><strong></strong></figcaption>
      <div>${bars}
        <input type="range" min="0" max="${buckets.length - 1}" aria-label="Time logged by date">
      </div>
    </figure>`;

  const slider = timeline.querySelector('input')!;
  slider.style.setProperty('--bucket', (100 / buckets.length) + '%');
  const reading = timeline.querySelector('strong')!;
  const columns = timeline.querySelectorAll('.trend div span');
  let selected = buckets.findIndex(bucket => bucket.minutes === peak);
  function select(index: number, initial = false) {
    columns[selected].classList.remove('selected');
    selected = index;
    columns[index].classList.add('selected');
    const bucket = buckets[index];
    const label = range(bucket.first, bucket.last) + ' · ' + formatMinutes(bucket.minutes);
    slider.value = String(index);
    slider.setAttribute('aria-valuetext', label);
    reading.textContent = initial ? 'Peak ' + formatMinutes(peak) : label;
    seekCassette((index + .5) / buckets.length, initial);
  }
  select(selected, true);
  slider.oninput = () => select(slider.valueAsNumber);
  slider.onfocus = () => select(selected);
  slider.onpointermove = event => {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    const rect = slider.getBoundingClientRect();
    const i = Math.floor((event.clientX - rect.left) / rect.width * buckets.length);
    if (i >= 0 && i < buckets.length) select(i);
  };
}

/** Validate a parsed export and render it, or show a clear error. */
function show(data: ClockworkExport, source: Source): void {
  if (!isSchemaSupported(data.schema)) {
    renderError(
      `This file reports schema "${data.schema ?? '(missing)'}".`,
      `meter reads ${ACCEPTED_SCHEMAS_LABEL}. Re-export with a current clockwork build.`,
    );
    return;
  }
  const shapeErr = structuralError(data);
  if (shapeErr) {
    renderError('This export is malformed.', shapeErr);
    return;
  }
  data = normalizePrompts(data);
  _rawData = data;
  _compareData = null;
  _currentSource = source;
  _activePreset = 'all';
  _activityRange = '12w';
  _providerFilter = 'all';
  _minSession = 0;
  _yMetric = 'minutes';
  renderMeta(data, source);
  rerender(data);
}

function setResetVisible(visible: boolean): void {
  const reset = el('reset');
  if (reset) reset.toggleAttribute('hidden', !visible);
}

/** Load the data bundled with the deployed site. */
async function loadPublished(): Promise<void> {
  setResetVisible(false);
  try {
    // Base-path-aware fetch — critical for the /meter/ Pages subpath.
    const res = await fetch(`${import.meta.env.BASE_URL}clockwork-data.json`);
    if (!res.ok) {
      renderError(
        `Could not load clockwork-data.json (HTTP ${res.status}).`,
        'Run the build so scripts/prepare-data.mjs writes it, or load a .json above.',
      );
      return;
    }
    show((await res.json()) as ClockworkExport, { kind: 'published' });
  } catch (err) {
    renderError(
      "clockwork-data.json couldn't be read.",
      `${err instanceof Error ? err.message : String(err)} Re-export it or load a .json above.`,
    );
  }
}

/** Read and render a file the visitor picked or dropped, entirely in-browser. */
function loadFromFile(file: File): void {
  if (file.size > MAX_FILE_BYTES) {
    setResetVisible(true);
    renderError(
      `"${file.name}" is too large to open.`,
      `meter caps loaded files at ${Math.round(MAX_FILE_BYTES / (1024 * 1024))} MB. Clockwork exports are usually much smaller, so check that you picked the right file.`,
    );
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    setResetVisible(true);
    let data: ClockworkExport;
    try {
      data = JSON.parse(String(reader.result)) as ClockworkExport;
    } catch (err) {
      renderError(
        `"${file.name}" isn't valid JSON.`,
        `${err instanceof Error ? err.message : String(err)} Export it with clockwork and try again.`,
      );
      return;
    }
    if (!isSchemaSupported(data.schema)) {
      // Let show() handle the schema error properly
      show(data, { kind: 'upload', filename: file.name });
      return;
    }

    const shapeErr = structuralError(data);
    if (shapeErr) {
      renderError('This export is malformed.', shapeErr);
      return;
    }

    // Auto-detect comparison only between two user-uploaded single-provider files.
    // The first upload must replace the built-in published sample.
    const isComparison = shouldCompareUpload(
      _rawData,
      _currentSource?.kind ?? null,
      data,
    );

    if (isComparison) {
      _compareData = normalizePrompts(data);
      if (_rawData && _currentSource) {
        renderMeta(_rawData, _currentSource, data);
        rerender(_rawData);
      }
    } else {
      show(data, { kind: 'upload', filename: file.name });
    }
  };
  reader.onerror = () => {
    setResetVisible(true);
    renderError(`Couldn't read "${file.name}".`, 'Try loading the file again.');
  };
  reader.readAsText(file);
}

function clearCompare(): void {
  _compareData = null;
  if (_rawData && _currentSource) {
    renderMeta(_rawData, _currentSource);
    rerender(_rawData);
  }
}



function wireControls(): void {
  const loadBtn = el('load');
  const resetBtn = el('reset');
  const input = el('file-input') as HTMLInputElement | null;
  const dropzone = el('dropzone');

  loadBtn?.addEventListener('click', () => input?.click());
  resetBtn?.addEventListener('click', () => void loadPublished());

  // Copyable command blocks in the how-to: click the icon or double-click the
  // command itself to copy it to the clipboard.
  const copyCommand = (cmd: Element): void => {
    const text = cmd.querySelector('code')?.textContent?.trim();
    const btn = cmd.querySelector<HTMLElement>('.cmd-copy');
    if (!text || !btn) return;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        btn.classList.add('copied');
        window.setTimeout(() => btn.classList.remove('copied'), 1600);
      })
      .catch(() => {
        /* clipboard permission denied */
      });
  };
  const howto = el('howto')!;
  const guide = el('guide-toggle')!;
  guide.onclick = () => {
    howto.hidden = !howto.hidden;
    guide.setAttribute('aria-expanded', String(!howto.hidden));
    if (!howto.hidden) howto.scrollIntoView({ block: 'nearest' });
  };
  howto?.addEventListener('click', (e) => {
    const cmd = (e.target as Element).closest('.cmd');
    if ((e.target as Element).closest('.cmd-copy') && cmd) copyCommand(cmd);
  });
  howto?.addEventListener('dblclick', (e) => {
    const cmd = (e.target as Element).closest('.cmd');
    if (cmd) copyCommand(cmd);
  });
  // clear-compare is rendered dynamically inside #meta, so delegate from parent
  el('meta')?.addEventListener('click', (e) => {
    if ((e.target as Element).closest('#clear-compare')) clearCompare();
  });
  input?.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) loadFromFile(file);
    input.value = ''; // allow re-picking the same file
  });

  // Full-window drag-and-drop. A depth counter keeps the overlay stable as the
  // drag moves across child elements.
  let depth = 0;
  const setDragging = (on: boolean) => {
    depth = on ? depth + 1 : Math.max(0, depth - 1);
    document.body.classList.toggle('dragging', depth > 0);
    dropzone?.setAttribute('aria-hidden', String(depth === 0));
  };

  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    setDragging(true);
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    setDragging(false);
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging');
    dropzone?.setAttribute('aria-hidden', 'true');
    const file = e.dataTransfer?.files?.[0];
    if (file) loadFromFile(file);
  });
}

wireControls();
void loadPublished();
