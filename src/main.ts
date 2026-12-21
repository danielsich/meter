import '@fontsource-variable/archivo/wdth.css';
import './fonts.css';
import './styles.css';
import type { ClockworkExport } from './clockwork.ts';
import { formatBytes, layerIds, layers, measureLayers, type LayerId, type LayerMeasure } from './anatomy.ts';
import { coreHorizontal, coreVertical, mineral } from './core.ts';
import { exposureFindings, type Finding } from './exposure.ts';
import { glossary } from './glossary.ts';
import { normalizePrompts } from './normalize.ts';
import { dayExtent, trailingRange } from './rhythm.ts';
import { findingHTML, sectionHTML } from './sections.ts';
import { filterByProvider, filterExport, providersOf, type DateFilter } from './stats.ts';
import { ACCEPTED_SCHEMAS_LABEL, MAX_FILE_BYTES, escapeHtml as e, isSchemaSupported, structuralError } from './validate.ts';
import type { Ctx } from './viz.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = window.matchMedia('(max-width: 900px)');

interface Loaded {
  raw: ClockworkExport;
  norm: ClockworkExport;
  name: string;
  size: number;
  sample: boolean;
  measures: LayerMeasure[];
  findings: Finding[];
  providers: string[];
  extent: { first: string; last: string } | null;
}

type RangeKey = 'all' | '7' | '30' | '90' | 'custom';

const state: {
  file: Loaded | null;
  provider: string;
  range: RangeKey;
  custom: DateFilter | null;
  active: LayerId | null;
} = { file: null, provider: 'all', range: 'all', custom: null, active: null };

/* ───────────── loading ───────────── */

function fail(title: string, detail: string) {
  state.file = null;
  $('file-chip').innerHTML = '<span class="chip-bad">No file open</span>';
  $('provider-filter').hidden = true;
  $('range-filter').hidden = true;
  $('custom-range').hidden = true;
  $('core').innerHTML = `<div class="core-empty" aria-hidden="true"><svg viewBox="0 0 120 300"><ellipse cx="60" cy="24" rx="44" ry="12"/><path d="M16 24v240c0 6.6 19.7 12 44 12s44-5.4 44-12V24"/></svg></div>`;
  $('log').innerHTML = `<section class="error" role="alert">
      <p class="kicker">Could not cut this file open</p>
      <h1>${e(title)}</h1>
      <p>${e(detail)}</p>
      <div class="error-actions">
        <button class="btn" type="button" data-act="open">Open another export</button>
        <button class="btn ghost" type="button" data-act="sample">Back to the sample</button>
      </div>
      <p class="cmd-line"><code>clockwork both export --all &gt; clockwork-data.json</code></p>
    </section>`;
}

function accept(text: string, name: string, sample: boolean) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    fail(`“${name}” is not valid JSON.`, `${err instanceof Error ? err.message : String(err)}. Export it again with clockwork and open the new file.`);
    return;
  }
  const schema = (parsed as { schema?: unknown } | null)?.schema;
  if (!isSchemaSupported(schema)) {
    fail(
      typeof schema === 'string' ? `Schema “${schema}” is not supported.` : 'This file has no clockwork schema.',
      `meter reads ${ACCEPTED_SCHEMAS_LABEL}. Update clockwork and run the export again, or check that you picked a clockwork export.`,
    );
    return;
  }
  const shape = structuralError(parsed);
  if (shape) {
    fail('This export is malformed.', `${shape} Export it again with clockwork; hand-edited files often break here.`);
    return;
  }
  const raw = parsed as ClockworkExport;
  const norm = normalizePrompts(raw);
  state.file = {
    raw,
    norm,
    name,
    size: new Blob([text]).size,
    sample,
    measures: measureLayers(raw),
    findings: exposureFindings(raw),
    providers: providersOf(raw),
    extent: dayExtent(norm),
  };
  state.provider = 'all';
  state.range = 'all';
  state.custom = null;
  state.active = null;
  $('reset').hidden = sample;
  renderAll(true);
}

