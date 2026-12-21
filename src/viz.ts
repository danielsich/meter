/**
 * One visualization per layer. Everything returns an HTML string; every value
 * taken from the file passes through escapeHtml. Marks that answer to a key
 * carry `data-k`, marks that can be read carry `data-tip` inside a `.scrub`.
 */
import { activityTimes, type ClockworkExport, type DailyEntry } from './clockwork.ts';
import type { LayerId } from './anatomy.ts';
import { formatMinutes, formatModel, formatNumber, formatTokens, formatDayLabel, shortDate, duration } from './display.ts';
import { modelProvider, ordinal, ordinalToDateStr, sumTokenUsage } from './stats.ts';
import { reportMetrics, retryMetrics } from './report-data.ts';
import { actogram, busiestDay, calendarWeeks, dayExtent, extensions, median, punchcard } from './rhythm.ts';
import { mcpServers } from './exposure.ts';
import { escapeHtml as e } from './validate.ts';

export interface Ctx {
  /** Raw file narrowed to the chosen assistant, for excerpts. */
  rawView: ClockworkExport;
  /** Normalized and filtered data, for charts. */
  view: ClockworkExport;
  /** True when a date range narrows the view. */
  ranged: boolean;
  provider: string;
  providers: string[];
  range: { first: string; last: string } | null;
}

const pct = (n: number, d: number) => (d > 0 ? Math.max(0, Math.min(100, (100 * n) / d)) : 0);
const fmtPct = (n: number, d: number) => (d > 0 ? `${((100 * n) / d).toFixed(n / d < 0.1 ? 1 : 0)}%` : '–');
const tz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';
  } catch {
    return 'local time';
  }
};

function tone(ctx: Ctx, provider: string | undefined) {
  const i = provider ? ctx.providers.indexOf(provider) : 0;
  return i <= 0 ? 'pa' : 'pb';
}

function provLabel(p: string) {
  return p === 'claude' ? 'Claude' : p === 'codex' ? 'Codex' : p;
}

/** A legend key that lights up its marks and explains itself. */
function key(k: string, label: string, value = '', cls = '') {
  return `<button type="button" class="key ${cls}" data-k="${e(k)}"><i aria-hidden="true"></i><span>${label}</span>${value ? `<b>${value}</b>` : ''}</button>`;
}

function block(title: string, body: string, note = '', scrub = false) {
  return `<div class="vb${scrub ? ' has-scrub' : ''}"><h3>${title}</h3>${body}${scrub ? '<p class="readout" aria-live="polite">&nbsp;</p>' : ''}${note ? `<p class="note">${note}</p>` : ''}</div>`;
}

function emptyNote(text: string) {
  return `<p class="empty">${text}</p>`;
}

/** Merge daily rows across projects by date. */
function dailyRows(data: ClockworkExport): Map<string, DailyEntry[]> {
  const days = new Map<string, DailyEntry[]>();
  for (const p of data.projects)
    for (const d of p.daily ?? []) {
      const list = days.get(d.date) ?? [];
      list.push(d);
      days.set(d.date, list);
    }
  return days;
}

/** Every day from first to last (UTC), for continuous column charts. */
function daySpan(ctx: Ctx): string[] {
  const ext = ctx.range ?? dayExtent(ctx.view);
  if (!ext) return [];
  const out: string[] = [];
  const hi = ordinal(ext.last);
  for (let o = Math.max(ordinal(ext.first), hi - 400); o <= hi; o++) out.push(ordinalToDateStr(o));
  return out;
}

/**
 * Column chart over UTC days. `values` may be signed for a diverging chart.
 * Columns are scrubbable; `tip` describes one day.
 */
function columns(
  days: string[],
  values: (date: string) => number | null,
  tip: (date: string, v: number | null) => string,
  opts: { height?: number; neg?: (date: string) => number; k?: string } = {},
): string {
  if (!days.length) return emptyNote('No days in this range.');
  const H = opts.height ?? 96;
  const W = 600;
  const vals = days.map(values);
  const negs = days.map((d) => opts.neg?.(d) ?? 0);
  const max = Math.max(1, ...vals.map((v) => v ?? 0));
  const nmax = Math.max(0, ...negs);
  const base = opts.neg ? (H * max) / (max + nmax || 1) : H;
  const scale = opts.neg ? H / (max + nmax || 1) : H / max;
  const w = W / days.length;
  const bars = days
    .map((d, i) => {
      const v = vals[i];
      const x = i * w;
      const hp = v ? Math.max(1, v * scale) : 0;
      const hn = negs[i] ? Math.max(1, negs[i] * scale) : 0;
      return `<g class="col" data-tip="${e(tip(d, v))}" ${opts.k ? `data-k="${opts.k}"` : ''}>
        <rect class="hit" x="${x}" y="0" width="${w}" height="${H}"/>
        ${v === null ? `<line class="gap" x1="${x + w / 2}" x2="${x + w / 2}" y1="${base - 3}" y2="${base}"/>` : ''}
        ${hp ? `<rect class="pos" x="${x + w * 0.14}" y="${base - hp}" width="${Math.max(0.6, w * 0.72)}" height="${hp}"/>` : ''}
        ${hn ? `<rect class="neg" x="${x + w * 0.14}" y="${base}" width="${Math.max(0.6, w * 0.72)}" height="${hn}"/>` : ''}
      </g>`;
    })
    .join('');
  const labels = `<div class="axis-x"><span>${shortDate(days[0])}</span><span>${shortDate(days[days.length - 1])}</span></div>`;
  return `<div class="scrub cols" tabindex="0" role="group" aria-label="Daily values, use the arrow keys to read each day">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="cols-svg">${bars}
      <line class="base" x1="0" x2="${W}" y1="${base}" y2="${base}"/></svg>${labels}</div>`;
}

