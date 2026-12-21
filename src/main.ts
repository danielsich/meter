import '@fontsource-variable/archivo/wdth.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/ibm-plex-mono/700.css';
import './styles.css';
import type { ClockworkExport } from './clockwork';
import { RACK_SIZE, buildBench, dateSpan, type Bench, type Filters, type RangeKey, type StationId } from './bench-data';
import { docketHTML, indexHTML } from './docket';
import { formatGeneratedAt } from './display';
import { hasHumanPrompts, normalizePrompts } from './normalize';
import { ACCEPTED_SCHEMAS_LABEL, MAX_FILE_BYTES, escapeHtml, isSchemaSupported, structuralError } from './validate';
import { isSample } from './upload';
import { providersOf } from './stats';
import type { BenchScene } from './bench/scene';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = {
  raw: null as ClockworkExport | null,
  human: false,
  source: { kind: 'sample' } as { kind: 'sample' } | { kind: 'file'; name: string },
  filters: { provider: 'all', range: 'all' } as Filters,
  bench: null as Bench | null,
  station: 'overview' as StationId,
  item: 0,
  day: -1,
  textOnly: false,
};
let scene: BenchScene | null = null;
let sceneLoading: Promise<void> | null = null;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}
const hasGL = webglAvailable();

// ── Loading ──────────────────────────────────────────────────────────

function showAlert(title: string, detail: string) {
  const el = $('alert');
  el.innerHTML = `<strong>${escapeHtml(title)}</strong><p>${escapeHtml(detail)}</p>${
    state.raw ? `<p class="small">The bench still shows ${state.source.kind === 'file' ? escapeHtml(state.source.name) : 'the sample data'}.</p>` : ''
  }<button type="button" class="btn quiet" id="alert-close">Dismiss</button>`;
  el.hidden = false;
  $('alert-close').onclick = () => (el.hidden = true);
  $('docket').scrollTop = 0;
}

/** Validate a parsed value; return the export or show why it cannot be used. */
function accept(data: unknown, name: string): ClockworkExport | null {
  const schema = (data as { schema?: unknown } | null)?.schema;
  if (!isSchemaSupported(schema)) {
    showAlert(
      `${name} is not a supported Clockwork export.`,
      `It reports schema "${typeof schema === 'string' ? schema : '(missing)'}". meter reads ${ACCEPTED_SCHEMAS_LABEL}. Export again with a current Clockwork: clockwork both export --all > clockwork-data.json`,
    );
    return null;
  }
  const issue = structuralError(data);
  if (issue) {
    showAlert(`${name} is damaged or incomplete.`, `${issue} Export it again with Clockwork and open the new file.`);
    return null;
  }
  return data as ClockworkExport;
}

function load(data: ClockworkExport, source: typeof state.source) {
  $('alert').hidden = true;
  state.human = hasHumanPrompts(data);
  state.raw = normalizePrompts(data);
  state.source = source;
  state.filters = { provider: 'all', range: 'all' };
  state.station = 'overview';
  state.item = 0;
  state.day = -1;
  renderSource();
  renderFilters();
  rebuild();
  scene?.resetView();
  status(source.kind === 'file' ? `Opened ${source.name}.` : 'Showing the sample data.');
}

async function loadSample() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}clockwork-data.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = accept(await res.json(), 'The sample');
    if (data) load(data, { kind: 'sample' });
  } catch (err) {
    showAlert(
      'The sample data could not be loaded.',
      `${err instanceof Error ? err.message : String(err)}. Run npm run build (or npm run dev) so the sample is generated, or open your own export.`,
    );
  }
}

function loadFile(file: File) {
  if (file.size > MAX_FILE_BYTES) {
    showAlert(`${file.name} is too large to open.`, `meter opens files up to ${MAX_FILE_BYTES / 1024 / 1024} MB. Clockwork exports are usually far smaller; check that you picked the right file.`);
    return;
  }
  file
    .text()
    .then((text) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (err) {
        showAlert(`${file.name} is not valid JSON.`, `${err instanceof Error ? err.message : String(err)}. Export it again with Clockwork and open the new file.`);
        return;
      }
      const data = accept(parsed, file.name);
      if (data) load(data, { kind: 'file', name: file.name });
    })
    .catch(() => showAlert(`${file.name} could not be read.`, 'Your browser refused to read the file. Try opening it again.'));
}

// ── Rendering ────────────────────────────────────────────────────────

function status(text: string) {
  $('status').textContent = text;
}

function renderSource() {
  const raw = state.raw!;
  const when = raw.generated_at ? formatGeneratedAt(raw.generated_at) : 'unknown date';
  $('source').innerHTML =
    state.source.kind === 'sample' || isSample(raw)
      ? `<span class="pill">Sample</span> Synthetic export · built ${escapeHtml(when)}`
      : `<span class="pill own">Your file</span> ${escapeHtml(state.source.kind === 'file' ? state.source.name : '')} · exported ${escapeHtml(when)}`;
  $('sample').hidden = state.source.kind === 'sample';
}

