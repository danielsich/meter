# AGENTS.md — meter

meter is a static dashboard for exports from the
[clockwork CLI](https://github.com/danielsich/clockwork) (`clockwork/v1`, `v2`,
`v3`). It is vanilla TypeScript + Vite with no UI framework. The only runtime
dependency is Three.js, which is lazy-loaded for the cassette scene. GitHub Actions
deploys it to GitHub Pages at meter.danielsich.com. README.md is the source of
truth for features and the data contract. Keep it in sync when behaviour changes.

## Commands

Use Node.js 24, the same version as CI.

```bash
npm run dev      # prepare-data.mjs, then Vite at http://localhost:5173/
npm test         # node --test 'src/**/*.test.ts' (Node runs TS natively)
npm run build    # prepare-data.mjs, then tsc (strict, noEmit), then vite build
npm run preview  # serve dist/
```

CI (`.github/workflows/deploy.yml`) runs `npm ci`, then `npm test`, then `npm run build`
on every push to `main`. Before saying a change is done, run both `npm test` and
`npm run build`. `tsc` enforces `noUnusedLocals` and `noUnusedParameters`.

## Hard rules

- **Sample-only production.** The public site shows only synthetic data.
  `scripts/prepare-data.mjs` (with `scripts/sample-reports.mjs`) generates a
  `clockwork/v3` sample (`provider: "sample"`) into `public/clockwork-data.json`
  on every build. Never commit that file or `data/clockwork-data.json`. CI
  fails if the latter is tracked.
- **User exports never leave the browser.** Files the user loads are read
  with the File API and kept in memory. Don't add network calls, analytics,
  storage of export contents, or third-party origins. The build-time CSP in
  `vite.config.ts` restricts everything to `'self'`. Fonts and Three.js are
  self-hosted or bundled.
- **Missing data degrades gracefully.** Every field newer than v1 is optional:
  tokens, `human_prompts`, tools, skills, and the 0.6 files/context/latency/agents
  reports. If an export lacks the data, hide the view and say which
  export flag would provide it. Unsupported schemas get a clear error, not a crash
  (`src/validate.ts`, `src/upload.ts`).
- **Use the right time basis.** Calendar and daily summaries use UTC. Hourly
  prompts, session rhythm, prompt clock and "last call" use local time. Copy
  that mentions a time should say which basis it uses.
- **Shared PNGs and recap cards must not leak private data.** They omit file
  paths and custom agent names. The persona card hides project names unless
  the user reveals the tracklist.
- Legal pages (`public/privacy.html`, `imprint.html`, `licenses.html`) and
  `docs/compliance.md` make promises about data handling. If a change affects
  what is processed or bundled, flag that these pages need review. Update
  `licenses.html` when you add a bundled dependency or font.

## Code map

| Area | Files |
| --- | --- |
| Types, schema, normalization | `clockwork.ts`, `normalize.ts`, `validate.ts`, `upload.ts` |
| Filters, aggregation | `stats.ts`, `usage.ts`, `report-data.ts`, `display.ts` |
| Dashboard shell | `main.ts`, `styles.css`, `fonts.css` |
| Charts | `charts.ts`, `token-chart.ts`, `token-zoom.ts`, `usage-view.ts` |
| Projects | `projects.ts`, `project-rows.ts`, `export-png.ts` |
| Explore (15 views) | `explore.ts`, `explore-*.ts`, `explore.css` |
| Recap | `recap.ts`, `recap-insights.ts`, `recap-view.ts`, `recap-art.ts`, `recap-sound.ts` |
| Cassette | `cassette.ts`, `cassette-art.ts`, `cassette-scene.ts` (Three.js, WebGL 2, with a canvas fallback) |

Tests sit next to their modules as `*.test.ts`. Put logic in pure, testable
modules such as `*-data.ts`, `stats.ts` and `recap-insights.ts`, and keep DOM
rendering in the view modules. The sample generator imports the same
aggregation code as the dashboard, so changes to aggregation also change the sample.

This repo has a graphify knowledge graph in `graphify-out/` (git-ignored). For
codebase questions, try `graphify query "<question>"` first. After code changes,
run `graphify update .` to refresh it.

## Visual identity

The identity is already established, so extend it rather than replacing it. The
theme is a **measuring instrument and recording studio**. The dashboard is the
instrument casing, and the recap is a mixtape with tracks, sides, a tracklist
and a cassette.

- **Palette** (`src/styles.css` `:root`). Casing: `--ink #0d0f15`,
  `--panel #151821`, `--channel #202430`, `--line #2a2e3b`. Labels:
  `--paper #f3f5fc`, `--muted #a0a9bf`. The reading: `--accent #7f9fff` and
  `--accent-hi`. Secondary data in verdigris: `--patina #64b6a4`, `--model`,
  `--fresh`. Calendar and heatmap cells use the `--lvl-0…4` ramp. Use these
  tokens and don't add new hex values without a reason.
- **Type.** Space Grotesk (`--display`) for UI and headings. JetBrains Mono
  (`--mono`) for numbers, dates and data labels. Both are self-hosted in
  `public/fonts/`.
- **Signature.** The interactive recap and cassette is the bold element. The
  rest of the dashboard stays quiet, dense and readable.
- **Charts** are CSS and inline SVG, not a chart library. Each needs keyboard
  scrubbing and a text readout.
- Avoid generic AI-looking defaults: the SaaS hero with gradient blobs and
  feature cards, cream-plus-serif-plus-terracotta, black-plus-acid-green,
  decorative 01/02/03 markers, and fade-in-on-scroll on everything.

## UI quality floor

- Responsive down to mobile.
- Visible `:focus-visible` states, and every interaction reachable by keyboard
  (arrow keys on scrubbers and range handles, Escape to clear or reset).
- Respect `prefers-reduced-motion` in both CSS and JS. Existing code checks it
  in `recap-view.ts`, `cassette-scene.ts` and `token-chart.ts`. Use motion
  for one deliberate moment, not as ambient decoration.
- Watch selector specificity in `styles.css` and `explore.css`, especially for
  padding and margin.
- Audio (`recap-sound.ts`, Web Audio) starts only after an explicit click.

## Copy

- Write from the user's side, naming what they do: "Open export", "Play recap",
  "Save PNG". Keep labels consistent across a flow.
- Be plain and specific, without marketing language. State the limits of the
  data honestly. For example, gaps between records can't establish how long
  the assistant was working.
- Error messages say what happened and how to fix it, often by naming the
  clockwork flag to add. Don't apologise.
- An empty state should tell the user what to do next, such as loading an
  export or re-exporting with `--all`.
