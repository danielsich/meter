import { escapeHtml } from './validate.ts';
export { escapeHtml as esc } from './validate.ts';
export { formatNumber as num, duration, shortDate, formatTokens } from './display.ts';

export const palette = [
  '#89aaff',
  '#65d4b8',
  '#fcb07b',
  '#ce9dff',
  '#ffe395',
  '#9bd7ff',
  '#f98bb9',
  '#a4bc79',
];
export const tint = (name: string) => palette[name === 'Codex' ? 1 : 0];
export const note = (s: string) => '<p class="ex-note">' + escapeHtml(s) + '</p>';
export const digits = (n: number) => Number(n.toFixed(1)).toLocaleString('en-US');
export const clock = (ts: number) => new Date(ts * 1000).toTimeString().slice(0, 5);
export const value = (n: number | undefined, unit = '') =>
  n === undefined ? '—' : digits(n * (unit === '%' ? 100 : 1)) + unit;
export const maximum = (a: number[]) => a.reduce((m, v) => Math.max(m, v), 0);

export function facts(rows: [string, string | number][]) {
  return (
    '<dl class="ex-facts">' +
    rows.map(([key, v]) => `<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('') +
    '</dl>'
  );
}
export function select(label: string, items: string[], index = 0) {
  return `<label>${escapeHtml(label)} <select>${items.map((s, i) => `<option value="${i}" ${index === i ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}</select></label>`;
}
export function legend(labels: string[], colors = palette) {
  return (
    '<div class="ex-legend">' +
    labels
      .map((s, i) => `<span><i style="background:${colors[i % colors.length]}"></i>${escapeHtml(s)}</span>`)
      .join('') +
    '</div>'
  );
}

export function histogram(rows: [string, number][]) {
  const max = maximum(rows.map((r) => r[1])) || 1;
  return (
    '<div class="ex-hist">' +
    rows
      .map(
        ([k, n]) =>
          `<div><span>${escapeHtml(k)}</span><i style="width:${(100 * n) / max}%"></i><b>${digits(n)}</b></div>`,
      )
      .join('') +
    '</div>'
  );
}

export function saveCanvas(canvas: HTMLCanvasElement, name: string) {
  const a = document.createElement('a');
  a.download = 'meter-' + name + '.png';
  a.href = canvas.toDataURL('image/png');
  a.click();
}
