# meter

[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/danielsich/meter)
[![Deploy](https://github.com/danielsich/meter/actions/workflows/deploy.yml/badge.svg)](https://github.com/danielsich/meter/actions/workflows/deploy.yml)
[![Live](https://img.shields.io/badge/live-meter.danielsich.com-blue)](https://meter.danielsich.com)

A lamp-lit 3D workbench for the [clockwork CLI](https://github.com/danielsich/clockwork).
Every part of a clockwork export becomes an object you can pick up and read,
built with Vite, TypeScript and Three.js.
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

meter shows an export as a workbench in a dim room. A desk lamp lights the
bench, and each report sits on it as a physical object. Click an object, or
pick its drawer under the bench, and the camera moves in, the lamp swings
over and the **docket** on the right lists the exact figures. The docket
works on its own, so everything stays readable with the keyboard, with a
screen reader and without WebGL.

| Object | Export data | Notes |
| --- | --- | --- |
| **Time cards** in a wall rack | One card per project and assistant: time, prompts, sessions, active days, first and last activity | Holes are punched at the local weekday and hour of every prompt you sent, in three sizes. **Lift a card and the lamp shines through the holes**, projecting your working week onto a blank sheet on the blotter. Turn the card over (button, click or drag) for the IN/OUT log of recent sessions and a strip of minutes per UTC day. The rack holds the 12 busiest cards; the docket lists every project. |
| **Desk blotter** | Minutes per UTC day | A calendar stamped in four strengths (under 30 min, under 90, under 3 h, 3 h or more). A brass pin marks the day you scrub to in the docket. Streaks, busiest day and every active day are listed. |
| **Adding-machine rolls** | Tokens by model | Roll width follows each model's share. Selecting a roll unspools its tape with input, output, reasoning, cache read and cache write. Reasoning is counted inside output. |
| **Rubber stamps** | Tool calls, errors, retries | Handle height follows calls; red rubber marks tools with flagged errors. Codex reports neither errors nor retries. |
| **Brass tags** | Skill uses | Engraved with the use count; the docket splits uses by who started them and gives first and last use in UTC. |
| **Paper spike** | File edits | One note per file extension (All time only, since file lists are per project). Extensions survive `--anonymize`. |
| **Pressure gauge + basket** | Context size and compactions | Peak and mean needles, as a share of the window when the export reports one, otherwise in tokens. One crumpled sheet per compaction, up to 40. |
| **Stopwatch** | Turn and first-response times | Mean turn, p90 turn (or the longest) and mean first response. Percentiles only appear when one exported summary covers the selection. |
| **Dispatch envelopes** | Subagent spawns by type | Stack height follows spawns. Claude only. |

- **Filters.** Choose an assistant (both, Claude or Codex) and a date range:
  7, 30 or 90 days ending on the export's last day, all time, or custom
  UTC dates. Everything on the bench and in the docket follows them.
- **Missing reports.** When an export lacks a block, its object is replaced
  by a tent card stamped *Not exported* that names the flag to add, and the
  drawer and docket say the same.
- **Time basis.** Calendar days, streaks and daily figures use UTC, as
  Clockwork buckets them. Punch holes and session times use your local time
  zone, which the docket names.
- **Controls.** Drag to orbit, scroll or pinch to zoom, click an object.
  Arrow keys move through a docket list, Escape returns to the overview.
  **Text only** removes the 3D scene and frees the GPU.
- **Motion.** One camera move and lamp swing per selection. With
  `prefers-reduced-motion`, objects jump to place instead.
- The 3D scene is a lazy-loaded chunk. It only loads when WebGL 2 is available.
  All textures are drawn on canvases at runtime; nothing is fetched besides
  the site's own files.

## Load your own export

You do not need to deploy anything to view your data. On either the local or
public site:

- Click **Open export** in the header and pick a file.
- Or drag a `.json` file anywhere onto the page.

The browser reads the file with the File API and does not upload it to a server
or GitHub. It replaces the current data for that tab. Select **Use sample data** to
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

Replace `both` with `claude` or `codex` to export one provider. Check what the
bench shows before sharing your screen. Tool and skill names can identify
private workflows even in anonymized exports.

## Local development

Use Node.js 24 as in the deployment workflow. The sample generator imports
the same TypeScript aggregation code as the workbench.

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
├─ index.html                # page shell: rail, stage, drawers, docket
├─ vite.config.ts            # base: '/', build-time CSP injection
├─ tsconfig.json             # strict vanilla-ts
├─ package.json
├─ public/
│  ├─ privacy.html           # GDPR Art. 13 privacy notice
│  ├─ imprint.html           # § 18(1) MStV / § 5 DDG imprint
│  ├─ licenses.html          # Three.js, Vite and font licences
│  ├─ legal.css, fonts/      # styling and a self-hosted font for the legal pages
│  └─ clockwork-data.json    # generated sample, written by prepare-data at build (git-ignored)
├─ src/
│  ├─ main.ts                # loading, validation errors, filters, selection, lazy 3D start
│  ├─ docket.ts              # the readout for every object (plain HTML, no WebGL needed)
│  ├─ bench-data.ts          # pure model: filters, cards, punch grid, calendar, rolls, extensions
│  ├─ bench/scene.ts         # Three.js renderer, lamp, camera moves, picking, card flip
│  ├─ bench/objects.ts       # builders for every object on the bench
│  ├─ bench/paint.ts         # canvas painters for cards, blotter, labels, dials, tape
│  ├─ stats.ts, usage.ts, report-data.ts  # aggregation and filtering
│  ├─ clockwork.ts, normalize.ts, validate.ts, upload.ts  # types, prompts, schema checks
│  ├─ display.ts             # number, date and duration formatting
│  └─ styles.css             # rail, drawers, docket
├─ scripts/prepare-data.mjs  # generates the synthetic sample into public/
└─ .github/workflows/deploy.yml
```
