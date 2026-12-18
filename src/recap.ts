import type { ClockworkExport } from './clockwork';
import { formatDayLabel, formatNumber, formatTokens } from './display.ts';
import { computeStreaks, hourHistogram, minutesByDate, ordinal } from './stats.ts';

export interface RecapCard {
  kind: 'time' | 'record' | 'peak' | 'streak' | 'hour' | 'tokens' | 'prompts' | 'finale';
  title: string;
  bars?: number[];
  stats?: [string, string][];
  value: string;
  lines: string[];
}

function duration(minutes: number): string {
  if (minutes > 0 && minutes < 1) return '<1m';
  const whole = Math.floor(minutes);
  return whole < 60 ? whole + 'm' : formatNumber(Math.floor(whole / 60)) + 'h ' + whole % 60 + 'm';
}

function count(n: number, unit: string): string {
  return formatNumber(n) + ' ' + unit + (n === 1 ? '' : 's');
}

export function recapCards(data: ClockworkExport, dateFiltered = false): RecapCard[] {
  const { minutes, prompts, sessions, tokens } = data.totals;
  if (!minutes && !sessions && !prompts && !tokens?.total) return [];

  // A date filter can narrow daily minutes without narrowing summary session counts.
  const knowSessions = !dateFiltered || data.projects.every(p => p.sessions !== undefined);
  const projects = new Map<string, { name: string; minutes: number }>();
  for (const p of data.projects) {
    const key = p.path ?? p.id;
    const project = projects.get(key) ?? { name: p.name, minutes: 0 };
    project.minutes += p.totals.minutes;
    projects.set(key, project);
  }
  const ranked = [...projects.values()].sort((a, b) => b.minutes - a.minutes);
  const top = ranked[0];
  const cards: RecapCard[] = [{
    kind: 'time',
    title: minutes >= 1440 ? 'Where did the days go?' : 'Look at the time.',
    value: duration(minutes),
    lines: [(knowSessions ? count(sessions, 'session') + ' across ' : 'Across ') + count(projects.size, 'project'),
      minutes >= 1440 ? 'That’s ' + count(Math.floor(minutes / 1440), 'whole day') + ' on the clock.' : count(prompts, 'prompt') + ' along the way'],
  }];
  if (top && top.minutes > 0 && minutes > 0) {
    cards.push({
      kind: 'record',
      title: 'Your top project on repeat.',
      bars: ranked.slice(0, 3).map(p => p.minutes / top.minutes),
      value: top.name,
      lines: [duration(top.minutes) + ' logged here',
        Math.round(top.minutes / minutes * 100) + '% of your total time'],
    });
  }

  const daily = minutesByDate(data);
  const streak = computeStreaks(new Set(daily.keys()));
  const peak = [...daily].sort((a, b) => b[1] - a[1])[0];
  if (peak && peak[1] > 0) {
    cards.push({
      kind: 'peak',
      title: 'Your busiest day.',
      bars: [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([, m]) => m / peak[1]),
      value: duration(peak[1]),
      lines: [formatDayLabel(peak[0]) + ', ' + peak[0].slice(0, 4) + ' UTC',
        count(streak.activeDays, 'active day') + ' in total'],
    });
    if (streak.longest > 1) {
      const dates = [...daily.keys()].sort();
      const end = dates.findIndex((date, i) => i >= streak.longest - 1 &&
        ordinal(date) - ordinal(dates[i - streak.longest + 1]) === streak.longest - 1);
      if (end >= 0) cards.push({
        kind: 'streak',
        title: 'Your longest streak.',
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
  if (tokens?.total) {
    const model = [...(tokens.by_model ?? [])].sort((a, b) => b.total - a.total)[0];
    cards.push({
      kind: 'tokens',
      title: 'You spun through',
      value: formatTokens(tokens.total) + ' tokens',
      lines: model ? ['Top model by tokens', model.model] : [count(tokens.responses, 'response')],
    });
  }
  if (knowSessions && prompts > 0 && sessions > 0) cards.push({
    kind: 'prompts',
    title: '“One more thing…”',
    value: formatNumber(prompts),
    lines: ['prompts sent', 'About ' + formatNumber(Math.round(prompts / sessions * 10) / 10) + ' per session'],
  });
  // Choose a persona only when the underlying behavior is present in this view.
  const share = minutes > 0 && top ? top.minutes / minutes : 0;
  const late = hours.slice(22).concat(hours.slice(0, 5)).reduce((a, b) => a + b, 0);
  const { longest } = streak;
  let persona = 'The Improviser';
  let reason = count(prompts, 'prompt') + ' in the mix.';
  if (starts.length >= 3 && late > starts.length / 2) {
    persona = 'Night Owl';
    reason = Math.round(late / starts.length * 100) + '% of starts fell between 10pm and 5am.';
  } else if (longest >= 7) {
    persona = 'The Regular';
    reason = count(longest, 'day') + ' straight. You kept the beat.';
  } else if (share >= 0.75) {
    persona = 'Deep Diver';
    reason = Math.round(share * 100) + '% of your time on one project.';
  } else if (projects.size >= 3 && share < 0.5) {
    persona = 'Remixer';
    reason = count(projects.size, 'project') + ' in rotation. None took half.';
  } else if (share > 0) {
    persona = 'Band Leader';
    reason = 'Your lead project took ' + Math.round(share * 100) + '% of your time.';
  }
  cards.push({
    kind: 'finale',
    title: 'Your coding persona',
    value: persona,
    lines: [reason],
    stats: [
      ['Time logged', duration(minutes)],
      ['Projects', formatNumber(projects.size)],
      ['Prompts', formatNumber(prompts)],
      ...(knowSessions ? [['Sessions', formatNumber(sessions)] as [string, string]] : []),
    ],
  });
  return cards;
}
