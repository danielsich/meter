# AGENTS.md — meter

meter is a static dashboard for exports from the
[clockwork CLI](https://github.com/danielsich/clockwork) (`clockwork/v1`, `v2`,
`v3`). It is vanilla TypeScript + Vite with no UI framework. The only runtime
dependency is the self-hosted Archivo variable font (@fontsource-variable/archivo). GitHub Actions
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
  `vite.config.ts` restricts everything to `'self'`. Fonts are self-hosted or bundled.
- **Missing data degrades gracefully.** Every field newer than v1 is optional:
  tokens, `human_prompts`, tools, skills, and the 0.6 files/context/latency/agents
  reports. If an export lacks the data, hide the view and say which
  export flag would provide it. Unsupported schemas get a clear error, not a crash
  (`src/validate.ts`, `src/upload.ts`).
- **Use the right time basis.** Calendar and daily summaries use UTC. Hourly
  prompts, session rhythm, prompt clock and "last call" use local time. Copy
  that mentions a time should say which basis it uses.
- **The privacy lens must stay honest.** `src/exposure.ts` describes what the
  loaded file exposes. Don't print account names from home-folder paths in
  full (use `mask`), and don't claim `--anonymize` removes anything it keeps
  (tool, skill and agent names, timestamps, ids).
- Legal pages (`public/privacy.html`, `imprint.html`, `licenses.html`) and
  `docs/compliance.md` make promises about data handling. If a change affects
  what is processed or bundled, flag that these pages need review. Update
  `licenses.html` when you add a bundled dependency or font.

## Code map

| Area | Files |
| --- | --- |
| Types, schema, normalization | `clockwork.ts`, `normalize.ts`, `validate.ts`, `upload.ts` |
| Filters, aggregation | `stats.ts`, `usage.ts`, `report-data.ts`, `rhythm.ts`, `display.ts` |
| Anatomy and privacy | `anatomy.ts` (byte attribution per layer), `exposure.ts` (findings), `glossary.ts` |
| Page shell | `main.ts`, `styles.css`, `fonts.css`, `index.html` |
| Core (signature) | `core.ts`, SVG strata, vertical and horizontal |
| Layer sections | `sections.ts` (scaffold and excerpts), `json-view.ts`, `viz.ts` (one chart set per layer) |

Tests sit next to their modules as `*.test.ts`. Put logic in pure, testable
modules such as `anatomy.ts`, `exposure.ts`, `rhythm.ts` and `stats.ts`, and keep DOM
rendering in the view modules. The sample generator imports the same
aggregation code as the dashboard, so changes to aggregation also change the sample.

This repo has a graphify knowledge graph in `graphify-out/` (git-ignored). For
codebase questions, try `graphify query "<question>"` first. After code changes,
run `graphify update .` to refresh it.

## Visual identity

The theme is **anatomy of an export**: the file is a drilled core sample on a
lab bench, and every layer of the core is one block of the JSON.

- **Palette** (`src/styles.css` `:root`). Bench `--bench #e3e6df`, cards
  `--paper #fbfcf8` / `--chalk #f6f7f2`, ink `--graphite #1e272b`, labels
  `--slate #55646a`, rules `--rule #c7cdc4`. Each layer has one mineral color
  (`mineral` in `core.ts`, exposed as `--min` on its section): malachite
  projects, azurite tokens, ochre tools, amethyst skills, jasper files and so
  on. Charts inside a section use only its mineral, tints of it and graphite.
  The first assistant is the solid tone, the second the light tint.
- **Privacy lens** swaps to UV light (`body.uv`): `--uv-bg #14112a`, identifying
  fields glow `--calcite #ff5fa2`, habit-revealing fields `--scheelite #8fd8ff`.
- **Type.** Archivo variable: wide (font-stretch 115 to 125%) and heavy for
  headings, normal width for UI, condensed uppercase for small labels.
  JetBrains Mono (`--mono`) for JSON, numbers and dates.
- **Signature.** The core. Strata are SVG cylinders with sediment grain; the
  active layer slides out. Keep the rest of the page quiet.
- **Motion.** One moment: the core is extracted layer by layer on load. The
  UV lens flickers once. Nothing else animates on scroll.
- **Charts** are hand-written SVG and HTML, not a chart library. Marks that
  answer to a key carry `data-k`; readable marks carry `data-tip` inside a
  `.scrub` so arrow keys and the readout work.
- Avoid generic AI-looking defaults: the SaaS hero with gradient blobs and
  feature cards, cream-plus-serif-plus-terracotta, black-plus-acid-green,
  decorative 01/02/03 markers, and fade-in-on-scroll on everything.

## UI quality floor

- Responsive down to mobile.
- Visible `:focus-visible` states, and every interaction reachable by keyboard
  (arrow keys on scrubbers and range handles, Escape to clear or reset).
- Respect `prefers-reduced-motion` in both CSS and JS. CSS disables the core
  extraction and UV flicker; `main.ts` uses instant scrolling. Use motion
  for one deliberate moment, not as ambient decoration.
- Watch selector specificity in `styles.css`, especially for
  padding and margin.

## Copy

- Write from the user's side, naming what they do: "Open export", "Sample data",
  "Privacy lens". Keep labels consistent across a flow.
- Be plain and specific, without marketing language. State the limits of the
  data honestly. For example, gaps between records can't establish how long
  the assistant was working.
- Error messages say what happened and how to fix it, often by naming the
  clockwork flag to add. Don't apologise.
- An empty state should tell the user what to do next, such as loading an
  export or re-exporting with `--all`.
