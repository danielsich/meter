/** The "Reading" panel: exact numbers for one cell, one session, or the whole sheet. */
import type { ClockworkExport } from './clockwork.ts';
import type { BlockKey, BlockInfo } from './blocks.ts';
import { cellSummary, type CellSummary, type Survey } from './survey.ts';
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
  utcTime,
} from './fmt.ts';
import { reportMetrics, retryMetrics } from './report-data.ts';

type Status = Record<BlockKey, BlockInfo>;

const item = (label: string, value: string, title?: string) =>
  `<div${title ? ` title="${esc(title)}"` : ''}><dt>${label}</dt><dd>${value}</dd></div>`;

function feature(symbol: string, name: string, body: string) {
  return `<section class="ro-block"><h3><svg class="sym" aria-hidden="true"><use href="#sym-${symbol}"/></svg>${name}</h3>${body}</section>`;
}

function ranked<T>(rows: T[], limit: number, render: (r: T) => string) {
  const shown = rows.slice(0, limit).map((r) => `<li>${render(r)}</li>`).join('');
  const more = rows.length > limit ? `<li class="more">and ${rows.length - limit} more</li>` : '';
  return `<ol class="ro-list">${shown}${more}</ol>`;
}

/** Feature sections shared by cell and overview readouts. */
function features(c: CellSummary, status: Status) {
  const out: string[] = [];
  const missing: string[] = [];
  if (c.tokens) {
    const t = c.tokens;
    out.push(
      feature(
        'strata',
        'Strata <span>tokens</span>',
        `<dl class="ro-grid">${item('Total', formatTokens(t.total), formatNumber(t.total))}${item('Responses', count(t.responses))}${item('Input', formatTokens(t.input))}${item('Output', formatTokens(t.output))}${item('Cache read', formatTokens(t.cache_read))}${item('Cache write', formatTokens(t.cache_write))}${t.reasoning ? item('Reasoning', formatTokens(t.reasoning) + ' <small>of output</small>') : ''}</dl>` +
          (t.by_model?.length ? ranked(t.by_model, 4, (m) => `<span>${esc(formatModel(m.model))}</span><b>${formatTokens(m.total)}</b>`) : ''),
      ),
    );
  } else if (!status.tokens.present) missing.push('tokens');
  if (c.tools) {
    const errors = c.tools.errors;
    out.push(
      feature(
        'forest',
        'Forest <span>tool calls</span>',
        `<dl class="ro-grid">${item('Calls', count(c.tools.calls))}${item('Errors', errors == null ? 'not reported' : count(errors))}${c.retries ? item('Retries', count(c.retries.retries) + (c.retries.rate != null ? ` <small>${percent(c.retries.rate, 1)}</small>` : '')) : ''}</dl>` +
          ranked(c.tools.by_tool, 5, (t) => `<span>${esc(t.tool)}</span><b>${formatNumber(t.calls)}</b>`),
      ),
    );
  } else if (!status.tools.present) missing.push('tools');
  if (c.skills?.uses) {
    out.push(
      feature(
        'flag',
        'Flags <span>skills</span>',
        ranked(c.skills.by_skill, 5, (s) => {
          const by = [s.by_user ? `you ${s.by_user}` : '', s.by_claude ? `Claude ${s.by_claude}` : '', s.by_codex ? `Codex ${s.by_codex}` : '']
            .filter(Boolean)
            .join(' · ');
          return `<span>${esc(s.skill)}<small>${by}</small></span><b>${formatNumber(s.uses)}</b>`;
        }),
      ),
    );
  } else if (!status.skills.present) missing.push('skills');
  if (c.files) {
    out.push(
      feature(
        'river',
        'River <span>file edits</span>',
        `<dl class="ro-grid">${item('Edits', count(c.files.edits))}${item('Lines added', '+' + formatNumber(c.files.added))}${item('Lines deleted', '−' + formatNumber(c.files.deleted))}${c.files.distinct != null ? item('Files', count(c.files.distinct)) : ''}</dl>`,
      ),
    );
  } else if (!status.files.present) missing.push('files');
  if (c.context) {
    const x = c.context;
    out.push(
      feature(
        'fault',
        'Fault lines <span>context</span>',
        `<dl class="ro-grid">${item('Compactions', count(x.compactions))}${item('Auto · manual', `${count(x.auto)} · ${count(x.manual)}`)}${x.unknown ? item('Unknown trigger', count(x.unknown)) : ''}${item('Mean context', x.mean == null ? '—' : formatTokens(x.mean))}${item('Peak context', x.peak == null ? '—' : formatTokens(x.peak))}${x.peakUse != null ? item('Peak window use', percent(x.peakUse)) : ''}</dl>`,
      ),
    );
  } else if (!status.context.present) missing.push('context');
  if (c.latency) {
    const l = c.latency;
    out.push(
      feature(
        'cloud',
        'Clouds <span>response time</span>',
        `<dl class="ro-grid">${item('Turns', count(l.turn.count))}${item('Mean turn', seconds(l.turn.mean))}${l.turn.p50 != null ? item('Median turn', seconds(l.turn.p50)) : ''}${item('Longest turn', seconds(l.turn.max))}${item('Mean first response', seconds(l.first.mean))}</dl>`,
      ),
    );
  } else if (!status.latency.present) missing.push('latency');
  if (c.agents) {
    const a = c.agents;
    out.push(
      feature(
        'house',
        'Settlements <span>subagents</span>',
        `<dl class="ro-grid">${item('Spawns', count(a.spawns))}${item('Errors', count(a.errors))}${item('Runs', count(a.runs))}${item('Tokens', formatTokens(a.tokens))}${a.nested ? item('Nested', count(a.nested)) : ''}</dl>` +
          (a.types.length ? ranked(a.types, 4, (t) => `<span>${esc(t.type)}</span><b>${formatNumber(t.spawns)}</b>`) : ''),
      ),
    );
  } else if (!status.agents.present) missing.push('agents');
  if (missing.length)
    out.push(
      `<p class="ro-missing">Not in this export: ${missing.join(', ')}. Export with <code>--all</code> on Clockwork 0.6 to add ${missing.length > 1 ? 'them' : 'it'}.</p>`,
    );
  return out.join('');
}

