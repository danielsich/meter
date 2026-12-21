import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/source-serif-4/latin-400-italic.css';
import '@fontsource/source-serif-4/latin-500-italic.css';
import './styles.css';
import type { ClockworkExport } from './clockwork.ts';
import { ACCEPTED_SCHEMAS_LABEL, MAX_FILE_BYTES, isSchemaSupported, structuralError } from './validate.ts';
import { normalizePrompts } from './normalize.ts';
import { filterByProvider, filterExport, providersOf, allPrompts, hourHistogram, ordinal } from './stats.ts';
import { blockStatus, type BlockInfo, type BlockKey } from './blocks.ts';
import { buildSurvey, busiestHour, exportSpan, surface, trailingSpan, type Metric, type Span, type Survey } from './survey.ts';
import { cellReadout, overviewReadout, sessionReadout } from './readout.ts';
import { renderFieldbook } from './fieldbook.ts';
import { esc, hintHTML, intervalLabel, metricValue, providerName, utcDay } from './fmt.ts';
import type { LayerKey } from './map/palette.ts';
import type { Cell, SurveyScene } from './map/scene.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type Source = { kind: 'sample' } | { kind: 'file'; name: string };
type RangeKey = 'all' | '90' | '30' | '7' | 'custom';

const state = {
  raw: null as ClockworkExport | null,
  source: { kind: 'sample' } as Source,
  provider: 'all',
  range: 'all' as RangeKey,
  custom: null as Span | null,
  metric: 'minutes' as Metric,
  layers: new Set<LayerKey>(['contours', 'trails', 'strata', 'block', 'rivers', 'forest', 'scree', 'flags', 'settlements', 'faults', 'clouds', 'labels']),
  cursor: null as Cell | null,
  session: null as { row: number; index: number } | null,
};

let survey: Survey | null = null;
let view: ClockworkExport | null = null;
let status: Record<BlockKey, BlockInfo> | null = null;
let scene: SurveyScene | null = null;
let sceneFailed = false;
let sceneLoading: Promise<void> | null = null;

// ---------- loading ----------

function showAlert(title: string, detail: string) {
  const el = $('alert');
  el.innerHTML = `<strong>${esc(title)}</strong> <span>${esc(detail)}</span><button type="button" class="btn quiet" aria-label="Dismiss message">Dismiss</button>`;
  el.hidden = false;
  el.querySelector('button')!.onclick = () => (el.hidden = true);
}

function accept(data: ClockworkExport, source: Source): boolean {
  if (!data || typeof data !== 'object' || !isSchemaSupported(data.schema)) {
    const schema = data && typeof data === 'object' && 'schema' in data ? String(data.schema) : '(missing)';
    showAlert(
      `This file reports schema "${schema}", which meter can't read.`,
      `meter reads ${ACCEPTED_SCHEMAS_LABEL}. Export again with Clockwork 0.6 or later: clockwork both export --all > clockwork-data.json.${state.raw ? ' The map still shows the previous data.' : ''}`,
    );
    return false;
  }
  const shape = structuralError(data);
  if (shape) {
    showAlert('This export is malformed.', `${shape} Export it again with Clockwork.${state.raw ? ' The map still shows the previous data.' : ''}`);
    return false;
  }
  $('alert').hidden = true;
  // Read block presence before normalization folds human_prompts into prompts.
  status = blockStatus(data);
  state.raw = normalizePrompts(data);
  state.source = source;
  state.provider = 'all';
  state.range = 'all';
  state.custom = null;
  state.cursor = null;
  state.session = null;
  if (state.metric === 'tokens' && !status.tokens.present) state.metric = 'minutes';
  $('sample').hidden = source.kind === 'sample';
  render({ reframe: true });
  return true;
}

async function loadSample() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}clockwork-data.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    accept((await res.json()) as ClockworkExport, { kind: 'sample' });
  } catch (err) {
    showAlert(
      "The sample data couldn't be loaded.",
      `${err instanceof Error ? err.message : String(err)}. Open your own export instead, or run npm run build to generate the sample.`,
    );
    setMapStatus('Open an export to draw the map.');
  }
}

function loadFile(file: File) {
  if (file.size > MAX_FILE_BYTES) {
    showAlert(`"${file.name}" is too large to open.`, `meter opens files up to ${Math.round(MAX_FILE_BYTES / 1048576)} MB. Clockwork exports are usually far smaller, so check that you picked the right file.`);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    let data: ClockworkExport;
    try {
      data = JSON.parse(String(reader.result));
    } catch (err) {
      showAlert(
        `"${file.name}" isn't valid JSON.`,
        `${err instanceof Error ? err.message : String(err)}. Export it again with clockwork both export --all > clockwork-data.json and open the new file.${state.raw ? ' The map still shows the previous data.' : ''}`,
      );
      return;
    }
    accept(data, { kind: 'file', name: file.name });
  };
  reader.onerror = () => showAlert(`"${file.name}" couldn't be read.`, 'Check that the file still exists and try opening it again.');
  reader.readAsText(file);
}

