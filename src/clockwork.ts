/**
 * Type definitions for the clockwork `export` command output.
 * Schema: clockwork/v1, clockwork/v2, and clockwork/v3 (all accepted).
 *
 * Which per-project fields are present depends on the export `--detail` level:
 *   summary  → totals only
 *   daily    → + daily[]
 *   sessions → + daily[], sessions[]
 *   raw      → + daily[], sessions[], prompts[]
 *
 * clockwork/v2 additions:
 *   - top-level `providers[]` — the distinct tools this export spans
 *   - `provider: "both"` when more than one tool is present
 *   - per-project `provider` — the single tool that project entry belongs to
 *     (the same path can appear once per provider)
 *   - `totals.by_provider` — grand totals split per provider
 *
 * clockwork/v3 additions (additive; v2 consumers can read the file unchanged):
 *   - top-level `tokens` — whether the export was generated with `--tokens`
 *   - token usage on projects, daily entries, provider totals, and grand totals
 *   - per-model token usage within each token block
 *
 * clockwork 0.4 (still clockwork/v3, additive):
 *   - `human_prompts` beside every `prompts` count (project totals, daily,
 *     sessions, grand totals, by_provider) and a raw `human_prompts[]` array.
 *     `prompts` now counts every user-side record, tool results included.
 *     meter swaps `human_prompts` into `prompts` at load (see normalize.ts),
 *     so renderers only ever read `prompts`.
 *
 * Every consumer must treat the optional fields as possibly-absent.
 */

export type ClockworkProvider = 'claude' | 'codex' | 'both' | string;

/** Optional clockwork 0.5 blocks. Skill timestamps are UTC epoch seconds. */
export interface ToolCount {
  tool: string;
  calls: number;
  errors: number | null;
  /** 0.6+ immediate same-tool calls after a flagged error. Unknown on Codex. */
  retries?: number | null;
}

export interface SkillCount {
  skill: string;
  uses: number;
  by_user: number;
  by_claude?: number;
  by_codex?: number;
  first: number;
  last: number;
}

export interface AssistantUsage {
  tools?: Omit<ToolCount, 'tool'> & { by_tool: ToolCount[] };
  skills?: { uses: number; by_skill: SkillCount[] };
}
export interface Edits {
  edits: number;
  lines_added: number;
  lines_deleted: number;
}
export interface LatencyStats {
  p50: number;
  p90: number;
  mean: number;
  max: number;
}
export interface AgentType {
  type: string;
  spawns: number;
  errors: number;
  runs: number;
  tokens: number;
}
export interface Reports {
  files?: Edits & { files: number; by_file?: (Edits & { path: string })[] };
  context?: {
    responses: number;
    mean_tokens: number | null;
    peak_tokens: number | null;
    window: number | null;
    mean_utilization: number | null;
    peak_utilization: number | null;
    compactions: number;
    auto: number;
    manual: number;
    unknown?: number;
  };
  latency?: {
    turns: number;
    turn_seconds: LatencyStats | null;
    responses: number;
    first_response_seconds: LatencyStats | null;
  };
  agents?: {
    spawns: number | null;
    errors: number | null;
    nested: number | null;
    runs: number | null;
    tokens: number | null;
    max_depth: number | null;
    by_type: AgentType[];
  };
}

export interface ModelUsage {
  model: string;
  responses: number;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  /** Subset of output; never add this to total. */
  reasoning: number;
  /** input + output + cache_read + cache_write. */
  total: number;
}

export interface TokenUsage {
  responses: number;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  /** Subset of output; never add this to total. */
  reasoning: number;
  /** input + output + cache_read + cache_write. */
  total: number;
  /** Largest total consumer first; omitted by daily blocks in some v3 exports. */
  by_model?: ModelUsage[];
}

