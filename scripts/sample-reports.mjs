// Synthetic events are kept only during the build so the project and provider
// percentiles can be calculated from observations, never from daily medians.
const paths = ['src/index.ts', 'src/router.ts', 'styles.css', 'tests/routes.ts', 'README.md', 'package.json'];
function stats(numbers) {
  numbers.sort((a, b) => a - b);
  const rank = (q) => numbers[Math.ceil(numbers.length * q) - 1];
  return {
    p50: rank(0.5),
    p90: rank(0.9),
    max: rank(1),
    mean: Math.round(numbers.reduce((s, n) => s + n, 0) / numbers.length),
  };
}

function summarize(rows, project = false) {
  const files = new Map(),
    types = new Map();
  let added = 0,
    deleted = 0,
    auto = 0,
    manual = 0,
    compactions = 0,
    spawns = 0,
    nested = 0,
    tokens = 0;
  for (const r of rows) {
    const file = files.get(r.path) ?? {
      path: r.path.split('/demo/').at(-1),
      lines_added: 0,
      lines_deleted: 0,
      edits: 0,
    };
    file.edits++;
    file.lines_added += r.add;
    file.lines_deleted += r.del;
    added += r.add;
    deleted += r.del;
    files.set(r.path, file);
    if (r.compact) {
      compactions++;
      if (r.claude) {
        if (r.auto) auto++;
        else manual++;
      }
    }
    if (r.agent) {
      const item = types.get(r.agent) ?? { type: r.agent, spawns: 0, runs: 0, errors: 0, tokens: 0 };
      item.spawns++;
      item.runs++;
      item.tokens += r.tokens;
      types.set(r.agent, item);
      spawns++;
      tokens += r.tokens;
      if (r.nested) nested++;
    }
  }
  const known = rows.filter((r) => !r.claude).map((r) => r.size / 200000);
  const sizes = rows.map((r) => r.size);
  const mean = (a) => a.reduce((s, n) => s + n, 0) / a.length;
  const max = (a) => a.reduce((s, n) => Math.max(s, n), 0);
  const claude = rows.some((r) => r.claude);
  return {
    files: {
      files: files.size,
      edits: rows.length,
      lines_added: added,
      lines_deleted: deleted,
      ...(project ? { by_file: [...files.values()].sort((a, b) => b.edits - a.edits) } : {}),
    },
    context: {
      responses: rows.length,
      mean_tokens: Math.round(mean(sizes)),
      peak_tokens: max(sizes),
      window: known.length ? 200000 : null,
      mean_utilization: known.length ? mean(known) : null,
      peak_utilization: known.length ? max(known) : null,
      compactions,
      auto,
      manual,
      unknown: compactions - auto - manual,
    },
    latency: {
      turns: rows.length,
      responses: rows.length,
      turn_seconds: stats(rows.map((r) => r.turn)),
      first_response_seconds: stats(rows.map((r) => r.first)),
    },
    agents: {
      spawns: claude ? spawns : null,
      errors: claude ? 0 : null,
      nested: claude ? nested : null,
      runs: claude ? spawns : null,
      tokens: claude ? tokens : null,
      max_depth: claude ? (nested ? 2 : spawns ? 1 : 0) : null,
      by_type: [...types.values()],
    },
  };
}

export function sampleReports(data, rng) {
  const all = [];
  for (const p of data.projects) {
    const project = [];
    for (const d of p.daily) {
      const rows = Array.from({ length: d.human_prompts }, () => {
        const claude = p.provider === 'claude';
        const first = 1 + Math.floor(rng() * 10);
        return {
          claude,
          path: p.name + '/demo/' + paths[Math.floor(rng() ** 2 * paths.length)],
          add: Math.floor(rng() * 50),
          del: Math.floor(rng() * 30),
          first,
          turn: first + Math.floor(rng() ** 2 * 220),
          size: 4000 + Math.floor(rng() ** 2 * 180000),
          compact: rng() < 0.035,
          auto: rng() < 0.7,
          agent: claude && rng() < 0.09 ? (rng() < 0.6 ? 'Explore' : 'Review') : null,
          tokens: Math.floor(rng() * 20000),
          nested: rng() < 0.12,
        };
      });
      Object.assign(d, summarize(rows));
      project.push(...rows);
    }
    Object.assign(p, summarize(project, true));
    all.push(...project);
  }
  for (const [provider, total] of Object.entries(data.totals.by_provider)) {
    Object.assign(total, summarize(all.filter((r) => r.claude === (provider === 'claude'))));
  }
  Object.assign(data.totals, summarize(all));
  return { ...data, files: true, context: true, latency: true, agents: true };
}
