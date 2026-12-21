import type { ClockworkExport, SessionEntry } from './clockwork';
import { autonomy } from './explore-data.ts';
import { reportMetrics, retryMetrics } from './report-data.ts';
import { lineup, newSkills, overdub, promptEvents, promptHighlights, remastered, response,
  stage, type RecapHistory } from './recap-insights.ts';
import { duration, formatDayLabel, formatModel, formatNumber, formatTokens, shortDate } from './display.ts';
import { computeStreaks, hourHistogram, minutesByDate, ordinal, ordinalToDateStr } from './stats.ts';

export interface RecapCard {
  kind: 'time' | 'record' | 'peak' | 'streak' | 'hour' | 'tokens' | 'tempo' | 'duet'
    | 'take' | 'breakout' | 'finale' | 'tracklist' | 'weekday' | 'comeback'
    | 'night' | 'single' | 'length' | 'models' | 'rush' | 'tools' | 'signature' | 'credits'
    | 'overdub' | 'response' | 'medley' | 'gold' | 'lineup' | 'stage' | 'debut' | 'remastered' | 'hands'
    | 'edits' | 'context' | 'latency' | 'agents' | 'retries';
  title: string;
  bars?: number[];
  stats?: [string, string][];
  value: string;
  lines: string[];
}

function count(n: number, unit: string): string {
  return formatNumber(n) + ' ' + unit + (n === 1 ? '' : 's');
}