/* ───────────────────────── envelope ───────────────────────── */

const flagInfo: [string, string][] = [
  ['tokens', 'token usage per model'],
  ['tools', 'tool calls, errors, retries'],
  ['skills', 'skill uses and who started them'],
  ['files', 'edits and lines per file'],
  ['context', 'context size and compactions'],
  ['latency', 'turn and first-response times'],
  ['agents', 'subagents by type'],
];

function envelope(ctx: Ctx): string {
  const raw = ctx.rawView;
  const hasRaw = raw.projects.some((p) => p.prompts?.length || p.human_prompts?.length);
  const hasSessions = raw.projects.some((p) => p.sessions?.length);
  const hasDaily = raw.projects.some((p) => p.daily?.length);
  const detail = raw.detail ?? (hasRaw ? 'raw' : hasSessions ? 'sessions' : hasDaily ? 'daily' : 'summary');
  const ladder = [
    ['summary', 'totals and projects'],
    ['daily', '+ one row per UTC day'],
    ['sessions', '+ every session'],
    ['raw', '+ every timestamp'],
  ];
  const at = ladder.findIndex(([d]) => d === detail);
  const schemas = ['clockwork/v1', 'clockwork/v2', 'clockwork/v3'];
  const flags = flagInfo
    .map(([f, what]) => {
      const on = raw[f as keyof ClockworkExport] === true;
      return `<li class="flag${on ? ' on' : ''}" data-k="${f}"><code>--${f}</code><span>${what}</span><b>${on ? 'on' : 'off'}</b></li>`;
    })
    .join('');
  const providers = raw.providers ?? (raw.provider ? [raw.provider] : []);
  return `<div class="manifest">
    ${block(
      'Schema',
      `<ol class="versions" data-k="schema">${schemas
        .map((s) => `<li class="${s === raw.schema ? 'on' : ''}">${s.replace('clockwork/', '')}</li>`)
        .join('')}</ol>`,
      raw.schema === 'clockwork/v3' ? 'v3 carries every optional block. Clockwork 0.4 to 0.6 added fields without a new schema.' : '',
    )}
    ${block(
      'Detail level',
      `<ol class="ladder" data-k="detail">${ladder
        .map(
          ([d, what], i) =>
            `<li class="${i <= at ? 'in' : ''}${i === at ? ' here' : ''}"><code>${d}</code><span>${what}</span>${i === at ? '<b>this file</b>' : ''}</li>`,
        )
        .join('')}</ol>`,
      at < 3 ? 'Re-export with <code>--detail raw</code> (the default) to add the deeper layers.' : '',
    )}
    ${block('Optional blocks', `<ul class="flags">${flags}</ul>`, '<code>--all</code> switches on all seven.')}
    ${block(
      'Assistants',
      `<p class="provs" data-k="providers">${providers.map((p) => `<span class="prov ${tone(ctx, p)}">${e(provLabel(p))}</span>`).join('') || '–'}</p>`,
      raw.provider === 'sample' ? 'This is the synthetic sample meter ships with.' : '',
    )}
  </div>`;
}

/* ───────────────────────── totals ───────────────────────── */

function totals(ctx: Ctx): string {
  const t = ctx.view.totals;
  const by = Object.entries(t.by_provider ?? {});
  const metrics: [string, string, number, (n: number) => string][] = [
    ['minutes', 'Active time', t.minutes, formatMinutes],
    ['prompts', 'Prompts you sent', t.prompts, formatNumber],
    ['sessions', 'Sessions', t.sessions, formatNumber],
    ['projects', 'Project entries', t.projects, formatNumber],
  ];
  const figs = metrics
    .map(([k, label, value, fmt]) => {
      const split =
        by.length > 1
          ? `<div class="split">${by
              .map(([p, v]) => {
                const n = Number((v as unknown as Record<string, number>)[k] ?? 0);
                return `<i class="${tone(ctx, p)}" style="width:${pct(n, value)}%" title="${e(provLabel(p))}: ${fmt(n)}"></i>`;
              })
              .join('')}</div><p class="split-l">${by
              .map(([p, v]) => `<span class="${tone(ctx, p)}">${e(provLabel(p))} ${fmt(Number((v as unknown as Record<string, number>)[k] ?? 0))}</span>`)
              .join('')}</p>`
          : '';
      return `<div class="fig" data-k="${k}"><span class="fig-l">${label}</span><span class="fig-n">${fmt(value)}</span>${split}</div>`;
    })
    .join('');
  const raw = ctx.rawView.totals;
  const human = typeof raw.human_prompts === 'number' ? raw.human_prompts : null;
  const records =
    human !== null
      ? block(
          'What “prompts” means here',
          `<div class="ratio" data-k="human_prompts"><i style="width:${pct(human, raw.prompts)}%"></i></div>
           <p class="ratio-l"><span data-k="human_prompts"><b>${formatNumber(human)}</b> human_prompts: messages you typed</span>
           <span data-k="prompts"><b>${formatNumber(raw.prompts)}</b> prompts: every user-side record, tool results included</span></p>`,
          `Whole file. meter counts human_prompts as prompts everywhere else. You typed ${fmtPct(human, raw.prompts)} of the records.`,
        )
      : block('What “prompts” means here', '<p class="note">This file predates Clockwork 0.4, so prompts are the messages you sent. Newer exports also separate tool results.</p>');
  return `<div class="figs">${figs}</div>${records}`;
}