async function loadSample() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}clockwork-data.json`);
    if (!res.ok) {
      fail(`The sample could not be loaded (HTTP ${res.status}).`, 'Run npm run build so scripts/prepare-data.mjs writes it, or open your own export.');
      return;
    }
    accept(await res.text(), 'Synthetic sample', true);
  } catch (err) {
    fail('The sample could not be loaded.', `${err instanceof Error ? err.message : String(err)}. Open your own export instead.`);
  }
}

function loadFile(file: File) {
  $('reset').hidden = false;
  if (file.size > MAX_FILE_BYTES) {
    fail(
      `“${file.name}” is too large to open.`,
      `meter opens files up to ${Math.round(MAX_FILE_BYTES / 1048576)} MB. Clockwork exports are usually far smaller, so check that you picked the right file.`,
    );
    return;
  }
  file
    .text()
    .then((text) => accept(text, file.name, false))
    .catch(() => fail(`“${file.name}” could not be read.`, 'Try opening the file again.'));
}

/* ───────────── filters ───────────── */

function activeRange(): DateFilter | null {
  const f = state.file;
  if (!f || state.range === 'all') return null;
  if (state.range === 'custom') return state.custom;
  return trailingRange(f.norm, Number(state.range));
}

function ctx(): Ctx {
  const f = state.file!;
  const range = activeRange();
  let view = state.provider === 'all' ? f.norm : filterByProvider(f.norm, state.provider);
  if (range) view = filterExport(view, range);
  const rawView: ClockworkExport =
    state.provider === 'all'
      ? f.raw
      : {
          ...f.raw,
          projects: f.raw.projects.filter((p) => p.provider === state.provider),
          totals: f.raw.totals.by_provider?.[state.provider]
            ? { ...f.raw.totals.by_provider[state.provider] }
            : f.raw.totals,
        };
  return {
    view,
    rawView,
    ranged: !!range,
    provider: state.provider,
    providers: f.providers,
    range: range ? { first: range.startDate, last: range.endDate } : f.extent,
  };
}

function renderFilters() {
  const f = state.file!;
  const seg = $('provider-filter');
  seg.hidden = f.providers.length < 2;
  seg.innerHTML = ['all', ...f.providers]
    .map((p) => {
      const label = p === 'all' ? 'Both' : p === 'claude' ? 'Claude' : p === 'codex' ? 'Codex' : p;
      return `<button type="button" data-provider="${e(p)}" aria-pressed="${state.provider === p}">${e(label)}</button>`;
    })
    .join('');
  const rangeBox = $('range-filter');
  rangeBox.hidden = !f.extent;
  const opts: [RangeKey, string][] = [
    ['all', 'All time'],
    ['90', 'Last 90 days'],
    ['30', 'Last 30 days'],
    ['7', 'Last 7 days'],
    ['custom', 'Custom dates…'],
  ];
  $<HTMLSelectElement>('range-select').innerHTML = opts
    .map(([k, l]) => `<option value="${k}"${state.range === k ? ' selected' : ''}>${l}</option>`)
    .join('');
  const custom = $('custom-range');
  custom.hidden = state.range !== 'custom';
  if (f.extent) {
    for (const id of ['range-from', 'range-to']) {
      const input = $<HTMLInputElement>(id);
      input.min = f.extent.first;
      input.max = f.extent.last;
    }
    const r = state.custom ?? { startDate: f.extent.first, endDate: f.extent.last };
    $<HTMLInputElement>('range-from').value = r.startDate;
    $<HTMLInputElement>('range-to').value = r.endDate;
  }
}

/* ───────────── rendering ───────────── */

function renderChip() {
  const f = state.file!;
  $('file-chip').innerHTML = `<span class="chip-name" title="${e(f.name)}">${e(f.name)}</span><span class="chip-meta">${e(f.raw.schema.replace('clockwork/', ''))} · ${formatBytes(f.size)}</span>${
    f.sample ? '<span class="chip-tag">synthetic</span>' : '<span class="chip-tag mine">in this tab only</span>'
  }`;
}

function renderCore() {
  const f = state.file;
  if (!f) return;
  const box = $('core');
  if (narrow.matches) {
    box.innerHTML = coreHorizontal(f.measures) + '<p class="core-cap" aria-live="polite">Tap a layer to jump to it</p>';
  } else {
    const h = Math.max(520, Math.round((box.clientHeight || 700) * (300 / (box.clientWidth || 300))));
    const total = f.measures.reduce((s, m) => s + m.bytes, 0);
    box.innerHTML =
      coreVertical(f.measures, h - 64) +
      `<p class="core-legend">Thickness grows with √bytes of compact JSON (${formatBytes(total)}). Hatched layers are absent.</p>`;
  }
  markActive(state.active);
}

function introHTML(): string {
  const f = state.file!;
  const raw = f.raw;
  const exported = (() => {
    const d = new Date(raw.generated_at);
    return Number.isNaN(d.getTime()) ? raw.generated_at || '–' : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  })();
  const providers = (raw.providers ?? [raw.provider]).filter((p) => p && p !== 'sample');
  const present = f.measures.filter((m) => m.present).length;
  const rows: [string, string][] = [
    ['Specimen', f.sample ? 'Synthetic sample, generated at build time' : f.name],
    ['Schema', raw.schema],
    ['Exported', exported],
    ['Assistants', providers.map((p) => (p === 'claude' ? 'Claude' : p === 'codex' ? 'Codex' : p)).join(' + ') || '–'],
    ['Span (UTC)', f.extent ? `${f.extent.first} → ${f.extent.last}` : 'no daily rows'],
    ['Size', `${formatBytes(f.size)} on disk, ${formatBytes(f.measures.reduce((s, m) => s + m.bytes, 0))} as compact JSON`],
    ['Layers', `${present} of ${layerIds.length} present`],
  ];
  const counts = { identifies: 0, reveals: 0 };
  for (const x of f.findings) if (x.level === 'identifies' || x.level === 'reveals') counts[x.level]++;
  return `<section class="intro" aria-labelledby="intro-h">
      <p class="kicker">Anatomy of a clockwork export</p>
      <h1 id="intro-h">${f.sample ? 'A clockwork export, cut open.' : 'Your export, cut open.'}</h1>
      <p class="lead">The drilled core beside this text is this file. Each layer is one kind of block, as thick as the bytes it takes. Scroll to drill from the header down to the raw timestamps. Point at a key in the file and its marks light up in the chart.</p>
      <div class="intro-grid">
        <dl class="tag">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${e(v)}</dd></div>`).join('')}</dl>
        <div class="how">
          <p>${f.sample ? 'This is synthetic data. To see your own, run' : 'Made with'}</p>
          <div class="cmd"><code>clockwork both export --all &gt; clockwork-data.json</code><button type="button" class="copy" data-copy="clockwork both export --all > clockwork-data.json">Copy</button></div>
          <p class="small">then choose <strong>Open export</strong> or drop the file anywhere on this page. It is read in this tab and never uploaded.</p>
          <button type="button" class="lens-cta" data-act="uv">
            <span class="uv-bulb" aria-hidden="true"></span>
            <span><strong>${counts.identifies} fields can identify you, ${counts.reveals} reveal your habits.</strong> Turn on the privacy lens</span>
          </button>
        </div>
      </div>
    </section>`;
}

