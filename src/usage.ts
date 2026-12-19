import type { AssistantUsage, SkillCount, ToolCount } from './clockwork';

function addErrors(a: number | null, b: number | null) {
  return a === null ? b : a + (b ?? 0);
}

/** Clockwork 0.5 reports errors only where observable. A missing block
 * means the feature was not exported, unlike a block with zero events. */
export function sumUsage(entries: AssistantUsage[]): AssistantUsage {
  const result: AssistantUsage = {};
  const tools = new Map<string, ToolCount>();
  const skills = new Map<string, SkillCount>();
  for (const entry of entries) {
    if (entry.tools) {
      const total = result.tools ??= { calls: 0, errors: null, by_tool: [] };
      total.calls += entry.tools.calls;
      total.errors = addErrors(total.errors, entry.tools.errors);
      for (const row of entry.tools.by_tool) {
        const previous = tools.get(row.tool);
        if (!previous) tools.set(row.tool, { ...row });
        else {
          previous.calls += row.calls;
          previous.errors = addErrors(previous.errors, row.errors);
        }
      }
    }
    if (entry.skills) {
      const total = result.skills ??= { uses: 0, by_skill: [] };
      total.uses += entry.skills.uses;
      for (const row of entry.skills.by_skill) {
        const previous = skills.get(row.skill);
        if (!previous) skills.set(row.skill, { ...row });
        else {
          previous.uses += row.uses;
          previous.by_user += row.by_user;
          for (const key of ['by_claude', 'by_codex'] as const) {
            if (row[key] !== undefined) previous[key] = (previous[key] ?? 0) + row[key];
          }
          previous.first = Math.min(previous.first, row.first);
          previous.last = Math.max(previous.last, row.last);
        }
      }
    }
  }
  if (result.tools) result.tools.by_tool = [...tools.values()].sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool));
  if (result.skills) result.skills.by_skill = [...skills.values()].sort((a, b) => b.uses - a.uses || a.skill.localeCompare(b.skill));
  return result;
}