/* ───────────────────────── projects ───────────────────────── */

function projects(ctx: Ctx): string {
  const list = [...ctx.view.projects].sort((a, b) => b.totals.minutes - a.totals.minutes);
  if (!list.length) return emptyNote('No projects in this selection. Widen the date range or choose another assistant.');
  const max = list[0].totals.minutes || 1;
  const paths = new Map<string, number>();
  for (const p of list) if (p.path) paths.set(p.path, (paths.get(p.path) ?? 0) + 1);
  const rows = list
    .slice(0, 14)
    .map((p) => {
      const shared = p.path && (paths.get(p.path) ?? 0) > 1;
      return `<li class="p-row" data-tip="${e(`${p.name} (${provLabel(p.provider ?? '')}): ${formatMinutes(p.totals.minutes)}, ${formatNumber(p.totals.prompts)} prompts, ${formatNumber(p.totals.sessions)} sessions, ${formatNumber(p.totals.active_days)} active days`)}">
        <span class="p-name" data-k="name">${e(p.name)}</span>
        ${p.provider ? `<span class="prov ${tone(ctx, p.provider)}" data-k="provider">${e(provLabel(p.provider))}</span>` : '<span></span>'}
        <span class="p-path" data-k="path">${shared ? '<span class="shared" title="Both assistants worked in this folder">shared</span>' : ''}${p.path ? e(p.path) : '<span class="dim">no path</span>'}</span>
        <span class="p-bar" data-k="minutes"><i class="${tone(ctx, p.provider)}" style="width:${pct(p.totals.minutes, max)}%"></i></span>
        <span class="p-num">${formatMinutes(p.totals.minutes)}</span>
      </li>`;
    })
    .join('');
  return `<div class="vb has-scrub"><h3>Projects by active time</h3>
    <ol class="p-list scrub" tabindex="0" aria-label="Projects, use the arrow keys to read each">${rows}</ol>
    ${list.length > 14 ? `<p class="note">and ${list.length - 14} more</p>` : ''}
    <p class="readout" aria-live="polite">&nbsp;</p>
    <p class="note">One folder used by two assistants appears twice, once per assistant${[...paths.values()].some((n) => n > 1) ? '; those rows are marked shared' : ''}.</p></div>`;
}

/* ───────────────────────── tokens ───────────────────────── */

const tokenParts = ['input', 'output', 'cache_write', 'cache_read'] as const;
const tokenNames: Record<(typeof tokenParts)[number], string> = {
  input: 'input',
  output: 'output',
  cache_write: 'cache write',
  cache_read: 'cache read',
};

function tokens(ctx: Ctx): string {
  const t = ctx.view.totals.tokens ?? sumTokenUsage(ctx.view.projects.map((p) => p.tokens));
  if (!t || !t.total) return emptyNote('No token usage in this selection.');
  const stack = (row: { [k in (typeof tokenParts)[number]]: number }, withCache: boolean, scale = 1) => {
    const sum = tokenParts.reduce((s, k) => s + (withCache || k !== 'cache_read' ? row[k] : 0), 0) || 1;
    return tokenParts
      .filter((k) => withCache || k !== 'cache_read')
      .map((k) => `<i class="t-${k}" data-k="${k}" style="width:${(pct(row[k], sum) * scale).toFixed(3)}%"></i>`)
      .join('');
  };
  const legend = tokenParts
    .map((k) => key(k, tokenNames[k], `${formatTokens(t[k])} · ${fmtPct(t[k], t.total)}`, `t-${k}`))
    .join('');
  const comp = `<div class="t-comp">
      <label class="toggle"><input type="checkbox" class="t-cache" checked /> Include cache reads</label>
      <div class="stack with">${stack(t, true)}</div>
      <div class="stack without">${stack(t, false)}</div>
      <div class="keys">${legend}${t.reasoning ? key('reasoning', 'of which reasoning', `${formatTokens(t.reasoning)} · ${fmtPct(t.reasoning, t.output)} of output`, 't-reasoning') : ''}</div>
    </div>`;
  const models = t.by_model ?? [];
  const mmax = models[0]?.total || 1;
  const modelRows = models
    .slice(0, 8)
    .map(
      (m) => `<li data-k="by_model" data-tip="${e(`${formatModel(m.model)}: ${formatTokens(m.total)} tokens over ${formatNumber(m.responses)} responses`)}">
        <span class="m-name" data-k="model">${e(formatModel(m.model))}</span>
        <span class="prov ${tone(ctx, modelProvider(m.model) ?? undefined)}">${e(provLabel(modelProvider(m.model) ?? '?'))}</span>
        <span class="stack small" style="width:${pct(m.total, mmax)}%">${stack(m, true)}</span>
        <span class="m-num">${formatTokens(m.total)}</span></li>`,
    )
    .join('');
  const byDay = dailyRows(ctx.view);
  const days = daySpan(ctx);
  const daily = columns(
    days,
    (d) => {
      const rows = byDay.get(d);
      if (!rows) return 0;
      const sum = sumTokenUsage(rows.map((r) => r.tokens));
      return sum ? sum.total : null;
    },
    (d, v) => `${formatDayLabel(d)}: ${v === null ? 'no token data' : formatTokens(v) + ' tokens'}`,
    { k: 'total' },
  );
  return `${block('Where the tokens went', comp, `Total ${formatTokens(t.total)} = input + output + cache read + cache write. Reasoning is part of output and never added.`)}
    ${models.length ? block('By model', `<ol class="m-list scrub" tabindex="0" aria-label="Models">${modelRows}</ol>`, '', true) : ''}
    ${block('Tokens per UTC day', daily, '', true)}`;
}

