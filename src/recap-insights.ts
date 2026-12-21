import type { ClockworkExport, ClockworkProject } from './clockwork';
import type { RecapCard } from './recap';
import { duration, formatModel, formatNumber, formatTokens, shortDate } from './display.ts';
import { ordinal, ordinalToDateStr, type DateFilter } from './stats.ts';

export interface RecapHistory {
  source: ClockworkExport;
  period: DateFilter;
}

const dayLabel = (day: number) => shortDate(ordinalToDateStr(day));

// Track both the union of simultaneous intervals and each pair's intersection.
// Three sessions at once count once on the clock, even though three pairs meet.
export function overdub(data: ClockworkExport): RecapCard | undefined {
  const events = data.projects.flatMap((p, index) => (p.sessions ?? []).flatMap(s =>
    s.end > s.start ? [{ time: s.start, index, change: 1 }, { time: s.end, index, change: -1 }] : []));
  events.sort((a, b) => a.time - b.time || a.change - b.change);
  const active = new Map<number, { start: number; count: number }>();
  const pairs = new Map<string, number>();
  let total = 0, last = 0, best = 0, pair = '';
  for (const { time, index, change } of events) {
    if (active.size > 1) total += time - last;
    last = time;
    const track = active.get(index) ?? { start: time, count: 0 };
    track.count += change;
    if (track.count > 0) {
      active.set(index, track);
      continue;
    }
    active.delete(index);
    // Settle each intersection just once, when the first track ends.
    if (active.size > 100) return;
    for (const [other, partner] of active) {
      const key = Math.min(index, other) + '/' + Math.max(index, other);
      const seconds = (pairs.get(key) ?? 0) + (time - Math.max(track.start, partner.start));
      pairs.set(key, seconds);
      if (seconds <= best) continue;
      best = seconds;
      const a = data.projects[Math.min(index, other)], b = data.projects[Math.max(index, other)];
      pair = a.name === b.name && a.provider && b.provider && a.provider !== b.provider
        ? a.name + ' · ' + a.provider + ' + ' + b.provider : a.name + ' + ' + b.name;
    }
  }
  if (total < 60) return;
  return { kind: 'overdub', title: 'Overdub', value: duration(total / 60),
    lines: ['with two or more sessions running', 'Top pair · ' + pair + ' · ' + duration(best / 60)],
    bars: [best / total] };
}

export function response(data: ClockworkExport): RecapCard | undefined {
  const { tools, prompts } = data.totals;
  if (!tools?.calls || !prompts) return;
  const days = new Map<string, { calls: number; prompts: number }>();
  for (const p of data.projects) for (const d of p.daily ?? []) {
    const day = days.get(d.date) ?? { calls: 0, prompts: 0 };
    day.calls += d.tools?.calls ?? 0;
    day.prompts += d.prompts;
    days.set(d.date, day);
  }
  const ratio = tools.calls / prompts;
  const fmt = (n: number) => n < .1 ? '<0.1' : formatNumber(Math.round(n * 10) / 10);
  const lines = ['tool calls per prompt on average'];
  const ratios = [...days].filter(([, d]) => d.prompts)
    .map(([date, d]) => ({ date, rate: d.calls / d.prompts })).sort((a, b) => b.rate - a.rate);
  if (ratios.length > 1 && ratios[0].rate > 0) {
    lines.push('Peak · ' + fmt(ratios[0].rate) + ' on ' + shortDate(ratios[0].date) + ' UTC');
  }
  return { kind: 'response', title: 'Call and response', value: fmt(ratio), lines, bars: [ratio] };
}

export function promptEvents(data: ClockworkExport) {
  if (data.projects.some(p => (p.prompts?.length ?? 0) !== p.totals.prompts ||
    p.prompts?.some(t => !Number.isFinite(t) || Math.abs(t) > 8640000000000))) return [];
  return data.projects.flatMap(project => (project.prompts ?? []).map(time => ({ time, project })))
    .sort((a, b) => a.time - b.time);
}

