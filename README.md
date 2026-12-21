# meter

[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/danielsich/meter)
[![Deploy](https://github.com/danielsich/meter/actions/workflows/deploy.yml/badge.svg)](https://github.com/danielsich/meter/actions/workflows/deploy.yml)
[![Live](https://img.shields.io/badge/live-meter.danielsich.com-blue)](https://meter.danielsich.com)

A static survey map for the [clockwork CLI](https://github.com/danielsich/clockwork).
It turns a clockwork export into a 3D landscape you can turn, zoom and read,
built with Vite, TypeScript and Three.js.
GitHub Actions deploys the compiled site to GitHub Pages. This repository does
not contain the clockwork CLI itself.

## Sample-only by design

The public site contains synthetic data. On each build,
`scripts/prepare-data.mjs` generates a valid `clockwork/v3` sample with synthetic
token, model, tool, and skill usage
(`provider: "sample"`) relative to the build date. This keeps the streaks and
map current without bundling real activity data. The sample includes two
assistants across four fictional projects with varied session times. You can
explore the sample and its filters, then open your own export.

You can still view your own export in the browser. See
[Load your own export](#load-your-own-export). The browser reads the file locally
and never uploads it. The deployed site has no way to publish personal data.

> **Never commit `data/clockwork-data.json`.** It is git-ignored, and CI fails the
> deploy if it is ever checked in, so personal data cannot reach GitHub Pages.

## Features

meter draws the export as a **block diagram**, the cut-away landscape from a
geology textbook, read like a printed survey sheet.

- **Ridges** are project entries (one per project and assistant), largest at
  the back. Time runs west to east, one step per UTC day. Height follows the
  **Height** setting: time logged, prompts you sent, or tokens. Heights are
  smoothed between days so ridges read as terrain. Contour lines count in the
  chosen unit, with the interval in the map collar and every fifth line heavier.
  More than 16 project entries fold the smallest into one "Other projects" ridge.
- **Trails** run along each ridge, dashed in ochre for Claude and teal for Codex.
- **Strata** on the front cut face show each UTC day's tokens by model, most
  used model at the base. Deeper deposits mean more tokens (square root
  scale). Without per-model daily data they show token kinds instead.
- **Rivers** in the valleys widen with lines added and deleted (file edits).
  **Forest** grows denser with tool calls, and **scree** piles up where calls
  were flagged as errors. **Flags** stand on each skill's busiest cell, the most
  used named like places. **Settlements** show subagent spawns, up to three
  houses a day. **Fault lines** notch the crest on days with a context
  compaction. **Clouds** hang over days whose mean turn time was above the
  sheet's median. **Stakes** (off by default) mark sessions at their start,
  taller for longer sessions; select one to read its local and UTC times.
- **Light** falls from the visitor's busiest local prompt hour, read as a clock
  face. Without raw prompt times it falls from the north-west, as on printed
  relief maps.
- Select any spot, or focus the map and use the arrow keys, to read one project
  on one UTC day in the **Reading** panel: time, prompts, sessions started,
  tokens by kind and model, tools with errors and retries, skills by initiator,
  edits, context and compactions, turn times and subagents. With nothing
  selected it reads the whole sheet. A magenta survey pin marks the cell.
- Filter by assistant (combined exports only) and by UTC days: All, the last
  90, 30 or 7 days of the export, or a custom range. Ranges end on the export's
  last recorded day, not today.
- The **Key** explains every symbol and turns layers on and off. A block the
  export lacks is disabled with the clockwork option that adds it.
- The **Field book** below the map has every number as tables: export notes and
  which blocks are present, projects, a daily ledger, tokens per model, tools,
  skills, most edited files, context, latency, subagents, sessions and prompts
  by local hour. It is also the route to the data without WebGL or with a
  screen reader.
- **Save PNG** saves the current view with its date range and contour interval.
  Project and skill names are HTML labels and stay out of the image.
- Drag to turn, scroll or pinch to zoom, right-drag to pan. Keyboard: arrows
  move the cursor, Shift+arrows turn the view, + and − zoom, Home and End jump to
  the first and last day, Page Up and Page Down move a week, Escape clears.
- Daily figures use UTC days. Session times, first and last seen, skill
  first and last use and prompt hours use the visitor's local time zone, and
  the copy says which.
- The 3D scene (Three.js) loads lazily after the page renders. It needs WebGL 2;
  without it the map area says so and links to the field book. With
  `prefers-reduced-motion` the landscape appears without the rising animation
  and the camera moves without inertia.

## Load your own export

You do not need to deploy anything to view your data. On either the local or
public site:

- Click **Open export** in the header and pick a file.
- Or drag a `.json` file anywhere onto the page.

The browser reads the file with the File API and does not upload it to a server
or GitHub. It replaces the current data for that tab. Select **Back to sample** to
return to the built-in sample. If the file does not use a supported clockwork
schema, meter explains the problem instead of trying to render it.

Generate a full export with [Clockwork 0.6.0](https://github.com/danielsich/clockwork/releases/tag/v0.6.0) or later.

```bash
clockwork both export --all > clockwork-data.json
```

For Clockwork 0.5, replace `--all` with `--tokens --tools --skills`.
Version 0.6 also supports `--files`, `--context`, `--latency` and `--agents`.
Use `--anonymize` to replace file paths with hashes that retain extensions.
Review tool names, skill names and agent types before sharing an export.

Replace `both` with `claude` or `codex` to export one provider. Tool and skill
names can identify private workflows even in anonymized exports.

## Local development

Use Node.js 24 as in the deployment workflow. The sample generator imports
the same TypeScript aggregation code as the map.

```bash
npm install       # first run; also creates package-lock.json (commit it)
npm run dev       # Vite serves at http://localhost:5173/
```

The `dev` script runs `prepare-data.mjs` first, so the sample data is ready
before Vite starts.

Production preview (build, then serve `dist/` locally):

```bash
npm run build && npm run preview
```

## Deploy

Push to `main`, or run the **Deploy to GitHub Pages** workflow from the Actions
tab. GitHub Actions regenerates the sample data, builds the site, and deploys
`dist/` to Pages.

Enable Pages **before your first push**, or the first deploy fails:

> **Settings → Pages → Source → "GitHub Actions"**

## Data contract

The viewer renders exports matching schemas `clockwork/v1`, `clockwork/v2`, and
`clockwork/v3`. Token usage is opt-in in v3; exports without it keep every
existing view and show an instruction where model usage would appear. Any other
schema produces a clear error instead of a crash.

```jsonc
{
  "schema": "clockwork/v3",
  "generated_at": "2026-07-06T00:30:00+02:00",
  "provider": "both",                 // claude | codex | both | sample
  "tokens": true,                      // whether --tokens was used
  "tools": false,                      // optional since 0.5.0
  "skills": false,                     // optional since 0.5.0
  "files": false,                      // optional since 0.6.0
  "context": false,
  "latency": false,
  "agents": false,
  "projects": [
    {
      "id": "0ac6be84",
      "name": "project-1",            // display name
      "totals": { "minutes": 1234.76, "prompts": 1646, "sessions": 27, "active_days": 12 },
      "tokens": { "responses": 1800, "input": 31065, "output": 287747,
        "cache_read": 20753836, "cache_write": 579725, "reasoning": 0,
        "total": 21652373,
        "by_model": [{ "model": "claude-sonnet-4-6", "responses": 1800,
          "input": 31065, "output": 287747, "cache_read": 20753836,
          "cache_write": 579725, "reasoning": 0, "total": 21652373 }] }
    }
  ],
  "totals": { "projects": 1, "minutes": 1234.76, "prompts": 1646,
    "sessions": 27,
    "tokens": { "responses": 1800, "input": 31065, "output": 287747,
      "cache_read": 20753836, "cache_write": 579725, "reasoning": 0,
      "total": 21652373,
      "by_model": [{ "model": "claude-sonnet-4-6", "responses": 1800,
        "input": 31065, "output": 287747, "cache_read": 20753836,
        "cache_write": 579725, "reasoning": 0, "total": 21652373 }] } }
}
```

Projects are listed sorted by `totals.minutes` descending. Extra per-project
fields (`path`, `daily`, `sessions`, `prompts`) are optional and used by the
drill-downs when present.

clockwork 0.4 (still `clockwork/v3`) adds `human_prompts` beside every
`prompts` field, plus a raw `human_prompts[]` timestamp array, and redefines
`prompts` as every user-side record, tool results included. Every prompt count
and the hour-of-day heatmap use `human_prompts` when it's present and fall
back to `prompts` for older exports (`src/normalize.ts`). Normalization
retains the original raw activity timestamps separately for replay and
intervention counts. Both streams are filtered together.

Clockwork 0.5.0 adds optional `tools` and `skills` blocks to projects, days,
provider totals and grand totals. Tool errors can be null. Skill rows use
epoch seconds for `first` and `last`. Each flag works independently.

Clockwork 0.6.0 keeps `clockwork/v3`. Tool summaries and individual tool rows
add nullable `retries`. Context distinguishes automatic, manual and unknown
compactions. Meter uses the exported grand and assistant summaries when the
selection matches them. For custom date ranges it weights reported means
by their own observation counts. These means can be affected by rounding.
It leaves pooled percentiles and distinct file counts unavailable when
they cannot be reconstructed. Latency uses the turn's UTC start date.

## Project structure

```
meter/
├─ index.html                # page shell, symbol sprite, key/map/reading layout
├─ vite.config.ts            # base: '/', build-time CSP injection
├─ tsconfig.json             # strict vanilla-ts
├─ package.json
├─ public/
│  ├─ privacy.html           # GDPR Art. 13 privacy notice
│  ├─ imprint.html           # § 18(1) MStV / § 5 DDG imprint
│  ├─ licenses.html          # Three.js, Vite and font licences
│  ├─ fonts/                 # self-hosted JetBrains Mono
│  └─ clockwork-data.json    # generated sample, written by prepare-data at build (git-ignored)
├─ src/
│  ├─ main.ts                # loading, filters, key, keyboard and PNG export
│  ├─ survey.ts              # ridges × UTC days, cell summaries, heightfield, strata
│  ├─ blocks.ts              # which export blocks are present and the flag that adds each
│  ├─ readout.ts             # the Reading panel (cell, session, whole sheet)
│  ├─ fieldbook.ts           # the Field book tables
│  ├─ fmt.ts                 # number, duration and UTC/local date formatting
│  ├─ map/scene.ts           # Three.js block diagram (lazy-loaded)
│  ├─ map/palette.ts         # survey colours shared by scene and key
│  ├─ stats.ts               # filters, token sums, ranges
│  ├─ report-data.ts         # 0.6 files/context/latency/agents aggregation
│  ├─ usage.ts               # tool and skill aggregation
│  ├─ normalize.ts           # human_prompts normalization
│  ├─ validate.ts            # schema and shape validation, escaping
│  ├─ display.ts             # number and date helpers
│  ├─ styles.css             # survey sheet styling
│  └─ clockwork.ts           # ClockworkExport / ClockworkProject types
├─ scripts/prepare-data.mjs  # generates the synthetic sample into public/
└─ .github/workflows/deploy.yml
```
