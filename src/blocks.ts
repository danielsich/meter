/**
 * Which optional blocks an export carries, what each one becomes on the map,
 * and the clockwork option that adds it when it is missing.
 */
import type { ClockworkExport } from './clockwork.ts';
import { hasHumanPrompts } from './normalize.ts';

export type BlockKey =
  | 'daily'
  | 'sessions'
  | 'prompts'
  | 'human_prompts'
  | 'tokens'
  | 'tools'
  | 'skills'
  | 'files'
  | 'context'
  | 'latency'
  | 'agents';

export interface BlockInfo {
  present: boolean;
  /** How to add the block when it is missing. */
  hint: string;
}

const HINTS: Record<BlockKey, string> = {
  daily: 'Export with --detail daily or richer (included in --all).',
  sessions: 'Export with --detail sessions or richer (included in --all).',
  prompts: 'Export with --detail raw (included in --all).',
  human_prompts: 'Update to Clockwork 0.4 or later to separate your messages from tool results.',
  tokens: 'Export with --tokens (included in --all).',
  tools: 'Export with --tools on Clockwork 0.5 or later (included in --all).',
  skills: 'Export with --skills on Clockwork 0.5 or later (included in --all).',
  files: 'Export with --files on Clockwork 0.6 or later (included in --all).',
  context: 'Export with --context on Clockwork 0.6 or later (included in --all).',
  latency: 'Export with --latency on Clockwork 0.6 or later (included in --all).',
  agents: 'Export with --agents on Clockwork 0.6 or later (included in --all).',
};

/**
 * Presence is read from the data, not from the top-level flags alone: a
 * block counts only if some level of the file actually carries it.
 */
export function blockStatus(data: ClockworkExport): Record<BlockKey, BlockInfo> {
  const ps = data.projects;
  const anyBlock = (key: 'tools' | 'skills' | 'files' | 'context' | 'latency' | 'agents') =>
    data.totals[key] !== undefined ||
    ps.some((p) => p[key] !== undefined || p.daily?.some((d) => d[key] !== undefined));
  const present: Record<BlockKey, boolean> = {
    daily: ps.some((p) => p.daily?.length),
    sessions: ps.some((p) => p.sessions?.length),
    prompts: ps.some((p) => p.prompts?.length),
    human_prompts: hasHumanPrompts(data),
    tokens:
      data.totals.tokens !== undefined ||
      ps.some((p) => p.tokens !== undefined || p.daily?.some((d) => d.tokens !== undefined)),
    tools: anyBlock('tools'),
    skills: anyBlock('skills'),
    files: anyBlock('files'),
    context: anyBlock('context'),
    latency: anyBlock('latency'),
    agents: anyBlock('agents'),
  };
  return Object.fromEntries(
    (Object.keys(HINTS) as BlockKey[]).map((k) => [k, { present: !!present[k], hint: HINTS[k] }]),
  ) as Record<BlockKey, BlockInfo>;
}