// ---------- derived view ----------

function currentSpan(raw: ClockworkExport): Span | null {
  const full = exportSpan(raw);
  if (!full) return null;
  if (state.range === 'custom' && state.custom) return state.custom;
  if (state.range === 'all' || state.range === 'custom') return full;
  return trailingSpan(full, Number(state.range));
}

function derive() {
  const raw = state.raw!;
  let data = state.provider === 'all' ? raw : filterByProvider(raw, state.provider);
  const span = currentSpan(raw);
  const full = exportSpan(raw);
  if (span && full && (span.start !== full.start || span.end !== full.end)) data = filterExport(data, { startDate: span.start, endDate: span.end });
  view = data;
  survey = buildSurvey(data, span);
}

// ---------- controls ----------

function segmented(id: string, options: { value: string; label: string; disabled?: string }[], current: string, onPick: (v: string) => void) {
  const box = $(id);
  const legend = box.querySelector('legend')!.outerHTML;
  box.innerHTML =
    legend +
    options
      .map(
        (o) =>
          `<label${o.disabled ? ` title="${esc(o.disabled)}"` : ''}><input type="radio" name="${id}" value="${esc(o.value)}"${o.value === current ? ' checked' : ''}${o.disabled ? ' disabled' : ''}><span>${esc(o.label)}</span></label>`,
      )
      .join('');
  box.onchange = (e) => onPick((e.target as HTMLInputElement).value);
}

function renderControls() {
  const raw = state.raw!;
  const providers = providersOf(raw).filter((p) => p !== 'sample');
  const prov = $('provider');
  prov.hidden = providers.length < 2;
  if (providers.length >= 2)
    segmented('provider', [{ value: 'all', label: 'Both' }, ...providers.map((p) => ({ value: p, label: providerName(p) }))], state.provider, (v) => {
      state.provider = v;
      state.cursor = null;
      state.session = null;
      render({});
    });

  const full = exportSpan(raw);
  const noDaily = full ? undefined : status!.daily.hint;
  segmented(
    'range',
    [
      { value: 'all', label: 'All' },
      { value: '90', label: 'Last 90', disabled: noDaily },
      { value: '30', label: 'Last 30', disabled: noDaily },
      { value: '7', label: 'Last 7', disabled: noDaily },
      { value: 'custom', label: 'Custom', disabled: noDaily },
    ],
    state.range,
    (v) => {
      state.range = v as RangeKey;
      if (v === 'custom' && !state.custom && full) state.custom = currentSpanFromInputs() ?? full;
      state.cursor = null;
      state.session = null;
      render({ reframe: false });
      if (v === 'custom') $('from').focus();
    },
  );
  const from = $<HTMLInputElement>('from');
  const to = $<HTMLInputElement>('to');
  $('custom').hidden = state.range !== 'custom';
  const span = currentSpan(raw);
  if (full) {
    for (const input of [from, to]) {
      input.min = full.start;
      input.max = full.end;
    }
    from.value = span?.start ?? full.start;
    to.value = span?.end ?? full.end;
  }

  segmented(
    'metric',
    [
      { value: 'minutes', label: 'Time' },
      { value: 'prompts', label: 'Prompts' },
      { value: 'tokens', label: 'Tokens', disabled: status!.tokens.present ? undefined : status!.tokens.hint },
    ],
    state.metric,
    (v) => {
      state.metric = v as Metric;
      render({});
    },
  );
}

function currentSpanFromInputs(): Span | null {
  const from = $<HTMLInputElement>('from').value;
  const to = $<HTMLInputElement>('to').value;
  if (!from || !to) return null;
  return ordinal(from) <= ordinal(to) ? { start: from, end: to } : { start: to, end: from };
}

// ---------- key (legend) ----------

