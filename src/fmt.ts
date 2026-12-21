/** Formatting for the survey UI. Every date says which clock it uses. */
import { duration, formatModel, formatNumber, formatTokens } from './display.ts';
import { escapeHtml } from './validate.ts';
import type { Metric } from './survey.ts';

export { duration, formatModel, formatNumber, formatTokens, escapeHtml as esc };

export function providerName(p: string | null | undefined): string {
  if (p === 'claude') return 'Claude';
  if (p === 'codex') return 'Codex';
  if (p === 'sample') return 'Sample';
  return p ? String(p) : 'Unknown assistant';
}

/** "Mon 14 Dec 2026" for a UTC day string. */
export function utcDay(date: string, weekday = true): string {
  const d = new Date(date + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString('en-GB', {
    weekday: weekday ? 'short' : undefined,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** "14 Dec 2026, 09:41 CET" in the visitor's local time zone. */
export function localTime(seconds: number, withDate = true): string {
  const d = new Date(seconds * 1000);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: withDate ? 'numeric' : undefined,
    month: withDate ? 'short' : undefined,
    year: withDate ? 'numeric' : undefined,
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

export function utcTime(seconds: number): string {
  const d = new Date(seconds * 1000);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
}

export function metricValue(metric: Metric, v: number): string {
  if (metric === 'minutes') return duration(v);
  if (metric === 'prompts') return formatNumber(Math.round(v)) + (Math.round(v) === 1 ? ' prompt' : ' prompts');
  return formatTokens(v) + ' tokens';
}

export const metricLabel: Record<Metric, string> = {
  minutes: 'Time',
  prompts: 'Prompts',
  tokens: 'Tokens',
};

export function intervalLabel(metric: Metric, interval: number, daily = true): string {
  const per = daily ? ' a day' : '';
  if (metric === 'minutes') return duration(interval) + per;
  if (metric === 'prompts') return formatNumber(interval) + ' prompts' + per;
  return formatTokens(interval).replace('.0', '') + ' tokens' + per;
}

/** Escape a hint and set its command-line options in code type. */
export function hintHTML(hint: string): string {
  return escapeHtml(hint).replace(/(--[a-z-]+)/g, '<code>$1</code>');
}

export function seconds(v: number | undefined | null): string {
  if (v == null) return '—';
  if (v < 60) return (Math.round(v * 10) / 10).toLocaleString('en-US') + ' s';
  return Math.floor(v / 60) + ' min ' + Math.round(v % 60) + ' s';
}

export function percent(v: number | undefined | null, digits = 0): string {
  return v == null ? '—' : (v * 100).toFixed(digits) + '%';
}

export function count(v: number | undefined | null): string {
  return v == null ? '—' : formatNumber(v);
}