function exposureHTML(): string {
  const f = state.file!;
  return `<section class="exposure" id="exposure" aria-labelledby="exp-h">
      <header><p class="kicker">Privacy lens</p><h2 id="exp-h">What this file says about you</h2>
      <p>Computed from the file in this tab. Before you share an export or a screenshot, check these rows. <code>--anonymize</code> helps with names and paths, not with timing.</p></header>
      <ul class="findings">${f.findings.map((x) => findingHTML(x, true)).join('')}</ul>
    </section>`;
}

function renderLog() {
  const f = state.file!;
  const c = ctx();
  const total = f.measures.reduce((s, m) => s + m.bytes, 0);
  const sections = f.measures.map((m) => sectionHTML(m, total, c, f.findings)).join('');
  const filterNote =
    c.ranged || c.provider !== 'all'
      ? `<p class="filter-note" role="status">Charts show ${c.provider === 'all' ? 'both assistants' : e(c.provider)}${
          c.ranged && c.range ? `, ${c.range.first} to ${c.range.last} (UTC)` : ''
        }. The core and the excerpts always show the whole file.</p>`
      : '';
  $('log').innerHTML = `${introHTML()}${exposureHTML()}${filterNote}<div class="layers">${sections}</div>
    <section class="bottom"><p class="kicker">End of core</p><p>That is every byte of ${f.sample ? 'the sample' : 'your file'}. ${
      f.sample ? 'Open your own export to see what yours holds.' : 'Reload the page or choose Sample data to forget it.'
    }</p></section>`;
  observeSections();
}

function renderAll(fresh = false) {
  if (!state.file) return;
  renderChip();
  renderFilters();
  renderLog();
  if (fresh) {
    renderCore();
    document.body.classList.remove('drilled', 'settled');
    requestAnimationFrame(() => document.body.classList.add('drilled'));
    window.setTimeout(() => document.body.classList.add('settled'), 1600);
  }
}

/* ───────────── core ↔ log ───────────── */

let observer: IntersectionObserver | null = null;
function observeSections() {
  observer?.disconnect();
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) markActive((entry.target as HTMLElement).dataset.layer as LayerId);
    },
    { rootMargin: '-40% 0px -55% 0px' },
  );
  document.querySelectorAll<HTMLElement>('.layer').forEach((s) => observer!.observe(s));
}

