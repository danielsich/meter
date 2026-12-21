/**
 * The anatomy of an export: which block of the JSON file each byte belongs to.
 *
 * meter draws the loaded file as a drilled core. Every layer of the core is one
 * kind of block (the envelope, grand totals, project identity, token blocks …)
 * and its thickness comes from the bytes that block takes in the compact JSON.
 * Pure and DOM-free so it can be tested under `node --test`.
 */
import type { ClockworkExport } from './clockwork.ts';

export const layerIds = [
  'envelope',
  'totals',
  'projects',
  'tokens',
  'tools',
  'skills',
  'files',
  'context',
  'latency',
  'agents',
  'daily',
  'sessions',
  'timestamps',
] as const;
export type LayerId = (typeof layerIds)[number];

export interface LayerDef {
  id: LayerId;
  /** Plain name, written from the reader's side. */
  title: string;
  /** Where the block lives in the file. */
  path: string;
  /** What adds the block when it is missing. */
  source: string;
  /** One sentence: what the block is. */
  lede: string;
}

export const layers: Record<LayerId, LayerDef> = {
  envelope: {
    id: 'envelope',
    title: 'File header',
    path: 'schema · generated_at · provider · flags',
    source: 'Always present.',
    lede: 'Which schema, which assistants, when the file was made and which optional blocks were switched on.',
  },
  totals: {
    id: 'totals',
    title: 'Grand totals',
    path: 'totals · totals.by_provider',
    source: 'Always present. by_provider needs Clockwork 0.2+ (clockwork/v2).',
    lede: 'Minutes, prompts, sessions and projects summed over the whole export, and split per assistant.',
  },
  projects: {
    id: 'projects',
    title: 'Projects',
    path: 'projects[] · id · name · path · totals',
    source: 'Always present.',
    lede: 'One entry per project folder and assistant, with its name, its location on disk and its own totals.',
  },
  tokens: {
    id: 'tokens',
    title: 'Token usage',
    path: '…tokens · tokens.by_model[]',
    source: 'Export with --tokens (or --all).',
    lede: 'Input, output and cache tokens per model, repeated on totals, every project and every day.',
  },
  tools: {
    id: 'tools',
    title: 'Tool calls',
    path: '…tools · tools.by_tool[]',
    source: 'Export with --tools (or --all), Clockwork 0.5+.',
    lede: 'How often each tool was called, how often it failed and, since 0.6, how often it was retried.',
  },
  skills: {
    id: 'skills',
    title: 'Skill uses',
    path: '…skills · skills.by_skill[]',
    source: 'Export with --skills (or --all), Clockwork 0.5+.',
    lede: 'Which skills ran, who started them and when each was first and last used.',
  },
  files: {
    id: 'files',
    title: 'File edits',
    path: '…files · files.by_file[]',
    source: 'Export with --files (or --all), Clockwork 0.6+.',
    lede: 'Edits and lines added or deleted, with a per-file list on each project.',
  },
  context: {
    id: 'context',
    title: 'Context window',
    path: '…context',
    source: 'Export with --context (or --all), Clockwork 0.6+.',
    lede: 'How full the context window got and how often it was compacted.',
  },
  latency: {
    id: 'latency',
    title: 'Response times',
    path: '…latency',
    source: 'Export with --latency (or --all), Clockwork 0.6+.',
    lede: 'How long a turn took and how long the first response took, as percentiles.',
  },
  agents: {
    id: 'agents',
    title: 'Subagents',
    path: '…agents · agents.by_type[]',
    source: 'Export with --agents (or --all), Clockwork 0.6+.',
    lede: 'Subagents spawned by type, with their runs, errors, tokens and nesting depth.',
  },
  daily: {
    id: 'daily',
    title: 'Days',
    path: 'projects[].daily[]',
    source: 'Export with --detail daily, sessions or raw (raw is the default).',
    lede: 'One row per project per UTC calendar day with minutes and prompts.',
  },
  sessions: {
    id: 'sessions',
    title: 'Sessions',
    path: 'projects[].sessions[]',
    source: 'Export with --detail sessions or raw (raw is the default).',
    lede: 'Every work block with its start and end to the second, split where you were idle longer than the threshold.',
  },
  timestamps: {
    id: 'timestamps',
    title: 'Raw timestamps',
    path: 'projects[].prompts[] · human_prompts[]',
    source: 'Export with --detail raw (the default). human_prompts needs Clockwork 0.4+.',
    lede: 'The bedrock: one epoch second for every record, and since 0.4 for every message you typed.',
  },
};

