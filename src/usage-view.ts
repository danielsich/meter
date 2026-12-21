import type { AssistantUsage } from './clockwork';
import { formatNumber } from './display.ts';
import { escapeHtml } from './validate.ts';

function ranking(rows: string[]) {
  if (!rows.length) return '<p>No activity in this range.</p>';
  const rest = rows.length > 4
    ? `<details><summary>Show ${formatNumber(rows.length - 4)} more</summary>${rows.slice(4).join('')}</details>`
    : '';
  return rows.slice(0, 4).join('') + rest;
}

function segment(value: number, max: number, kind: string) {
  return `<i class="${kind}" style="width:${100 * value / Math.max(1, max)}%"></i>`;
}

function date(seconds: number) {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

export function usageHTML({ tools, skills }: AssistantUsage) {
  if (!tools && !skills) return '';
  let html = '';
  if (tools) {
    const peak = tools.by_tool[0]?.calls ?? 0;
    const showRetries = tools.retries !== undefined;
    const extra = showRetries ? ' with-retries' : '';
    const rows = tools.by_tool.map(
      ({ tool, calls, errors, retries }) => `
      <div class="usage-line${extra}">
        <b>${escapeHtml(tool)}</b>
        <span>${formatNumber(calls)} <small>· ${((100 * calls) / Math.max(1, tools.calls)).toFixed(1)}%</small></span>
        <span>${errors === null ? '—' : formatNumber(errors)}</span>
        ${showRetries ? '<span>' + (retries == null ? '—' : formatNumber(retries)) + '</span>' : ''}
        <div class="mix-bar">${segment(calls, peak, 'calls')}</div>
      </div>`,
    );
    html += `<section data-usage="tools">
      <h3>Tool calls <span>${formatNumber(tools.calls)}</span></h3>
      <p>${tools.errors === null ? 'No error counts reported' : formatNumber(tools.errors) + (tools.errors === 1 ? ' flagged error' : ' flagged errors')}${tools.retries == null ? '' : ' · ' + formatNumber(tools.retries) + (tools.retries === 1 ? ' retry' : ' retries')} · Codex errors${showRetries ? ' and retries' : ''} are unknown.</p>
      <div class="usage-line labels${extra}"><span>Tool</span><span>Calls · share</span><span>Errors</span>${showRetries ? '<span>Retries</span>' : ''}</div>
      ${ranking(rows)}
    </section>`;
  }
  if (skills) {
    const peak = skills.by_skill[0]?.uses ?? 0;
    const actors = [
      ['by_user', 'You'],
      ['by_claude', 'Claude'],
      ['by_codex', 'Codex (est.)'],
    ] as const;
    const present = actors.filter(([key]) => skills.by_skill.some((row) => row[key] !== undefined));
    const legend = present
      .map(
        ([key, name]) =>
          `<span class="${key}">${name} ${formatNumber(skills.by_skill.reduce((sum, row) => sum + (row[key] ?? 0), 0))}</span>`,
      )
      .join('');
    const rows = skills.by_skill.map((row) => {
      const counts = present.map(([key, name]) => `${name} ${formatNumber(row[key] ?? 0)}`).join(' · ');
      const bars = present.map(([key]) => segment(row[key] ?? 0, peak, key)).join('');
      return `<details class="skill-detail">
        <summary class="usage-line"><b>${escapeHtml(row.skill)}</b><span>${formatNumber(row.uses)}</span>
          <div class="mix-bar">${bars}</div>
        </summary>
        <p>${counts}<br>First ${date(row.first)} · Last ${date(row.last)} UTC</p>
      </details>`;
    });
    html += `<section data-usage="skills">
      <h3>Skill uses <span>${formatNumber(skills.uses)}</span></h3>
      <p class="mix-key">${legend}</p>
      <div class="usage-line labels skill-labels"><span>Skill</span><span>Uses</span></div>
      ${ranking(rows)}
    </section>`;
  }
  return `<div class="usage-mix">${html}</div>`;
}
