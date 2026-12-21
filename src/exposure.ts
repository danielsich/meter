/**
 * What a loaded export says about the person who made it. Pure and DOM-free.
 *
 * Every finding is computed from the file itself, so the privacy lens can be
 * specific ("6 project paths, all under /Users/d…") instead of generic advice.
 * Nothing here leaves the browser; the findings are only rendered on the page.
 */
import type { ClockworkExport, ClockworkProject } from './clockwork.ts';
import type { LayerId } from './anatomy.ts';

/** identifies: can point to you or a client. reveals: describes your habits. none: reassurance. */
export type Level = 'identifies' | 'reveals' | 'describes' | 'none';

export interface Finding {
  id: string;
  layer: LayerId;
  level: Level;
  title: string;
  detail: string;
  /** What `clockwork … --anonymize` does to this field. */
  anonymize: string;
}

/** Keys whose values can identify a person, project, client or service. */
export const identifyingKeys = new Set(['name', 'path', 'id', 'tool', 'skill', 'type']);
/** Keys whose values describe when and how someone works. */
export const revealingKeys = new Set([
  'generated_at',
  'start',
  'end',
  'first',
  'last',
  'date',
  'prompts',
  'human_prompts',
  'model',
]);

const HOME = /^(?:\/Users\/|\/home\/|[A-Za-z]:[\\/]Users[\\/])([^\\/]+)/;

/** Mask an account name so the page never prints it in full: "daniel" → "d••••l". */
export function mask(name: string): string {
  if (name.length <= 2) return name[0] + '•';
  return name[0] + '•'.repeat(Math.min(6, name.length - 2)) + name[name.length - 1];
}

/** "+02:00" from an ISO timestamp, "UTC" for Z, null without an offset. */
export function utcOffset(iso: string | undefined): string | null {
  if (!iso) return null;
  const m = /(Z|[+-]\d{2}:?\d{2})$/.exec(iso.trim());
  if (!m) return null;
  return m[1] === 'Z' ? 'UTC' : m[1];
}

/** MCP tools are exported as mcp__server__tool; the server names a service. */
export function mcpServers(tools: string[]): string[] {
  const servers = new Set<string>();
  for (const tool of tools) {
    const m = /^mcp__([^_]+(?:_[^_]+)*?)__/.exec(tool);
    if (m) servers.add(m[1]);
  }
  return [...servers].sort();
}

const BUILT_IN_AGENTS = new Set(['general-purpose', 'Explore', 'Plan', 'statusline-setup', 'output-style-setup']);