/* ───────────────────────── tools ───────────────────────── */

function tools(ctx: Ctx): string {
  const t = ctx.view.totals.tools;
  if (!t || !t.by_tool.length) return emptyNote('No tool calls in this selection.');
  const max = t.by_tool[0].calls || 1;
  const servers = new Set(mcpServers(t.by_tool.map((r) => r.tool)));
  const rows = t.by_tool
    .slice(0, 16)
    .map((r) => {
      const mcp = /^mcp__/.test(r.tool);
      const err = r.errors ?? 0;
      return `<li data-tip="${e(`${r.tool}: ${formatNumber(r.calls)} calls, ${r.errors === null ? 'errors not reported' : formatNumber(err) + ' flagged errors'}${r.retries != null ? `, ${formatNumber(r.retries)} retries` : ''}`)}">
        <span class="tl-name${mcp ? ' mcp' : ''}" data-k="tool">${e(r.tool)}</span>
        <span class="tl-bar" data-k="calls"><i style="width:${pct(r.calls, max)}%"><b data-k="errors" style="width:${pct(err, r.calls)}%"></b></i></span>
        <span class="tl-num">${formatNumber(r.calls)}</span>
        <span class="tl-err" data-k="errors">${r.errors === null ? '<span class="dim">n/a</span>' : formatNumber(err)}</span>
        <span class="tl-ret" data-k="retries">${r.retries == null ? '<span class="dim">n/a</span>' : formatNumber(r.retries)}</span>
      </li>`;
    })
    .join('');
  const retry = retryMetrics([{ tools: t }]);
  const head = `<li class="tl-head" aria-hidden="true"><span>tool</span><span></span><span>calls</span><span>errors</span><span>retries</span></li>`;
  return `${block(
    'Calls per tool',
    `<ol class="tl-list scrub" tabindex="0" aria-label="Tools">${head}${rows}</ol>`,
    `${formatNumber(t.calls)} calls${t.errors !== null ? `, ${formatNumber(t.errors)} flagged errors` : ''}${retry ? `, ${formatNumber(retry.retries)} retries` : ''}. Codex reports neither errors nor retries, shown as n/a.${
      t.by_tool.length > 16 ? ` ${t.by_tool.length - 16} more tools not shown.` : ''
    }`,
    true,
  )}
  ${servers.size ? `<p class="callout">MCP servers named in this file: ${[...servers].map((s) => `<code>${e(s)}</code>`).join(' ')}</p>` : ''}`;
}

/* ───────────────────────── skills ───────────────────────── */

function skills(ctx: Ctx): string {
  const s = ctx.view.totals.skills;
  if (!s || !s.by_skill.length) return emptyNote('No skill uses in this selection.');
  const lo = Math.min(...s.by_skill.map((r) => r.first));
  const hi = Math.max(...s.by_skill.map((r) => r.last), lo + 1);
  const pos = (t: number) => pct(t - lo, hi - lo);
  const date = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
  const rows = s.by_skill
    .slice(0, 14)
    .map((r) => {
      const auto = (r.by_claude ?? 0) + (r.by_codex ?? 0);
      return `<li data-tip="${e(`${r.skill}: ${formatNumber(r.uses)} uses, ${formatNumber(r.by_user)} started by you, ${formatNumber(auto)} by an assistant; first ${date(r.first)}, last ${date(r.last)} (UTC)`)}">
        <span class="sk-name" data-k="skill">${e(r.skill)}</span>
        <span class="sk-track"><i data-k="first" style="left:${pos(r.first)}%;width:${Math.max(0.8, pos(r.last) - pos(r.first))}%"></i></span>
        <span class="sk-who"><i class="u" data-k="by_user" style="width:${pct(r.by_user, r.uses)}%"></i><i class="a" data-k="${r.by_codex ? 'by_codex' : 'by_claude'}" style="width:${pct(auto, r.uses)}%"></i></span>
        <span class="sk-num" data-k="uses">${formatNumber(r.uses)}</span>
      </li>`;
    })
    .join('');
  return block(
    'First to last use, and who started it',
    `<div class="sk-axis" aria-hidden="true"><span></span><span class="sk-ax"><b>${date(lo)}</b><b>${date(hi)}</b></span><span>you · assistant</span><span>uses</span></div>
     <ol class="sk-list scrub" tabindex="0" aria-label="Skills">${rows}</ol>
     <div class="keys">${key('by_user', 'started by you', '', 'k-user')}${key('by_claude', 'started by the assistant', '', 'k-auto')}</div>`,
    'Codex initiators are estimated by clockwork. Dates are UTC.',
    true,
  );
}

/* ───────────────────────── reports ───────────────────────── */

function reports(ctx: Ctx) {
  return reportMetrics(ctx.view.projects, ctx.ranged ? {} : ctx.view.totals);
}

