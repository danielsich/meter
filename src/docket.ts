/**
 * The docket: a precise, accessible readout for whatever is on the bench.
 * It works on its own when WebGL is unavailable or the text-only view is on.
 */
import type { Bench, Card, Station, StationId } from './bench-data';
import { RACK_SIZE, WEEKDAYS } from './bench-data';
import type { ClockworkExport } from './clockwork';
import { formatGeneratedAt, formatMinutes, formatModel, formatNumber, formatTokens } from './display';
import { escapeHtml as esc } from './validate';

export interface DocketContext {
  bench: Bench;
  raw: ClockworkExport;
  human: boolean;
  item: number;
  day: number;
  textOnly: boolean;
}

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';
const n = (v: number | null | undefined) => (v == null ? '—' : formatNumber(Math.round(v)));
const pct = (v: number | null | undefined, digits = 1) => (v == null ? '—' : (v * 100).toFixed(digits) + '%');
export function seconds(v: number | null | undefined) {
  if (v == null) return '—';
  if (v < 60) return (v < 10 ? v.toFixed(1) : Math.round(v)) + ' s';
  const m = Math.floor(v / 60);
  return m + ' min ' + Math.round(v % 60) + ' s';
}
const local = (s: number | undefined) =>
  s == null ? '—' : new Date(s * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const localTime = (s: number) => new Date(s * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const localDay = (s: number) => new Date(s * 1000).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const utcDate = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** One label for a calendar day, shared by the docket and the scrubber. */
export function dayReading(d: { date: string; minutes: number; prompts: number }) {
  const label = new Date(d.date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return { label, html: `<strong>${esc(label)}</strong> ${formatMinutes(d.minutes)} · ${n(d.prompts)} prompts`, text: `${label}, ${formatMinutes(d.minutes)}` };
}
const assistantName = (a: string | null) => (a === 'claude' ? 'Claude' : a === 'codex' ? 'Codex' : a ? a : 'Unattributed');

function figures(rows: [string, string, string?][]) {
  return `<dl class="figs">${rows
    .map(([k, v, note]) => `<div><dt>${esc(k)}</dt><dd>${v}${note ? `<small>${esc(note)}</small>` : ''}</dd></div>`)
    .join('')}</dl>`;
}

function table(head: string[], rows: string[][], opts: { pick?: number; caption?: string; numeric?: number[] } = {}) {
  const numeric = new Set(opts.numeric ?? head.map((_, i) => i).slice(1));
  return `<div class="table-wrap"><table>${opts.caption ? `<caption>${esc(opts.caption)}</caption>` : ''}<thead><tr>${head
    .map((h, i) => `<th scope="col"${numeric.has(i) ? ' class="num"' : ''}>${esc(h)}</th>`)
    .join('')}</tr></thead><tbody>${rows
    .map(
      (r, ri) =>
        `<tr${opts.pick === ri ? ' class="on"' : ''}>${r
          .map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td${numeric.has(i) ? ' class="num"' : ''}>${c}</td>`))
          .join('')}</tr>`,
    )
    .join('')}</tbody></table></div>`;
}

/** A roving list of buttons that selects an object on the bench. */
function picker(label: string, items: { title: string; meta: string; ink?: string | null }[], selected: number) {
  if (!items.length) return '';
  return `<div class="picker" role="group" aria-label="${esc(label)}">${items
    .map(
      (it, i) =>
        `<button type="button" data-item="${i}" aria-pressed="${i === selected}" ${i === selected ? '' : 'tabindex="-1"'}${
          it.ink ? ` data-ink="${esc(it.ink)}"` : ''
        }><span>${esc(it.title)}</span><small>${esc(it.meta)}</small></button>`,
    )
    .join('')}</div>`;
}

function head(station: Station, sub: string) {
  return `<header class="dk-head"><p class="kicker">${esc(station.label)}</p><h2 id="docket-title">${esc(station.object)}</h2><p class="lede">${sub}</p></header>`;
}

function missing(station: Station) {
  return `${head(station, 'This export does not include this report.')}
    <div class="empty"><p>${esc(station.missing ?? '')}</p>
    <p>Run <code>clockwork both export --all &gt; clockwork-data.json</code> with Clockwork 0.6 or later, then choose <strong>Open export</strong>.</p></div>`;
}

function rangeText(b: Bench) {
  const r = b.range ?? b.span;
  if (!r) return 'no daily dates in this export';
  return `${utcDate(r.startDate)} – ${utcDate(r.endDate)} (UTC)`;
}

function overview(ctx: DocketContext, st: Station) {
  const { bench: b, raw } = ctx;
  const flags = ['tokens', 'tools', 'skills', 'files', 'context', 'latency', 'agents'] as const;
  const present = flags.filter((f) => raw[f] === true);
  const absent = flags.filter((f) => raw[f] !== true);
  const s = b.summary;
  const intro = b.sample
    ? 'Synthetic sample data, regenerated at every build. Choose <strong>Open export</strong> to put your own on the bench.'
    : 'Your export, read in this tab. Pick any object on the bench, or a drawer below it, to read the exact figures.';
  return `${head(st, intro)}
  ${figures([
    ['Time logged', formatMinutes(s.minutes)],
    [ctx.human ? 'Prompts you sent' : 'Prompts', n(s.prompts), ctx.human ? undefined : 'all user-side records (pre-0.4 export)'],
    ['Sessions', n(s.sessions)],
    ['Projects', n(s.projects)],
    ['Active days', n(s.activeDays), 'UTC'],
    ['Longest streak', s.streaks.longest ? s.streaks.longest + ' d' : '—', 'consecutive UTC days'],
  ])}
  <p class="note">Range: ${esc(rangeText(b))}.</p>
  <h3>About this export</h3>
  ${table(
    ['Field', 'Value'],
    [
      ['Schema', esc(raw.schema)],
      ['Generated', esc(raw.generated_at ? formatGeneratedAt(raw.generated_at) : '—') + ' <small>your time</small>'],
      ['Assistants', esc(b.providers.length ? b.providers.map(assistantName).join(', ') : assistantName(raw.provider))],
      ['Detail', esc(raw.detail ?? 'not stated')],
      ['Anonymized', raw.anonymized ? 'yes' : 'no'],
      ['Idle threshold', raw.idle_threshold_min != null ? esc(raw.idle_threshold_min) + ' min' : '—'],
      ['Reports included', present.length ? present.map((f) => `<code>--${f}</code>`).join(' ') : 'none'],
      ['Reports missing', absent.length ? absent.map((f) => `<code>--${f}</code>`).join(' ') : 'none'],
    ],
    { numeric: [] },
  )}
  <h3>Make your own export</h3>
  <div class="cmd"><code>clockwork both export --all &gt; clockwork-data.json</code><button type="button" class="copy" data-copy="clockwork both export --all > clockwork-data.json">Copy</button></div>
  <p class="note">Needs Clockwork 0.6 or later for every report. For 0.5, use <code>--tokens --tools --skills</code>. Add <code>--anonymize</code> to replace project and file paths with hashes. Tool, skill and agent names stay readable.</p>`;
}

function busiest(card: Card) {
  if (!card.punch) return [];
  const slots: { d: number; h: number; c: number }[] = [];
  card.punch.grid.forEach((row, d) => row.forEach((c, h) => c && slots.push({ d, h, c })));
  return slots.sort((a, b) => b.c - a.c).slice(0, 3);
}

function cards(ctx: DocketContext, st: Station) {
  const { bench: b } = ctx;
  const card = b.cards[ctx.item] ?? b.cards[0];
  const i = b.cards.indexOf(card);
  const inRack = i < RACK_SIZE;
  const lede = ctx.textOnly
    ? 'One card per project and assistant. Holes mark the local hours you sent prompts.'
    : `One card per project and assistant. Holes mark the local hours you sent prompts. Lift a card and the lamp shines through them onto the blotter. ${
        b.cards.length > RACK_SIZE ? `The rack holds the top ${RACK_SIZE} of ${b.cards.length}; every project is in the list below.` : ''
      }`;
  const slots = busiest(card);
  const extra: [string, string, string?][] = [];
  if (card.tokens != null) extra.push(['Tokens', formatTokens(card.tokens)]);
  if (card.toolCalls != null) extra.push(['Tool calls', n(card.toolCalls)]);
  if (card.edits != null) extra.push(['File edits', n(card.edits)]);
  return `${head(st, lede)}
  ${picker('Projects', b.cards.map((c, k) => ({ title: c.name, meta: `${assistantName(c.assistant)} · ${formatMinutes(c.minutes)}${k >= RACK_SIZE ? ' · not in rack' : ''}`, ink: c.assistant })), i)}
  <article class="sheet">
    <h3>${esc(card.name)} <span class="tagline" data-ink="${esc(card.assistant)}">${esc(assistantName(card.assistant))}</span></h3>
    ${card.path ? `<p class="path"><code>${esc(card.path)}</code></p>` : ''}
    ${figures([
      ['Time logged', formatMinutes(card.minutes)],
      [ctx.human ? 'Prompts you sent' : 'Prompts', n(card.prompts)],
      ['Sessions', n(card.sessions)],
      ['Active days', n(card.activeDays), 'UTC'],
      ...extra,
    ])}
    <p class="note">First activity ${esc(local(card.first))}, last ${esc(local(card.last))} (${esc(tz)}).${inRack || ctx.textOnly ? '' : ' This card is not in the rack.'}</p>
    <h4>Punched hours <small>local time, ${esc(tz)}</small></h4>
    ${
      card.punch
        ? `<ol class="slots">${slots
            .map((s) => `<li><strong>${WEEKDAYS[s.d]}s ${String(s.h).padStart(2, '0')}:00–${String((s.h + 1) % 24).padStart(2, '0')}:00</strong> ${n(s.c)} prompts</li>`)
            .join('')}</ol>
           <p class="note">${n(card.punch.total)} prompt times across ${card.punch.grid.flat().filter(Boolean).length} of 168 weekday-hour slots. Small, medium and large holes split each card's busiest slot into thirds.</p>`
        : `<p class="note">No prompt timestamps for this project. They need <code>--detail raw</code>, which is Clockwork's default.</p>`
    }
    <h4>Recent sessions <small>local time</small></h4>
    ${
      card.recent.length
        ? table(
            ['Day', 'In', 'Out', 'Minutes', 'Prompts'],
            card.recent.map((s) => [esc(localDay(s.start)), localTime(s.start), localTime(s.end), n(s.minutes), n(s.prompts)]),
            { numeric: [3, 4] },
          )
        : '<p class="note">No sessions listed. Sessions need <code>--detail sessions</code> or richer.</p>'
    }
  </article>`;
}

function calendar(ctx: DocketContext, st: Station) {
  const { bench: b } = ctx;
  const days = b.calendar;
  const active = days.filter((d) => d.minutes > 0);
  const peak = active.reduce((m, d) => (d.minutes > (m?.minutes ?? -1) ? d : m), active[0]);
  const sel = days[Math.max(0, Math.min(days.length - 1, ctx.day))];
  const avg = active.length ? active.reduce((s, d) => s + d.minutes, 0) / active.length : 0;
  const lede = 'Each square is one UTC day. The darker the stamp, the more time you logged: under 30 min, under 90, under 3 h, 3 h or more.';
  return `${head(st, lede)}
  <div class="scrub">
    <label for="day">Day <small>use arrow keys</small></label>
    <input id="day" type="range" min="0" max="${days.length - 1}" value="${days.indexOf(sel)}" aria-valuetext="${esc(sel ? dayReading(sel).text : '')}" />
    <output for="day">${sel ? dayReading(sel).html : ''}</output>
  </div>
  ${figures([
    ['Active days', n(active.length), `of ${n(days.length)} in range`],
    ['Average active day', formatMinutes(avg)],
    ['Busiest day', peak ? formatMinutes(peak.minutes) : '—', peak ? utcDate(peak.date) : undefined],
    ['Current streak', b.summary.streaks.current + ' d', b.summary.streaks.live ? 'still running' : 'ended'],
    ['Longest streak', b.summary.streaks.longest + ' d'],
  ])}
  <p class="note">Calendar days follow Clockwork's UTC buckets, so late-evening work can land on the next day. Range: ${esc(rangeText(b))}.</p>
  <details><summary>All active days</summary>${table(
    ['UTC date', 'Time', 'Prompts'],
    [...active].reverse().map((d) => [esc(utcDate(d.date)), formatMinutes(d.minutes), n(d.prompts)]),
  )}</details>`;
}

function tools(ctx: DocketContext, st: Station) {
  const t = ctx.bench.tools!;
  const r = ctx.bench.retry;
  const rows = t.rows;
  const sel = Math.min(ctx.item, rows.length - 1);
  const tool = rows[sel];
  return `${head(st, 'One stamp per tool. The taller the handle, the more calls. Red rubber marks tools with flagged errors.')}
  ${figures([
    ['Tool calls', n(t.calls)],
    ['Flagged errors', t.errors == null ? 'not reported' : n(t.errors), 'Claude only; Codex does not report errors'],
    ['Retries', r ? n(r.retries) : 'not reported', r?.rate != null ? pct(r.rate) + ' of calls with retry data' : 'Clockwork 0.6+, Claude only'],
  ])}
  ${picker('Tools', rows.slice(0, 12).map((x) => ({ title: x.tool, meta: n(x.calls) + ' calls' })), sel)}
  ${tool ? `<article class="sheet"><h3>${esc(tool.tool)}</h3>${figures([
    ['Calls', n(tool.calls)],
    ['Share of calls', pct(tool.calls / (t.calls || 1))],
    ['Flagged errors', tool.errors == null ? 'not reported' : n(tool.errors), tool.errors == null ? 'Codex does not report tool errors' : undefined],
    ['Retries', tool.retries == null ? 'not reported' : n(tool.retries), 'same tool called right after a flagged error'],
  ])}</article>` : ''}
  <details${rows.length > 12 ? ' open' : ''}><summary>Every tool (${rows.length})</summary>${table(
    ['Tool', 'Calls', 'Errors', 'Retries'],
    rows.map((x) => [esc(x.tool), n(x.calls), x.errors == null ? '—' : n(x.errors), x.retries == null ? '—' : n(x.retries)]),
  )}</details>
  <p class="note">A dash means the assistant does not report that count. The rack shows the 12 most-called tools.</p>`;
}

function skills(ctx: DocketContext, st: Station) {
  const s = ctx.bench.skills!;
  const rows = s.rows;
  const sel = Math.min(ctx.item, rows.length - 1);
  const k = rows[sel];
  const utc = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const byAssistant = (r: (typeof rows)[number]) => (r.by_claude ?? 0) + (r.by_codex ?? 0);
  return `${head(st, 'One brass tag per skill, engraved with its use count. The wall holds the eight most-used.')}
  ${figures([['Skill uses', n(s.uses)], ['Distinct skills', n(rows.length)]])}
  ${picker('Skills', rows.slice(0, 8).map((x) => ({ title: x.skill, meta: n(x.uses) + ' uses' })), sel)}
  ${k ? `<article class="sheet"><h3>${esc(k.skill)}</h3>${figures([
    ['Uses', n(k.uses)],
    ['Started by you', n(k.by_user)],
    ['Started by the assistant', n(byAssistant(k)), k.by_codex ? 'Codex figures are estimates' : undefined],
    ['First use', esc(utc(k.first)), 'UTC'],
    ['Last use', esc(utc(k.last)), 'UTC'],
  ])}</article>` : ''}
  <details><summary>Every skill (${rows.length})</summary>${table(
    ['Skill', 'Uses', 'By you', 'By assistant'],
    rows.map((x) => [esc(x.skill), n(x.uses), n(x.by_user), n(byAssistant(x))]),
  )}</details>`;
}

function tokens(ctx: DocketContext, st: Station) {
  const t = ctx.bench.tokens!;
  const rolls = ctx.bench.rolls;
  const sel = Math.min(ctx.item, Math.max(0, rolls.length - 1));
  const r = rolls[sel];
  const parts: [string, number][] = [
    ['Cache read', t.cache_read],
    ['Cache write', t.cache_write],
    ['Input', t.input],
    ['Output', t.output],
  ];
  const total = t.total || 1;
  return `${head(st, 'One paper roll per model; the wider the roll, the larger its share. Select a roll to unspool its tape.')}
  ${figures([
    ['Total tokens', formatTokens(t.total), n(t.total)],
    ['Responses', n(t.responses)],
    ['Reasoning', formatTokens(t.reasoning), 'counted inside output'],
  ])}
  <div class="mix" role="img" aria-label="${esc(parts.map(([k, v]) => `${k} ${pct(v / total)}`).join(', '))}">${parts
    .map(([k, v]) => `<span data-part="${esc(k)}" style="flex-grow:${Math.max(v / total, 0.004)}"></span>`)
    .join('')}</div>
  ${table(['Kind', 'Tokens', 'Share'], parts.map(([k, v]) => [`<i class="sw" data-part="${esc(k)}"></i>${esc(k)}`, n(v), pct(v / total)]))}
  ${rolls.length ? picker('Models', rolls.slice(0, 6).map((m) => ({ title: formatModel(m.model), meta: formatTokens(m.total), ink: m.assistant })), sel) : '<p class="note">This export has token totals without a per-model split.</p>'}
  ${r ? `<article class="sheet"><h3>${esc(formatModel(r.model))} <span class="tagline" data-ink="${esc(r.assistant ?? '')}">${esc(assistantName(r.assistant))}</span></h3>${table(
    ['Kind', 'Tokens'],
    [
      ['Input', n(r.input)],
      ['Output', n(r.output)],
      ['of which reasoning', n(r.reasoning)],
      ['Cache read', n(r.cache_read)],
      ['Cache write', n(r.cache_write)],
      ['<strong>Total</strong>', `<strong>${n(r.total)}</strong>`],
      ['Responses', n(r.responses)],
    ],
  )}<p class="note">${pct(r.share)} of all tokens in this range. Model IDs are shown as exported.</p></article>` : ''}`;
}

function files(ctx: DocketContext, st: Station) {
  const f = ctx.bench.reports.files!;
  const ext = ctx.bench.extensions;
  return `${head(st, 'Each note on the spike is one file extension, the most edited on top. Lines are counted by Clockwork from edit tool calls.')}
  ${figures([
    ['Edits', n(f.edits)],
    ['Lines added', '+' + n(f.added)],
    ['Lines deleted', '−' + n(f.deleted)],
    ['Distinct files', f.distinct == null ? 'not available' : n(f.distinct), f.distinct == null ? 'cannot be pooled across days or projects' : undefined],
  ])}
  ${
    ext.length
      ? table(['Extension', 'Files', 'Edits', 'Added', 'Deleted'], ext.map((e) => [esc(e.ext), n(e.files), n(e.edits), '+' + n(e.added), '−' + n(e.deleted)]))
      : `<p class="note">${ctx.bench.fileListsApply ? 'This export lists no individual files.' : 'Per-extension notes need <strong>All time</strong>, because file lists are only exported per project.'}</p>`
  }
  <p class="note">Edits made through shell commands may be missing. Extensions survive <code>--anonymize</code>; file names do not.</p>`;
}

function context(ctx: DocketContext, st: Station) {
  const c = ctx.bench.reports.context!;
  const window = c.peakUse != null;
  return `${head(st, `The gauge reads context size: the red needle is the peak, the black one the mean${window ? ', as a share of the context window' : ' in tokens'}. Each paper ball in the basket is one compaction (up to 40).`)}
  ${figures([
    ['Responses measured', n(c.responses)],
    ['Mean context', c.mean == null ? '—' : formatTokens(c.mean) + ' tokens'],
    ['Peak context', c.peak == null ? '—' : formatTokens(c.peak) + ' tokens'],
    ['Window', c.window == null ? 'not reported' : formatTokens(c.window) + ' tokens', 'Codex only'],
    ['Mean window use', pct(c.meanUse), c.meanUse == null ? 'needs a single summary that covers the selection' : undefined],
    ['Peak window use', pct(c.peakUse)],
  ])}
  ${table(['Compactions', 'Count'], [['Automatic', n(c.auto)], ['Manual', n(c.manual)], ['Trigger unknown', n(c.unknown)], ['<strong>Total</strong>', `<strong>${n(c.compactions)}</strong>`]])}`;
}

function latency(ctx: DocketContext, st: Station) {
  const l = ctx.bench.reports.latency!;
  return `${head(st, 'Hands on the dial: black is the mean turn, red the 90th percentile turn (or the longest when no percentile is available), violet the mean wait for a first response.')}
  ${table(
    ['', 'Turn', 'First response'],
    [
      ['Measured', n(l.turn.count) + ' turns', n(l.first.count) + ' responses'],
      ['Mean', seconds(l.turn.mean), seconds(l.first.mean)],
      ['Median (p50)', seconds(l.turn.p50), seconds(l.first.p50)],
      ['p90', seconds(l.turn.p90), seconds(l.first.p90)],
      ['Longest', seconds(l.turn.max), seconds(l.first.max)],
    ],
  )}
  <p class="note">A turn runs from your prompt to the assistant's last response. Percentiles appear only when one exported summary covers the whole selection; they cannot be combined across projects or days. Means are weighted by count and may reflect the exporter's rounding. Days use the turn's UTC start.</p>`;
}

function agents(ctx: DocketContext, st: Station) {
  const a = ctx.bench.reports.agents!;
  const sel = Math.min(ctx.item, Math.max(0, a.types.length - 1));
  const t = a.types[sel];
  return `${head(st, 'One stack of envelopes per subagent type; taller stacks were dispatched more often.')}
  ${figures([
    ['Spawns', n(a.spawns)],
    ['Runs', n(a.runs)],
    ['Errors', n(a.errors)],
    ['Nested spawns', n(a.nested)],
    ['Deepest nesting', a.depth == null ? '—' : String(a.depth)],
    ['Subagent tokens', formatTokens(a.tokens)],
  ])}
  ${picker('Agent types', a.types.slice(0, 4).map((x) => ({ title: x.type, meta: n(x.spawns) + ' spawns' })), sel)}
  ${t ? `<article class="sheet"><h3>${esc(t.type)}</h3>${figures([['Spawns', n(t.spawns)], ['Runs', n(t.runs)], ['Errors', n(t.errors)], ['Tokens', formatTokens(t.tokens)]])}</article>` : ''}
  ${a.types.length > 4 ? `<details><summary>Every type (${a.types.length})</summary>${table(['Type', 'Spawns', 'Runs', 'Errors', 'Tokens'], a.types.map((x) => [esc(x.type), n(x.spawns), n(x.runs), n(x.errors), formatTokens(x.tokens)]))}</details>` : ''}
  <p class="note">Claude reports subagents; Codex does not. The export has no parent links between agents.</p>`;
}

const RENDER: Record<StationId, (ctx: DocketContext, st: Station) => string> = {
  overview,
  cards,
  calendar,
  tools,
  skills,
  tokens,
  files,
  context,
  latency,
  agents,
};

export function docketHTML(id: StationId, ctx: DocketContext) {
  const st = ctx.bench.stations.find((s) => s.id === id)!;
  if (!st.available) return missing(st);
  return RENDER[id](ctx, st);
}

export function indexHTML(bench: Bench, current: StationId) {
  return bench.stations
    .map(
      (s) =>
        `<li><button type="button" data-station="${s.id}"${s.id === current ? ' aria-current="true"' : ''}${s.available ? '' : ' data-missing'}>
        <span class="plate"><span class="obj">${esc(s.object)}</span><span class="what">${esc(s.available ? s.label : 'Not in this export')}</span></span>
        ${s.count && s.available ? `<span class="count">${esc(s.count)}</span>` : ''}</button></li>`,
    )
    .join('');
}