const RANGES: [RangeKey, string][] = [
  ['7d', '7 days'],
  ['30d', '30 days'],
  ['90d', '90 days'],
  ['all', 'All time'],
  ['custom', 'Custom'],
];

function seg(el: HTMLElement, items: [string, string][], current: string, attr: string) {
  el.innerHTML = items
    .map(([k, label]) => `<button type="button" data-${attr}="${escapeHtml(k)}" aria-pressed="${k === current}">${escapeHtml(label)}</button>`)
    .join('');
}

function renderFilters() {
  const raw = state.raw!;
  const list = providersOf(raw).filter((p) => p !== 'sample');
  const assistant = $('assistant');
  assistant.hidden = list.length < 2;
  seg(assistant, [['all', 'Both'], ...list.map((p): [string, string] => [p, p === 'claude' ? 'Claude' : p === 'codex' ? 'Codex' : p])], state.filters.provider, 'provider');
  const span = dateSpan(raw);
  const range = $('range');
  range.hidden = !span;
  seg(range, RANGES, state.filters.range, 'range');
  const custom = $('custom');
  custom.hidden = state.filters.range !== 'custom';
  const from = $<HTMLInputElement>('from');
  const to = $<HTMLInputElement>('to');
  if (span) {
    for (const input of [from, to]) {
      input.min = span.startDate;
      input.max = span.endDate;
    }
    from.value = state.filters.custom?.startDate ?? span.startDate;
    to.value = state.filters.custom?.endDate ?? span.endDate;
  }
}

function rebuild() {
  if (!state.raw) return;
  state.bench = buildBench(state.raw, state.filters);
  if (state.day < 0 || state.day >= state.bench.calendar.length) state.day = lastActiveDay(state.bench);
  renderIndex();
  renderDocket();
  if (scene) {
    scene.setBench(state.bench);
    syncScene();
  }
}

function lastActiveDay(b: Bench) {
  for (let i = b.calendar.length - 1; i >= 0; i--) if (b.calendar[i].minutes > 0) return i;
  return b.calendar.length - 1;
}

function renderIndex() {
  $('index').innerHTML = indexHTML(state.bench!, state.station);
}

function renderDocket() {
  const body = $('docket-body');
  body.innerHTML = docketHTML(state.station, {
    bench: state.bench!,
    raw: state.raw!,
    human: state.human,
    item: state.item,
    day: state.day,
    textOnly: state.textOnly || !scene,
  });
  const lifted = state.station === 'cards' && !!scene && state.item < RACK_SIZE && state.bench!.stations[1].available;
  $('flip').hidden = !lifted;
  $('back').hidden = state.station === 'overview' || !scene;
}

function syncScene() {
  if (!scene || !state.bench) return;
  const st = state.bench.stations.find((s) => s.id === state.station);
  if (state.station === 'overview') scene.resetView();
  else scene.focus(state.station, st?.available ? state.item : undefined);
  scene.setDay(state.station === 'calendar' ? state.day : null);
}

function select(station: StationId, item = 0, from: 'scene' | 'ui' = 'ui') {
  const changed = station !== state.station || item !== state.item;
  state.station = station;
  state.item = item;
  renderIndex();
  renderDocket();
  if (changed || from === 'ui') syncScene();
  const st = state.bench!.stations.find((s) => s.id === station)!;
  status(`${st.object}: ${st.available ? st.label : 'not in this export'}.`);
  if (from === 'scene' && window.matchMedia('(max-width: 899px)').matches) {
    $('docket').scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'start' });
  }
}

// ── 3D bench ─────────────────────────────────────────────────────────

async function startScene() {
  if (!hasGL || state.textOnly || scene || sceneLoading) return;
  sceneLoading = (async () => {
    const [{ createBenchScene }] = await Promise.all([
      import('./bench/scene'),
      document.fonts.load('600 20px "IBM Plex Mono"'),
      document.fonts.load('800 40px "Archivo Variable"'),
    ]);
    if (state.textOnly) return;
    const stage = $('stage');
    const hover = $('hover');
    scene = createBenchScene(stage, stage.querySelector('canvas')!, {
      pick: (station, item) => select(station, item ?? 0, 'scene'),
      hover: (text, x, y) => {
        hover.hidden = !text;
        if (text) {
          hover.textContent = text;
          hover.style.transform = `translate(${Math.round(x + 14)}px, ${Math.round(y + 14)}px)`;
        }
      },
      flipped: (back) => ($('flip').textContent = back ? 'Show punched side' : 'Turn card over'),
    });
    document.body.classList.add('has-scene');
    if (state.bench) {
      scene.setBench(state.bench);
      syncScene();
      renderDocket();
    }
  })().finally(() => (sceneLoading = null));
  await sceneLoading;
}