export function promptHighlights(events: ReturnType<typeof promptEvents>): RecapCard[] {
  const cards: RecapCard[] = [];
  let milestone = 0;
  for (let scale = 100; scale <= events.length; scale *= 10) {
    milestone = events.length >= scale * 5 ? scale * 5 : scale;
  }
  if (milestone) {
    const { project, time } = events[milestone - 1];
    const date = new Date(time * 1000);
    cards.push({ kind: 'gold', title: 'Gold record', value: formatNumber(milestone) + 'th prompt',
      lines: [date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) +
        ' · ' + date.toTimeString().slice(0, 5) + ' local', 'On ' + project.name] });
  }

  // Group by UTC day. A path shared by two assistants gets one tape color.
  let record = 2;
  let medley: RecapCard | undefined;
  for (let i = 0; i < events.length;) {
    const day = Math.floor(events[i].time / 86400);
    const first = new Map<string, { project: ClockworkProject; time: number; color: number }>();
    const splices: number[] = [];
    do {
      const { project, time } = events[i++];
      const key = project.path ?? project.id;
      if (!first.has(key)) first.set(key, { project, time, color: first.size });
      const color = first.get(key)!.color;
      if (splices.at(-1) !== color) splices.push(color);
    } while (i < events.length && Math.floor(events[i].time / 86400) === day);
    if (first.size <= record) continue;
    record = first.size;
    medley = { kind: 'medley', title: 'The medley', value: record + ' projects',
      lines: ['in one day · ' + dayLabel(day) + ' UTC', (record > 5 ? 'First five' : 'First prompts') + ' in order of appearance'],
      bars: splices, stats: [...first.values()].slice(0, 5).map(({ project, time }) =>
        [project.name, new Date(time * 1000).toISOString().slice(11, 16)]) };
  }
  if (medley) cards.push(medley);
  return cards;
}

export function lineup(data: ClockworkExport): RecapCard | undefined {
  const weeks = new Map<number, Map<string, number>>();
  for (const p of data.projects) for (const d of p.daily ?? []) {
    if (!d.tokens?.total) continue;
    const models = d.tokens.by_model;
    if (!models?.length || models.reduce((sum, m) => sum + m.total, 0) !== d.tokens.total) return;
    const day = ordinal(d.date);
    const monday = day - ((day + 3) % 7 + 7) % 7;
    const week = weeks.get(monday) ?? new Map<string, number>();
    for (const m of models) week.set(m.model, (week.get(m.model) ?? 0) + m.total);
    weeks.set(monday, week);
  }
  const leader = (week?: Map<string, number>) => {
    const sorted = [...(week ?? [])].sort((a, b) => b[1] - a[1]);
    return sorted[0]?.[1] !== sorted[1]?.[1] ? sorted[0] : undefined;
  };
  for (const day of [...weeks.keys()].sort((a, b) => b - a)) {
    const before = weeks.get(day - 7), after = weeks.get(day)!;
    const prev = leader(before), next = leader(after);
    if (!prev || !next || prev[0] === next[0]) continue;
    const max = Math.max(prev[1], next[1]);
    return { kind: 'lineup', title: 'Lineup change', value: formatModel(next[0]),
      lines: ['took the token lead from ' + formatModel(prev[0]), 'Week of ' + dayLabel(day) + ' UTC'],
      stats: [[formatModel(prev[0]), formatTokens(prev[1])], [formatModel(next[0]), formatTokens(next[1])]],
      bars: [prev[1], after.get(prev[0]) ?? 0, before?.get(next[0]) ?? 0, next[1]].map(n => n / max) };
  }
}