function files(ctx: Ctx): string {
  const f = reports(ctx).files;
  if (!f) return emptyNote('No file edits in this selection.');
  const figs = `<div class="figs small">
    <div class="fig" data-k="edits"><span class="fig-l">Edits</span><span class="fig-n">${formatNumber(f.edits)}</span></div>
    <div class="fig plus" data-k="lines_added"><span class="fig-l">Lines added</span><span class="fig-n">+${formatNumber(f.added)}</span></div>
    <div class="fig minus" data-k="lines_deleted"><span class="fig-l">Lines deleted</span><span class="fig-n">−${formatNumber(f.deleted)}</span></div>
    <div class="fig" data-k="files"><span class="fig-l">Distinct files</span><span class="fig-n">${f.distinct === undefined ? '–' : formatNumber(f.distinct)}</span></div></div>`;
  const byDay = dailyRows(ctx.view);
  const sumDay = (d: string, k: 'lines_added' | 'lines_deleted') =>
    (byDay.get(d) ?? []).reduce((s, r) => s + (r.files?.[k] ?? 0), 0);
  const days = daySpan(ctx);
  const chart = columns(
    days,
    (d) => sumDay(d, 'lines_added'),
    (d) => `${formatDayLabel(d)}: +${formatNumber(sumDay(d, 'lines_added'))} / −${formatNumber(sumDay(d, 'lines_deleted'))} lines`,
    { neg: (d) => sumDay(d, 'lines_deleted'), height: 110 },
  );
  let list = '';
  if (!ctx.ranged) {
    const rows = ctx.view.projects.flatMap((p) => (p.files?.by_file ?? []).map((r) => ({ ...r, project: p.name })));
    rows.sort((a, b) => b.edits - a.edits);
    const max = Math.max(1, ...rows.map((r) => Math.max(r.lines_added, r.lines_deleted)));
    if (rows.length) {
      list = block(
        'Most edited files',
        `<ol class="f-list scrub" tabindex="0" aria-label="Files">${rows
          .slice(0, 10)
          .map(
            (r) => `<li data-tip="${e(`${r.path} in ${r.project}: ${formatNumber(r.edits)} edits, +${formatNumber(r.lines_added)} −${formatNumber(r.lines_deleted)}`)}">
          <span class="f-del"><i data-k="lines_deleted" style="width:${pct(r.lines_deleted, max)}%"></i></span>
          <span class="f-path"><span data-k="path">${e(r.path)}</span> <small>${e(r.project)}</small></span>
          <span class="f-add"><i data-k="lines_added" style="width:${pct(r.lines_added, max)}%"></i></span></li>`,
          )
          .join('')}</ol>`,
        `By extension: ${extensions(rows)
          .slice(0, 6)
          .map((x) => `<code>${e(x.path)}</code> ${formatNumber(x.edits)}`)
          .join(' · ')}`,
        true,
      );
    }
  } else list = `<p class="note">File lists and distinct counts exist only for the whole export. Choose All time to see them.</p>`;
  return `${figs}${block('Lines per UTC day, added above, deleted below', chart, 'Shell edits may be missing: clockwork records edits made through edit tools.', true)}${list}`;
}

function context(ctx: Ctx): string {
  const c = reports(ctx).context;
  if (!c) return emptyNote('No context data in this selection.');
  const scaleMax = c.window ?? c.peak ?? 1;
  const meter = `<div class="window" data-k="window">
      <div class="w-track"><i class="w-mean" data-k="mean_tokens" style="width:${pct(c.mean ?? 0, scaleMax)}%"></i><i class="w-peak" data-k="peak_tokens" style="left:${pct(c.peak ?? 0, scaleMax)}%"></i></div>
      <div class="w-l"><span>0</span><span>${c.window ? `window ${formatTokens(c.window)}` : `peak ${formatTokens(c.peak ?? 0)}`}</span></div>
    </div>
    <div class="keys">${key('mean_tokens', 'mean context', c.mean === undefined ? '–' : formatTokens(c.mean))}${key('peak_tokens', 'peak context', c.peak === undefined ? '–' : formatTokens(c.peak))}${
      c.peakUse !== undefined ? key('peak_utilization', 'peak window use', `${Math.round(c.peakUse * 100)}%`) : ''
    }</div>`;
  const total = c.compactions;
  const cap = 240;
  const per = total > cap ? Math.ceil(total / cap) : 1;
  const sq = (n: number, cls: string, k: string) => `<i class="${cls}" data-k="${k}"></i>`.repeat(Math.round(n / per));
  const pile = `<div class="pile" aria-hidden="true">${sq(c.auto, 'auto', 'auto')}${sq(c.manual, 'manual', 'manual')}${sq(c.unknown, 'unk', 'unknown')}</div>
    <div class="keys">${key('auto', 'automatic', formatNumber(c.auto), 'k-auto')}${key('manual', 'you asked', formatNumber(c.manual), 'k-manual')}${key('unknown', 'unknown trigger', formatNumber(c.unknown), 'k-unk')}</div>`;
  const byDay = dailyRows(ctx.view);
  const peakOf = (d: string) => {
    const rows = (byDay.get(d) ?? []).map((r) => r.context?.peak_tokens).filter((x): x is number => x != null);
    return rows.length ? Math.max(...rows) : null;
  };
  const chart = columns(daySpan(ctx), peakOf, (d, v) => `${formatDayLabel(d)}: ${v === null ? 'no context data' : 'peak ' + formatTokens(v)}`, { k: 'peak_tokens' });
  return `${block('How full the window got', meter, `${formatNumber(c.responses)} responses measured. Window utilization is reported for Codex only.`)}
    ${block(`${formatNumber(total)} compactions`, pile, per > 1 ? `Each square is ${per} compactions.` : 'Each square is one compaction.')}
    ${block('Peak context per UTC day', chart, '', true)}`;
}

