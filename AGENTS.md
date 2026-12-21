# AGENTS.md — meter

meter is a static 3D workbench for exports from the
[clockwork CLI](https://github.com/danielsich/clockwork) (`clockwork/v1`, `v2`,
`v3`). It is vanilla TypeScript + Vite with no UI framework. Runtime
dependencies are Three.js (lazy-loaded for the bench scene) and two
Fontsource font packages (Archivo, IBM Plex Mono) bundled by Vite. GitHub Actions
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
  self-hosted or bundled. Textures are painted on canvases at runtime; never
  load remote HDRIs, images or models.
- **Missing data degrades gracefully.** Every field newer than v1 is optional:
  tokens, `human_prompts`, tools, skills, and the 0.6 files/context/latency/agents
  reports. If an export lacks the data, put a *Not exported* tent card where
  the object would be and say which export flag would provide it. Unsupported schemas get a clear error, not a crash
  (`src/validate.ts`, `src/upload.ts`).
- **Use the right time basis.** Calendar and daily summaries use UTC. Punch
  holes and session IN/OUT times use local time. Copy that mentions a time
  should say which basis it uses.
- **The docket is the source of truth.** Every object needs an exact,
  accessible readout in `docket.ts`. The 3D scene is an enhancement and must
  never be the only place a figure appears.
- Legal pages (`public/privacy.html`, `imprint.html`, `licenses.html`) and
  `docs/compliance.md` make promises about data handling. If a change affects
  what is processed or bundled, flag that these pages need review. Update
  `licenses.html` when you add a bundled dependency or font.

## Code map

| Area | Files |
| --- | --- |
| Types, schema, normalization | `clockwork.ts`, `normalize.ts`, `validate.ts`, `upload.ts` |
| Filters, aggregation | `stats.ts`, `usage.ts`, `report-data.ts`, `display.ts` |
| Bench model (pure, tested) | `bench-data.ts` |
| Shell and readout | `main.ts`, `docket.ts`, `styles.css`, `index.html` |
| 3D bench (lazy chunk) | `bench/scene.ts`, `bench/objects.ts`, `bench/paint.ts` |

Tests sit next to their modules as `*.test.ts`. Put logic in pure, testable
modules such as `bench-data.ts`, `stats.ts` and `report-data.ts`, and keep DOM
and Three.js code out of them. The sample generator imports the same
aggregation code as the dashboard, so changes to aggregation also change the sample.

This repo has a graphify knowledge graph in `graphify-out/` (git-ignored). For
codebase questions, try `graphify query "<question>"` first. After code changes,
run `graphify update .` to refresh it.

## Visual identity

The theme is a **time-card workbench**: clockwork as a punch clock. The page
is a dim workshop; the export is laid out on a bench under one desk lamp.

- **Palette** (`src/styles.css` `:root`). Room and chrome: `--slate #1b2427`,
  `--steel #2e3538`. Paper: `--manila #e8d9ab`, `--manila-2`, ink `--ink #23262a`.
  Claude ink `--violet #5140b0`, Codex ink `--green #2f7a62`. Lamp
  `--lamp #ffd28a` (focus rings, highlights), `--red #a8322a` for errors and
  missing reports. The drawers are oiled wood with brass label holders.
  `bench/paint.ts` mirrors these in `INK`.
- **Type.** Archivo variable (`--sans`), expanded width and uppercase for
  object names and label plates, normal width for prose. IBM Plex Mono
  (`--mono`) for every number, date and printed card. Both are bundled from
  Fontsource.
- **Signature.** The lifted time card: the lamp shines through its punched
  holes onto a blank sheet, projecting the user's working week. Spend
  boldness there. Other objects stay quiet, laid out knolling-style.
- **Materials over decoration.** Paper, birch, walnut, brass, steel and kraft.
  New objects should come from the same office or workshop world and be
  built from simple geometry plus canvas-painted labels.
- Avoid generic AI-looking defaults: SaaS hero with gradient blobs and
  feature cards, cream-plus-serif-plus-terracotta, black-plus-acid-green,
  decorative 01/02/03 markers, fade-in-on-scroll, and "3D dashboard" floating
  bar charts.

## UI quality floor

- Responsive down to mobile.
- Visible `:focus-visible` states, and every interaction reachable by keyboard
  (arrow keys on scrubbers and range handles, Escape to clear or reset).
- Respect `prefers-reduced-motion` in both CSS and JS. `bench/scene.ts`
  checks it in `animate()`, so tweens jump to their end state. Use motion
  for one deliberate moment (camera move, lamp swing, card lift), not as
  ambient decoration. The render loop only draws when something changed.
- Watch selector specificity in `styles.css`, especially for padding and
  margin. Author `display` rules override the `hidden` attribute, so keep the
  global `[hidden] { display: none !important }`.
- Keyed tweens in `scene.ts` cancel older tweens on the same channel; use a
  key for anything that can be retriggered.

## Copy

- Write from the user's side, naming what they do: "Open export", "Turn card
  over", "Back to bench". Keep labels consistent across a flow.
- Be plain and specific, without marketing language. State the limits of the
  data honestly. For example, gaps between records can't establish how long
  the assistant was working.
- Error messages say what happened and how to fix it, often by naming the
  clockwork flag to add. Don't apologise.
- An empty state should tell the user what to do next, such as loading an
  export or re-exporting with `--all`.
