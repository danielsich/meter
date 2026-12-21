/**
 * The signature: the export drawn as a drilled core sample. Each stratum is one
 * block of the file; thickness follows √bytes, labels give real bytes.
 * Vertical on wide screens, laid in a core box (horizontal) on narrow ones.
 */
import { formatBytes, layers, thicknesses, type LayerId, type LayerMeasure } from './anatomy.ts';
import { escapeHtml } from './validate.ts';

export const mineral: Record<LayerId, string> = {
  envelope: '#B7CDE5',
  totals: '#7793BC',
  projects: '#40C3A8',
  tokens: '#549FF8',
  tools: '#F2A746',
  skills: '#AD8AFF',
  files: '#F48172',
  context: '#97CC66',
  latency: '#53C4EC',
  agents: '#EC81A9',
  daily: '#F4CA7B',
  sessions: '#6EADCB',
  timestamps: '#8187DB',
};

/** Short key names for the core labels. */
const keyLabel: Record<LayerId, string> = {
  envelope: 'header',
  totals: 'totals',
  projects: 'projects[]',
  tokens: 'tokens',
  tools: 'tools',
  skills: 'skills',
  files: 'files',
  context: 'context',
  latency: 'latency',
  agents: 'agents',
  daily: 'daily[]',
  sessions: 'sessions[]',
  timestamps: 'prompts[]',
};

const defs = `
<defs>
  <linearGradient id="cyl-v" x1="0" x2="1" y1="0" y2="0">
    <stop offset="0" stop-color="#000" stop-opacity=".34"/>
    <stop offset=".22" stop-color="#000" stop-opacity=".06"/>
    <stop offset=".36" stop-color="#fff" stop-opacity=".22"/>
    <stop offset=".5" stop-color="#fff" stop-opacity="0"/>
    <stop offset=".85" stop-color="#000" stop-opacity=".22"/>
    <stop offset="1" stop-color="#000" stop-opacity=".42"/>
  </linearGradient>
  <linearGradient id="cyl-h" x1="0" x2="0" y1="0" y2="1">
    <stop offset="0" stop-color="#000" stop-opacity=".3"/>
    <stop offset=".25" stop-color="#fff" stop-opacity=".22"/>
    <stop offset=".45" stop-color="#fff" stop-opacity="0"/>
    <stop offset="1" stop-color="#000" stop-opacity=".4"/>
  </linearGradient>
  <pattern id="void" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect width="6" height="6" fill="#16273B"/><line x1="0" y1="0" x2="0" y2="6" stroke="#9AA6A2" stroke-width="1.4"/>
  </pattern>
  <filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.012 0.42" numOctaves="2" seed="7" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 0.95" result="a"/>
    <feComposite in="a" in2="SourceGraphic" operator="in" result="g"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="g"/></feMerge>
  </filter>
  <filter id="grain-h" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.42 0.012" numOctaves="2" seed="7" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 0.95" result="a"/>
    <feComposite in="a" in2="SourceGraphic" operator="in" result="g"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="g"/></feMerge>
  </filter>
</defs>`;

function aria(m: LayerMeasure, total: number) {
  const def = layers[m.id];
  return m.present
    ? `${def.title}, ${formatBytes(m.bytes)}, ${((100 * m.bytes) / total).toFixed(1)} percent of the file`
    : `${def.title}, not in this file`;
}

/** Spread label positions so none overlap, keeping them inside [lo, hi]. */
export function spread(wanted: number[], gap: number, lo: number, hi: number): number[] {
  const out = wanted.slice();
  for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i], i ? out[i - 1] + gap : lo);
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i], i < out.length - 1 ? out[i + 1] - gap : hi);
  return out;
}