export interface ClockworkProjectTotals {
  minutes: number;
  prompts: number;
  /** clockwork 0.4+: messages a person sent. */
  human_prompts?: number;
  sessions: number;
  active_days: number;
  /** Epoch seconds — present in clockwork/v1 exports with --detail daily or richer. */
  first?: number;
  last?: number;
}

/** One calendar day of activity (date is YYYY-MM-DD in `daily_tz`, i.e. UTC). */
export interface DailyEntry extends AssistantUsage, Reports {
  date: string;
  minutes: number;
  prompts: number;
  /** clockwork 0.4+: messages a person sent. */
  human_prompts?: number;
  /** clockwork/v3: present when the export used `--tokens`. */
  tokens?: TokenUsage;
}

/** One work session. `start`/`end` are epoch seconds. */
export interface SessionEntry {
  start: number;
  end: number;
  minutes: number;
  prompts: number;
  /** clockwork 0.4+: messages a person sent. */
  human_prompts?: number;
}

// Internal only. A JSON field cannot impersonate the preserved activity stream.
export const activityTimes = Symbol('activity timestamps');

export interface ClockworkProject extends AssistantUsage, Reports {
  [activityTimes]?: number[];
  id: string;
  /**
   * The single tool this entry's activity belongs to (clockwork/v2). Absent on
   * v1 exports, where the whole file is one provider (the top-level `provider`).
   */
  provider?: string;
  /** Display name — "project-N" when the export was anonymized. */
  name: string;
  totals: ClockworkProjectTotals;
  /** clockwork/v3: present when the export used `--tokens`. */
  tokens?: TokenUsage;
  path?: string;
  /** @deprecated first/last moved to totals in clockwork/v1. Kept for older exports. */
  first?: number;
  /** @deprecated first/last moved to totals in clockwork/v1. Kept for older exports. */
  last?: number;
  /** Present at --detail daily and richer. */
  daily?: DailyEntry[];
  /** Present at --detail sessions and richer. */
  sessions?: SessionEntry[];
  /** Prompt timestamps (epoch seconds); present only at --detail raw. */
  prompts?: number[];
  /** clockwork 0.4+: timestamps of messages a person sent; --detail raw only. */
  human_prompts?: number[];
}

export interface ProviderTotals extends AssistantUsage, Reports {
  projects: number;
  minutes: number;
  prompts: number;
  /** clockwork 0.4+: messages a person sent. */
  human_prompts?: number;
  sessions: number;
  /** clockwork/v3: present when the export used `--tokens`. */
  tokens?: TokenUsage;
}

export interface ClockworkGrandTotals extends AssistantUsage, Reports {
  projects: number;
  minutes: number;
  prompts: number;
  /** clockwork 0.4+: messages a person sent. */
  human_prompts?: number;
  sessions: number;
  /** clockwork/v3: present when the export used `--tokens`. */
  tokens?: TokenUsage;
  /** clockwork/v2: grand totals broken down per provider, keyed by name. */
  by_provider?: Record<string, ProviderTotals>;
}

export interface ClockworkExport {
  /** Must be an accepted schema (clockwork/v1, v2, or v3). */
  schema: string;
  generated_at: string;
  provider: ClockworkProvider;
  /** clockwork/v2: sorted, distinct providers present in this export (≥ 1). */
  providers?: string[];
  /** clockwork/v3: true only when the export was generated with `--tokens`. */
  tokens?: boolean;
  tools?: boolean;
  skills?: boolean;
  files?: boolean;
  context?: boolean;
  latency?: boolean;
  agents?: boolean;
  /** Timezone the `daily[].date` strings are bucketed in; "UTC" in v1. */
  daily_tz?: string;
  /** Export detail level: "raw" | "sessions" | "daily". */
  detail?: string;
  anonymized?: boolean;
  idle_threshold_min?: number;
  /** ISO bound if --since was given, else null. */
  since?: string | null;
  until?: string | null;
  projects: ClockworkProject[];
  totals: ClockworkGrandTotals;
}