export function newSkills(data: ClockworkExport, source: ClockworkExport): RecapCard | undefined {
  const first = new Map(source.totals.skills?.by_skill.map(s => [s.skill, s.first]));
  const days = new Map<string, Set<string>>();
  for (const p of data.projects) for (const d of p.daily ?? []) for (const s of d.skills?.by_skill ?? []) {
    if (!s.uses) continue;
    const used = days.get(s.skill) ?? new Set<string>();
    used.add(d.date);
    days.set(s.skill, used);
  }
  const fresh = (data.totals.skills?.by_skill ?? []).filter(s => first.get(s.skill) === s.first && days.has(s.skill))
    .map(s => ({ ...s, days: days.get(s.skill)!.size })).sort((a, b) => b.days - a.days || b.uses - a.uses);
  if (!fresh.length) return;
  const winner = fresh[0];
  return { kind: 'debut', title: 'New in the set', value: fresh.length + (fresh.length === 1 ? ' skill' : ' skills'),
    stats: fresh.slice(0, 4).map(s => [s.skill, dayLabel(Math.floor(s.first / 86400))]),
    lines: [fresh.length > 4 ? 'Top four by days used · Debut (UTC)' : 'First seen in this export · UTC', winner.days > 1 ? winner.skill + ' returned on ' +
      (winner.days - 1) + (winner.days === 2 ? ' more day' : ' more days') : 'No repeat days yet'] };
}

export function stage(data: ClockworkExport): RecapCard | undefined {
  const split = new Map<string, { name: string; claude: number; codex: number }>();
  for (const p of data.projects) {
    if (p.provider !== 'claude' && p.provider !== 'codex') continue;
    const key = p.path ?? p.id;
    const row = split.get(key) ?? { name: p.name, claude: 0, codex: 0 };
    row[p.provider] += p.totals.minutes;
    split.set(key, row);
  }
  const ranked = [...split.values()].filter(r => r.claude + r.codex > 0)
    .map(r => ({ ...r, share: r.claude / (r.claude + r.codex) }))
    .sort((a, b) => b.share - a.share || b.claude - a.claude || a.codex - b.codex);
  const a = ranked[0], b = ranked.at(-1);
  if (!a || !b || a.share <= .5 || b.share >= .5) return;
  const percent = (n: number) => n > .999 && n < 1 ? '>99.9%' : formatNumber(Math.round(n * 1000) / 10) + '%';
  return { kind: 'stage', title: 'Who plays where', value: 'Claude × Codex',
    stats: [[a.name, percent(a.share) + ' Claude'], [b.name, percent(1 - b.share) + ' Codex']],
    lines: ['Each assistant’s strongest lead', 'by share of project time'], bars: [a.share, b.share] };
}

export function remastered(source: ClockworkExport, period?: DateFilter): RecapCard | undefined {
  if (period && ordinal(period.endDate) - ordinal(period.startDate) < 29) return;
  if (!source.projects.every(p => p.daily)) return;
  const days = source.projects.flatMap(p => p.daily ?? []);
  const end = period ? ordinal(period.endDate) : days.reduce((max, d) => Math.max(max, ordinal(d.date)), -Infinity);
  if (!days.some(d => ordinal(d.date) <= end - 59)) return;
  const time = [0, 0], prompts = [0, 0];
  const bars = Array<number>(60).fill(0);
  for (const d of days) {
    const i = ordinal(d.date) - end + 59;
    if (i < 0 || i > 59) continue;
    const side = i < 30 ? 0 : 1;
    bars[i] += d.minutes;
    time[side] += d.minutes;
    prompts[side] += d.prompts;
  }
  if (!time[0] || !time[1]) return;
  const change = Math.round((time[1] / time[0] - 1) * 100);
  const max = Math.max(...bars);
  return { kind: 'remastered', title: 'Remastered', value: (change > 0 ? '+' : '') + formatNumber(change) + '% time',
    lines: ['30 days through ' + dayLabel(end) + ' UTC', 'vs. the previous 30 days'],
    stats: time.map((n, i) => [duration(n), formatNumber(prompts[i]) + ' prompts']),
    bars: bars.map(n => n / max) };
}