function plural(n: number, one: string, many = one + 's') {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

function list(names: string[], max = 4) {
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} and ${names.length - max} more` : shown;
}

function collect<T>(data: ClockworkExport, read: (p: ClockworkProject) => T[] | undefined): T[] {
  return data.projects.flatMap((p) => read(p) ?? []);
}

/**
 * Findings ordered from most to least identifying. `localHour` lets tests pin
 * the time zone; the page uses the viewer's own clock, which is the point.
 */
export function exposureFindings(
  data: ClockworkExport,
  localHour: (epochSeconds: number) => number = (s) => new Date(s * 1000).getHours(),
): Finding[] {
  const out: Finding[] = [];
  const anonymized = data.anonymized === true;

  const paths = [...new Set(data.projects.map((p) => p.path).filter((p): p is string => !!p))];
  if (paths.length) {
    const accounts = [...new Set(paths.map((p) => HOME.exec(p)?.[1]).filter((a): a is string => !!a))];
    out.push({
      id: 'paths',
      layer: 'projects',
      level: 'identifies',
      title: `${plural(paths.length, 'project path')} on disk`,
      detail: accounts.length
        ? `They sit in a home folder, so they contain your account name (${accounts.map(mask).join(', ')}) and your folder layout.`
        : `They show your folder layout, for example ${paths[0].split(/[\\/]/).slice(-2).join('/')}.`,
      anonymize: anonymized ? 'This file is anonymized.' : 'Replaced by --anonymize.',
    });
  }

  const names = [...new Set(data.projects.map((p) => p.name))];
  if (names.length) {
    const generic = names.every((n) => /^project-\d+$/.test(n));
    out.push({
      id: 'names',
      layer: 'projects',
      level: generic ? 'describes' : 'identifies',
      title: `${plural(names.length, 'project name')}`,
      detail: generic
        ? 'Names are already generic (project-N).'
        : `Folder names such as ${list(names, 3)} can name a client, product or employer.`,
      anonymize: 'Become project-N with --anonymize.',
    });
  }

  const ids = data.projects.map((p) => p.id);
  if (ids.length) {
    out.push({
      id: 'ids',
      layer: 'projects',
      level: 'describes',
      title: 'Stable project ids',
      detail: 'The same folder gets the same id in every export, so two files you share can be linked.',
      anonymize: 'Kept by --anonymize.',
    });
  }

  const files = collect(data, (p) => p.files?.by_file).map((f) => f.path);
  if (files.length) {
    const hashed = files.every((f) => /^[0-9a-f]{6,}(\.[\w]+)?$/i.test(f.split(/[\\/]/).pop() ?? ''));
    out.push({
      id: 'files',
      layer: 'files',
      level: hashed ? 'describes' : 'identifies',
      title: `${plural(new Set(files).size, 'edited file path')}`,
      detail: hashed
        ? 'Paths are hashed; only the file extension is readable.'
        : `File names such as ${list([...new Set(files.map((f) => f.split(/[\\/]/).pop() ?? f))], 3)} describe what you built.`,
      anonymize: 'Hashed by --anonymize; the extension stays.',
    });
  }

  const tools = [
    ...new Set([
      ...(data.totals.tools?.by_tool.map((t) => t.tool) ?? []),
      ...collect(data, (p) => p.tools?.by_tool).map((t) => t.tool),
    ]),
  ];
  if (tools.length) {
    const servers = mcpServers(tools);
    out.push({
      id: 'tools',
      layer: 'tools',
      level: servers.length ? 'identifies' : 'describes',
      title: `${plural(tools.length, 'tool name')}`,
      detail: servers.length
        ? `MCP tools name the services you connected: ${list(servers)}.`
        : `Built-in tool names such as ${list(tools, 3)} describe how the assistant worked.`,
      anonymize: 'Kept by --anonymize. Review them before sharing.',
    });
  }

  const skills = [
    ...new Set([
      ...(data.totals.skills?.by_skill.map((s) => s.skill) ?? []),
      ...collect(data, (p) => p.skills?.by_skill).map((s) => s.skill),
    ]),
  ];
  if (skills.length) {
    out.push({
      id: 'skills',
      layer: 'skills',
      level: 'identifies',
      title: `${plural(skills.length, 'skill name')}`,
      detail: `Custom skills such as ${list(skills, 3)} can name private workflows.`,
      anonymize: 'Kept by --anonymize. Review them before sharing.',
    });
  }

  const agentTypes = [
    ...new Set([
      ...(data.totals.agents?.by_type.map((a) => a.type) ?? []),
      ...collect(data, (p) => p.agents?.by_type).map((a) => a.type),
    ]),
  ];
  const custom = agentTypes.filter((t) => !BUILT_IN_AGENTS.has(t));
  if (agentTypes.length) {
    out.push({
      id: 'agents',
      layer: 'agents',
      level: custom.length ? 'identifies' : 'describes',
      title: `${plural(agentTypes.length, 'subagent type')}`,
      detail: custom.length
        ? `Custom agent names such as ${list(custom, 3)} can describe private workflows.`
        : 'Only built-in agent types appear.',
      anonymize: 'Kept by --anonymize.',
    });
  }

  const human = collect(data, (p) => p.human_prompts);
  const records = collect(data, (p) => p.prompts);
  const stamps = human.length ? human : records;
  if (stamps.length) {
    let night = 0;
    let first = Infinity;
    let last = -Infinity;
    for (const t of stamps) {
      const h = localHour(t);
      if (h >= 23 || h < 5) night++;
      if (t < first) first = t;
      if (t > last) last = t;
    }
    const span = Math.max(1, Math.round((last - first) / 86400));
    out.push({
      id: 'timestamps',
      layer: 'timestamps',
      level: 'reveals',
      title: `${plural(stamps.length, human.length ? 'typed message' : 'record')} timed to the second`,
      detail:
        `Over ${plural(span, 'day')} they show when you start, pause and stop` +
        (night ? `, including ${plural(night, 'message')} between 23:00 and 05:00 your time.` : '.') +
        (human.length && records.length ? ` A further ${plural(records.length, 'record')} time every tool result.` : ''),
      anonymize: 'Kept by --anonymize. Use --detail sessions or daily to drop them.',
    });
  }

  const sessions = collect(data, (p) => p.sessions);
  if (sessions.length) {
    const longest = sessions.reduce((m, s) => Math.max(m, s.minutes), 0);
    out.push({
      id: 'sessions',
      layer: 'sessions',
      level: 'reveals',
      title: `${plural(sessions.length, 'session')} with start and end times`,
      detail: `Each one marks a work block to the second; the longest ran ${Math.floor(longest / 60)}h ${Math.round(longest % 60)}m.`,
      anonymize: 'Kept by --anonymize. Use --detail daily to drop them.',
    });
  }

  const offset = utcOffset(data.generated_at);
  if (offset) {
    out.push({
      id: 'generated',
      layer: 'envelope',
      level: offset === 'UTC' ? 'describes' : 'reveals',
      title: 'Export time',
      detail:
        offset === 'UTC'
          ? 'generated_at is written in UTC, so it shows when you exported but not your time zone.'
          : `generated_at carries the offset ${offset}, which narrows down your time zone.`,
      anonymize: 'Kept by --anonymize.',
    });
  }

  const models = [
    ...new Set([
      ...(data.totals.tokens?.by_model?.map((m) => m.model) ?? []),
      ...collect(data, (p) => p.tokens?.by_model).map((m) => m.model),
    ]),
  ];
  if (models.length) {
    out.push({
      id: 'models',
      layer: 'tokens',
      level: 'describes',
      title: `${plural(models.length, 'model')} with token counts`,
      detail: 'Model names and volumes hint at your plan and what you spend.',
      anonymize: 'Kept by --anonymize.',
    });
  }

  out.push({
    id: 'content',
    layer: 'envelope',
    level: 'none',
    title: 'No conversation content',
    detail: 'A clockwork export holds counts, names and timestamps. It has no prompt text, responses, code or file contents.',
    anonymize: '',
  });

  const rank: Record<Level, number> = { identifies: 0, reveals: 1, describes: 2, none: 3 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