function latency(ctx: Ctx): string {
  const l = reports(ctx).latency;
  if (!l) return emptyNote('No response times in this selection.');
  const max = Math.max(l.turn.max ?? 0, l.first.max ?? 0, 1);
  const strip = (name: string, k: string, d: typeof l.turn) => `<div class="lat" data-k="${k}">
      <span class="lat-n">${name}</span>
      <span class="lat-track">
        ${d.p50 !== undefined && d.p90 !== undefined ? `<i class="lat-box" style="left:${pct(d.p50, max)}%;width:${pct(d.p90 - d.p50, max)}%"></i><i class="lat-p50" data-k="p50" style="left:${pct(d.p50, max)}%"></i><i class="lat-p90" data-k="p90" style="left:${pct(d.p90, max)}%"></i>` : ''}
        ${d.mean !== undefined ? `<i class="lat-mean" data-k="mean" style="left:${pct(d.mean, max)}%"></i>` : ''}
        ${d.max !== undefined ? `<i class="lat-max" data-k="max" style="left:${pct(d.max, max)}%"></i>` : ''}
      </span>
      <span class="lat-v">${d.p50 !== undefined ? `median ${d.p50.toFixed(0)}s · ` : ''}${d.mean !== undefined ? `mean ${d.mean.toFixed(0)}s` : ''}${d.max !== undefined ? ` · max ${d.max.toFixed(0)}s` : ''}</span>
    </div>`;
  const body = `${strip('Whole turn', 'turn_seconds', l.turn)}${strip('First response', 'first_response_seconds', l.first)}
    <div class="lat-axis" aria-hidden="true"><span>0 s</span><span>${max.toFixed(0)} s</span></div>
    <div class="keys">${key('p50', 'median', '', 'k-p50')}${key('p90', '90th percentile', '', 'k-p90')}${key('mean', 'mean', '', 'k-mean')}${key('max', 'slowest', '', 'k-max')}</div>`;
  const byDay = dailyRows(ctx.view);
  const meanOf = (d: string) => {
    const rows = (byDay.get(d) ?? []).filter((r) => r.latency?.turn_seconds);
    const n = rows.reduce((s, r) => s + (r.latency?.turns ?? 0), 0);
    return n ? rows.reduce((s, r) => s + (r.latency!.turn_seconds!.mean * r.latency!.turns), 0) / n : null;
  };
  const chart = columns(daySpan(ctx), meanOf, (d, v) => `${formatDayLabel(d)}: ${v === null ? 'no turns timed' : `mean turn ${v.toFixed(0)} s`}`, { k: 'mean' });
  return `${block(
    `${formatNumber(l.turn.count)} turns timed`,
    body,
    l.turn.p50 === undefined ? 'Percentiles cannot be combined from daily summaries, so a date range shows the mean and the slowest turn only.' : '',
  )}${block('Mean turn per UTC day', chart, '', true)}`;
}

function agents(ctx: Ctx): string {
  const a = reports(ctx).agents;
  if (!a) return emptyNote('No subagents in this selection. Codex does not report them.');
  const depth = Math.max(1, a.depth ?? 1);
  const nest = Array.from({ length: Math.min(depth, 6) }, (_, i) => `<i style="--d:${i}"></i>`).join('');
  const max = a.types[0]?.spawns || 1;
  const rows = a.types
    .slice(0, 10)
    .map(
      (t) => `<li data-tip="${e(`${t.type}: ${formatNumber(t.spawns)} spawns, ${formatNumber(t.runs)} runs, ${formatNumber(t.errors)} errors, ${formatTokens(t.tokens)} tokens`)}">
      <span class="ag-name" data-k="type">${e(t.type)}</span>
      <span class="ag-bar" data-k="spawns"><i style="width:${pct(t.spawns, max)}%"></i></span>
      <span class="ag-num">${formatNumber(t.spawns)}</span>
      <span class="ag-tok" data-k="tokens">${formatTokens(t.tokens)}</span></li>`,
    )
    .join('');
  return `<div class="ag-top">
      <div class="nest" data-k="max_depth" aria-hidden="true">${nest}</div>
      <div class="figs small">
        <div class="fig" data-k="spawns"><span class="fig-l">Spawned</span><span class="fig-n">${formatNumber(a.spawns)}</span></div>
        <div class="fig" data-k="nested"><span class="fig-l">Nested</span><span class="fig-n">${formatNumber(a.nested)}</span></div>
        <div class="fig" data-k="max_depth"><span class="fig-l">Deepest</span><span class="fig-n">${a.depth ?? '–'}</span></div>
        <div class="fig" data-k="tokens"><span class="fig-l">Tokens</span><span class="fig-n">${formatTokens(a.tokens)}</span></div>
      </div></div>
    ${block('By agent type', `<ol class="ag-list scrub" tabindex="0" aria-label="Agent types">${rows}</ol>`, 'The report counts subagents in aggregate. It has no individual turns and no links between parent and child.', true)}`;
}