function rankProjects(data: ClockworkExport) {
  const projects = new Map<string, { name: string; minutes: number }>();
  for (const p of data.projects) {
    const key = p.path ?? p.id;
    const project = projects.get(key) ?? { name: p.name, minutes: 0 };
    project.minutes += p.totals.minutes;
    projects.set(key, project);
  }
  return [...projects.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
}

// The back cover is opt-in. The default finale never includes project names.
export function recapTracklist(data: ClockworkExport): RecapCard | undefined {
  const songs = rankProjects(data).filter(p => p.minutes > 0).slice(0, 5);
  if (!songs.length) return;
  return {
    kind: 'tracklist', title: 'Your tracklist', value: duration(data.totals.minutes),
    lines: ['Top projects by time'],
    stats: songs.map(p => [p.name, duration(p.minutes)]),
    bars: songs.map(p => p.minutes / songs[0].minutes),
  };
}

function breakout(data: ClockworkExport, dates: string[]): RecapCard | undefined {
  // Compare equal calendar windows, including quiet days. A single workday
  // on either side is too little evidence for a change in direction.
  if (dates.length < 6 || !data.projects.every(p => p.daily?.length)) return;
  const first = ordinal(dates[0]), last = ordinal(dates[dates.length - 1]);
  const third = Math.floor((last - first + 1) / 3);
  if (third < 3 || !Number.isFinite(third)) return;
  const totals = [0, 0];
  const days = [new Set<string>(), new Set<string>()];
  const split = new Map<string, { name: string; time: number[] }>();
  for (const project of data.projects) {
    const key = project.path ?? project.id;
    const item = split.get(key) ?? { name: project.name, time: [0, 0] };
    for (const day of project.daily ?? []) {
      const n = ordinal(day.date);
      const side = n < first + third ? 0 : n > last - third ? 1 : -1;
      if (side < 0 || !(day.minutes > 0)) continue;
      days[side].add(day.date);
      totals[side] += day.minutes;
      item.time[side] += day.minutes;
    }
    split.set(key, item);
  }
  if (days.some(d => d.size < 2) || totals.some(t => t < 60)) return;
  const [winner] = [...split.values()].map(({name, time}) => {
    const before = time[0] / totals[0], after = time[1] / totals[1];
    return {name, before, after, gain: after - before};
  }).sort((a, b) => b.gain - a.gain);
  if (!winner || winner.gain < .2) return;
  const window = (start: number) => [start, start + third - 1]
    .map(n => shortDate(ordinalToDateStr(n))).join('–');
  return {
    kind: 'breakout', title: 'Breakout track', value: winner.name,
    bars: [winner.before, winner.after],
    lines: [Math.round(winner.before * 100) + '% → ' + Math.round(winner.after * 100) + '% of your time',
      window(first) + ' vs ' + window(last - third + 1) + ' UTC'],
  };
}

function sessionHighlight(data: ClockworkExport) {
  let best: { entry: SessionEntry; project: string } | undefined;
  let marathons = 0;
  for (const p of data.projects) {
    for (const entry of p.sessions ?? []) {
      if (!(entry.minutes > 0 && entry.end > entry.start) ||
          !Number.isFinite(new Date(entry.start * 1000).getTime()) ||
          !Number.isFinite(new Date(entry.end * 1000).getTime())) continue;
      if (entry.minutes >= 180) marathons++;
      if (!best || entry.minutes > best.entry.minutes) best = { entry, project: p.name };
    }
  }
  if (!best) return;
  const { entry, project } = best;
  const start = new Date(entry.start * 1000), end = new Date(entry.end * 1000);
  const time = (d: Date) => d.toTimeString().slice(0, 5);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  const offset = day(end) - day(start);
  const fraction = (d: Date) => (d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60) / 1440;
  const card: RecapCard = {
    kind: 'take', title: 'The long take', value: duration(entry.minutes),
    lines: ['Longest session · ' + project,
      time(start) + ' – ' + time(end) + (offset ? ' (+' + count(offset, 'day') + ')' : '') + ' local'],
    bars: [fraction(start), Math.min(1, offset + fraction(end) - fraction(start))],
  };
  return { card, marathons };
}

function calendarHighlights(data: ClockworkExport, daily: Map<string, number>, dates: string[]): RecapCard[] {
  const cards: RecapCard[] = [];
  if (!data.projects.every(p => p.daily?.length) || dates.length < 3) return cards;
  const weekdays = Array<number>(7).fill(0);
  let gap = 0, returnDate = '';
  for (const [i, date] of dates.entries()) {
    const day = new Date(date + 'T00:00:00Z').getUTCDay();
    weekdays[(day + 6) % 7] += daily.get(date)!;
    const missing = i ? ordinal(date) - ordinal(dates[i - 1]) - 1 : 0;
    if (missing > gap) {
      gap = missing;
      returnDate = date;
    }
  }
  const high = Math.max(...weekdays);
  const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  if (dates.length >= 7 && high > 0 && weekdays.filter(n => n === high).length === 1) {
    cards.push({
      kind: 'weekday', title: 'Your busiest weekday', value: names[weekdays.indexOf(high)],
      bars: weekdays.map(n => n / high),
      lines: [duration(high) + ' logged on this day of the week',
        Math.round(100 * high / weekdays.reduce((a, b) => a + b)) + '% of your time · UTC'],
    });
  }

  // A shared path can have separate daily rows for Claude and Codex.
  const projects = new Map<string, { name: string; days: Map<string, number> }>();
  for (const p of data.projects) {
    const key = p.path ?? p.id;
    const project = projects.get(key) ?? { name: p.name, days: new Map<string, number>() };
    for (const day of p.daily ?? []) {
      if (day.minutes > 0) project.days.set(day.date, (project.days.get(day.date) ?? 0) + day.minutes);
    }
    projects.set(key, project);
  }
  let comeback = '', comebackTime = 0, single = '', singleDate = '', best = 0, share = 0;
  for (const { name, days } of projects.values()) {
    const onReturn = days.get(returnDate) ?? 0;
    if (onReturn > comebackTime) {
      comeback = name;
      comebackTime = onReturn;
    }
    const total = [...days.values()].reduce((a, b) => a + b, 0);
    for (const [date, minutes] of days) {
      if (minutes >= 120 && minutes > best && minutes / total > .7) {
        best = minutes;
        share = minutes / total;
        singleDate = date;
        single = name;
      }
    }
  }
  if (gap >= 3 && comeback) cards.push({
    kind: 'comeback', title: 'The comeback', value: count(gap, 'day') + ' away',
    lines: ['Back on ' + formatDayLabel(returnDate) + ' UTC', 'Most time that day · ' + comeback],
  });
  if (single && projects.size > 1) cards.push({
    kind: 'single', title: 'One-hit wonder', value: single, bars: [share],
    lines: [duration(best) + ' on ' + formatDayLabel(singleDate) + ' UTC',
      Math.round(share * 100) + '% of this project’s time'],
  });
  return cards;
}

function sessionExtras(data: ClockworkExport): RecapCard[] {
  const cards: RecapCard[] = [];
  const lengths: number[] = [];
  let latest = -1, finish: Date | undefined, project = '';
  for (const p of data.projects) {
    for (const s of p.sessions ?? []) {
      if (!(s.minutes > 0 && s.end > s.start)) continue;
      lengths.push(s.minutes);
      const end = new Date(s.end * 1000);
      const hour = end.getHours();
      // Treat the time after midnight as the end of the previous night.
      const clock = (hour + (hour < 5 ? 24 : 0)) * 60 + end.getMinutes();
      if (clock >= 23 * 60 && clock > latest) {
        latest = clock;
        finish = end;
        project = p.name;
      }
    }
  }
  if (lengths.length >= 5) {
    lengths.sort((a, b) => a - b);
    const mid = Math.floor(lengths.length / 2);
    const median = (lengths[mid] + lengths[Math.floor((lengths.length - 1) / 2)]) / 2;
    const bins = [15, 30, 60, 120, Infinity];
    const counts = bins.map(() => 0);
    for (const n of lengths) counts[bins.findIndex(limit => n < limit)]++;
    cards.push({
      kind: 'length', title: 'Your usual session', value: duration(median),
      bars: counts.map(n => n / lengths.length),
      lines: ['Median of ' + count(lengths.length, 'session'), count(counts[3] + counts[4], 'session') + ' lasted an hour or more.'],
    });
  }
  if (finish) cards.push({
    kind: 'night', title: 'Last call', value: finish.toTimeString().slice(0, 5),
    lines: ['Latest finish between 23:00 and 05:00', finish.toLocaleDateString('en-US', {month:'short', day:'numeric'}) + ' local · ' + project],
  });
  return cards;
}

function promptRush(times: number[]): RecapCard | undefined {
  let left = 0, start = 0, high = 0;
  for (let right = 0; right < times.length; right++) {
    while (times[right] - times[left] >= 3600) left++;
    if (right - left + 1 > high) {
      high = right - left + 1;
      start = left;
    }
  }
  if (high < 5 || high === times.length) return;
  const bins = Array<number>(12).fill(0);
  for (let i = start; i < start + high; i++) bins[Math.floor((times[i] - times[start]) / 300)]++;
  const when = new Date(times[start] * 1000);
  if (!Number.isFinite(when.getTime())) return;
  return {
    kind: 'rush', title: 'Your fastest hour', value: count(high, 'prompt'),
    bars: bins.map(n => n / Math.max(...bins)),
    lines: ['In 60 minutes starting at ' + when.toTimeString().slice(0, 5),
      when.toLocaleDateString('en-US', {month:'long', day:'numeric', year:'numeric'}) + ' · local time'],
  };
}

function toolMix(data: ClockworkExport): RecapCard | undefined {
  const tools = data.totals.tools;
  if (!tools?.calls) return;
  const leaders = tools.by_tool.filter(t => t.calls > 0).sort((a, b) => b.calls - a.calls);
  const daily = new Map<string, number>();
  for (const project of data.projects) {
    for (const day of project.daily ?? []) {
      if (day.tools?.calls) daily.set(day.date, (daily.get(day.date) ?? 0) + day.tools.calls);
    }
  }
  const peak = [...daily].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const channels = leaders.slice(0, 4);
  return {
    kind: 'tools', title: 'Behind the mixing desk', value: count(tools.calls, 'call'),
    stats: channels.map(t => [t.tool, formatShare(t.calls, tools.calls)]),
    bars: channels.map(t => t.calls / tools.calls),
    lines: [count(leaders.length, 'tool') + ' in rotation',
      peak ? 'Peak · ' + count(peak[1], 'call') + ' on ' + shortDate(peak[0]) + ' UTC'
        : 'Ranked by share of calls'],
  };
}

function formatShare(part: number, total: number) {
  const pct = Math.round(part * 100 / total);
  if (pct === 0 && part) return '<1%';
  if (pct === 100 && part < total) return '>99%';
  return pct + '%';
}

function skillTracks(data: ClockworkExport): RecapCard[] {
  const skills = data.totals.skills;
  if (!skills?.uses) return [];
  const top = skills.by_skill.reduce((a, b) => a.uses >= b.uses ? a : b, skills.by_skill[0]);
  if (!top?.uses) return [];
  const date = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);
  const cards: RecapCard[] = [{
    kind: 'signature', title: 'Your signature skill', value: top.skill,
    stats: [['First use', date(top.first)], ['Last use', date(top.last)]],
    lines: [count(top.uses, 'use') + ' · ' + formatShare(top.uses, skills.uses) + ' of all skill uses',
      count(skills.by_skill.length, 'skill') + ' in your set'],
  }];
  const credits = [
    ['You', 'by_user'], ['Claude', 'by_claude'], ['Codex (est.)', 'by_codex'],
  ] as const;
  const actors = credits.map(([name, key]) => ({
    name, uses: skills.by_skill.reduce((n, row) => n + (row[key] ?? 0), 0),
  })).filter(actor => actor.uses);
  if (actors.length && actors.reduce((n, a) => n + a.uses, 0) === skills.uses) {
    const manual = actors.find(a => a.name === 'You')?.uses ?? 0;
    cards.push({
      kind: 'credits', title: 'Who hit play?', value: count(skills.uses, 'use'),
      stats: actors.map(a => [a.name, formatNumber(a.uses)]),
      bars: actors.map(a => a.uses / skills.uses),
      lines: [formatShare(manual, skills.uses) + ' of skill uses started with you.',
        actors.some(a => a.name === 'Codex (est.)') ? 'Automatic Codex uses are estimates.' : 'Based on recorded skill requests.'],
    });
  }
  return cards;
}

