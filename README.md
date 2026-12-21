# meter

[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/danielsich/meter)
[![Deploy](https://github.com/danielsich/meter/actions/workflows/deploy.yml/badge.svg)](https://github.com/danielsich/meter/actions/workflows/deploy.yml)
[![Live](https://img.shields.io/badge/live-meter.danielsich.com-blue)](https://meter.danielsich.com)

A static dashboard for the [clockwork CLI](https://github.com/danielsich/clockwork).
It displays clockwork exports in a Vite and TypeScript frontend.
GitHub Actions deploys the compiled site to GitHub Pages. This repository does
not contain the clockwork CLI itself.

## Sample-only by design

The public site contains synthetic data. On each build,
`scripts/prepare-data.mjs` generates a valid `clockwork/v3` sample with synthetic
token, model, tool, and skill usage
(`provider: "sample"`) relative to the build date. This keeps the streaks and
activity calendar current without bundling real activity data. The sample
includes two assistants across four fictional projects with varied session times. You can explore
the sample and its filters, then open your own export.

You can still view your own export in the browser. See
[Load your own export](#load-your-own-export). The browser reads the file locally
and never uploads it. The deployed site has no way to publish personal data.

> **Never commit `data/clockwork-data.json`.** It is git-ignored, and CI fails the
> deploy if it is ever checked in, so personal data cannot reach GitHub Pages.

## Features

meter shows a clockwork export as an **anatomy**: what the file contains and
what it says about the person who made it.

- **The core.** The file is drawn as a drilled core sample. Every layer is one
  kind of block: file header, grand totals, projects, tokens, tools, skills,
  files, context, latency, agents, days, sessions and raw timestamps. Each
  layer is as thick as the square root of the bytes it takes in compact JSON;
  the labels give the real size. Missing blocks show as hatched layers. On
  phones the core lies horizontally in a sticky strip. Click or tab to a layer
  to jump to it; arrow keys move between layers.
- **Layer by layer.** Scrolling drills from the header down to the
  timestamps. Each layer shows a real excerpt of the loaded file next to its
  chart. Point at a key in the excerpt or a legend entry and the matching
  marks light up while a one-line definition explains the field. Charts with
  many marks are scrubbable with the pointer or arrow keys and print a text
  readout.
- **Charts per block.** Schema, detail ladder and optional flags; totals split
  per assistant, and `prompts` versus `human_prompts`; projects with their
  paths; token mix, models and tokens per UTC day; tool calls with errors and
  retries (MCP servers are named); skill first-to-last spans and initiators;
  lines added and deleted per day and per file; context window use and
  compactions; turn and first-response percentiles; subagents by type and
  nesting depth; a UTC calendar; an actogram of sessions by local day; a
  weekday-by-hour punch card and a to-the-second view of the busiest day.
- **Privacy lens** (button or the U key). The page switches to "UV light":
  fields that can identify you (names, paths, tool, skill and agent names)
  glow pink, fields that reveal habits (timestamps, sessions, export time)
  glow blue. A findings list computed from the file says what each block
  exposes and what `--anonymize` does or does not change. Account names in
  home-folder paths are masked on screen.
- **Filters.** Choose Claude, Codex or both, and a date range (last 7, 30 or
  90 days of the export, or custom UTC dates). Charts follow the filters; the
  core and the excerpts always show the whole file. Percentiles, file lists
  and distinct counts cannot be rebuilt for a custom range and are hidden
  then.
- Daily rows use UTC. Sessions, the punch card and the busiest day use this
  browser's time zone, and the copy says which.
- If an export lacks a block, its layer is marked absent and names the
  clockwork flag or `--detail` level that adds it. Unsupported schemas and
  malformed or non-JSON files get an error that says how to fix it.

## Load your own export

You do not need to deploy anything to view your data. On either the local or
public site:

- Click **Open export** in the header and pick a file.
- Or drag a `.json` file anywhere onto the page.

The browser reads the file with the File API and does not upload it to a server
or GitHub. It replaces the current data for that tab. Select **Sample data** to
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

Replace `both` with `claude` or `codex` to export one provider. Check the
current card before sharing a PNG. Tool and skill names can identify private
workflows even in anonymized exports.

## Local development

Use Node.js 24 as in the deployment workflow. The sample generator imports
the same TypeScript aggregation code as the dashboard.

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
├─ index.html                # page shell: top bar, core column, log, footer
├─ vite.config.ts            # base: '/', build-time CSP injection
├─ tsconfig.json             # strict vanilla-ts
├─ package.json
├─ public/
│  ├─ privacy.html           # GDPR Art. 13 privacy notice
│  ├─ imprint.html           # § 18(1) MStV / § 5 DDG imprint
│  ├─ licenses.html          # font and Vite licences
│  ├─ fonts/                 # self-hosted JetBrains Mono (Archivo is bundled from npm)
│  └─ clockwork-data.json    # generated sample, written by prepare-data at build (git-ignored)
├─ src/
│  ├─ main.ts                # loading, filters, core ↔ log linking, privacy lens
│  ├─ anatomy.ts             # layer definitions and byte attribution per layer
│  ├─ exposure.ts            # privacy findings computed from the file
│  ├─ rhythm.ts              # calendar, actogram, punch card, ranges
│  ├─ json-view.ts           # escaped, key-tagged JSON excerpts
│  ├─ core.ts                # SVG drilled core (vertical and horizontal)
│  ├─ sections.ts            # one log section per layer
│  ├─ viz.ts                 # charts for every layer
│  ├─ glossary.ts            # one-line field definitions
│  ├─ stats.ts, usage.ts, report-data.ts, normalize.ts, validate.ts, upload.ts
│  ├─ display.ts             # number, date and duration formatting
│  ├─ styles.css, fonts.css
│  └─ clockwork.ts           # ClockworkExport / ClockworkProject types
├─ scripts/prepare-data.mjs  # generates the synthetic sample into public/
└─ .github/workflows/deploy.yml
```
