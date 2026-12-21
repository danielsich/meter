/**
 * Pure, DOM-free validation and escaping helpers for loaded exports.
 *
 * Kept separate from main.ts (which touches the DOM and runs on import) so the
 * hostile-file surface — schema/shape validation and HTML escaping — can be
 * unit-tested under `node --test` without a browser.
 */

/** Schemas this viewer can render. v3 adds optional token and model usage. */
export const ACCEPTED_SCHEMAS = ['clockwork/v1', 'clockwork/v2', 'clockwork/v3'] as const;

/** Human-readable list for error messages. */
export const ACCEPTED_SCHEMAS_LABEL = `${ACCEPTED_SCHEMAS.slice(0, -1).join(', ')}, or ${ACCEPTED_SCHEMAS.at(-1)}`;

export function isSchemaSupported(schema: unknown): boolean {
  return typeof schema === 'string' && (ACCEPTED_SCHEMAS as readonly string[]).includes(schema);
}

/**
 * Upper bound for a loaded export. A real clockwork/v1 file is well under this
 * even at --detail raw; the cap stops a hostile or accidental multi-hundred-MB
 * file from freezing the tab during parse/render.
 */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export function escapeHtml(value: unknown): string {
  // Coerce first: a non-string field (number, or an attacker-supplied object)
  // would otherwise throw on .replace and skip escaping entirely.
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** clockwork 0.4+ adds `human_prompts` beside every `prompts` count; absent on older bundles. */
function optionalCount(v: unknown): boolean {
  return v === undefined || count(v);
}

function count(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function validActivity(row: Record<string, unknown>): boolean {
  return typeof row.minutes === 'number' && Number.isFinite(row.minutes) && row.minutes >= 0 &&
    count(row.prompts);
}

function validDay(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}

function validEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 8640000000000;
}

function reportError(entry: Record<string, unknown>, path: string): string | null {
  const { files, context, latency, agents } = entry;
  const numbers = (item: unknown, keys: string, nullable = false) =>
    isObject(item) &&
    keys
      .split(' ')
      .every(
        (k) =>
          (nullable && item[k] === null) ||
          (typeof item[k] === 'number' && Number.isFinite(item[k]) && item[k] >= 0),
      );
  const edits = 'edits lines_added lines_deleted';
  if (
    files !== undefined &&
    (!isObject(files) ||
      !numbers(files, 'files ' + edits) ||
      (files.by_file !== undefined &&
        (!Array.isArray(files.by_file) ||
          !files.by_file.every((r) => isObject(r) && typeof r.path === 'string' && numbers(r, edits)))))
  )
    return 'Invalid ' + path + '.files report.';
  if (
    context !== undefined &&
    (!isObject(context) ||
      !numbers(context, 'responses compactions auto manual') ||
      (context.unknown !== undefined && !count(context.unknown)) ||
      !numbers(context, 'window mean_tokens peak_tokens mean_utilization peak_utilization', true))
  )
    return 'Invalid ' + path + '.context report.';
  if (
    latency !== undefined &&
    (!isObject(latency) ||
      !numbers(latency, 'turns responses') ||
      ![latency.turn_seconds, latency.first_response_seconds].every(
        (s) => s === null || numbers(s, 'mean p50 p90 max'),
      ))
  )
    return 'Invalid ' + path + '.latency report.';
  if (
    agents !== undefined &&
    (!isObject(agents) ||
      !numbers(agents, 'spawns runs errors nested tokens max_depth', true) ||
      !Array.isArray(agents.by_type) ||
      !agents.by_type.every(
        (r) => isObject(r) && typeof r.type === 'string' && numbers(r, 'spawns runs errors tokens'),
      ))
  )
    return 'Invalid ' + path + '.agents report.';
  return null;
}

function usageError(entry: Record<string, unknown>, path: string): string | null {
  const { tools, skills } = entry;
  const issue = reportError(entry, path);
  if (issue) return issue;
  if (tools !== undefined) {
    const valid = (row: unknown) =>
      isObject(row) &&
      count(row.calls) &&
      (row.errors === null || (count(row.errors) && row.errors <= row.calls)) &&
      (row.retries == null || (count(row.retries) && row.retries <= row.calls));
    if (!isObject(tools) || !valid(tools) || !Array.isArray(tools.by_tool))
      return `Invalid "${path}.tools" counts or breakdown.`;
    for (const row of tools.by_tool) {
      if (!valid(row) || typeof row.tool !== 'string') return `Invalid "${path}.tools.by_tool" entry.`;
    }
  }
  if (skills !== undefined) {
    if (!isObject(skills) || !count(skills.uses) || !Array.isArray(skills.by_skill))
      return `Invalid "${path}.skills" count or breakdown.`;
    for (const row of skills.by_skill) {
      if (
        !isObject(row) ||
        typeof row.skill !== 'string' ||
        !count(row.uses) ||
        !count(row.by_user) ||
        (row.by_claude !== undefined && !count(row.by_claude)) ||
        (row.by_codex !== undefined && !count(row.by_codex)) ||
        !count(row.first) ||
        !count(row.last) ||
        row.last < row.first ||
        row.last > 8640000000000
      )
        return `Invalid "${path}.skills.by_skill" entry.`;
    }
  }
  return null;
}

const TOKEN_NUMBER_FIELDS = [
  'responses',
  'input',
  'output',
  'cache_read',
  'cache_write',
  'reasoning',
  'total',
] as const;

function tokenUsageError(value: unknown, path: string): string | null {
  if (!isObject(value)) return `Field "${path}" must be an object.`;
  for (const field of TOKEN_NUMBER_FIELDS) {
    if (!count(value[field])) {
      return `Field "${path}.${field}" must be a number.`;
    }
  }
  if (value.by_model !== undefined) {
    if (!Array.isArray(value.by_model)) return `Field "${path}.by_model" must be an array.`;
    for (const model of value.by_model as unknown[]) {
      if (!isObject(model)) return `A "${path}.by_model" entry is not an object.`;
      if (typeof model.model !== 'string') {
        return `A "${path}.by_model" entry has a non-string "model".`;
      }
      for (const field of TOKEN_NUMBER_FIELDS) {
        if (!count(model[field])) {
          return `A "${path}.by_model" entry has a non-number "${field}".`;
        }
      }
    }
  }
  return null;
}

/**
 * Strict structural guard for parsed exports. Rejects the wrong shape *and* the
 * wrong types for the fields the renderers inject into HTML (project id/name,
 * daily date) or iterate as arrays, so a malformed or hostile file fails with a
 * readable message instead of a stack trace or an injection. Field-level
 * escaping/coercion at render time is the second line of defense.
 *
 * It intentionally does not require optional detail fields to be present — a
 * summary-only export is valid — only that, when present, they have the right
 * type.
 */
export function structuralError(data: unknown): string | null {
  if (!isObject(data)) return 'Expected a JSON object at the top level.';

  if (data.provider !== undefined && typeof data.provider !== 'string')
    return 'Field "provider" must be a string.';
  for (const flag of ['tokens', 'tools', 'skills', 'files', 'context', 'latency', 'agents']) {
    if (data[flag] !== undefined && typeof data[flag] !== 'boolean')
      return `Field "${flag}" must be a boolean.`;
  }
  if (data.providers !== undefined) {
    if (!Array.isArray(data.providers)) return 'Field "providers" must be an array.';
    for (const name of data.providers as unknown[])
      if (typeof name !== 'string') return 'A "providers" entry is not a string.';
  }
  if (data.generated_at !== undefined && typeof data.generated_at !== 'string')
    return 'Field "generated_at" must be a string.';
  if (!Array.isArray(data.projects)) return 'Missing a "projects" array.';
  if (!isObject(data.totals)) return 'Missing a "totals" object.';
  if (!optionalCount(data.totals.human_prompts))
    return 'Field "totals.human_prompts" must be a number.';
  const usageIssue = usageError(data.totals, 'totals');
  if (usageIssue) return usageIssue;
  if (data.totals.tokens !== undefined) {
    const error = tokenUsageError(data.totals.tokens, 'totals.tokens');
    if (error) return error;
  }
  if (data.totals.by_provider !== undefined) {
    if (!isObject(data.totals.by_provider)) return 'Field "totals.by_provider" must be an object.';
    for (const [provider, totals] of Object.entries(data.totals.by_provider)) {
      if (!isObject(totals)) return `Field "totals.by_provider.${provider}" must be an object.`;
      if (!optionalCount(totals.human_prompts))
        return `Field "totals.by_provider.${provider}.human_prompts" must be a number.`;
      const usageIssue = usageError(totals, `totals.by_provider.${provider}`);
      if (!usageIssue && (!validActivity(totals) || !count(totals.sessions)))
        return `Invalid minutes, prompts or sessions in totals.by_provider.${provider}.`;
      if (usageIssue) return usageIssue;
      if (totals.tokens !== undefined) {
        const error = tokenUsageError(totals.tokens, `totals.by_provider.${provider}.tokens`);
        if (error) return error;
      }
    }
  }

  for (const p of data.projects as unknown[]) {
    if (!isObject(p)) return 'A "projects" entry is not an object.';
    if (typeof p.id !== 'string') return 'A project is missing a string "id".';
    if (typeof p.name !== 'string') return 'A project is missing a string "name".';
    if (p.provider !== undefined && typeof p.provider !== 'string')
      return 'A project\'s "provider" is not a string.';
    if (p.path != null && typeof p.path !== 'string') return 'A project has an invalid path.';
    if (!isObject(p.totals)) return 'A project is missing its "totals" object.';
    if (!validActivity(p.totals) || !count(p.totals.sessions))
      return 'Invalid minutes, prompts or sessions in project totals.';
    const usageIssue = usageError(p, 'projects[]');
    if (usageIssue) return usageIssue;
    if (p.tokens !== undefined) {
      const error = tokenUsageError(p.tokens, 'projects[].tokens');
      if (error) return error;
    }

    if (p.daily !== undefined) {
      if (!Array.isArray(p.daily)) return 'A project\'s "daily" is not an array.';
      for (const e of p.daily as unknown[]) {
        if (!isObject(e)) return 'A "daily" entry is not an object.';
        if (typeof e.date !== 'string') return 'A "daily" entry has a non-string "date".';
        if (!validDay(e.date)) return 'Invalid daily date. Expected a calendar date in YYYY-MM-DD format.';
        if (!validActivity(e)) return 'Invalid minutes or prompts in a daily entry.';
        if (!optionalCount(e.human_prompts))
          return 'A "daily" entry has a non-number "human_prompts".';
        const usageIssue = usageError(e, 'projects[].daily[]');
        if (usageIssue) return usageIssue;
        if (e.tokens !== undefined) {
          const error = tokenUsageError(e.tokens, 'projects[].daily[].tokens');
          if (error) return error;
        }
      }
    }
    if (p.sessions !== undefined) {
      if (!Array.isArray(p.sessions)) return 'A project\'s "sessions" is not an array.';
      for (const s of p.sessions as unknown[]) {
        if (!isObject(s)) return 'A "sessions" entry is not an object.';
        if (!validEpoch(s.start) || !validEpoch(s.end) || s.end < s.start)
          return 'Invalid session start or end timestamp.';
        if (!validActivity(s)) return 'Invalid minutes or prompts in a session.';
        if (!optionalCount(s.human_prompts))
          return 'A "sessions" entry has a non-number "human_prompts".';
      }
    }
    if (p.prompts !== undefined && !Array.isArray(p.prompts))
      return 'A project\'s "prompts" is not an array.';
    if (Array.isArray(p.prompts) && p.prompts.some(t => !validEpoch(t)))
      return 'A project has an invalid activity timestamp.';
    if (!optionalCount(p.totals.human_prompts))
      return 'A project\'s "totals.human_prompts" is not a number.';
    if (p.human_prompts !== undefined) {
      if (!Array.isArray(p.human_prompts)) return 'A project\'s "human_prompts" is not an array.';
      for (const ts of p.human_prompts as unknown[])
        if (!validEpoch(ts))
          return 'A project\'s "human_prompts" has a non-number entry.';
    }
  }
  if (!validActivity(data.totals) || !count(data.totals.sessions))
    return 'Invalid minutes, prompts or sessions in export totals.';
  return null;
}