const KEY: { layer: LayerKey; sym: string; name: string; what: string; block?: BlockKey }[] = [
  { layer: 'contours', sym: 'contour', name: 'Contours', what: '' },
  { layer: 'trails', sym: 'trail', name: 'Trails', what: 'Each project’s line, dashed in its assistant’s colour: ochre for Claude, teal for Codex.' },
  { layer: 'strata', sym: 'strata', name: 'Strata', what: 'Tokens per day by model, on the cut face. Deeper means more tokens.', block: 'tokens' },
  { layer: 'rivers', sym: 'river', name: 'Rivers', what: 'Lines added and deleted. Wider means more.', block: 'files' },
  { layer: 'forest', sym: 'forest', name: 'Forest', what: 'Tool calls. Denser means more.', block: 'tools' },
  { layer: 'scree', sym: 'scree', name: 'Scree', what: 'Tool calls flagged as errors. Bigger piles, more errors.', block: 'tools' },
  { layer: 'flags', sym: 'flag', name: 'Flags', what: 'Each skill on its busiest day. The most used are named.', block: 'skills' },
  { layer: 'settlements', sym: 'house', name: 'Settlements', what: 'Subagent spawns, up to three houses a day.', block: 'agents' },
  { layer: 'faults', sym: 'fault', name: 'Fault lines', what: 'Days with a context compaction.', block: 'context' },
  { layer: 'clouds', sym: 'cloud', name: 'Clouds', what: 'Days with slower replies than usual (mean turn above the median). Bigger is slower.', block: 'latency' },
  { layer: 'stakes', sym: 'stake', name: 'Stakes', what: 'Sessions, placed at their start. Taller means longer.', block: 'sessions' },
];

function renderKey(interval: number) {
  const list = $('key-list');
  list.innerHTML = KEY.map((k) => {
    const info = k.block ? status![k.block] : null;
    const off = info && !info.present;
    const what = k.layer === 'contours' ? `One line every ${intervalLabel(state.metric, interval, survey?.daily ?? true)}. Every fifth line is heavier.` : k.what;
    return `<li class="${off ? 'absent' : ''}">
      <label>
        <input type="checkbox" data-layer="${k.layer}"${state.layers.has(k.layer) && !off ? ' checked' : ''}${off ? ' disabled' : ''}>
        <svg class="sym" aria-hidden="true"><use href="#sym-${k.sym}"/></svg>
        <span class="k-name">${k.name}</span>
        <span class="k-what">${off ? `Not in this export. ${hintHTML(info!.hint)}` : esc(what)}</span>
      </label>
    </li>`;
  }).join('');
  list.onchange = (e) => {
    const input = e.target as HTMLInputElement;
    const layer = input.dataset.layer as LayerKey;
    if (input.checked) state.layers.add(layer);
    else state.layers.delete(layer);
    scene?.setLayers(state.layers);
  };
  const ridgeWord = state.metric === 'minutes' ? 'time logged' : state.metric === 'prompts' ? 'prompts sent' : 'tokens used';
  $('key-scale').innerHTML = `<svg class="sym" aria-hidden="true"><use href="#sym-ridge"/></svg><span><b>Ridges</b> are projects, biggest at the back. West to east runs time, one step per UTC day. Height is ${ridgeWord} that day, smoothed between days.</span>`;
}

function renderLight(): number | null {
  const prompts = state.raw ? allPrompts(view!) : null;
  const hour = prompts ? busiestHour(hourHistogram(prompts)) : null;
  $('key-light').innerHTML =
    `<svg class="sym" aria-hidden="true"><use href="#sym-sun"/></svg><span>` +
    (hour === null
      ? 'Light falls from the north-west, as on printed relief maps. Raw prompt times (--detail raw) would place it at your busiest hour.'
      : `Light falls from <b>${String(hour).padStart(2, '0')}:00</b> on a clock face, your busiest local hour for prompts. Noon shines from the south.`) +
    `</span>`;
  return hour;
}

// ---------- readout ----------

function renderReadout() {
  const box = $('readout');
  const nav = $('ro-nav');
  if (!survey || !view || !status) return;
  if (state.session) {
    box.innerHTML = sessionReadout(survey, state.session.row, state.session.index);
    nav.hidden = false;
  } else if (state.cursor) {
    box.innerHTML = cellReadout(survey, state.cursor.day, state.cursor.row, status);
    nav.hidden = !survey.daily;
  } else {
    box.innerHTML = overviewReadout(view, survey, status);
    nav.hidden = true;
  }
  nav.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) => (b.hidden = !state.cursor));
}

function setCursor(cell: Cell | null, focus = false) {
  state.cursor = cell;
  state.session = null;
  scene?.setCursor(cell);
  if (cell && focus) scene?.focusCell(cell);
  renderReadout();
}

// ---------- map ----------

function setMapStatus(text: string | null, link = false) {
  const el = $('map-status');
  el.hidden = !text;
  el.innerHTML = text ? `<p>${esc(text)}${link ? ' <a href="#fieldbook">Go to the field book</a>' : ''}</p>` : '';
}

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