// The shareable report artwork deliberately omits paths and custom agent names.
export function reportCards(data: ClockworkExport): RecapCard[] {
  const { files, context, latency, agents } = reportMetrics(data.projects, data.totals);
  const retry = retryMetrics(data.projects);
  const cards: RecapCard[] = [];
  if (files?.edits)
    cards.push({
      kind: 'edits',
      title: 'In the edit suite',
      value: count(files.edits, 'edit'),
      lines: [
        '+' + formatNumber(files.added) + ' lines · −' + formatNumber(files.deleted) + ' lines',
        files.distinct != null ? count(files.distinct, 'file') + ' touched' : 'Recorded file changes',
      ],
      bars: [files.added / Math.max(1, files.added + files.deleted)],
    });
  if (context?.peak || context?.compactions)
    cards.push({
      kind: 'context',
      title: 'How much fit in the mix?',
      value: context.peak
        ? formatTokens(context.peak) + ' tokens'
        : count(context!.compactions, 'compaction'),
      lines: [
        context.peak ? 'Peak main-thread context' : 'Main-thread context',
        context.peakUse != null
          ? Math.round(context.peakUse * 100) + '% peak window use · Codex'
          : count(context.compactions, 'compaction'),
      ],
      bars: [(context.mean ?? 0) / (context.peak || 1)],
    });
  if (latency && (latency.first.mean != null || latency.turn.mean != null)) {
    const first = latency.first.mean,
      turn = latency.turn.mean;
    cards.push({
      kind: 'latency',
      title: 'The opening beat',
      value: (first ?? turn)!.toFixed(1) + 's',
      lines: [
        first != null ? 'Mean time to first response' : 'Mean turn duration',
        first != null && turn != null
          ? 'Mean full turn · ' + turn.toFixed(1) + 's'
          : count(first != null ? latency.first.count : latency.turn.count, 'observation'),
      ],
      bars: [first ?? 0, turn ?? 0],
    });
  }
  if (agents && (agents.spawns || agents.runs))
    cards.push({
      kind: 'agents',
      title: 'The backing band',
      value: agents.spawns ? count(agents.spawns, 'spawn') : count(agents.runs, 'run'),
      lines: [
        'Claude · ' + count(agents.runs, 'run') + ' · ' + formatTokens(agents.tokens) + ' tokens',
        formatNumber(agents.nested) + ' nested · depth ' + formatNumber(agents.depth ?? 0),
      ],
      bars: agents.types.slice(0, 8).map((t) => t.tokens / Math.max(1, agents.tokens)),
    });
  if (retry?.retries)
    cards.push({
      kind: 'retries',
      title: 'Another take',
      value: formatNumber(retry.retries) + (retry.retries === 1 ? ' retry' : ' retries'),
      lines: [
        'Claude repeated the same tool',
        'after a flagged error · ' + (100 * retry.rate!).toFixed(1) + '% of calls',
      ],
      bars: [retry.rate!],
    });
  return cards;
}

