/**
 * Survey colours. Mirrors the CSS custom properties in styles.css so the
 * legend swatches and the 3D materials always agree.
 */
export const palette = {
  paper: '#e9ece6',
  ink: '#1e2521',
  low: '#d6decf',
  high: '#f4f3ee',
  contour: '#8b5e34',
  water: '#2e6ea6',
  fault: '#2b201a',
  survey: '#c0177a',
  fog: '#d3dbd7',
  forest: '#3f5c3a',
  scree: '#6e6158',
  house: '#f7f6f2',
  roof: '#7c3f2c',
  flag: '#c0177a',
  stake: '#1e2521',
  cloud: '#ffffff',
  soil: '#5b4636',
  bedrock: '#b9ad9a',
  bedrockDark: '#8f8574',
  claude: '#b07a2f',
  codex: '#3f7484',
  /** Model layers, bottom (most used) up. */
  strata: ['#7d6a58', '#a8916f', '#c9b48a', '#6f7f86', '#98a69a', '#55473c', '#bfa27a', '#86998f'],
  /** Token kinds when daily blocks carry no per-model split: cache read, cache write, input, output. */
  strataKinds: ['#a8957a', '#c9b48a', '#7f8f86', '#55473c'],
} as const;

export const layerColors = {
  provider(p: string | null): string {
    if (p === 'claude') return palette.claude;
    if (p === 'codex') return palette.codex;
    return palette.low;
  },
};

export type LayerKey =
  | 'contours'
  | 'trails'
  | 'strata'
  | 'block'
  | 'rivers'
  | 'forest'
  | 'scree'
  | 'flags'
  | 'settlements'
  | 'faults'
  | 'clouds'
  | 'stakes'
  | 'labels';