/* ───────────────────────── days, sessions, timestamps ───────────────────────── */

function daily(ctx: Ctx): string {
  const ext = ctx.range ?? dayExtent(ctx.view);
  if (!ext) return emptyNote('No days in this selection.');
  const lo = Math.max(ordinal(ext.first), ordinal(ext.last) - 7 * 53 + 1);
  const weeks = calendarWeeks(ctx.view, ordinalToDateStr(lo), ext.last);
  const cells = weeks.flat().filter((c): c is NonNullable<typeof c> => !!c);
  const max = Math.max(1, ...cells.map((c) => c.minutes));
  const level = (m: number) => (m <= 0 ? 0 : Math.min(4, Math.ceil((m / max) * 4)));
  const S = 13;
  const G = 3;
  const W = weeks.length * (S + G) + 30;
  const H = 7 * (S + G) + 20;
  let lastMonth = '';
  const svg = weeks
    .map((week, w) => {
      const x = 30 + w * (S + G);
      const first = week.find((c) => c);
      const month = first?.date.slice(0, 7) ?? '';
      const label =
        month && month !== lastMonth
          ? `<text class="cal-m" x="${x}" y="10">${new Date(month + '-01T00:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}</text>`
          : '';
      lastMonth = month || lastMonth;
      return (
        label +
        week
          .map((c, d) =>
            c
              ? `<rect class="cal l${level(c.minutes)}" data-k="date" x="${x}" y="${18 + d * (S + G)}" width="${S}" height="${S}" rx="2.5" data-tip="${e(`${formatDayLabel(c.date)} (UTC): ${c.minutes ? `${duration(c.minutes)}, ${formatNumber(c.prompts)} prompts` : 'no activity'}`)}"/>`
              : '',
          )
          .join('')
      );
    })
    .join('');
  const wd = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']
    .map((d, i) => (d ? `<text class="cal-d" x="0" y="${18 + i * (S + G) + 10}">${d}</text>` : ''))
    .join('');
  const active = cells.filter((c) => c.minutes > 0 || c.prompts > 0);
  const weekend = active.filter((c) => {
    const dow = (((ordinal(c.date) + 3) % 7) + 7) % 7;
    return dow >= 5;
  }).length;
  return `${block(
    `${formatNumber(active.length)} active UTC days`,
    `<div class="cal-wrap"><div class="scrub" tabindex="0" aria-label="Calendar, use the arrow keys to read each day"><svg class="cal-svg" viewBox="0 0 ${W} ${H}" style="width:min(100%, ${W * 1.7}px);min-width:${W}px">${wd}${svg}</svg></div></div>
     <div class="keys ramp" aria-hidden="true"><span>less</span>${[0, 1, 2, 3, 4].map((l) => `<i class="cal l${l}"></i>`).join('')}<span>more</span></div>`,
    `${weekend ? `${formatNumber(weekend)} of them fall on a weekend. ` : ''}Days are UTC because clockwork writes daily[].date in UTC.${ordinal(ext.first) < lo ? ' Showing the latest 53 weeks.' : ''}`,
    true,
  )}`;
}