export interface LayerMeasure {
  id: LayerId;
  /** Bytes in compact JSON (UTF-16 code units, which match bytes for ASCII). */
  bytes: number;
  /** Byte offset of this layer in the core, counting layers top to bottom. */
  offset: number;
  present: boolean;
  /** Number of blocks or entries of this kind. */
  count: number;
}

const blockKeys = new Set<string>(['tokens', 'tools', 'skills', 'files', 'context', 'latency', 'agents']);

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Which layer a property belongs to, given the layer of the object holding it. */
function layerFor(key: string, value: unknown, current: LayerId, depth: number): LayerId {
  if (blockKeys.has(key) && isObject(value)) return key as LayerId;
  if (depth === 0) {
    if (key === 'projects' && Array.isArray(value)) return 'projects';
    if (key === 'totals') return 'totals';
    return 'envelope';
  }
  if (current === 'projects' && depth === 2) {
    if (key === 'daily' && Array.isArray(value)) return 'daily';
    if (key === 'sessions' && Array.isArray(value)) return 'sessions';
    if ((key === 'prompts' || key === 'human_prompts') && Array.isArray(value)) return 'timestamps';
  }
  return current;
}

/**
 * Attribute every byte of `JSON.stringify(data)` to one layer. The sum of all
 * layers equals the compact length exactly, so shares are honest.
 */
export function measureLayers(data: ClockworkExport): LayerMeasure[] {
  const bytes = Object.fromEntries(layerIds.map((id) => [id, 0])) as Record<LayerId, number>;
  const counts = Object.fromEntries(layerIds.map((id) => [id, 0])) as Record<LayerId, number>;

  // depth counts object/array nesting: root = 0, projects array = 1, a project = 2.
  const walk = (value: unknown, layer: LayerId, depth: number): void => {
    if (Array.isArray(value)) {
      bytes[layer] += 2 + Math.max(0, value.length - 1);
      for (const item of value) walk(item, layer, depth + 1);
      return;
    }
    if (isObject(value)) {
      bytes[layer] += 2;
      let index = 0;
      for (const [key, child] of Object.entries(value)) {
        if (child === undefined) continue;
        const target = layerFor(key, child, layer, depth);
        if (target !== layer && target !== 'envelope') {
          if (target === 'timestamps') counts.timestamps += (child as unknown[]).length;
          else if (target === 'daily' || target === 'sessions') counts[target] += (child as unknown[]).length;
          else if (target === 'projects') counts.projects += (child as unknown[]).length;
          else counts[target] += 1;
        }
        bytes[target] += JSON.stringify(key).length + 1 + (index > 0 ? 1 : 0);
        walk(child, target, depth + 1);
        index++;
      }
      return;
    }
    bytes[layer] += JSON.stringify(value)?.length ?? 4;
  };
  walk(data, 'envelope', 0);
  counts.envelope = Object.values(data).filter((v) => !isObject(v) && !Array.isArray(v)).length;
  counts.totals = 1 + Object.keys(data.totals?.by_provider ?? {}).length;

  let offset = 0;
  return layerIds.map((id) => {
    const present = id === 'envelope' || id === 'totals' || id === 'projects' || counts[id] > 0;
    const measure = { id, bytes: bytes[id], offset, present, count: counts[id] };
    offset += bytes[id];
    return measure;
  });
}

/**
 * Layer thickness for the core drawing. Square-root scaling keeps a 40-byte
 * header visible next to 600 KB of timestamps; the labels state real bytes.
 */
export function thicknesses(measures: LayerMeasure[], total: number, min = 14, absent = 9): number[] {
  const roots = measures.map((m) => (m.present ? Math.sqrt(Math.max(m.bytes, 1)) : 0));
  const fixed = measures.reduce((s, m) => s + (m.present ? min : absent), 0);
  const free = Math.max(0, total - fixed);
  const sum = roots.reduce((s, r) => s + r, 0) || 1;
  return measures.map((m, i) => (m.present ? min + (free * roots[i]) / sum : absent));
}

/** "41.2 KB" style sizes for labels. */
export function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} KB`;
  return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 2 : 1)} MB`;
}