function markActive(id: LayerId | null) {
  state.active = id;
  document.querySelectorAll('.stratum').forEach((g) => g.classList.toggle('is-active', (g as SVGElement).dataset.layer === id));
  const cap = document.querySelector('.core-cap');
  if (cap && id) {
    const m = state.file?.measures.find((x) => x.id === id);
    cap.innerHTML = `<i style="background:${mineral[id]}"></i>${e(layers[id].title)} <span>${m?.present ? formatBytes(m.bytes) : 'absent'}</span>`;
  }
}

function goTo(id: string) {
  const target = document.getElementById(`layer-${id}`);
  if (!target) return;
  target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  target.querySelector<HTMLElement>('h2')?.setAttribute('tabindex', '-1');
  target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
}

/* ───────────── key ↔ mark highlighting ───────────── */

let hotSection: HTMLElement | null = null;
function setHot(section: HTMLElement | null, k: string | null) {
  if (hotSection && hotSection !== section) clearHot(hotSection);
  hotSection = section;
  if (!section) return;
  if (!k) return clearHot(section);
  section.classList.add('has-hot');
  section.querySelectorAll<HTMLElement>('[data-k]').forEach((el) => el.classList.toggle('hot', el.dataset.k === k));
  const gloss = section.querySelector('.gloss');
  if (gloss) gloss.innerHTML = `<code>${e(k)}</code> ${e(glossary[k] ?? 'A field of this block.')}`;
}
function clearHot(section: HTMLElement) {
  section.classList.remove('has-hot');
  section.querySelectorAll('.hot').forEach((el) => el.classList.remove('hot'));
}

/* ───────────── scrubbing ───────────── */

function readout(mark: Element) {
  const vb = mark.closest('.vb');
  const out = vb?.querySelector('.readout');
  if (!out) return;
  vb!.querySelectorAll('.cur').forEach((el) => el.classList.remove('cur'));
  mark.classList.add('cur');
  out.textContent = (mark as HTMLElement).dataset.tip ?? '';
}

function scrubKey(ev: KeyboardEvent, scrub: HTMLElement) {
  const marks = [...scrub.querySelectorAll<HTMLElement>('[data-tip]')];
  if (!marks.length) return;
  const cur = marks.findIndex((m) => m.classList.contains('cur'));
  let next = cur;
  if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = cur < 0 ? 0 : Math.min(marks.length - 1, cur + 1);
  else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = cur < 0 ? marks.length - 1 : Math.max(0, cur - 1);
  else if (ev.key === 'Home') next = 0;
  else if (ev.key === 'End') next = marks.length - 1;
  else if (ev.key === 'Escape') {
    marks.forEach((m) => m.classList.remove('cur'));
    const out = scrub.closest('.vb')?.querySelector('.readout');
    if (out) out.innerHTML = '&nbsp;';
    return;
  } else return;
  ev.preventDefault();
  readout(marks[next]);
}

/* ───────────── privacy lens ───────────── */

function setLens(on: boolean) {
  document.body.classList.toggle('uv', on);
  $('uv').setAttribute('aria-pressed', String(on));
}

/* ───────────── wiring ───────────── */

