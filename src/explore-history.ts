import { trend } from './explore-trend.ts';
import {
  anatomy,
  assistant,
  groups,
  periodGrid,
  projectHistory,
  projectKey,
  projectNames,
  type Project,
} from './explore-data.ts';
import {
  duration,
  esc,
  facts,
  formatTokens,
  legend,
  maximum,
  note,
  num,
  palette,
  select,
  value,
  tint,
} from './explore-ui.ts';
import { formatModel } from './display.ts';
import { ordinal } from './stats.ts';

type Grid = Pick<ReturnType<typeof periodGrid>, 'labels' | 'step'>;
function axis(grid: Grid) {
  return `<div class="ex-axis"><span>${esc(grid.labels[0])}</span><span>${grid.step === 1 ? 'Daily' : grid.step === 7 ? 'Weekly' : grid.step + ' days'} · UTC</span><span>${esc(grid.labels.at(-1))}</span></div>`;
}

export function tokenHistory(host: HTMLElement, projects: Project[]) {
  const bins = anatomy(projects);
  if (!bins.some((b) => b.usage?.total)) {
    host.innerHTML = note('No daily token counts. Export with --tokens and choose All sessions.');
    return;
  }
  const modes = ['Token mix', 'Model share', 'Cache reuse', 'Tokens / prompt'];
  if (bins.some((b) => b.reasoning !== undefined)) modes.push('Codex reasoning');
  const weights = new Map<string, number>();
  for (const b of bins) for (const [m, n] of b.models) weights.set(m, (weights.get(m) ?? 0) + n);
  const names = [...weights.keys()].sort((a, b) => weights.get(b)! - weights.get(a)!);
  const top = names.slice(0, 7);
  const modelLabels = top.map(formatModel);
  if (names.length > 7) modelLabels.push('Other models');
  host.innerHTML =
    '<div class="ex-controls">' +
    select('Measure', modes) +
    '<label><input type="checkbox" checked> Include cache reads</label></div><div class="ex-tokens"></div>';
  const reads = host.querySelector<HTMLInputElement>('input')!;
  const chart = host.querySelector<HTMLElement>('.ex-tokens')!;
  const choice = host.querySelector('select')!;
  let selected = bins.reduce(
    (best, b, i) => ((b.usage?.total ?? 0) > (bins[best].usage?.total ?? 0) ? i : best),
    0,
  );
  function render() {
    const mode = choice.selectedIndex;
    reads.parentElement!.hidden = mode !== 0;
    const labels =
      mode === 0
        ? ['Fresh input', 'Output', 'Cache write', 'Cache read']
        : mode === 1
          ? modelLabels
          : [modes[mode]];
    if (!mode && !reads.checked) labels.pop();
    const values = bins.map((b) => {
      const u = b.usage;
      if (!u) return [];
      if (!mode) return [u.input, u.output, u.cache_write, u.cache_read].slice(0, labels.length);
      if (mode === 1) {
        if (!u.total) return [];
        const shares = top.map((name) => (b.models.get(name) ?? 0) / u.total);
        if (names.length > 7) shares.push(Math.max(0, 1 - shares.reduce((s, n) => s + n, 0)));
        return shares;
      }
      const n = mode === 2 ? b.reuse : mode === 3 ? b.perPrompt : b.reasoning;
      return n === undefined ? [] : [n];
    });
    const pct = mode !== 0 && mode !== 3;
    chart.innerHTML =
      '<div class="ex-series"></div>' +
      note(
        [
          'Output includes reasoning. Hide cache reads to see smaller categories more clearly.',
          'Shares use total tokens per period. Missing model labels appear as unattributed.',
          'Cache reads as a share of fresh input plus cache reads.',
          'All recorded tokens divided by prompts in the same period.',
          'Reported reasoning tokens as a share of Codex output. Claude does not report this split.',
        ][mode],
      );
    trend(
      chart.querySelector('.ex-series')!,
      bins.map((b) => b.date),
      labels.map((name, j) => ({ name, values: values.map((row) => row[j]) })),
      (n) => formatTokens(Math.round(n)),
      {
        percent: pct,
        stacked: mode <= 1,
        step: bins[0].step,
        selected: values[selected].length ? selected : values.findIndex((v) => v.length),
        onInspect: (i) => {
          selected = i;
        },
      },
    );
  }
  reads.onchange = choice.onchange = render;
  render();
}