export function coreVertical(measures: LayerMeasure[], height: number): string {
  const total = measures.reduce((s, m) => s + m.bytes, 0) || 1;
  const W = 300;
  const cx = 86;
  const rx = 54;
  const ry = 13;
  const gap = 5;
  const top = 24;
  const usable = height - top - 34 - gap * (measures.length - 1);
  const t = thicknesses(measures, usable);
  let y = top;
  const geo = measures.map((m, i) => {
    const g = { m, y0: y, y1: y + t[i] };
    y += t[i] + gap;
    return g;
  });
  const labelsY = spread(
    geo.map((g) => (g.y0 + g.y1) / 2 + 4),
    15.5,
    top + 4,
    height - 14,
  );
  const x0 = cx - rx;
  const x1 = cx + rx;
  // Draw bottom to top so each cap sits above the stratum below it.
  const strata = geo
    .map((g, i) => {
      const { m, y0, y1 } = g;
      const fill = m.present ? mineral[m.id] : 'url(#void)';
      const body = `M${x0} ${y0}H${x1}V${y1}A${rx} ${ry} 0 0 1 ${x0} ${y1}Z`;
      const ly = labelsY[i];
      const label = `<path class="leader" d="M${x1 + 8} ${(y0 + y1) / 2 + ry / 2}L${x1 + 22} ${(y0 + y1) / 2 + ry / 2}L${x1 + 34} ${ly - 4}L${x1 + 40} ${ly - 4}"/>
        <text class="lbl" x="${x1 + 44}" y="${ly}"><tspan class="lbl-k">${escapeHtml(keyLabel[m.id])}</tspan><tspan class="lbl-b" x="${W - 6}" text-anchor="end">${m.present ? formatBytes(m.bytes) : 'absent'}</tspan></text>`;
      return `<g class="stratum${m.present ? '' : ' is-absent'}" data-layer="${m.id}" tabindex="0" role="link" aria-label="${escapeHtml(aria(m, total))}" style="--i:${i}">
        <g class="s-move">
          <g class="s-in">
            <path class="s-body" d="${body}" fill="${fill}" ${m.present ? 'filter="url(#grain)"' : ''}/>
            <path d="${body}" fill="url(#cyl-v)" pointer-events="none"/>
            <ellipse class="s-cap" cx="${cx}" cy="${y0}" rx="${rx}" ry="${ry}" fill="${fill}"/>
            <ellipse cx="${cx}" cy="${y0}" rx="${rx}" ry="${ry}" fill="#fff" fill-opacity="${m.present ? 0.2 : 0}" class="s-sheen"/>
            <ellipse class="s-rim" cx="${cx}" cy="${y0}" rx="${rx}" ry="${ry}" fill="none"/>
          </g>
          <rect x="${x0 - 30}" y="${y0 - ry}" width="${W - x0 + 30}" height="${y1 - y0 + ry + gap}" fill="transparent"/>
        </g>
        ${label}
        <line class="tick" x1="${x0 - 22}" x2="${x0 - 10}" y1="${y0}" y2="${y0}"/>
      </g>`;
    })
    .reverse()
    .join('');
  const bottom = geo[geo.length - 1].y1;
  return `<svg class="core-svg v" viewBox="0 0 ${W} ${height}" role="group" aria-label="Layers of the file, top to bottom">${defs}
    <line class="axis" x1="${x0 - 16}" x2="${x0 - 16}" y1="${top}" y2="${bottom}"/>
    <text class="axis-t" x="${x0 - 22}" y="${top - 8}" text-anchor="start">0 B</text>
    <text class="axis-t" x="${x0 - 22}" y="${bottom + ry + 16}" text-anchor="start">${formatBytes(total)}</text>
    ${strata}
  </svg>`;
}

export function coreHorizontal(measures: LayerMeasure[]): string {
  const W = 1000;
  const H = 92;
  const cy = 44;
  const r = 30;
  const erx = 9;
  const gap = 4;
  const left = 16;
  const total = measures.reduce((s, m) => s + m.bytes, 0) || 1;
  const usable = W - left - 26 - gap * (measures.length - 1);
  const t = thicknesses(measures, usable, 22, 12);
  let x = left;
  const geo = measures.map((m, i) => {
    const g = { m, x0: x, x1: x + t[i] };
    x += t[i] + gap;
    return g;
  });
  const strata = geo
    .map(({ m, x0, x1 }, i) => {
      const fill = m.present ? mineral[m.id] : 'url(#void)';
      const body = `M${x0} ${cy - r}H${x1}A${erx} ${r} 0 0 1 ${x1} ${cy + r}H${x0}Z`;
      return `<g class="stratum${m.present ? '' : ' is-absent'}" data-layer="${m.id}" tabindex="0" role="link" aria-label="${escapeHtml(aria(m, total))}" style="--i:${i}">
        <g class="s-move"><g class="s-in">
          <path class="s-body" d="${body}" fill="${fill}" ${m.present ? 'filter="url(#grain-h)"' : ''}/>
          <path d="${body}" fill="url(#cyl-h)" pointer-events="none"/>
          <ellipse class="s-cap" cx="${x0}" cy="${cy}" rx="${erx}" ry="${r}" fill="${fill}"/>
          <ellipse cx="${x0}" cy="${cy}" rx="${erx}" ry="${r}" fill="#fff" fill-opacity="${m.present ? 0.2 : 0}"/>
          <ellipse class="s-rim" cx="${x0}" cy="${cy}" rx="${erx}" ry="${r}" fill="none"/>
        </g></g>
      </g>`;
    })
    .reverse()
    .join('');
  return `<svg class="core-svg h" viewBox="0 0 ${W} ${H}" role="group" aria-label="Layers of the file, left to right">${defs}${strata}</svg>`;
}
