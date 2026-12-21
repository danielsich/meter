/**
 * The field book: every block of the export as plain tables. It is the
 * accessible, no-WebGL route to the same data the block diagram draws.
 */
import type { ClockworkExport } from './clockwork.ts';
import type { BlockInfo, BlockKey } from './blocks.ts';
import { cellSummary, type Survey } from './survey.ts';
import { allPrompts, hourHistogram, projectRange } from './stats.ts';
import { reportMetrics, retryMetrics } from './report-data.ts';
import { sumUsage } from './usage.ts';
import { sumTokenUsage } from './stats.ts';
import { formatGeneratedAt } from './display.ts';
import {
  count,
  duration,
  esc,
  formatModel,
  formatNumber,
  formatTokens,
  localTime,
  percent,
  providerName,
  seconds,
  utcDay,
  hintHTML,
} from './fmt.ts';

type Status = Record<BlockKey, BlockInfo>;

function section(id: string, symbol: string, title: string, sub: string, body: string) {
  return `<section class="fb-section" id="fb-${id}" aria-labelledby="fb-${id}-h">
    <h3 id="fb-${id}-h"><svg class="sym" aria-hidden="true"><use href="#sym-${symbol}"/></svg>${title} <span>${sub}</span></h3>${body}</section>`;
}

function missing(info: BlockInfo) {
  return `<p class="fb-missing">Not in this export. ${hintHTML(info.hint)}</p>`;
}

function table(caption: string, head: string[], rows: string[][], numeric = new Set<number>()) {
  if (!rows.length) return '<p class="fb-missing">Nothing recorded in this selection.</p>';
  const th = head.map((h, i) => `<th scope="col"${numeric.has(i) ? ' class="num"' : ''}>${h}</th>`).join('');
  const tr = rows
    .map(
      (r) =>
        `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td${numeric.has(i) ? ' class="num"' : ''}>${c}</td>`)).join('')}</tr>`,
    )
    .join('');
  return `<div class="fb-table" tabindex="0" role="region" aria-label="${esc(caption)}"><table><caption>${esc(caption)}</caption><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}

const nums = (...i: number[]) => new Set(i);

