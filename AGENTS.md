# AGENTS.md — meter

meter is a static survey map for exports from the
[clockwork CLI](https://github.com/danielsich/clockwork) (`clockwork/v1`, `v2`,
`v3`). It is vanilla TypeScript + Vite with no UI framework. Runtime
dependencies are Three.js (lazy-loaded for the 3D block diagram) and three
Fontsource font packages that are bundled, not fetched. GitHub Actions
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
- **Use the right time basis.** Map columns, the daily ledger and every
  daily summary use UTC days. Session times, first/last seen, skill first/last
  use, prompt hours and the sun direction use local time. Copy that mentions a
  time should say which basis it uses.
- **Saved PNGs must not leak names.** Save PNG captures only the WebGL canvas
  plus date range and contour interval. Project, skill and date labels are
  HTML (CSS2DRenderer) and stay out of the image. Keep it that way.
- Legal pages (`public/privacy.html`, `imprint.html`, `licenses.html`) and
  `docs/compliance.md` make promises about data handling. If a change affects
  what is processed or bundled, flag that these pages need review. Update
  `licenses.html` when you add a bundled dependency or font.

## Code map

| Area | Files |
| --- | --- |
| Types, schema, normalization | `clockwork.ts`, `normalize.ts`, `validate.ts`, `upload.ts` |
| Filters, aggregation | `stats.ts`, `usage.ts`, `report-data.ts`, `display.ts` |
| Survey layout (pure) | `survey.ts` (ridges × UTC days, cell summaries, heightfield, strata), `blocks.ts` |
| Shell, controls, key | `main.ts`, `styles.css`, `index.html` (SVG symbol sprite) |
| Reading panel, field book | `readout.ts`, `fieldbook.ts`, `fmt.ts` |
| 3D block diagram | `map/scene.ts` (Three.js, WebGL 2, custom terrain shader, CSS2D labels), `map/palette.ts` |

Tests sit next to their modules as `*.test.ts`. Put logic in pure, testable
modules such as `survey.ts`, `blocks.ts` and `stats.ts`, and keep DOM and
Three.js code in the view modules. The sample generator imports the same
aggregation code as the map, so changes to aggregation also change the sample.

This repo has a graphify knowledge graph in `graphify-out/` (git-ignored). For
codebase questions, try `graphify query "<question>"` first. After code changes,
run `graphify update .` to refresh it.

## Visual identity

The theme is a **survey sheet**: the export drawn as a geologist's block
diagram and read like a printed topographic map. The page is the map sheet,
the left column its key, the right column the surveyor's reading, and the
tables below the field book.

- **Palette** (`src/styles.css` `:root`, mirrored in `src/map/palette.ts`).
  Map paper `--paper #e9ece6`, sheet `--sheet #f4f6f1`, ink `--ink #1e2521`
  with `--ink-2`/`--ink-3`. Contour brown `--contour #8b5e34`, water
  `--water #2e6ea6`, forest `--forest #3f5c3a`. Survey magenta
  `--survey #c0177a` is reserved for selection, focus and the survey pin.
  Assistants: `--claude #b07a2f` (ochre), `--codex #3f7484` (teal). Strata use
  the earth tones in `palette.strata`. Don't add new hex values without a reason.
- **Type.** Barlow Condensed (`--label`) for UI labels, buttons and headings,
  set like map lettering. Barlow (`--body`) for running text. Source Serif 4
  italic (`--feature`) for named features: project ridges, skills, titles,
  as hydrography and place names are set on maps. JetBrains Mono (`--mono`) for
  numbers and dates. All self-hosted (Fontsource bundles and `public/fonts/`).
- **Signature.** The cut-away block with token strata on its face. Everything
  else stays quiet: flat panels, ink rules, no shadows on UI.
- **Map vocabulary.** Each export block has one feature: ridges (projects,
  height by metric), trails (assistant), strata (tokens by model), rivers
  (file edits), forest (tool calls), scree (tool errors), flags (skills),
  settlements (subagents), fault lines (compactions), clouds (slow turns),
  stakes (sessions), light (busiest local hour). Add new data as a new
  feature with a key entry, a readout section and a field-book table.
- Avoid generic AI-looking defaults: neon wireframe terrain, glowing bars on
  black, the SaaS hero with gradient blobs and feature cards,
  cream-plus-serif-plus-terracotta, decorative 01/02/03 markers, and
  fade-in-on-scroll on everything.

## UI quality floor

- Responsive down to mobile.
- Visible `:focus-visible` states, and every interaction reachable by keyboard
  (arrow keys on scrubbers and range handles, Escape to clear or reset).
- Respect `prefers-reduced-motion` in both CSS and JS. `map/scene.ts` skips
  the rising landscape and camera inertia when it is set. Motion is one
  deliberate moment (the land rising, or morphing when Height changes), not
  ambient decoration.
- Every 3D feature must also be reachable as text: the Reading panel follows
  the keyboard cursor, and the field book works without WebGL.
- Watch selector specificity in `styles.css`, especially for padding and margin.
- There is no audio. If any is added, it starts only after an explicit click.

## Copy

- Write from the user's side, naming what they do: "Open export", "Back to
  sample", "Save PNG", "Reset view". Keep labels consistent across a flow.
- Be plain and specific, without marketing language. State the limits of the
  data honestly. For example, gaps between records can't establish how long
  the assistant was working.
- Error messages say what happened and how to fix it, often by naming the
  clockwork flag to add. Don't apologise.
- An empty state should tell the user what to do next, such as loading an
  export or re-exporting with `--all`.
