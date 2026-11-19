import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ClockworkExport } from './clockwork.ts';
import { hasHumanPrompts, normalizePrompts } from './normalize.ts';
import { structuralError } from './validate.ts';

function v04Export(): ClockworkExport {
  return {
    schema: 'clockwork/v3',
    generated_at: '2026-11-19T10:00:00+01:00',
    provider: 'both',
    providers: ['claude', 'codex'],
    detail: 'raw',
    projects: [
      {
        id: 'a1',
        provider: 'claude',
        name: 'meter',
        totals: { minutes: 60, prompts: 40, human_prompts: 5, sessions: 1, active_days: 1 },
        daily: [{ date: '2026-11-18', minutes: 60, prompts: 40, human_prompts: 5 }],
        sessions: [{ start: 1000, end: 4600, minutes: 60, prompts: 40, human_prompts: 5 }],
        prompts: [1000, 1100, 1200, 4600],
        human_prompts: [1000, 4600],
      },
    ],
    totals: {
      projects: 1,
      minutes: 60,
      prompts: 40,
      human_prompts: 5,
      sessions: 1,
      by_provider: {
        claude: { projects: 1, minutes: 60, prompts: 40, human_prompts: 5, sessions: 1 },
      },
    },
  };
}

test('a clockwork 0.4 export passes validation', () => {
  assert.equal(structuralError(v04Export()), null);
});

test('rejects a non-number human_prompts count', () => {
  const data = v04Export() as unknown as { totals: Record<string, unknown> };
  data.totals.human_prompts = '5';
  assert.match(structuralError(data) ?? '', /totals\.human_prompts/);
});

test('rejects a non-array raw human_prompts', () => {
  const data = v04Export() as unknown as { projects: Record<string, unknown>[] };
  data.projects[0].human_prompts = 3;
  assert.match(structuralError(data) ?? '', /"human_prompts" is not an array/);
});

test('swaps human_prompts into every prompts field', () => {
  const out = normalizePrompts(v04Export());
  const p = out.projects[0];
  assert.equal(p.totals.prompts, 5);
  assert.equal(p.daily?.[0].prompts, 5);
  assert.equal(p.sessions?.[0].prompts, 5);
  assert.deepEqual(p.prompts, [1000, 4600]);
  assert.equal(out.totals.prompts, 5);
  assert.equal(out.totals.by_provider?.claude.prompts, 5);
  assert.equal('human_prompts' in p, false);
  assert.equal('human_prompts' in p.totals, false);
});

test('does not mutate the input', () => {
  const input = v04Export();
  normalizePrompts(input);
  assert.equal(input.projects[0].totals.prompts, 40);
});

test('leaves an older bundle without human_prompts untouched', () => {
  const data = v04Export();
  const p = data.projects[0];
  delete p.totals.human_prompts;
  delete p.daily![0].human_prompts;
  delete p.sessions![0].human_prompts;
  delete p.human_prompts;
  delete data.totals.human_prompts;
  delete data.totals.by_provider!.claude.human_prompts;
  assert.equal(hasHumanPrompts(data), false);
  assert.equal(normalizePrompts(data), data);
});
