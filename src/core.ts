import { formatBytes, layerDepths, layers, type LayerId, type LayerMeasure } from './anatomy.ts';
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

/** A glass plate per block. Its depth grows with the square root of the
 * byte count, while the labels and hit areas stay the same size. */
export function layerStack(measures: LayerMeasure[]) {
  const depths = layerDepths(measures);
  return measures.map(({ id, bytes, present }, i) => {
    const depth = depths[i];
    const size = present ? formatBytes(bytes) : 'Missing';
    const face = 'M5 15 Q2 14 5 13 L42 1 Q46 0 50 1 L87 13 Q90 14 87 15 L50 28 Q46 29 42 28 Z';
    const side = `M3.5 14 L46 28.5 L88.5 14 v${depth} L50 ${28+depth} Q46 ${29+depth} 42 ${28+depth} L3.5 ${14+depth} Z`;
    const lights = Array.from({length: 6}, (_, i) =>
      `<path d="M${55+i*4} ${26-i*1.35+depth/2} v1.4" stroke="currentColor" stroke-width="2.3"/>`).join('');
    return `<button type="button" class="stratum${present ? '' : ' is-absent'}" data-layer="${id}" style="--min:${mineral[id]}" aria-label="${escapeHtml(layers[id].title)}, ${size}">
      <svg viewBox="0 0 92 48" aria-hidden="true">
        <defs>
          <linearGradient id="edge-${id}">
            <stop stop-color="currentColor" stop-opacity=".7"/>
            <stop offset=".46" stop-color="currentColor" stop-opacity=".26"/>
            <stop offset=".5" stop-color="currentColor" stop-opacity=".82"/>
            <stop offset=".53" stop-color="currentColor" stop-opacity=".22"/>
            <stop offset="1" stop-color="currentColor" stop-opacity=".48"/>
          </linearGradient>
          <linearGradient id="surface-${id}" x2=".28" y2="1">
            <stop stop-color="currentColor" stop-opacity=".12"/>
            <stop offset=".7" stop-color="currentColor" stop-opacity=".5"/>
            <stop offset="1" stop-color="currentColor" stop-opacity=".85"/>
          </linearGradient>
        </defs>
        ${present ? `<path d="${side}" fill="#071328"/>
          <path d="${side}" fill="url(#edge-${id})" stroke="currentColor" stroke-width=".7"/>
          ${lights}` : ''}
        <path d="${face}" fill="#0b1829"/>
        <path class="s-body" d="${face}" fill="url(#surface-${id})" stroke="currentColor" stroke-width="1.1"/>
        ${present ? `<path d="${face}" transform="translate(9.2 2.8) scale(.8)" stroke="currentColor" stroke-width=".8" fill="none"/>
          <path d="M6 15 L43 28 Q46 29 49 28 L86 15" stroke="#fff" opacity=".58" fill="none"/>` : ''}
      </svg>
      <span class="layer-name">${escapeHtml(layers[id].title)}</span>
      <span class="layer-size">${size}</span>
    </button>`;
  }).join('');
}