function setTextOnly(on: boolean) {
  state.textOnly = on;
  document.body.classList.toggle('text-only', on);
  $('view').textContent = on ? 'Show bench' : 'Text only';
  $('view').setAttribute('aria-pressed', String(on));
  if (on && scene) {
    scene.dispose();
    scene = null;
    document.body.classList.remove('has-scene');
    // A fresh canvas: a disposed WebGL context cannot be reused.
    const old = $('stage').querySelector('canvas')!;
    const fresh = document.createElement('canvas');
    fresh.setAttribute('aria-hidden', 'true');
    old.replaceWith(fresh);
  }
  if (state.bench) renderDocket();
  if (!on) void startScene();
}

// ── Wiring ───────────────────────────────────────────────────────────

function wire() {
  const input = $<HTMLInputElement>('file');
  $('open').onclick = () => input.click();
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) loadFile(f);
    input.value = '';
  };
  $('sample').onclick = () => void loadSample();
  $('view').onclick = () => setTextOnly(!state.textOnly);
  $('back').onclick = () => select('overview');
  $('flip').onclick = () => scene?.flip();

  $('assistant').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-provider]');
    if (!b || !state.raw) return;
    state.filters = { ...state.filters, provider: b.dataset.provider! };
    state.item = 0;
    renderFilters();
    rebuild();
    status(`Assistant: ${b.textContent}.`);
  };
  $('range').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-range]');
    if (!b || !state.raw) return;
    const range = b.dataset.range as RangeKey;
    state.filters = { ...state.filters, range };
    if (range === 'custom' && !state.filters.custom) {
      const span = dateSpan(state.raw);
      if (span) state.filters.custom = span;
    }
    state.item = 0;
    state.day = -1;
    renderFilters();
    rebuild();
    if (range === 'custom') $('from').focus();
    status(`Date range: ${b.textContent}.`);
  };
  const onDate = () => {
    const from = $<HTMLInputElement>('from').value;
    const to = $<HTMLInputElement>('to').value;
    if (!from || !to) return;
    state.filters = { ...state.filters, range: 'custom', custom: { startDate: from, endDate: to } };
    state.day = -1;
    rebuild();
  };
  $('from').onchange = onDate;
  $('to').onchange = onDate;

  $('index').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-station]');
    if (b) select(b.dataset.station as StationId, 0);
  };

  const docket = $('docket');
  docket.addEventListener('click', (e) => {
    const t = e.target as Element;
    const pick = t.closest<HTMLButtonElement>('[data-item]');
    if (pick) {
      select(state.station, Number(pick.dataset.item));
      docket.querySelector<HTMLButtonElement>(`[data-item="${pick.dataset.item}"]`)?.focus();
      return;
    }
    const copy = t.closest<HTMLButtonElement>('[data-copy]');
    if (copy) {
      navigator.clipboard
        .writeText(copy.dataset.copy!)
        .then(() => {
          copy.textContent = 'Copied';
          setTimeout(() => (copy.textContent = 'Copy'), 1600);
        })
        .catch(() => (copy.textContent = 'Select and copy'));
    }
  });
  // Arrow keys move through a picker; Escape returns to the overview.
  docket.addEventListener('keydown', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-item]');
    if (b && ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      const all = [...b.parentElement!.querySelectorAll<HTMLButtonElement>('[data-item]')];
      const i = all.indexOf(b);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
      e.preventDefault();
      select(state.station, Number(all[next].dataset.item));
      docket.querySelector<HTMLButtonElement>(`[data-item="${all[next].dataset.item}"]`)?.focus();
    }
  });
  docket.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id !== 'day' || !state.bench) return;
    state.day = t.valueAsNumber;
    const d = state.bench.calendar[state.day];
    const out = docket.querySelector('output');
    if (d && out) {
      const label = new Date(d.date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
      const mins = Math.floor(d.minutes);
      const time = `${Math.floor(mins / 60)}h ${mins % 60}m`;
      out.innerHTML = `<strong>${escapeHtml(label)}</strong> ${time} · ${d.prompts.toLocaleString('en-US')} prompts`;
      t.setAttribute('aria-valuetext', `${label}, ${time}`);
    }
    scene?.setDay(state.day);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.station !== 'overview' && !(e.target as Element).closest('input')) select('overview');
  });

  // Whole-window drag and drop.
  let depth = 0;
  const zone = $('dropzone');
  const setDrag = (d: number) => {
    depth = Math.max(0, d);
    document.body.classList.toggle('dragging', depth > 0);
    zone.setAttribute('aria-hidden', String(depth === 0));
  };
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    setDrag(depth + 1);
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    setDrag(depth - 1);
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    setDrag(0);
    const f = e.dataTransfer?.files?.[0];
    if (f) loadFile(f);
  });
}

function noGL() {
  const el = $('nogl');
  el.hidden = false;
  el.innerHTML = `<p><strong>The 3D bench needs WebGL 2.</strong> Your browser has it turned off or does not support it. Every figure is in the readout; use the drawers to switch between reports.</p>`;
  document.body.classList.add('no-gl');
  $('view').hidden = true;
  $('stage-note').hidden = true;
}

wire();
if (!hasGL) noGL();
void loadSample().then(() => startScene());
