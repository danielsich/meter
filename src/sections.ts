/**
 * Section scaffolding: one log entry per layer of the core, with a real
 * excerpt of the file beside its visualization.
 */
import type { ClockworkExport, ClockworkProject } from './clockwork.ts';
import { formatBytes, layers, type LayerId, type LayerMeasure } from './anatomy.ts';
import type { Finding } from './exposure.ts';
import { renderJson } from './json-view.ts';
import { mineral } from './core.ts';
import { escapeHtml } from './validate.ts';
import { vizFor, type Ctx } from './viz.ts';

const blockKeys = new Set(['tokens', 'tools', 'skills', 'files', 'context', 'latency', 'agents']);
const deepKeys = new Set(['daily', 'sessions', 'prompts', 'human_prompts', ...blockKeys]);

function firstWith<K extends keyof ClockworkProject>(data: ClockworkExport, key: K): ClockworkProject | undefined {
  return data.projects.find((p) => {
    const v = p[key];
    return Array.isArray(v) ? v.length > 0 : v !== undefined;
  });
}

/** A real fragment of the loaded file for this layer, or null. */
export function excerpt(id: LayerId, raw: ClockworkExport): string | null {
  switch (id) {
    case 'envelope': {
      const { projects: _p, totals: _t, ...head } = raw;
      return renderJson(head, { maxItems: 4 });
    }
    case 'totals':
      return renderJson({ totals: raw.totals }, { collapse: blockKeys, maxDepth: 4 });
    case 'projects': {
      const p = raw.projects[0];
      if (!p) return renderJson({ projects: [] });
      return renderJson({ projects: [p] }, { collapse: deepKeys, maxItems: 1, maxDepth: 4 }).replace(
        /\n  \]\n\}$/,
        raw.projects.length > 1
          ? `,\n    <span class="j-more">… ${raw.projects.length - 1} more projects</span>\n  ]\n}`
          : '\n  ]\n}',
      );
    }
    case 'tokens':
    case 'tools':
    case 'skills':
    case 'files': {
      const p = firstWith(raw, id);
      const block = p?.[id] ?? raw.totals[id];
      if (!block) return null;
      return renderJson({ [id]: block }, { maxItems: id === 'tokens' ? 2 : 3, maxDepth: 4 });
    }
    case 'context':
    case 'latency':
    case 'agents': {
      const block = raw.totals[id] ?? firstWith(raw, id)?.[id];
      return block ? renderJson({ [id]: block }, { maxItems: 3, maxDepth: 4 }) : null;
    }
    case 'daily': {
      const p = firstWith(raw, 'daily');
      if (!p?.daily) return null;
      return renderJson({ daily: [p.daily[p.daily.length - 1]] }, { collapse: blockKeys, maxItems: 1 }).replace(
        /\n  \]\n\}$/,
        `,\n    <span class="j-more">… ${(p.daily.length - 1).toLocaleString('en-US')} more days in this project</span>\n  ]\n}`,
      );
    }
    case 'sessions': {
      const p = firstWith(raw, 'sessions');
      return p?.sessions ? renderJson({ sessions: p.sessions }, { maxItems: 2 }) : null;
    }
    case 'timestamps': {
      const p = firstWith(raw, 'prompts') ?? firstWith(raw, 'human_prompts');
      if (!p) return null;
      return renderJson(
        { ...(p.prompts && { prompts: p.prompts }), ...(p.human_prompts && { human_prompts: p.human_prompts }) },
        { maxItems: 3 },
      );
    }
  }
}

const levelLabel = { identifies: 'Can identify', reveals: 'Reveals habits', describes: 'Describes', none: 'Not included' };

export function findingHTML(f: Finding, linked = false): string {
  return `<li class="finding lv-${f.level}">
    <span class="f-level">${levelLabel[f.level]}</span>
    <div><strong>${escapeHtml(f.title)}</strong> <span>${escapeHtml(f.detail)}</span>
    ${f.anonymize ? `<em>${escapeHtml(f.anonymize)}</em>` : ''}</div>
    ${linked ? `<a class="f-jump" href="#layer-${f.layer}">${escapeHtml(layers[f.layer].title)}</a>` : ''}
  </li>`;
}

export function sectionHTML(m: LayerMeasure, total: number, ctx: Ctx, findings: Finding[]): string {
  const def = layers[m.id];
  const pct = total ? (100 * m.bytes) / total : 0;
  const head = `<header class="l-head">
      <p class="l-depth"><span class="sw" aria-hidden="true"></span>${
        m.present
          ? `<span>at ${formatBytes(m.offset)}</span><span>${formatBytes(m.bytes)}</span><span>${pct < 0.1 ? '<0.1' : pct.toFixed(1)}% of the file</span>`
          : '<span>absent</span>'
      }</p>
      <h2 id="h-${m.id}">${def.title}</h2>
      <p class="l-path"><code>${escapeHtml(def.path)}</code></p>
      <p class="l-lede">${def.lede}</p>
    </header>`;
  const style = `--min:${mineral[m.id]}`;
  if (!m.present) {
    return `<section class="layer is-absent" id="layer-${m.id}" data-layer="${m.id}" style="${style}" aria-labelledby="h-${m.id}">
      ${head}
      <div class="l-absent"><p><strong>Not in this file.</strong> ${escapeHtml(def.source)}</p>
      <p class="cmd-line"><code>clockwork both export --all &gt; clockwork-data.json</code></p></div>
    </section>`;
  }
  const json = excerpt(m.id, ctx.rawView);
  const mine = findings.filter((f) => f.layer === m.id && f.level !== 'none');
  const viz = vizFor(m.id, ctx);
  return `<section class="layer" id="layer-${m.id}" data-layer="${m.id}" style="${style}" aria-labelledby="h-${m.id}">
    ${head}
    <div class="l-body">
      ${json ? `<figure class="specimen">
        <figcaption>In your file${ctx.provider !== 'all' ? ` · ${escapeHtml(ctx.provider)}` : ''}</figcaption>
        <pre class="json" tabindex="0" aria-label="Excerpt of the ${escapeHtml(def.title)} block">${json}</pre>
        <p class="gloss" aria-live="polite">Point at a key to read what it holds.</p>
      </figure>` : ''}
      <div class="viz">${viz}</div>
    </div>
    ${mine.length ? `<aside class="l-expose" aria-label="What this layer exposes"><ul>${mine.map((f) => findingHTML(f)).join('')}</ul></aside>` : ''}
  </section>`;
}
