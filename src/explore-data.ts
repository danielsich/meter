import { activityTimes, type ClockworkProject, type DailyEntry } from './clockwork.ts';
import { ordinal, weekStart, ordinalToDateStr, sumTokenUsage } from './stats.ts';
import { sumUsage } from './usage.ts';
import { reportComparisons } from './report-data.ts';

export type Project = ClockworkProject;
export type Interval = { start: number; end: number };
export const projectKey = (p: Project) => (p.path ? 'path:' + p.path : JSON.stringify([p.provider, p.id]));
export const assistant = (p: Project) =>
  p.provider === 'claude' ? 'Claude' : p.provider === 'codex' ? 'Codex' : p.provider || 'Assistant';
export const localDay = (t: number) => {
  const d = new Date(t * 1000);
  return ordinalToDateStr(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
};
export const ordered = (a: number, b: number) => a - b;
export function groups<T>(items: Iterable<T>, key: (item: T) => string) {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export function projectNames(projects: Project[]) {
  const names = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const p of projects) {
    const key = projectKey(p);
    if (names.has(key)) continue;
    const count = (counts.get(p.name) || 0) + 1;
    counts.set(p.name, count);
    names.set(key, p.name + (count > 1 ? ' · ' + count : ''));
  }
  return (p: Project) => names.get(projectKey(p))!;
}

// Clockwork truncates timestamps to seconds. Subtract a multiset so simultaneous
// prompts and results survive, placing the human record first in a tie.
export function splitEvents(p: Project) {
  const all = p[activityTimes];
  if (!all || !p.prompts) return;
  const times = [...all].sort(ordered);
  const human = [...p.prompts].sort(ordered);
  let index = 0;
  const other = times.filter((t) => {
    if (t !== human[index]) return true;
    index++;
    return false;
  });
  return index === human.length ? { times, human, other } : undefined;
}

export function sessions(times: number[], gap: number) {
  const list: Interval[] = [];
  for (const t of times) {
    const previous = list.at(-1);
    if (!previous || t - previous.end > gap * 60) list.push({ start: t, end: t });
    else previous.end = t;
  }
  return list;
}

export function concurrency(spans: Interval[]) {
  const events = spans
    .flatMap((s) =>
      s.end > s.start
        ? [
            [s.start, 1],
            [s.end, -1],
          ]
        : [],
    )
    .sort((a, b) => a[0] - b[0]);
  let active = 0,
    previous = 0,
    union = 0,
    overlap = 0,
    sum = 0;
  for (const [t, change] of events) {
    if (active) union += t - previous;
    if (active > 1) overlap += t - previous;
    sum += active * (t - previous);
    active += change;
    previous = t;
  }
  return { union, overlap, sum };
}

export function autonomy(projects: Project[], gap: number) {
  const runs: { time: number; count: number; next?: number; last: number; project: Project }[] = [];
  let singles = 0,
    total = 0;
  for (const project of projects) {
    const stream = splitEvents(project);
    if (!stream) continue;
    const { times, human } = stream;
    let index = 0,
      previous = -Infinity,
      n = 0;
    for (const t of times) {
      if (t - previous > gap * 60) {
        if (n === 1 && runs.at(-1)!.count) singles++;
        total++;
        n = 0;
      }
      previous = t;
      const run = runs.at(-1);
      if (t === human[index]) {
        if (n && run) run.next = t;
        index++;
        n++;
        runs.push({ time: t, count: 0, last: t, project });
      } else if (n && run) {
        run.count++;
        run.last = t;
      }
    }
    if (n === 1 && runs.at(-1)!.count) singles++;
  }
  return { runs, singles, total };
}

export type Edge = {
  from: string;
  to: string;
  count: number;
  errors?: number | null;
  retries?: number | null;
  provider: string;
};
export function switches(projects: Project[], gap: number) {
  const label = projectNames(projects);
  const events = projects
    .flatMap((p) => (p.prompts ?? []).map((time) => ({ time, p })))
    .sort((a, b) => a.time - b.time);
  const edges = new Map<string, Edge>(),
    days = new Map<string, number>();
  let returns = 0,
    handoffs = 0,
    streak = 0,
    longest = 0,
    changes = 0,
    longestProject = '';
  const left = new Map<string, number>();
  for (const [i, { time, p }] of events.entries()) {
    const prev = events[i - 1];
    const current = label(p);
    if (!prev || time - prev.time > gap * 60 || localDay(time) !== localDay(prev.time)) {
      streak = 1;
      left.clear();
    } else {
      const earlier = label(prev.p);
      if (earlier !== current) {
        changes++;
        left.set(earlier, prev.time);
        if (time - (left.get(current) ?? -Infinity) <= 600) returns++;
        streak = 1;
      } else streak++;
      if (prev.p !== p) {
        if (earlier === current) handoffs++;
        const from = earlier + ' · ' + assistant(prev.p),
          to = current + ' · ' + assistant(p);
        const key = JSON.stringify([from, to]);
        const edge = edges.get(key) ?? { from, to, count: 0, provider: assistant(prev.p) };
        edge.count++;
        edges.set(key, edge);
        const day = localDay(time);
        days.set(day, (days.get(day) ?? 0) + 1);
      }
    }
    if (streak > longest) {
      longest = streak;
      longestProject = current;
    }
  }
  return {
    edges: [...edges.values()],
    changes,
    returns,
    handoffs,
    longest,
    longestProject,
    peak: [...days].sort((a, b) => b[1] - a[1])[0],
  };
}

export function median(values: number[]) {
  const a = [...values].sort(ordered);
  const n = a.length;
  return n ? (a[Math.floor(n / 2)] + a[Math.floor((n - 1) / 2)]) / 2 : undefined;
}
export function measures(projects: Project[]) {
  const minutes = projects.reduce((s, p) => s + p.totals.minutes, 0);
  const prompts = projects.reduce((s, p) => s + p.totals.prompts, 0);
  const raw = projects.flatMap((p) => p.prompts ?? []);
  const spans = projects.flatMap((p) => p.sessions ?? []);
  const { union, overlap } = concurrency(spans);
  const daily = projects.flatMap((p) => p.daily ?? []).filter((d) => d.minutes > 0 || d.prompts > 0);
  const days = new Set(daily.map((d) => d.date));
  const usage = sumUsage(projects);
  const tokens = sumTokenUsage(projects.map((p) => p.tokens));
  const shares = [...groups(projects, projectKey).values()].map((g) =>
    g.reduce((s, p) => s + p.totals.minutes, 0),
  );
  const night = raw.filter((t) => {
    const h = new Date(t * 1000).getHours();
    return h >= 23 || h < 5;
  });
  const ratio = (n: number, d: number) => (d > 0 ? n / d : undefined);
  const sessionsAvailable = projects.every((p) => p.sessions);
  return [
    { label: 'Prompts / hour', value: ratio(60 * prompts, minutes) },
    {
      label: 'Calls / prompt',
      value: projects.every((p) => p.tools) && usage.tools ? ratio(usage.tools.calls, prompts) : undefined,
    },
    {
      label: 'Median session',
      value: sessionsAvailable ? median(spans.map((s) => s.minutes)) : undefined,
      unit: 'm',
    },
    { label: 'Overlapping time', value: sessionsAvailable ? ratio(overlap, union) : undefined, unit: '%' },
    {
      label: 'Cache reuse',
      value:
        projects.every((p) => p.tokens) && tokens
          ? ratio(tokens.cache_read, tokens.input + tokens.cache_read)
          : undefined,
      unit: '%',
    },
    {
      label: 'Days with skills',
      value: daily.every((d) => d.skills)
        ? ratio(new Set(daily.filter((d) => d.skills?.uses).map((d) => d.date)).size, days.size)
        : undefined,
      unit: '%',
    },
    {
      label: 'Top project share',
      value: ratio(
        shares.reduce((a, b) => Math.max(a, b), 0),
        minutes,
      ),
      unit: '%',
    },
    {
      label: 'Night prompts',
      value: raw.length === prompts ? ratio(night.length, prompts) : undefined,
      unit: '%',
    },
    {
      label: 'Active skills',
      value: projects.every((p) => p.skills) ? usage.skills?.by_skill.length : undefined,
    },
    { label: 'Logged time', value: minutes / 60, unit: 'h' },
    { label: 'Active days', value: days.size || undefined },
    { label: 'Prompts', value: prompts },
    ...reportComparisons(projects),
  ];
}

export function periodGrid(dates: string[], weekly = true) {
  const days = dates.map(ordinal).filter(Number.isFinite).sort(ordered);
  const first = days[0] ?? 0,
    last = days.at(-1) ?? first;
  const start = weekly ? weekStart(first) : first;
  const step = weekly ? 7 * Math.max(1, Math.ceil((last - start + 1) / 728)) : 1;
  const length = Math.floor((last - start) / step) + 1;
  return {
    step,
    index: (date: string) => Math.floor((ordinal(date) - start) / step),
    labels: Array.from({ length: Math.min(104, length) }, (_, i) => ordinalToDateStr(start + i * step)),
  };
}

export function anatomy(projects: Project[]) {
  const rows = projects.flatMap((p) => (p.daily ?? []).map((d) => ({ d, provider: p.provider })));
  const dates = rows.map(({ d }) => d.date).sort();
  const grid = periodGrid(dates, ordinal(dates.at(-1) ?? '') - ordinal(dates[0] ?? '') >= 31);
  const bins = groups(rows, (r) => String(grid.index(r.d.date)));
  return grid.labels.map((date, i) => {
    const list = bins.get(String(i)) ?? [];
    const usage = sumTokenUsage(list.map((r) => r.d.tokens));
    const codex = sumTokenUsage(list.filter((r) => r.provider === 'codex').map((r) => r.d.tokens));
    const prompts = list.reduce((s, r) => s + r.d.prompts, 0);
    const models = new Map<string, number>();
    if (usage) {
      for (const m of usage.by_model ?? []) models.set(m.model, m.total);
      const rest = usage.total - [...models.values()].reduce((s, n) => s + n, 0);
      if (rest > 0) models.set('Unattributed', rest);
    }
    return {
      date,
      usage,
      models,
      step: grid.step,
      reuse:
        usage && usage.input + usage.cache_read
          ? usage.cache_read / (usage.input + usage.cache_read)
          : undefined,
      reasoning: codex?.output ? codex.reasoning / codex.output : undefined,
      perPrompt: prompts && usage ? usage.total / prompts : undefined,
    };
  });
}

export function projectHistory(days: DailyEntry[]) {
  const totals = new Map<string, number>();
  for (const d of days) if (d.minutes > 0) totals.set(d.date, (totals.get(d.date) ?? 0) + d.minutes);
  const dates = [...totals.keys()].sort();
  let gap = 0,
    returnDate = '';
  dates.slice(1).forEach((date, i) => {
    const daysOff = ordinal(date) - ordinal(dates[i]) - 1;
    if (daysOff > gap) {
      gap = daysOff;
      returnDate = date;
    }
  });
  return {
    first: dates[0],
    last: dates.at(-1),
    peak: [...totals].sort((a, b) => b[1] - a[1])[0],
    gap,
    returnDate,
  };
}