async function ensureScene(): Promise<void> {
  if (scene || sceneFailed) return;
  if (!webglAvailable()) {
    sceneFailed = true;
    document.body.classList.add('no-webgl');
    setMapStatus('This browser has WebGL 2 turned off or unavailable, so the 3D map cannot be drawn. Every number is in the Reading panel and the field book below.', true);
    return;
  }
  sceneLoading ??= (async () => {
    setMapStatus('Drawing the map…');
    try {
      const { createScene } = await import('./map/scene.ts');
      scene = createScene($('map'), {
        onPick(cell, session) {
          if (session) {
            state.session = session;
            state.cursor = null;
            scene?.setCursor(null);
            renderReadout();
          } else setCursor(cell);
        },
        onHover(cell) {
          const hover = $('hover');
          if (!cell || !survey) hover.textContent = '';
          else {
            const r = survey.ridges[cell.row];
            const v = r.days[cell.day].reduce((n, d) => n + (state.metric === 'minutes' ? d.minutes : state.metric === 'prompts' ? d.prompts : d.tokens?.total ?? 0), 0);
            hover.textContent = `${r.name} · ${survey.daily ? utcDay(survey.dates[cell.day]) : 'All time'} · ${metricValue(state.metric, v)}`;
          }
        },
        onView(azimuth) {
          $('compass').style.setProperty('--rot', `${azimuth}rad`);
        },
      });
      scene.setLayers(state.layers);
      setMapStatus(null);
    } catch (err) {
      sceneFailed = true;
      document.body.classList.add('no-webgl');
      setMapStatus(`The 3D map couldn't start (${err instanceof Error ? err.message : String(err)}). Every number is in the Reading panel and the field book below.`, true);
    }
  })();
  return sceneLoading;
}

async function render({ reframe = false }: { reframe?: boolean }) {
  if (!state.raw) return;
  derive();
  renderControls();
  const s = survey!;
  const { interval } = surface(s, state.metric);
  renderKey(interval);
  const hour = renderLight();
  renderReadout();
  const sourceName = state.source.kind === 'sample' ? 'Synthetic sample data' : state.source.name;
  $('source').innerHTML =
    state.source.kind === 'sample'
      ? `<b>Sample data.</b> Synthetic, regenerated at every build. Open your own export to survey your work.`
      : `<b>${esc(state.source.name)}</b> · read in this tab only, never uploaded.`;
  $('collar-span').textContent = s.daily
    ? `${utcDay(s.dates[0], false)} – ${utcDay(s.dates.at(-1)!, false)} · ${s.dates.length} UTC days · ${s.ridges.length} ridges`
    : `All time · ${s.ridges.length} ridges · no daily detail in this export`;
  $('collar-scale').textContent = `Contour interval ${intervalLabel(state.metric, interval, s.daily)} · heights exaggerated`;
  $('fieldbook-body').innerHTML = renderFieldbook(view!, state.raw, s, status!, sourceName);
  if (!s.ridges.length) {
    setMapStatus(
      state.provider !== 'all'
        ? `No ${providerName(state.provider)} activity in this range. Choose Both or a wider range.`
        : 'No activity in this range. Choose All or a wider range.',
    );
    return;
  }
  await ensureScene();
  if (!scene) return;
  setMapStatus(null);
  scene.update({ survey: s, metric: state.metric, sunHour: hour, formatValue: (v) => metricValue(state.metric, v) }, { animate: true, reframe });
  scene.setLayers(state.layers);
  scene.setCursor(state.cursor);
}

// ---------- keyboard on the map ----------

function onMapKey(e: KeyboardEvent) {
  if (!survey || !survey.ridges.length) return;
  const days = survey.dates.length;
  const rows = survey.ridges.length;
  const turn = Math.PI / 18;
  if (e.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
    e.preventDefault();
    if (e.key === 'ArrowLeft') scene?.orbit(turn, 0);
    if (e.key === 'ArrowRight') scene?.orbit(-turn, 0);
    if (e.key === 'ArrowUp') scene?.orbit(0, turn / 2);
    if (e.key === 'ArrowDown') scene?.orbit(0, -turn / 2);
    return;
  }
  const c = state.cursor ?? { day: days - 1, row: 0 };
  let next: Cell | null = null;
  switch (e.key) {
    case 'ArrowLeft':
      next = { ...c, day: Math.max(0, c.day - (state.cursor ? 1 : 0)) };
      break;
    case 'ArrowRight':
      next = { ...c, day: Math.min(days - 1, c.day + (state.cursor ? 1 : 0)) };
      break;
    case 'ArrowUp':
      next = { ...c, row: Math.max(0, c.row - (state.cursor ? 1 : 0)) };
      break;
    case 'ArrowDown':
      next = { ...c, row: Math.min(rows - 1, c.row + (state.cursor ? 1 : 0)) };
      break;
    case 'Home':
      next = { ...c, day: 0 };
      break;
    case 'End':
      next = { ...c, day: days - 1 };
      break;
    case 'PageUp':
      next = { ...c, day: Math.max(0, c.day - 7) };
      break;
    case 'PageDown':
      next = { ...c, day: Math.min(days - 1, c.day + 7) };
      break;
    case '+':
    case '=':
      scene?.zoom(1.15);
      break;
    case '-':
    case '_':
      scene?.zoom(1 / 1.15);
      break;
    case 'Escape':
      setCursor(null);
      break;
    default:
      return;
  }
  e.preventDefault();
  if (next) setCursor(next, true);
}

