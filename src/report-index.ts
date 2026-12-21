import type { ClockworkExport } from './clockwork.ts';

const reports = [
  ['tokens', 'Token usage', 'Models, input, output and cache reads'],
  ['tools', 'Tool calls', 'Calls by tool, with errors and retries where reported'],
  ['skills', 'Skill usage', 'Skill names, use counts and initiators'],
  ['files', 'File edits', 'Recorded edits and lines added or removed'],
  ['context', 'Context', 'Context size and compaction counts'],
  ['latency', 'Latency', 'Turn duration and time to first response'],
  ['agents', 'Subagents', 'Claude delegations, runs and token use'],
] as const;
export type ReportFlag = typeof reports[number][0];

// Check for actual blocks. Requesting a flag does not guarantee a measurement.
export function reportIndex(files: ClockworkExport[]) {
  return reports.map(([key, title, description]) => ({
    key, title, description,
    included: files.filter(file => file.totals[key] || file.projects.some(project =>
      project[key] || project.daily?.some(day => day[key]),
    )).length,
  }));
}

/** Index the original exports, independent of filters. Never render private identifiers here. */
export function renderReportIndex(
  host: HTMLElement,
  files: ClockworkExport[],
  navigate: (flag: ReportFlag) => boolean,
) {
  const rows = reportIndex(files);
  const count = rows.filter(row => row.included).length;
  const open = host.querySelector('details')?.open;
  const title = files.length > 1 ? 'Inside these exports' : 'Inside this export';
  const content = rows.map(({ key, title, description, included }) => {
    const status = included === 0 ? 'Missing' : included < files.length ? 'One file' : 'Open';
    return `<button type="button" value="${key}" ${included ? '' : 'disabled'}>
      <code>--${key}</code><strong>${title}</strong><span>${description}</span>
      <b>${status}${included ? ' ↗' : ''}</b></button>`;
  }).join('');
  host.innerHTML = `<details ${open ? 'open' : ''}>
    <summary>${title} <span>${count} of ${rows.length} optional reports</span></summary>
    <p>Coverage is based on the full export. Reports open with your current filters.</p>
    ${content}
    <p>Before sharing, check project names, paths, prompt times and custom names.
    Use <code>--anonymize</code> to hide project and file paths.
    Tool, skill and agent names can still identify your work.</p>
  </details>`;
  host.querySelectorAll('button').forEach(button => {
    button.onclick = () => {
      host.querySelector('[role=status]')?.remove();
      if (navigate(button.value as ReportFlag)) return;
      const note = document.createElement('p');
      note.setAttribute('role', 'status');
      note.textContent = 'No measurements in this selection. Try a wider date range or choose All under Sessions.';
      button.after(note);
    };
  });
}