export function renderFieldbook(
  data: ClockworkExport,
  raw: ClockworkExport,
  survey: Survey,
  status: Status,
  sourceName: string,
): string {
  const out: string[] = [];
  const meta: [string, string][] = [
    ['Source', esc(sourceName)],
    ['Schema', esc(raw.schema)],
    ['Generated', esc(formatGeneratedAt(raw.generated_at)) + ' <small>your local time</small>'],
    ['Assistants', esc((raw.providers ?? [raw.provider]).map(providerName).join(', '))],
    ['Detail', esc(raw.detail ?? 'not stated')],
    ['Daily dates', esc(raw.daily_tz ?? 'UTC')],
    ['Idle gap', raw.idle_threshold_min != null ? `${formatNumber(raw.idle_threshold_min)} min` : 'not stated'],
    ['Anonymized', raw.anonymized ? 'yes' : 'no'],
  ];
  if (raw.since || raw.until) meta.push(['Export window', esc(`${raw.since ?? 'start'} → ${raw.until ?? 'now'}`)]);
  const blocks = (Object.keys(status) as BlockKey[])
    .map((k) => `<li class="${status[k].present ? 'on' : 'off'}"><span>${k.replace('_', ' ')}</span>${status[k].present ? '' : `<small>${esc(status[k].hint)}</small>`}</li>`)
    .join('');
  out.push(
    section(
      'export',
      'contour',
      'Sheet notes',
      'about this export',
      `<dl class="fb-meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl><ul class="fb-blocks" aria-label="Blocks in this export">${blocks}</ul>`,
    ),
  );

  out.push(
    section(
      'ridges',
      'ridge',
      'Ridges',
      'projects, largest first',
      table(
        'Projects in the selection',
        ['Project', 'Assistant', 'Time', 'Prompts', 'Sessions', 'Active days', 'Tokens', 'First seen', 'Last seen'],
        [...data.projects]
          .sort((a, b) => b.totals.minutes - a.totals.minutes)
          .map((p) => {
            const r = projectRange(p);
            return [
              esc(p.name),
              esc(providerName(p.provider ?? raw.provider)),
              duration(p.totals.minutes),
              count(p.totals.prompts),
              count(p.totals.sessions),
              count(p.totals.active_days),
              p.tokens ? formatTokens(p.tokens.total) : '—',
              r.first != null ? esc(localTime(r.first)) : '—',
              r.last != null ? esc(localTime(r.last)) : '—',
            ];
          }),
        nums(2, 3, 4, 5, 6),
      ) + '<p class="fb-note">First and last seen use your local time zone.</p>',
    ),
  );

  if (survey.daily) {
    const rows = survey.dates
      .map((date, i) => {
        const entries = survey.ridges.flatMap((r) => r.days[i]);
        if (!entries.length) return null;
        const c = cellSummary(entries);
        return [
          utcDay(date),
          duration(c.minutes),
          count(c.prompts),
          c.tokens ? formatTokens(c.tokens.total) : '—',
          c.tools ? count(c.tools.calls) : '—',
          c.files ? `+${formatNumber(c.files.added)} −${formatNumber(c.files.deleted)}` : '—',
          c.context ? count(c.context.compactions) : '—',
          c.latency?.turn.mean != null ? seconds(c.latency.turn.mean) : '—',
          c.agents ? count(c.agents.spawns) : '—',
        ];
      })
      .filter((r): r is string[] => r !== null)
      .reverse();
    out.push(
      section(
        'days',
        'contour',
        'Daily ledger',
        'one row per active UTC day, newest first',
        table('Activity per UTC day', ['UTC day', 'Time', 'Prompts', 'Tokens', 'Tool calls', 'Lines changed', 'Compactions', 'Mean turn', 'Subagents'], rows, nums(1, 2, 3, 4, 5, 6, 7, 8)),
      ),
    );
  } else out.push(section('days', 'contour', 'Daily ledger', 'per UTC day', missing(status.daily)));

  // Tokens
  const tokens = sumTokenUsage(data.projects.map((p) => p.tokens)) ?? data.totals.tokens;
  out.push(
    section(
      'tokens',
      'strata',
      'Strata',
      'tokens by model',
      !tokens
        ? missing(status.tokens)
        : `<dl class="fb-meta">${[
            ['Total', formatTokens(tokens.total) + ` <small>${formatNumber(tokens.total)}</small>`],
            ['Input', formatTokens(tokens.input)],
            ['Output', formatTokens(tokens.output)],
            ['Cache read', formatTokens(tokens.cache_read)],
            ['Cache write', formatTokens(tokens.cache_write)],
            ['Reasoning (part of output)', formatTokens(tokens.reasoning)],
          ]
            .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
            .join('')}</dl>` +
          (tokens.by_model?.length
            ? table(
                'Tokens per model',
                ['Model', 'Responses', 'Input', 'Output', 'Cache read', 'Cache write', 'Total', 'Share'],
                tokens.by_model.map((m) => [
                  esc(formatModel(m.model)),
                  count(m.responses),
                  formatTokens(m.input),
                  formatTokens(m.output),
                  formatTokens(m.cache_read),
                  formatTokens(m.cache_write),
                  formatTokens(m.total),
                  percent(m.total / (tokens.total || 1), 1),
                ]),
                nums(1, 2, 3, 4, 5, 6, 7),
              )
            : '<p class="fb-note">Some daily token blocks have no per-model split, so the strata show token kinds instead.</p>'),
    ),
  );

  const usage = sumUsage(data.projects);
  const retry = retryMetrics(data.projects);
  out.push(
    section(
      'tools',
      'forest',
      'Forest',
      'tool calls',
      !usage.tools
        ? missing(status.tools)
        : `<p class="fb-lead">${formatNumber(usage.tools.calls)} calls${usage.tools.errors != null ? `, ${formatNumber(usage.tools.errors)} flagged as errors` : ''}${retry ? `, ${formatNumber(retry.retries)} immediate retries (${percent(retry.rate, 1)} of calls that report retries)` : ''}. Codex does not report errors or retries.</p>` +
          table(
            'Tool calls',
            ['Tool', 'Calls', 'Errors', 'Retries'],
            usage.tools.by_tool.map((t) => [esc(t.tool), count(t.calls), t.errors == null ? 'not reported' : count(t.errors), t.retries == null ? 'not reported' : count(t.retries)]),
            nums(1, 2, 3),
          ),
    ),
  );
  out.push(
    section(
      'skills',
      'flag',
      'Flags',
      'skill uses',
      !usage.skills
        ? missing(status.skills)
        : table(
            'Skill uses',
            ['Skill', 'Uses', 'By you', 'By Claude', 'By Codex', 'First use', 'Last use'],
            usage.skills.by_skill.map((s) => [
              esc(s.skill),
              count(s.uses),
              count(s.by_user),
              s.by_claude == null ? '—' : count(s.by_claude),
              s.by_codex == null ? '—' : count(s.by_codex),
              esc(localTime(s.first)),
              esc(localTime(s.last)),
            ]),
            nums(1, 2, 3, 4),
          ) + '<p class="fb-note">First and last use are in your local time zone.</p>',
    ),
  );

  const reports = reportMetrics(data.projects, data.totals);
  const files = reports.files;
  const byFile = data.projects.flatMap((p) => p.files?.by_file?.map((f) => ({ ...f, project: p.name })) ?? []).sort((a, b) => b.edits - a.edits);
  out.push(
    section(
      'files',
      'river',
      'Rivers',
      'file edits',
      !files
        ? missing(status.files)
        : `<p class="fb-lead">${formatNumber(files.edits)} edits, +${formatNumber(files.added)} / −${formatNumber(files.deleted)} lines${files.distinct != null ? ` across ${formatNumber(files.distinct)} files` : ''}. Shell edits may be missing.</p>` +
          (byFile.length
            ? table(
                'Most edited files',
                ['File', 'Project', 'Edits', 'Added', 'Deleted'],
                byFile.slice(0, 20).map((f) => [esc(f.path), esc(f.project), count(f.edits), '+' + formatNumber(f.lines_added), '−' + formatNumber(f.lines_deleted)]),
                nums(2, 3, 4),
              )
            : '<p class="fb-note">Per-file rows are only available for All time.</p>'),
    ),
  );
  const ctx = reports.context;
  out.push(
    section(
      'context',
      'fault',
      'Fault lines',
      'context and compactions',
      !ctx
        ? missing(status.context)
        : `<dl class="fb-meta">${[
            ['Responses measured', count(ctx.responses)],
            ['Mean context', ctx.mean == null ? '—' : formatTokens(ctx.mean) + ' tokens'],
            ['Peak context', ctx.peak == null ? '—' : formatTokens(ctx.peak) + ' tokens'],
            ['Window', ctx.window == null ? 'not reported' : formatTokens(ctx.window)],
            ['Peak window use', percent(ctx.peakUse)],
            ['Compactions', `${count(ctx.compactions)} <small>${count(ctx.auto)} auto · ${count(ctx.manual)} manual · ${count(ctx.unknown)} unknown</small>`],
          ]
            .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
            .join('')}</dl><p class="fb-note">Window use is reported for Codex only.</p>`,
    ),
  );
  const lat = reports.latency;
  out.push(
    section(
      'latency',
      'cloud',
      'Clouds',
      'response times',
      !lat
        ? missing(status.latency)
        : `<dl class="fb-meta">${[
            ['Turns', count(lat.turn.count)],
            ['Mean turn', seconds(lat.turn.mean)],
            ['Median turn', lat.turn.p50 == null ? 'only for whole summaries' : seconds(lat.turn.p50)],
            ['90th percentile', lat.turn.p90 == null ? 'only for whole summaries' : seconds(lat.turn.p90)],
            ['Longest turn', seconds(lat.turn.max)],
            ['Mean first response', seconds(lat.first.mean)],
          ]
            .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
            .join('')}</dl><p class="fb-note">Turns are dated by their UTC start. Percentiles cannot be pooled from daily summaries, so filtered ranges show means only.</p>`,
    ),
  );
  const ag = reports.agents;
  out.push(
    section(
      'agents',
      'house',
      'Settlements',
      'subagents',
      !ag
        ? missing(status.agents)
        : `<p class="fb-lead">${formatNumber(ag.spawns)} spawns, ${formatNumber(ag.runs)} runs, ${formatTokens(ag.tokens)} tokens, ${formatNumber(ag.errors)} errors${ag.depth != null ? `, nesting depth up to ${ag.depth}` : ''}. Counts by type are reported for Claude.</p>` +
          table(
            'Subagents by type',
            ['Type', 'Spawns', 'Runs', 'Errors', 'Tokens'],
            ag.types.map((t) => [esc(t.type), count(t.spawns), count(t.runs), count(t.errors), formatTokens(t.tokens)]),
            nums(1, 2, 3, 4),
          ),
    ),
  );

  const sessions = data.projects.flatMap((p) => p.sessions ?? []);
  if (sessions.length) {
    const lengths = sessions.map((s) => s.minutes).sort((a, b) => a - b);
    const longest = sessions.reduce((a, b) => (b.minutes > a.minutes ? b : a));
    out.push(
      section(
        'sessions',
        'stake',
        'Stakes',
        'sessions',
        `<dl class="fb-meta">${[
          ['Sessions', count(sessions.length)],
          ['Median length', duration(lengths[Math.floor(lengths.length / 2)])],
          ['Longest', `${duration(longest.minutes)} <small>from ${esc(localTime(longest.start))}</small>`],
          ['Total', duration(lengths.reduce((a, b) => a + b, 0))],
        ]
          .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
          .join('')}</dl>`,
      ),
    );
  } else out.push(section('sessions', 'stake', 'Stakes', 'sessions', missing(status.sessions)));

  const prompts = allPrompts(data);
  if (prompts) {
    const hours = hourHistogram(prompts);
    const max = Math.max(...hours, 1);
    out.push(
      section(
        'hours',
        'sun',
        'Light',
        'prompts by local hour',
        `<ol class="fb-hours" aria-label="Prompts by hour of day, local time">${hours
          .map(
            (n, h) =>
              `<li style="--v:${(n / max).toFixed(3)}"><span class="bar"></span><span class="h">${String(h).padStart(2, '0')}</span><span class="sr">${String(h).padStart(2, '0')}:00, ${formatNumber(n)} prompts</span></li>`,
          )
          .join('')}</ol><p class="fb-note">Hours use your local time zone. ${status.human_prompts.present ? 'Counts are messages you sent.' : 'Counts include tool results because this export predates Clockwork 0.4.'} The sun on the map shines from the busiest hour, read like a clock face.</p>`,
      ),
    );
  } else out.push(section('hours', 'sun', 'Light', 'prompts by local hour', missing(status.prompts)));

  return out.join('');
}