export function cellReadout(survey: Survey, day: number, row: number, status: Status): string {
  const ridge = survey.ridges[row];
  const entries = ridge.days[day] ?? [];
  const date = survey.dates[day];
  const when = survey.daily ? `<p class="ro-date">${utcDay(date)} <span class="basis">UTC day</span></p>` : `<p class="ro-date">All time <span class="basis">no daily detail</span></p>`;
  const head = `<p class="ro-kicker">${ridge.other ? `${ridge.members} smaller projects combined` : esc(providerName(ridge.provider))}</p>
    <h2 class="ro-title">${esc(ridge.name)}</h2>${when}`;
  if (!entries.length) {
    return `${head}<p class="ro-empty">Nothing recorded on this ridge that day. Use the arrow keys or pick another spot to keep reading.</p>`;
  }
  const c = cellSummary(entries);
  const started = ridge.sessions.filter((s) => survey.daily && Math.floor(s.start / 86400) === survey.start + day).length;
  return `${head}
    <dl class="ro-main">
      ${item('Time', duration(c.minutes))}
      ${item('Prompts', count(c.prompts))}
      ${status.sessions.present ? item('Sessions started', count(started)) : ''}
      ${c.tokens ? item('Tokens', formatTokens(c.tokens.total)) : ''}
    </dl>${features(c, status)}`;
}

export function sessionReadout(survey: Survey, row: number, index: number): string {
  const ridge = survey.ridges[row];
  const s = ridge.sessions[index];
  if (!s) return '';
  return `<p class="ro-kicker">Survey stake · session</p>
    <h2 class="ro-title">${esc(ridge.name)}</h2>
    <p class="ro-date">${esc(localTime(s.start))} <span class="basis">your local time</span></p>
    <dl class="ro-main">
      ${item('Length', duration(s.minutes))}
      ${item('Prompts', count(s.prompts))}
    </dl>
    <dl class="ro-grid ro-times">
      ${item('Started', esc(localTime(s.start, false)) + `<small>${esc(utcTime(s.start))}</small>`)}
      ${item('Ended', esc(localTime(s.end, false)) + `<small>${esc(utcTime(s.end))}</small>`)}
    </dl>
    <p class="ro-note">A session ends after the export's idle gap. Its length counts active minutes, not wall-clock time.</p>`;
}

export function overviewReadout(data: ClockworkExport, survey: Survey, status: Status): string {
  const all = survey.ridges.flatMap((r) => r.days.flat());
  const c = cellSummary(all);
  // Exact exporter summaries where the selection matches them.
  const exact = reportMetrics(data.projects, data.totals);
  const merged: CellSummary = { ...c, ...exact, retries: retryMetrics(data.projects) ?? c.retries };
  let peak = { v: 0, day: -1 };
  survey.dates.forEach((_, i) => {
    const v = survey.ridges.reduce((n, r) => n + r.days[i].reduce((m, d) => m + d.minutes, 0), 0);
    if (v > peak.v) peak = { v, day: i };
  });
  const active = survey.dates.filter((_, i) => survey.ridges.some((r) => r.days[i].length)).length;
  return `<p class="ro-kicker">Whole sheet</p>
    <h2 class="ro-title">${survey.daily ? `${utcDay(survey.dates[0], false)} – ${utcDay(survey.dates.at(-1)!, false)}` : 'All time'}</h2>
    <p class="ro-date">${survey.ridges.length} ${survey.ridges.length === 1 ? 'ridge' : 'ridges'} · ${survey.daily ? `${active} active of ${survey.dates.length} UTC days` : 'no daily detail'}</p>
    <dl class="ro-main">
      ${item('Time', duration(data.totals.minutes))}
      ${item('Prompts', count(data.totals.prompts))}
      ${item('Sessions', count(data.totals.sessions))}
      ${c.tokens ? item('Tokens', formatTokens(c.tokens.total)) : ''}
    </dl>
    ${peak.day >= 0 && survey.daily ? `<p class="ro-note">Busiest UTC day: ${utcDay(survey.dates[peak.day])}, ${duration(peak.v)} logged across all ridges.</p>` : ''}
    <p class="ro-hint">Pick a spot on the land, or focus the map and use the arrow keys, to read one project on one day.</p>
    ${features(merged, status)}`;
}