// ---------- wiring ----------

function wire() {
  const input = $<HTMLInputElement>('file');
  $('open').onclick = () => input.click();
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) loadFile(file);
    input.value = '';
  };
  $('sample').onclick = () => void loadSample();
  $('reset-view').onclick = () => scene?.resetView();
  $('save').onclick = () => void savePNG();
  $('map').addEventListener('keydown', onMapKey);
  const onDates = () => {
    const span = currentSpanFromInputs();
    if (!span) return;
    state.custom = span;
    state.range = 'custom';
    state.cursor = null;
    render({});
  };
  $('from').addEventListener('change', onDates);
  $('to').addEventListener('change', onDates);
  $('ro-nav').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b || !survey) return;
    if (b.hasAttribute('data-clear')) {
      state.session = null;
      setCursor(null);
      return;
    }
    if (state.cursor) {
      const day = Math.max(0, Math.min(survey.dates.length - 1, state.cursor.day + Number(b.dataset.step)));
      setCursor({ ...state.cursor, day }, true);
    }
  });
  document.querySelectorAll<HTMLElement>('.cmd').forEach((cmd) => {
    const button = cmd.querySelector<HTMLButtonElement>('.copy')!;
    button.onclick = () => {
      const text = cmd.querySelector('code')!.textContent ?? '';
      navigator.clipboard.writeText(text).then(
        () => {
          button.textContent = 'Copied';
          setTimeout(() => (button.textContent = 'Copy'), 1600);
        },
        () => {
          button.textContent = 'Select and copy';
        },
      );
    };
  });

  let depth = 0;
  const drop = $('dropzone');
  const setDrag = (on: boolean) => {
    depth = on ? depth + 1 : Math.max(0, depth - 1);
    document.body.classList.toggle('dragging', depth > 0);
    drop.setAttribute('aria-hidden', String(depth === 0));
  };
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    setDrag(true);
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    setDrag(false);
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging');
    drop.setAttribute('aria-hidden', 'true');
    const file = e.dataTransfer?.files?.[0];
    if (file) loadFile(file);
  });
}

async function savePNG() {
  if (!scene || !survey) {
    showAlert('There is no map to save.', 'The 3D map is not available in this browser. The field book below has every number.');
    return;
  }
  const blob = await scene.snapshot();
  if (!blob) return;
  const img = await createImageBitmap(blob);
  const pad = 28;
  const foot = 64;
  const canvas = document.createElement('canvas');
  canvas.width = img.width + pad * 2;
  canvas.height = img.height + pad * 2 + foot;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#e9ece6';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const grad = g.createLinearGradient(0, pad, 0, pad + img.height);
  grad.addColorStop(0, '#dfe6e3');
  grad.addColorStop(1, '#c5cfcb');
  g.fillStyle = grad;
  g.fillRect(pad, pad, img.width, img.height);
  g.drawImage(img, pad, pad);
  g.strokeStyle = '#1e2521';
  g.lineWidth = 2;
  g.strokeRect(pad, pad, img.width, img.height);
  g.fillStyle = '#1e2521';
  const scale = Math.max(1, img.width / 1400);
  g.font = `600 ${Math.round(22 * scale)}px "Barlow Condensed", sans-serif`;
  g.fillText('meter · survey of a Clockwork export', pad, pad + img.height + 34 * scale);
  g.font = `${Math.round(15 * scale)}px "JetBrains Mono", monospace`;
  g.fillStyle = '#56605a';
  g.fillText(`${$('collar-span').textContent} · ${$('collar-scale').textContent}`, pad, pad + img.height + 56 * scale);
  canvas.toBlob((png) => {
    if (!png) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(png);
    const end = survey!.daily ? survey!.dates.at(-1) : 'all-time';
    a.download = `meter-survey-${end}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png');
}

wire();
void loadSample();