function sessions(ctx: Ctx): string {
  const rows = actogram(ctx.view, 42);
  if (!rows.length) return emptyNote('No sessions in this selection.');
  const all = ctx.view.projects.flatMap((p) => p.sessions ?? []);
  const lengths = all.map((s) => s.minutes);
  const longest = Math.max(...lengths);
  const RH = 11;
  const W = 600;
  const H = rows.length * RH + 22;
  const x = (m: number) => 44 + (m / 1440) * (W - 50);
  const grid = [0, 6, 12, 18, 24]
    .map((h) => `<line class="act-g" x1="${x(h * 60)}" x2="${x(h * 60)}" y1="14" y2="${H}"/><text class="act-h" x="${x(h * 60)}" y="9" text-anchor="middle">${String(h).padStart(2, '0')}</text>`)
    .join('');
  const providerOf = new Map<object, string | undefined>();
  for (const p of ctx.view.projects) for (const s of p.sessions ?? []) providerOf.set(s, p.provider);
  const fmtClock = (s: number) => new Date(s * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const bars = rows
    .map((r, i) => {
      const y = 16 + i * RH;
      const label = i % 7 === 0 || i === rows.length - 1 ? `<text class="act-d" x="0" y="${y + 8}">${shortDate(r.day)}</text>` : '';
      return (
        label +
        `<line class="act-row" x1="${x(0)}" x2="${x(1440)}" y1="${y + 4.5}" y2="${y + 4.5}"/>` +
        r.segments
          .map(
            (s) =>
              `<rect class="act ${tone(ctx, providerOf.get(s.session))}" data-k="start" x="${x(s.from)}" y="${y}" width="${Math.max(1.2, x(s.to) - x(s.from))}" height="${RH - 3}" rx="1.5" data-tip="${e(`${r.day}, ${fmtClock(s.session.start)} to ${fmtClock(s.session.end)}: ${duration(s.session.minutes)}, ${formatNumber(s.session.prompts)} prompts in ${s.project}`)}"/>`,
          )
          .join('')
      );
    })
    .join('');
  const starts = all.map((s) => new Date(s.start * 1000).getHours());
  const hourCounts = new Array(24).fill(0);
  for (const h of starts) hourCounts[h]++;
  const topHour = hourCounts.indexOf(Math.max(...hourCounts));
  return `<div class="figs small">
      <div class="fig" data-k="sessions"><span class="fig-l">Sessions</span><span class="fig-n">${formatNumber(all.length)}</span></div>
      <div class="fig" data-k="minutes"><span class="fig-l">Median length</span><span class="fig-n">${duration(median(lengths))}</span></div>
      <div class="fig" data-k="end"><span class="fig-l">Longest</span><span class="fig-n">${duration(longest)}</span></div>
      <div class="fig" data-k="start"><span class="fig-l">Most starts</span><span class="fig-n">${String(topHour).padStart(2, '0')}:00</span></div></div>
    ${block(
      'Your days, one row each',
      `<div class="scrub" tabindex="0" aria-label="Sessions by day, use the arrow keys to read each"><svg class="act-svg" viewBox="0 0 ${W} ${H}">${grid}${bars}</svg></div>`,
      `Like a sleep log: each row is a ${e(tz())} day, each bar a session. Latest ${rows.length} days with sessions.${ctx.providers.length > 1 && ctx.provider === 'all' ? ' Dark bars are ' + provLabel(ctx.providers[0]) + ', light bars ' + provLabel(ctx.providers[1]) + '.' : ''}`,
      true,
    )}`;
}

function timestamps(ctx: Ctx): string {
  const human = ctx.view.projects.flatMap((p) => p.prompts ?? []);
  const records = ctx.view.projects.flatMap((p) => p[activityTimes] ?? []);
  if (!human.length) return emptyNote('No timestamps in this selection.');
  const grid = punchcard(human);
  const max = Math.max(1, ...grid.flat());
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const C = 22;
  const W = 40 + 24 * C;
  const H = 18 + 7 * C;
  const dots = grid
    .map((row, d) =>
      row
        .map((n, h) => {
          const r = n ? 2 + 8 * Math.sqrt(n / max) : 1;
          return `<circle class="pc${n ? '' : ' z'}" data-k="human_prompts" cx="${40 + h * C + C / 2}" cy="${18 + d * C + C / 2}" r="${r.toFixed(2)}" data-tip="${e(`${days[d]} ${String(h).padStart(2, '0')}:00 to ${String(h).padStart(2, '0')}:59: ${formatNumber(n)} messages`)}"/>`;
        })
        .join(''),
    )
    .join('');
  const labels =
    days.map((d, i) => `<text class="pc-d" x="0" y="${18 + i * C + C / 2 + 4}">${d}</text>`).join('') +
    [0, 6, 12, 18].map((h) => `<text class="pc-h" x="${40 + h * C + C / 2}" y="10" text-anchor="middle">${String(h).padStart(2, '0')}</text>`).join('');

  const best = busiestDay(human);
  let seismo = '';
  if (best) {
    const lo = new Date(`${best.day}T00:00:00`).getTime() / 1000;
    const dayRecords = records.filter((t) => t >= lo && t < lo + 86400);
    const SW = 600;
    const sx = (m: number) => 4 + (m / 1440) * (SW - 8);
    const recTicks = dayRecords
      .map((t) => {
        const m = (t - lo) / 60;
        return `<line class="sz-r" x1="${sx(m).toFixed(1)}" x2="${sx(m).toFixed(1)}" y1="40" y2="58"/>`;
      })
      .join('');
    const humTicks = best.minutes
      .map((m) => `<line class="sz-h" data-k="human_prompts" x1="${sx(m).toFixed(1)}" x2="${sx(m).toFixed(1)}" y1="14" y2="58"/>`)
      .join('');
    const hours = [0, 3, 6, 9, 12, 15, 18, 21, 24]
      .map((h) => `<text class="sz-t" x="${sx(h * 60)}" y="72" text-anchor="${h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}">${String(h).padStart(2, '0')}</text>`)
      .join('');
    seismo = block(
      `Busiest day to the second: ${new Date(lo * 1000).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}`,
      `<svg class="sz-svg" viewBox="0 0 ${SW} 76" role="img" aria-label="${best.minutes.length} typed messages${dayRecords.length ? ` and ${dayRecords.length} records` : ''} on the busiest day">
        <line class="sz-base" x1="4" x2="${SW - 4}" y1="58" y2="58"/>${recTicks}${humTicks}${hours}</svg>
        <div class="keys">${key('human_prompts', 'a message you typed', formatNumber(best.minutes.length), 'k-hum')}${dayRecords.length ? key('prompts', 'any record, tool results included', formatNumber(dayRecords.length), 'k-rec') : ''}</div>`,
      'This is the level of detail every raw export carries for every day.',
    );
  }
  return `${block(
    `${formatNumber(human.length)} messages by weekday and hour`,
    `<div class="scrub" tabindex="0" aria-label="Messages by weekday and hour, use the arrow keys to read each"><svg class="pc-svg" viewBox="0 0 ${W} ${H}">${labels}${dots}</svg></div>`,
    `Hours in ${e(tz())}, the time zone of this browser.${records.length ? '' : ' Older exports time every record; Clockwork 0.4+ separates the messages you typed.'}`,
    true,
  )}${seismo}`;
}

const renderers: Record<LayerId, (ctx: Ctx) => string> = {
  envelope,
  totals,
  projects,
  tokens,
  tools,
  skills,
  files,
  context,
  latency,
  agents,
  daily,
  sessions,
  timestamps,
};

export function vizFor(id: LayerId, ctx: Ctx): string {
  return renderers[id](ctx);
}
