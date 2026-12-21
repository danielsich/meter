/** Group compact JSON bytes by the kind of data they describe. */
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
    lede: 'The header shows when Clockwork created the file, which assistants it covers and which details you included.',
  },
  totals: {
    id: 'totals',
    title: 'Grand totals',
    path: 'totals · totals.by_provider',
    source: 'Always present. by_provider needs Clockwork 0.2+ (clockwork/v2).',
    lede: 'Compare time, prompts, sessions and projects across assistants.',
  },
  projects: {
    id: 'projects',
    title: 'Projects',
    path: 'projects[] · id · name · path · totals',
    source: 'Always present.',
    lede: 'Each entry covers one project folder and one assistant. It includes the folder name, its path and the project totals.',
  },
  tokens: {
    id: 'tokens',
    title: 'Token usage',
    path: '…tokens · tokens.by_model[]',
    source: 'Export with --tokens (or --all).',
    lede: 'Clockwork counts input, output and cached tokens by model for the whole file, each project and each day.',
  },
  tools: {
    id: 'tools',
    title: 'Tool calls',
    path: '…tools · tools.by_tool[]',
    source: 'Export with --tools (or --all), Clockwork 0.5+.',
    lede: 'See how often each tool ran or failed. Clockwork 0.6 added retry counts.',
  },
  skills: {
    id: 'skills',
    title: 'Skill uses',
    path: '…skills · skills.by_skill[]',
    source: 'Export with --skills (or --all), Clockwork 0.5+.',
    lede: 'See who started each skill and when it first and last ran.',
  },
  files: {
    id: 'files',
    title: 'File edits',
    path: '…files · files.by_file[]',
    source: 'Export with --files (or --all), Clockwork 0.6+.',
    lede: 'Each project lists the files you edited and counts the lines you added or deleted.',
  },
  context: {
    id: 'context',
    title: 'Context window',
    path: '…context',
    source: 'Export with --context (or --all), Clockwork 0.6+.',
    lede: 'See how much context each assistant used and how often it compacted the conversation.',
  },
  latency: {
    id: 'latency',
    title: 'Response times',
    path: '…latency',
    source: 'Export with --latency (or --all), Clockwork 0.6+.',
    lede: 'Compare the wait for the first response with the time the whole turn took.',
  },
  agents: {
    id: 'agents',
    title: 'Subagents',
    path: '…agents · agents.by_type[]',
    source: 'Export with --agents (or --all), Clockwork 0.6+.',
    lede: 'Compare runs, errors and token usage by subagent type. Depth shows how far down the chain each subagent ran.',
  },
  daily: {
    id: 'daily',
    title: 'Days',
    path: 'projects[].daily[]',
    source: 'Export with --detail daily, sessions or raw (raw is the default).',
    lede: 'Each row shows time and prompts for one project on one UTC day.',
  },
  sessions: {
    id: 'sessions',
    title: 'Sessions',
    path: 'projects[].sessions[]',
    source: 'Export with --detail sessions or raw (raw is the default).',
    lede: 'A break longer than your idle limit starts a new session. Clockwork records start and end times to the second.',
  },
  timestamps: {
    id: 'timestamps',
    title: 'Raw timestamps',
    path: 'projects[].prompts[] · human_prompts[]',
    source: 'Export with --detail raw (the default). human_prompts needs Clockwork 0.4+.',
    lede: 'Clockwork records each event to the second. Since version 0.4, it also lists the times you sent messages separately.',
  },
};

export interface LayerMeasure {
  id: LayerId;
  /** Bytes in compact JSON (UTF-16 code units, which match bytes for ASCII). */
  bytes: number;
  /** Byte offset of this layer in the stack, counting layers top to bottom. */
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

/** Scale plate depth by square root so small layers stay visible. */
export function layerDepths(measures: LayerMeasure[]): number[] {
  const max = Math.max(1, ...measures.map(m => m.bytes));
  return measures.map(m => m.present ? 4 + 14 * Math.sqrt(m.bytes / max) : 0);
}

/** "41.2 KB" style sizes for labels. */
export function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} KB`;
  return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 2 : 1)} MB`;
}