function wire() {
  const input = $<HTMLInputElement>('file-input');
  $('load').addEventListener('click', () => input.click());
  $('reset').addEventListener('click', () => void loadSample());
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) loadFile(file);
    input.value = '';
  });
  $('uv').addEventListener('click', () => setLens(!document.body.classList.contains('uv')));
  document.addEventListener('keydown', (ev) => {
    const t = ev.target as HTMLElement;
    if (ev.key.toLowerCase() === 'u' && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !/INPUT|SELECT|TEXTAREA/.test(t.tagName))
      setLens(!document.body.classList.contains('uv'));
  });

  $('provider-filter').addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest<HTMLButtonElement>('[data-provider]');
    if (!b) return;
    state.provider = b.dataset.provider!;
    renderAll();
    $('provider-filter').querySelector<HTMLButtonElement>(`[data-provider="${CSS.escape(state.provider)}"]`)?.focus();
  });
  $<HTMLSelectElement>('range-select').addEventListener('change', (ev) => {
    state.range = (ev.target as HTMLSelectElement).value as RangeKey;
    if (state.range === 'custom' && !state.custom && state.file?.extent)
      state.custom = { startDate: state.file.extent.first, endDate: state.file.extent.last };
    renderAll();
    $('range-select').focus();
  });
  for (const id of ['range-from', 'range-to'])
    $(id).addEventListener('change', () => {
      let a = $<HTMLInputElement>('range-from').value;
      let b = $<HTMLInputElement>('range-to').value;
      if (!a || !b) return;
      if (a > b) [a, b] = [b, a];
      state.custom = { startDate: a, endDate: b };
      renderAll();
      $(id).focus();
    });

  const core = $('core');
  core.addEventListener('click', (ev) => {
    const g = (ev.target as Element).closest<SVGElement>('.stratum');
    if (g) goTo(g.dataset.layer!);
  });
  core.addEventListener('keydown', (ev) => {
    const g = (ev.target as Element).closest<SVGElement>('.stratum');
    if (!g) return;
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      goTo(g.dataset.layer!);
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
      ev.preventDefault();
      const all = [...core.querySelectorAll<SVGElement>('.stratum')].sort(
        (a, b) => layerIds.indexOf(a.dataset.layer as LayerId) - layerIds.indexOf(b.dataset.layer as LayerId),
      );
      const i = all.indexOf(g) + (ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : -1);
      all[Math.max(0, Math.min(all.length - 1, i))]?.focus();
    }
  });
  const pointSection = (id: string | undefined, on: boolean) =>
    document.getElementById(`layer-${id}`)?.classList.toggle('is-pointed', on);
  core.addEventListener('pointerover', (ev) => pointSection((ev.target as Element).closest<SVGElement>('.stratum')?.dataset.layer, true));
  core.addEventListener('pointerout', (ev) => pointSection((ev.target as Element).closest<SVGElement>('.stratum')?.dataset.layer, false));

  const log = $('log');
  log.addEventListener('pointerover', (ev) => {
    const t = ev.target as Element;
    const section = t.closest<HTMLElement>('.layer');
    const k = t.closest<HTMLElement>('[data-k]');
    if (section) setHot(section, k?.dataset.k ?? null);
    const tip = t.closest('[data-tip]');
    if (tip) readout(tip);
    const id = section?.dataset.layer;
    document.querySelectorAll('.stratum').forEach((g) => g.classList.toggle('is-hover', (g as SVGElement).dataset.layer === id));
  });
  log.addEventListener('pointerleave', () => {
    setHot(null, null);
    document.querySelectorAll('.stratum.is-hover').forEach((g) => g.classList.remove('is-hover'));
  });
  log.addEventListener('focusin', (ev) => {
    const t = ev.target as HTMLElement;
    if (t.matches('.key')) setHot(t.closest('.layer'), t.dataset.k ?? null);
  });
  log.addEventListener('keydown', (ev) => {
    const scrub = (ev.target as Element).closest<HTMLElement>('.scrub');
    if (scrub && ev.target === scrub) scrubKey(ev, scrub);
    if (ev.key === 'Escape' && hotSection) setHot(null, null);
  });
  log.addEventListener('change', (ev) => {
    const t = ev.target as HTMLInputElement;
    if (t.matches('.t-cache')) t.closest('.t-comp')?.classList.toggle('no-cache', !t.checked);
  });
  log.addEventListener('click', (ev) => {
    const t = ev.target as Element;
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'open') input.click();
    if (act === 'sample') void loadSample();
    if (act === 'uv') {
      setLens(true);
      document.getElementById('exposure')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    }
    const copy = t.closest<HTMLButtonElement>('[data-copy]');
    if (copy)
      navigator.clipboard
        ?.writeText(copy.dataset.copy!)
        .then(() => {
          copy.textContent = 'Copied';
          setTimeout(() => (copy.textContent = 'Copy'), 1600);
        })
        .catch(() => {
          copy.textContent = 'Select and copy';
        });
    const jump = t.closest<HTMLAnchorElement>('.f-jump');
    if (jump) {
      ev.preventDefault();
      goTo(jump.getAttribute('href')!.replace('#layer-', ''));
    }
  });

  // Whole-window drag and drop; a depth counter keeps the overlay steady over children.
  let depth = 0;
  const drag = (on: boolean) => {
    depth = on ? depth + 1 : Math.max(0, depth - 1);
    document.body.classList.toggle('dragging', depth > 0);
  };
  window.addEventListener('dragenter', (ev) => {
    ev.preventDefault();
    drag(true);
  });
  window.addEventListener('dragover', (ev) => ev.preventDefault());
  window.addEventListener('dragleave', (ev) => {
    ev.preventDefault();
    drag(false);
  });
  window.addEventListener('drop', (ev) => {
    ev.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging');
    const file = ev.dataTransfer?.files?.[0];
    if (file) loadFile(file);
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(renderCore, 150);
  });
  narrow.addEventListener('change', renderCore);
}

wire();
void loadSample();
