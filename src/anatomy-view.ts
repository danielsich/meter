import type { ClockworkExport } from './clockwork';
import type { DateFilter } from './stats';
import { formatBytes, layerIds, layers, measureLayers, type LayerId } from './anatomy';
import { coreHorizontal, coreVertical, mineral } from './core';
import { exposureFindings } from './exposure';
import { glossary } from './glossary';
import { findingHTML, sectionHTML } from './sections';
import { escapeHtml as e } from './validate';
import { dayExtent } from './rhythm';
import styles from './anatomy.css?inline';

type Source = { raw: ClockworkExport; view: ClockworkExport; providers: string[] };
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = matchMedia('(max-width: 900px)');

// The file inspector has its own SVG definitions and chart styles. Keep them
// local to this tab, and wait until the first visit to measure the raw JSON.
export function mountAnatomy(host: HTMLElement, sources: Source[], provider: string,
                             range: DateFilter | null, minSession: number, sample: boolean) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  let cleanup: (() => void) | undefined;
  function showFile(index: number) {
    cleanup?.();
    const { raw, view, providers } = sources[index];
    const measures = measureLayers(raw);
    const total = measures.reduce((sum,m) => sum + m.bytes, 0);
    const findings = exposureFindings(raw);
    const identifies = findings.filter(f => f.level === 'identifies').length;
    const habits = findings.filter(f => f.level === 'reveals').length;
    const present = measures.filter(m => m.present);
    const ctx = {
      rawView: raw, view, providers, provider, ranged: !!range || minSession > 0,
      range: range ? { first: range.startDate, last: range.endDate } : dayExtent(view),
    };
    const filters = [provider !== 'all' && e(provider), range && `${range.startDate} – ${range.endDate} UTC`,
      minSession && `Sessions ≥ ${minSession} min`].filter(Boolean).join(' · ');
    const choices = sources.length > 1 ? `<div class="sources" role="group" aria-label="Inspect file">${sources.map((s,i) =>
      `<button data-index="${i}" aria-pressed="${index === i}">File ${i+1} · ${e(s.raw.provider ?? 'Unknown')}</button>`).join('')}</div>` : '';
    root.innerHTML = `<style>${styles}</style>
      <div class="shell">
        <aside class="core-col" aria-label="Jump to a layer">
          <div class="core" id="core"></div>
          <div class="nav"><button id="overview">↑ Overview</button>
            <button type="button" id="lens" aria-pressed="false" title="Highlight sensitive fields">Privacy lens</button>
          </div>
        </aside>
        <div class="log" id="log">
          ${choices}
          <header class="intro">
            <div class="kicker">${sample ? 'Synthetic sample' : 'Local file'} &nbsp; / &nbsp; ${e(raw.schema)}</div>
            <h2>Export anatomy</h2>
            <p>Select a layer to explore its charts and the JSON behind them. Point to a JSON field to highlight its data.</p>
            <div class="metrics">
              <div><strong>${formatBytes(total)}</strong>Compact JSON</div>
              <div><strong>${present.length} <small>/ ${measures.length}</small></strong>Layers present</div>
              <div><strong>${raw.projects.length}</strong>Project records</div>
            </div>
            <div class="strip" role="group" aria-label="Layer sizes">${present.map(m =>
              `<button data-jump="${m.id}" title="${e(layers[m.id].title)} · ${formatBytes(m.bytes)}" style="flex:${m.bytes};background:${mineral[m.id]}" aria-label="${e(layers[m.id].title)}, ${formatBytes(m.bytes)}"></button>`
            ).join('')}</div>
          </header>
          <details class="exposure" id="exposure">
            <summary><span>What this file reveals</span><span class="counts">${identifies} can identify you · ${habits} reveal habits</span></summary>
            <p>Check these fields before sharing. The privacy lens highlights sensitive values without hiding them.</p>
            <ul class="findings">${findings.map(f => findingHTML(f,true)).join('')}</ul>
          </details>
          ${filters ? `<p class="filter-note">Charts · ${filters}<br>Layer sizes, JSON and privacy findings cover the full file.</p>` : ''}
          <div class="layers">${measures.map(m => sectionHTML(m,total,ctx,findings)).join('')}</div>
        </div>
      </div>`;
    root.querySelectorAll<HTMLButtonElement>('[data-index]').forEach(btn => {
      btn.onclick = () => {
        showFile(Number(btn.dataset.index));
        root.querySelector<HTMLButtonElement>('[data-index][aria-pressed=true]')?.focus();
      };
    });
    cleanup = wire(root, measures);
  }
  return {
    show() { if (!cleanup) showFile(0); },
    dispose() { cleanup?.(); root.replaceChildren(); },
  };
}

function wire(root: ShadowRoot, measures: ReturnType<typeof measureLayers>) {
  const $ = (id: string) => root.getElementById(id)!;
  let active: LayerId | null = null;
  $('overview').onclick = () => window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
  $('lens').onclick = () => {
    const on = root.querySelector('.shell')!.classList.toggle('uv');
    $('lens').setAttribute('aria-pressed',String(on));
    if (on) ($('exposure') as HTMLDetailsElement).open = true;
  };
  root.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach(button => {
    button.onclick = () => goTo(button.dataset.jump!);
  });
  function renderCore() {
    const box = $('core');
    if (narrow.matches) {
      box.innerHTML = coreHorizontal(measures) + '<p class="core-cap" aria-live="polite">Tap a layer to jump to it</p>';
    } else {
      const h = Math.max(520, Math.round((box.clientHeight || 700) * (300 / (box.clientWidth || 300))));
      box.innerHTML =
        coreVertical(measures, h - 64) +
        `<p class="core-legend">Layer thickness scales with √bytes. Hatched layers are missing.</p>`;
    }
    markActive(active);
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) markActive((entry.target as HTMLElement).dataset.layer as LayerId);
    },
    { rootMargin: '-40% 0px -55% 0px' },
  );
  root.querySelectorAll<HTMLElement>('.layer').forEach((s) => observer.observe(s));

  function markActive(id: LayerId | null) {
    active = id;
    root.querySelectorAll('.stratum').forEach((g) => g.classList.toggle('is-active', (g as SVGElement).dataset.layer === id));
    const cap = root.querySelector('.core-cap');
    if (cap && id) {
      const m = measures.find((x) => x.id === id);
      cap.innerHTML = `<i style="background:${mineral[id]}"></i>${e(layers[id].title)} <span>${m?.present ? formatBytes(m.bytes) : 'absent'}</span>`;
    }
  }

  function goTo(id: string) {
    const target = root.getElementById(`layer-${id}`);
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
    root.getElementById(`layer-${id}`)?.classList.toggle('is-pointed', on);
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
    root.querySelectorAll('.stratum').forEach((g) => g.classList.toggle('is-hover', (g as SVGElement).dataset.layer === id));
  });
  log.addEventListener('pointerleave', () => {
    setHot(null, null);
    root.querySelectorAll('.stratum.is-hover').forEach((g) => g.classList.remove('is-hover'));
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
    const jump = t.closest<HTMLAnchorElement>('.f-jump');
    if (jump) {
      ev.preventDefault();
      goTo(jump.getAttribute('href')!.replace('#layer-', ''));
    }
  });

  const resize = new ResizeObserver(() => {
    if (core.clientWidth) renderCore();
  });
  resize.observe(core.parentElement!);
  return () => {
    resize.disconnect();
    observer.disconnect();
  };
}