function heat(
  values: number[],
  grid: Grid,
  color: string,
  fmt: (n: number) => string,
  peak = maximum(values),
) {
  return (
    '<div class="ex-heat">' +
    values
      .map(
        (n, i) =>
          `<i title="${grid.labels[i]} · ${esc(fmt(n))}" style="background:${color};opacity:${n ? 0.2 + 0.8 * Math.sqrt(n / peak) : 0}"></i>`,
      )
      .join('') +
    '</div>'
  );
}
export function timelines(host: HTMLElement, projects: Project[], skills: boolean) {
  const label = projectNames(projects);
  const days = projects.flatMap((p) => (p.daily ?? []).map((d) => ({ d, p })));
  const grid = periodGrid(days.map((r) => r.d.date));
  if (!grid.labels.length) {
    host.innerHTML = note('Daily project history is unavailable in this range.');
    return;
  }
  const series = (rows: typeof days, get: (r: (typeof days)[number]) => number) => {
    const a = grid.labels.map(() => 0);
    for (const row of rows) a[grid.index(row.d.date)] += get(row);
    return a;
  };
  if (skills) {
    const events = days.flatMap(({ p, d }) => (d.skills?.by_skill ?? []).map((s) => ({ p, d, s })));
    const all = [...groups(events, (e) => e.s.skill)]
      .map(([name, uses]) => {
        const user = grid.labels.map(() => 0),
          auto = grid.labels.map(() => 0);
        for (const { d, s } of uses) {
          user[grid.index(d.date)] += s.by_user;
          auto[grid.index(d.date)] += (s.by_claude ?? 0) + (s.by_codex ?? 0);
        }
        return { name, uses, user, auto, total: uses.reduce((n, r) => n + r.s.uses, 0) };
      })
      .sort((a, b) => b.total - a.total);
    if (!all.length) {
      host.innerHTML = note('No skills here. Export with --skills and choose All sessions.');
      return;
    }
    const pairs = groups(events, (r) => JSON.stringify([projectKey(r.p), r.d.date]));
    host.innerHTML =
      legend(['You', 'Assistant · Codex estimated']) +
      axis(grid) +
      all
        .map(({ name, user, auto, total, uses }, i) => {
          const max = Math.max(maximum(user), maximum(auto));
          const active = [...new Set(uses.map((r) => r.d.date))].sort();
          const last = active.at(-1)!;
          const status =
            active.length === 1
              ? 'One active day'
              : ordinal(grid.labels.at(-1)!) - ordinal(last) >= 28
                ? 'Quiet for 4+ weeks'
                : active.length + ' days';
          return `<details data-skill="${i}"><summary><div class="ex-line"><b>${esc(name)}</b><span>${num(total)} uses · ${status}</span></div>
        ${heat(user, grid, palette[0], num, max)}${heat(auto, grid, palette[1], num, max)}</summary><div class="ex-more"></div></details>`;
        })
        .join('') +
      note(
        'Brighter cells mean more uses relative to that skill’s peak. Expand a row for projects and skills used on the same UTC project-days.',
      );
    host.querySelectorAll('details').forEach(
      (el, i) =>
        (el.ontoggle = () => {
          if (!el.open) return;
          const { name, uses, user, auto } = all[i];
          const byProject = [...groups(uses, (r) => label(r.p))].map(
            ([p, rows]) => p + ' × ' + rows.reduce((n, r) => n + r.s.uses, 0),
          );
          const daysUsed = new Set(uses.map((r) => JSON.stringify([projectKey(r.p), r.d.date])));
          const together = new Map<string, number>();
          for (const key of daysUsed)
            for (const other of new Set(pairs.get(key)?.map((r) => r.s.skill))) {
              if (other !== name) together.set(other, (together.get(other) ?? 0) + 1);
            }
          const co = [...together]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([k, n]) => k + ' × ' + n);
          const firstUser = uses
            .filter((r) => r.s.by_user)
            .map((r) => r.d.date)
            .sort()[0];
          const firstAuto = uses
            .filter((r) => r.s.by_claude || r.s.by_codex)
            .map((r) => r.d.date)
            .sort()[0];
          el.querySelector('.ex-more')!.innerHTML =
            facts([
              ['First request', firstUser || '—'],
              ['First assistant use', firstAuto || '—'],
            ]) +
            note(byProject.join(' · ')) +
            note('Also used on those project-days · ' + (co.join(' · ') || 'None')) +
            grid.labels
              .map((d, j) =>
                user[j] + auto[j]
                  ? `<div class="ex-line"><span>${d}</span><b>${user[j]} you · ${auto[j]} assistant</b></div>`
                  : '',
              )
              .join('');
        }),
    );
    return;
  }
  const projectsByTime = [...groups(days, (r) => projectKey(r.p)).values()]
    .map((rows) => ({
      rows,
      values: series(rows, (r) => r.d.minutes),
      minutes: rows.reduce((s, r) => s + r.d.minutes, 0),
    }))
    .sort((a, b) => b.minutes - a.minutes);
  const peak = maximum(projectsByTime.map((r) => maximum(r.values)));
  const allMinutes = series(days, (r) => r.d.minutes);
  host.innerHTML =
    axis(grid) +
    projectsByTime
      .map(({ rows, values, minutes }) => {
        const h = projectHistory(rows.map((r) => r.d));
        return `<details><summary><div class="ex-line"><b>${esc(label(rows[0].p))}</b><span>${duration(minutes)} · ${h.first ? esc(h.first + ' – ' + h.last) : 'No time logged'}</span></div>
      ${heat(values, grid, palette[0], duration, peak)}</summary><div class="ex-more"></div></details>`;
      })
      .join('') +
    note(
      'Brightness compares logged time across all projects. Expand for assistant history, your longest break and each period’s leading tools, skills and models.',
    );
  host.querySelectorAll('details').forEach(
    (el, i) =>
      (el.ontoggle = () => {
        if (!el.open) return;
        const { rows } = projectsByTime[i];
        const h = projectHistory(rows.map((r) => r.d));
        const assistants = [...groups(rows, (r) => assistant(r.p))];
        const periods = groups(rows, (r) => String(grid.index(r.d.date)));
        const leaders = (items: [string, number][]) => {
          const totals = new Map<string, number>();
          for (const [s, n] of items) totals.set(s, (totals.get(s) ?? 0) + n);
          return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0];
        };
        let previousLeader = '';
        const changes: string[] = [];
        const history = grid.labels
          .map((day, j) => {
            const entries = periods.get(String(j)) ?? [];
            if (!entries.length) return '';
            const tool = leaders(
              entries.flatMap(
                ({ d }) => d.tools?.by_tool.map<[string, number]>((t) => [t.tool, t.calls]) ?? [],
              ),
            );
            const skill = leaders(
              entries.flatMap(
                ({ d }) => d.skills?.by_skill.map<[string, number]>((s) => [s.skill, s.uses]) ?? [],
              ),
            );
            const model = leaders(
              entries.flatMap(
                ({ d }) => d.tokens?.by_model?.map<[string, number]>((m) => [m.model, m.total]) ?? [],
              ),
            );
            const byAssistant = [...groups(entries, (r) => assistant(r.p))]
              .map(([key, list]) => ({ key, minutes: list.reduce((s, r) => s + r.d.minutes, 0) }))
              .sort((a, b) => b.minutes - a.minutes);
            if (byAssistant[0].minutes > (byAssistant[1]?.minutes ?? 0)) {
              const key = byAssistant[0].key;
              if (previousLeader && previousLeader !== key)
                changes.push(day + ' · ' + previousLeader + ' → ' + key);
              previousLeader = key;
            }
            const minutes = projectsByTime[i].values[j];
            const share = allMinutes[j] ? value(minutes / allMinutes[j], '%') : '—';
            return `<div class="ex-line"><span>${day} · ${duration(minutes)} · ${share} of time</span><b>${esc([tool, skill, model && formatModel(model)].filter(Boolean).join(' · '))}</b></div>`;
          })
          .join('');
        el.querySelector('.ex-more')!.innerHTML =
          (h.peak
            ? facts([
                ['Peak day', h.peak[0] + ' · ' + duration(h.peak[1])],
                ['Longest break', h.gap + ' days'],
                ['Returned', h.returnDate || '—'],
              ])
            : '') +
          assistants
            .map(
              ([key, list]) =>
                esc(key) +
                heat(
                  series(list, (r) => r.d.minutes),
                  grid,
                  tint(key),
                  duration,
                  peak,
                ),
            )
            .join('') +
          (changes.length ? note('Changes in time leader · ' + changes.join(' / ')) : '') +
          history;
      }),
  );
}