export function recapCards(data: ClockworkExport, dateFiltered = false, history?: RecapHistory): RecapCard[] {
  const { minutes, prompts, sessions, tokens } = data.totals;
  const mix = toolMix(data);
  const skills = skillTracks(data);
  const reports=reportCards(data);
  if (!minutes && !sessions && !prompts && !tokens?.total && !mix && !skills.length) return reports;

  // A date filter can narrow daily minutes without narrowing summary session counts.
  const knowSessions = !dateFiltered || data.projects.every(p => p.sessions !== undefined);
  const ranked = rankProjects(data);
  const projectCount = ranked.length;
  const top = ranked[0];
  const cards: RecapCard[] = [{
    kind: 'time',
    title: minutes >= 1440 ? 'Where did the days go?' : 'Look at the time.',
    value: duration(minutes),
    lines: [(knowSessions ? count(sessions, 'session') + ' across ' : 'Across ') + count(projectCount, 'project'),
      minutes >= 1440 ? 'That’s ' + count(Math.floor(minutes / 1440), 'whole day') + ' on the clock.' : count(prompts, 'prompt') + ' along the way'],
  }];
  if (top && top.minutes > 0 && minutes > 0) {
    cards.push({
      kind: 'record',
      title: 'On repeat · Your top project',
      bars: ranked.slice(0, 3).map(p => p.minutes / top.minutes),
      value: top.name,
      lines: [duration(top.minutes) + ' logged here',
        Math.round(top.minutes / minutes * 100) + '% of your total time'],
    });
  }

  if (minutes > 0 && prompts > 0) {
    const rate = prompts * 60 / minutes;
    cards.push({
      kind: 'tempo', title: 'Your tempo', bars: [rate],
      value: rate < .1 ? '<0.1' : formatNumber(Math.round(rate * 10) / 10),
      lines: ['prompts per logged hour', count(prompts, 'prompt') + ' in ' + duration(minutes)],
    });
  }

  const add = (card?: RecapCard) => { if (card) cards.push(card); };
  const events = promptEvents(data);
  const times = events.map(e => e.time);
  add(promptRush(times));
  cards.push(...promptHighlights(events));

  const toolTime = (tool: string) => data.totals.by_provider?.[tool]?.minutes ??
    data.projects.reduce((sum, p) => sum + (p.provider === tool ? p.totals.minutes : 0), 0);
  const claude = toolTime('claude');
  const codex = toolTime('codex');
  if (claude > 0 && codex > 0 && Math.abs(claude + codex - minutes) < .01) {
    const share = claude / (claude + codex);
    const pct = Math.round(share * 100);
    const split = pct === 0 ? '<1% / >99%' : pct === 100 ? '>99% / <1%' : pct + '% / ' + (100 - pct) + '%';
    cards.push({
      kind: 'duet', title: 'The duet', value: split, bars: [share],
      lines: ['Claude · ' + duration(claude), 'Codex · ' + duration(codex)],
    });
  }

  add(stage(data));
  add(mix);
  add(response(data));
  cards.push(...reports);
  const {runs} = autonomy(data.projects, data.idle_threshold_min ?? 30);
  const best = runs.length && runs.reduce((a,b) => a.count >= b.count ? a : b);
  if (best && best.count > 0) add({
    kind: 'hands', title: 'Look, no hands.', value: count(best.count, 'record'), bars: [best.count],
    lines: ['after one prompt on this track', best.next === undefined
      ? 'Last activity after ' + duration((best.last-best.time)/60)
      : 'Next prompt after ' + duration((best.next-best.time)/60)],
  });
  const daily = minutesByDate(data);
  const dates = [...daily.keys()].sort();
  const rising = breakout(data, dates);
  if (rising) cards.push(rising);
  cards.push(...calendarHighlights(data, daily, dates));
  const take = sessionHighlight(data);
  add(take?.card);
  add(overdub(data));
  const streak = computeStreaks(new Set(daily.keys()));
  const peak = [...daily].sort((a, b) => b[1] - a[1])[0];
  if (dates.length > 1 && peak && peak[1] > 0) {
    cards.push({
      kind: 'peak',
      title: 'Your busiest day',
      bars: dates.map(date => daily.get(date)! / peak[1]),
      value: duration(peak[1]),
      lines: [formatDayLabel(peak[0]) + ', ' + peak[0].slice(0, 4) + ' UTC',
        count(streak.activeDays, 'active day') + ' in total'],
    });
    if (streak.longest > 1) {
      const end = dates.findIndex((date, i) => i >= streak.longest - 1 &&
        ordinal(date) - ordinal(dates[i - streak.longest + 1]) === streak.longest - 1);
      if (end >= 0) cards.push({
        kind: 'streak',
        title: 'Your longest streak',
        value: count(streak.longest, 'day'),
        lines: ['No days off between', formatDayLabel(dates[end - streak.longest + 1]) +
          ' and ' + formatDayLabel(dates[end]) + '.'],
      });
    }
  }

  const starts = data.projects.flatMap(p => p.sessions?.map(s => s.start) ?? []);
  const hours = hourHistogram(starts);
  const high = Math.max(...hours);
  if (high > 1 && hours.filter(n => n === high).length === 1) {
    const hour = hours.indexOf(high);
    const clock = (h: number) => String(h % 24).padStart(2, '0') + ':00';
    cards.push({
      kind: 'hour',
      bars: hours.map(n => n / high),
      title: hour < 5 || hour >= 22 ? 'The night shift chose you.' :
        hour < 12 ? 'Morning was your opening act.' :
        hour < 17 ? 'You hit play after noon.' : 'Your second wind kicked in.',
      value: clock(hour),
      lines: [count(high, 'session') + ' started between',
        clock(hour) + ' and ' + clock(hour + 1) + ' local time.'],
    });
  }
  cards.push(...sessionExtras(data));
  if (tokens?.total) {
    const models = (tokens.by_model ?? []).filter(m => m.total > 0).sort((a, b) => b.total - a.total);
    const model = models[0];
    const input = tokens.input + tokens.cache_read + tokens.cache_write;
    let detail = count(tokens.responses, 'response');
    if (tokens.output > 0 && tokens.reasoning >= tokens.output * .1 && tokens.reasoning <= tokens.output) {
      detail = Math.round(tokens.reasoning * 100 / tokens.output) + '% of output tokens were reasoning.';
    } else if (input > 0 && tokens.cache_read > 0) {
      detail = Math.round(tokens.cache_read * 100 / input) + '% of input came from cache.';
    }
    cards.push({
      kind: 'tokens', title: 'You spun through',
      value: formatTokens(tokens.total) + ' tokens',
      lines: model ? ['Top model · ' + formatModel(model.model), detail] : [detail],
    });
    if (models.length >= 2) {
      const leaders = models.slice(0, 3);
      cards.push({
        kind: 'models', title: 'In the mix', value: count(models.length, 'model'),
        bars: leaders.map(m => m.total / tokens.total),
        stats: leaders.map(m => [formatModel(m.model), formatTokens(m.total)]),
        lines: ['Top ' + leaders.length + ' by token share', 'Including cache reads and writes'],
      });
    }
  }
  add(lineup(data));
  cards.push(...skills);
  if (!dateFiltered || history) {
    const source = history?.source ?? data;
    add(newSkills(data, source));
    add(remastered(source, history?.period));
  }
  // Choose a persona only when the underlying behavior is present in this view.
  const share = minutes > 0 && top ? top.minutes / minutes : 0;
  const late = hours.slice(22).concat(hours.slice(0, 5)).reduce((a, b) => a + b, 0);
  const { longest } = streak;
  const weekend = dates.reduce((sum, date) => {
    const day = new Date(date + 'T00:00:00Z').getUTCDay();
    return sum + (day === 0 || day === 6 ? daily.get(date)! : 0);
  }, 0);
  let persona = 'The Improviser';
  let reason = count(prompts, 'prompt') + ' in the mix.';
  if (starts.length >= 3 && late > starts.length / 2) {
    persona = 'Night Owl';
    reason = Math.round(late / starts.length * 100) + '% of starts fell between 10pm and 5am.';
  } else if (minutes > 0 && dates.length >= 5 && weekend > minutes / 2 && weekend <= minutes) {
    persona = 'Weekend Warrior';
    reason = Math.round(weekend * 100 / minutes) + '% of your time fell on weekends (UTC).';
  } else if (take && take.marathons >= 3 && take.marathons * 3 >= starts.length) {
    persona = 'Marathoner';
    reason = count(take.marathons, 'session') + ' lasted at least three hours.';
  } else if (longest >= 7) {
    persona = 'The Regular';
    reason = count(longest, 'day') + ' straight. You kept the beat.';
  } else if (share >= 0.75) {
    persona = 'Deep Diver';
    reason = Math.round(share * 100) + '% of your time on one project.';
  } else if (projectCount >= 3 && share < 0.5) {
    persona = 'Remixer';
    reason = count(projectCount, 'project') + ' in rotation. None took half.';
  } else if (share > 0) {
    persona = 'Band Leader';
    reason = 'Your lead project took ' + Math.round(share * 100) + '% of your time.';
  }
  // The cover retains only relative intensity. Never put project metadata on side A.
  const pattern = Array<number>(7 * 24).fill(0);
  for (const seconds of events.length ? times : starts) {
    const date = new Date(seconds * 1000);
    pattern[((date.getDay() + 6) % 7) * 24 + date.getHours()]++;
  }
  const max = Math.max(...pattern);
  cards.push({
    kind: 'finale',
    bars: max ? pattern.map(n => Math.sqrt(n / max)) : undefined,
    title: 'Your coding persona',
    value: persona,
    lines: [reason],
    stats: [
      ['Time logged', duration(minutes)],
      ['Projects', formatNumber(projectCount)],
      ['Prompts', formatNumber(prompts)],
      ...(knowSessions ? [['Sessions', formatNumber(sessions)] as [string, string]] : []),
    ],
  });
  return cards;
}
