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

// Keep the projection fixed so adjoining floors share the same edge,
// even when their heights differ. Each facade is a mirrored row of bays.
function facade(height: number, seed: number, right: boolean) {
  const rows = Math.floor((height - 5) / 7);
  const windows = Array.from({ length: rows * 7 }, (_, i) => {
    const light = Math.sin((i + seed * 53 + Number(right) * 17) ** 2 * 1.37);
    return `<rect x="${4 + i % 7 * 5}" y="${4 + Math.floor(i / 7) * 7}" width="3.1" height="4"
      fill="${light > .96 ? '#fff' : 'currentColor'}" opacity="${light > .32 ? .89 : .22}"/>`;
  }).join('');
  return `<g transform="translate(${right ? 86 : 2} -6) scale(${right ? -1 : 1} 1) matrix(1 ${12 / 42} 0 1 0 0)">
    <rect width="42" height="${height}" fill="#091323"/>
    <rect width="42" height="${height}" fill="url(#wall-${seed})" opacity="${right ? .56 : 1}"/>
    ${windows}
    <path d="M1 0V${height} M41 0V${height}" stroke="currentColor" opacity=".48"/>
    <path d="M0 1H42" stroke="currentColor" stroke-width="2"/>
    <path d="M0 2H42" stroke="white" opacity=".4"/>
  </g>`;
}

export function layerStack(measures: LayerMeasure[]) {
  const depths = layerDepths(measures);
  return measures.map(({ id, bytes, present }, i) => {
    const height = 32 + Math.round(depths[i]);
    const size = present ? formatBytes(bytes) : 'Missing';
    return `<button type="button" class="stratum${present ? '' : ' is-absent'}" data-layer="${id}"
      style="--min:${mineral[id]};--floor:${height}px;--level:${measures.length - i}"
      aria-label="${escapeHtml(layers[id].title)}, ${size}">
      <svg viewBox="0 0 88 ${height}" aria-hidden="true">
        <defs>
          <linearGradient id="wall-${i}">
            <stop stop-color="currentColor" stop-opacity=".48"/>
            <stop offset=".68" stop-color="currentColor" stop-opacity=".12"/>
            <stop offset="1" stop-color="currentColor" stop-opacity=".36"/>
          </linearGradient>
        </defs>
        <path d="M2 -6L44 -18L86 -6L44 6Z" fill="#192d42" stroke="currentColor"/>
        <path d="M10 -6L44 -15.7L78 -6L44 3.7Z" fill="currentColor" opacity=".32"/>
        ${i === 0 ? `<path d="M25 -7v-5l19 -5 19 5v5L44 -2Z" fill="#17283c" stroke="currentColor"/>
          <path d="M25 -12l19 5 19 -5 -19 -5Z" fill="currentColor"/>
          <path d="M44 -12V-33 M50 -11V-23" stroke="currentColor" stroke-width="1.5"/>
          <circle cx="44" cy="-33" r="2" fill="#ffb257" style="filter:drop-shadow(0 0 3px #ff8522)"/>` : ''}
        ${present ? facade(height,i,false) + facade(height,i,true) :
          `<path d="M2 -6L44 6L86 -6v${height}L44 ${height+6}L2 ${height-6}Z" fill="#101c2a" stroke="currentColor" stroke-dasharray="3 3"/>`}
      </svg>
      <span class="layer-name">${escapeHtml(layers[id].title)}</span>
      <span class="layer-size">${size}</span>
    </button>`;
  }).join('');
}
