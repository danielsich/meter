import { sumTokenUsage } from '../src/stats.ts';
import { sumUsage } from '../src/usage.ts';
import { sampleReports } from './sample-reports.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'public');
const target = join(publicDir, 'clockwork-data.json');

const DAY_MS = 86_400_000;

/** Deterministic 0..1 PRNG so the sample is stable within a given build day. */
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

function dateStrUTC(ord) {
  const d = new Date(ord * DAY_MS);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

const SAMPLE_MODELS = [
  { model: 'claude-sonnet-4-6', share: 0.64, provider: 'claude' },
  { model: 'gpt-6-astra', share: 0.62, provider: 'codex' },
  { model: 'gpt-6-sol', share: 0.38, provider: 'codex' },
  { model: 'claude-opus-4-8', share: 0.36, provider: 'claude' },
];

/** Plausible daily model mix; cache dominates without flattening the UI. */
function sampleTokens(promptCount, rng, provider, age) {
  const responses = Math.max(1, Math.round(promptCount * (1.15 + rng() * 0.75)));
  let remaining = responses;
  const models = SAMPLE_MODELS.filter(m => m.provider === provider);
  const by_model = models.flatMap((spec, index) => {
    const count = index === models.length - 1
      ? remaining
      : Math.min(remaining, Math.max(1, Math.round(responses * (spec.share + (age - 40) / 160))));
    remaining -= count;
    if (count === 0) return [];
    const input = Math.round(count * (95 + rng() * 90));
    const output = Math.round(count * (620 + rng() * 880));
    const cache_read = Math.round(count * (36_000 + rng() * 34_000));
    const cache_write = spec.provider === 'claude'
      ? Math.round(count * (750 + rng() * 1_650))
      : 0;
    const reasoning = spec.provider === 'codex'
      ? Math.round(output * (0.25 + rng() * 0.2))
      : 0;
    return [{
      model: spec.model,
      responses: count,
      input,
      output,
      cache_read,
      cache_write,
      reasoning,
      total: input + output + cache_read + cache_write,
    }];
  }).sort((a, b) => b.total - a.total);
  return sumTokenUsage(by_model.map((model) => ({ ...model, by_model: [model] })));
}

function sampleUsage(rng, prompts, sessions, provider) {
  const weights = provider === 'claude'
    ? { Bash: 2.4, Read: 1.8, Edit: 1.3, Grep: .9, Write: .45, Glob: .35 }
    : { exec: 4.2, apply_patch: 1.3, web_search: .45 };
  const by_tool = Object.entries(weights).map(([tool, weight]) => {
    const calls = Math.floor(prompts * weight * rng());
    const errors = provider === 'codex' ? null : Math.floor(rng() * (calls * .08 + 1));
    const retries = errors === null ? null : Math.min(Math.max(0,calls-1), Math.round(errors*.62));
    return { tool, calls, errors, retries };
  }).filter(row => row.calls).sort((a, b) => b.calls - a.calls);
  const by_skill = ['code-review', 'frontend-design', 'graphify', 'pdf', 'spreadsheets', 'humanizer']
    .map((skill, i) => {
      const uses = Math.floor(rng() * prompts / (4 + i * 2));
      const by_user = Math.floor(rng() * (uses + 1));
      const first = sessions[0].start + Math.floor(rng() * sessions[0].minutes * 30);
      const last = uses > 1 ? sessions.at(-1).end - 30 : first;
      return { skill, uses, by_user, ['by_' + provider]: uses - by_user, first, last };
    }).filter(row => row.uses).sort((a, b) => b.uses - a.uses);
  return {
    tools: {
      calls: by_tool.reduce((n, row) => n + row.calls, 0),
      retries: by_tool.some(row => row.retries !== null)
        ? by_tool.reduce((n, row) => n + (row.retries ?? 0), 0) : null,
      errors: by_tool.some(row => row.errors !== null)
        ? by_tool.reduce((n, row) => n + (row.errors ?? 0), 0) : null,
      by_tool,
    },
    skills: { uses: by_skill.reduce((n, row) => n + row.uses, 0), by_skill },
  };
}

function sampleProject(name, provider, today, seed, frequency, tail) {
  const rng = makeRng(seed);
  const daily = [], sessions = [], prompts = [], human_prompts = [];
  const activityRng = makeRng(seed + 500);
  for (let k = 79; k >= 0; k--) {
    const day = today - k;
    const weekday = new Date(day * DAY_MS).getUTCDay();
    const chance = frequency * (weekday === 0 || weekday === 6 ? .42 : 1);
    if (k >= tail && (k % 17 === 9 || rng() > chance)) continue;

    // Pick distinct time windows and jitter the start inside each window.
    const windows = [7, 10, 13, 16, 20].filter(() => rng() < .39);
    if (!windows.length) windows.push(9 + Math.floor(rng() * 10));
    const blocks = windows.map(hour => {
      const start = day * 86400 + hour * 3600 + Math.floor(rng() * 90) * 60;
      const minutes = 3 + Math.floor(85 * rng() ** 1.65);
      const count = Math.max(1, Math.round(minutes / (3 + rng() * 6)));
      const end = start + minutes * 60;
      const people = [start];
      for (let i = 1; i < count; i++) people.push(start + Math.floor(rng() * minutes * 60));
      const records = [...people, end];
      for (let t = start + 40; t < end; t += 20 + Math.floor(activityRng() * 105)) records.push(t);
      human_prompts.push(...people);
      prompts.push(...records);
      return { start, end, minutes, prompts: records.length, human_prompts: count };
    });
    sessions.push(...blocks);
    const minutes = blocks.reduce((sum, s) => sum + s.minutes, 0);
    const count = blocks.reduce((sum, s) => sum + s.human_prompts, 0);
    daily.push({
      date: dateStrUTC(day), minutes, prompts: blocks.reduce((n,s) => n + s.prompts, 0), human_prompts: count,
      tokens: sampleTokens(count, rng, provider, k),
      ...sampleUsage(rng, count, blocks, provider),
    });
  }

  return {
    id: provider + '-' + name, name, provider, path: '/demo/' + name,
    totals: {
      minutes: daily.reduce((sum, d) => sum + d.minutes, 0),
      prompts: prompts.length, human_prompts: human_prompts.length, sessions: sessions.length, active_days: daily.length,
      first: sessions[0].start, last: sessions.at(-1).end,
    },
    tokens: sumTokenUsage(daily.map(day => day.tokens)),
    ...sumUsage(daily),
    daily, sessions, prompts: prompts.sort((a, b) => a - b),
    human_prompts: human_prompts.sort((a, b) => a - b),
  };
}

function totals(projects) {
  return {
    projects: projects.length,
    minutes: projects.reduce((s, p) => s + p.totals.minutes, 0),
    prompts: projects.reduce((s, p) => s + p.totals.prompts, 0),
    human_prompts: projects.reduce((s, p) => s + p.totals.human_prompts, 0),
    sessions: projects.reduce((s, p) => s + p.totals.sessions, 0),
    tokens: sumTokenUsage(projects.map(p => p.tokens)),
    ...sumUsage(projects),
  };
}

/**
 * A shape-valid, feature-complete clockwork/v3 export, generated relative to
 * the build date so streaks and the 12-week calendar always look current.
 * `provider: "sample"` keeps meter's "you're viewing sample data" state on.
 *
 * This is the ONLY data the deployed site ever ships. meter is a public career
 * showcase, so production data is synthetic by design — there is deliberately no
 * path to bundle a real clockwork export into the build. Visitors can still load
 * their own export in the browser (File API), which never leaves their device.
 */
function buildSample() {
  const now = new Date();
  const todayOrd = Math.floor(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / DAY_MS,
  );

  const projects = [
    sampleProject('fieldnotes-web', 'claude', todayOrd, 11, .65, 6),
    sampleProject('fieldnotes-web', 'codex', todayOrd, 17, .30, 2),
    sampleProject('tideline-api', 'claude', todayOrd, 29, .21, 0),
    sampleProject('tideline-api', 'codex', todayOrd, 37, .44, 3),
    sampleProject('prism-icons', 'claude', todayOrd, 47, .24, 0),
    sampleProject('relay-cli', 'codex', todayOrd, 53, .16, 1),
  ].sort((a, b) => b.totals.minutes - a.totals.minutes);
  const providers = ['claude', 'codex'];
  const by_provider = Object.fromEntries(providers.map(provider =>
    [provider, totals(projects.filter(p => p.provider === provider))]));

  return {
    schema: 'clockwork/v3',
    generated_at: now.toISOString(),
    provider: 'sample',
    detail: 'raw', idle_threshold_min: 30,
    providers,
    tokens: true,
    tools: true,
    skills: true,
    daily_tz: 'UTC',
    projects,
    totals: { ...totals(projects), by_provider },
  };
}

async function main() {
  await mkdir(publicDir, { recursive: true });
  await writeFile(target, `${JSON.stringify(sampleReports(buildSample(), makeRng(83)), null, 2)}\n`, 'utf8');
  console.log('[prepare-data] Wrote generated sample data to public/clockwork-data.json');
}

main().catch((err) => {
  console.error('[prepare-data] Failed:', err);
  process.exit(1);
});
