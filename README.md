# meter

[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/danielsich/meter)
[![Deploy](https://github.com/danielsich/meter/actions/workflows/deploy.yml/badge.svg)](https://github.com/danielsich/meter/actions/workflows/deploy.yml)
[![Live](https://img.shields.io/badge/live-meter.danielsich.com-blue)](https://meter.danielsich.com)

A static dashboard for the [clockwork CLI](https://github.com/danielsich/clockwork).
The Skyline edition maps coding activity to a three-dimensional city in the browser.
Generate the data with Clockwork 0.6.0 or later.

```bash
clockwork both export --all > clockwork-data.json
```

Choose **Open export** or drop the file on the page. The built-in example uses
synthetic projects. Filters apply to the activity charts across all six dashboard pages.
GitHub Actions deploys the compiled site to GitHub Pages. This repository does
not contain the clockwork CLI itself.

## Sample-only by design

The public site contains synthetic data. On each build,
`scripts/prepare-data.mjs` generates a valid `clockwork/v3` sample with synthetic
token, model, tool, and skill usage
(`provider: "sample"`) relative to the build date. This keeps the streaks and
activity calendar current without bundling real activity data. The sample
includes two assistants across four fictional projects with varied session times. You can explore
the sample and its filters. Open your own export to enable **Play recap**.

You can still view your own export in the browser. See
[Load your own export](#load-your-own-export). The browser reads the file locally
and never uploads it. The deployed site has no way to publish personal data.

> **Never commit `data/clockwork-data.json`.** It is git-ignored, and CI fails the
> deploy if it is ever checked in, so personal data cannot reach GitHub Pages.

## Features

- **Inside this export** lists the seven optional Clockwork reports and
  their CLI flags. It checks the full export for report data, including
  measured zeros. Select an available report to view it with the current
  filters. A comparison marks reports present in only one file.
- Expanding a project keeps the selection in memory. **Copy link** explicitly
  includes the project ID in the URL fragment. Opening the link requires
  the matching data and removes the identifier from the address bar once found.

- **Skyline** opens with one lot per project. Height uses the Projects
  totals for the current date, assistant and minimum session filters.
  **Both** combines Claude Code and Codex. The selected lot shows each
  assistant’s contribution. Amber windows represent Claude and blue windows
  represent Codex. Switch to **Daily** for one lot per project, assistant
  and UTC day when daily records are available.
  Choose time, prompts, tokens, tool calls or file edits. **Linear** scales
  heights proportionally to the highest value. **Log** uses log(1 + value)
  to bring smaller totals into view. Both keep the same rankings and raw
  values. The tallest building represents 100 stories. The story count is
  rounded to the nearest whole floor after scaling. Positive values below
  one story (1% of the maximum on Linear) become selectable pocket parks
  with trees and reflecting pools. In orbit view, buildings have a six-pixel
  minimum so the first floor stays visible. Window colors reflect the raw
  shares on both scales. A dash indicates missing assistant data.
  Roof details and street lights are decorative. The map shows up to 192
  positive measurements, highest first. All records still count in the totals.
  Drag sideways to rotate or up and down to tilt. Scroll or pinch over the
  skyline to zoom (55% to 400%). Shift-drag or move two fingers together to
  pan when zoomed in. Select a lot to inspect its numbers. The camera
  buttons and +/− keys zoom in on the selected tower. With the city focused,
  use the arrow keys to step through ranks or Shift+arrows to rotate and tilt.
  Home or Escape resets the view, End selects the last lot and Enter opens
  the matching project. You can also click the selected project name.
  Choose **Fly** to explore the same lots in perspective with WebGL 2.
  **Play tour** follows a street through the city. Pause and resume the
  tour or take over at any time. Use WASD to move, Q/E to descend or rise,
  Shift to move faster and the arrow keys or a drag to look around.
  On touchscreens, use the joystick and altitude buttons. Click or tap a
  lot to inspect it, or press F to select the lot at the crosshair. Home
  resets the flight. Escape returns to orbit with the last selection.
- **Anatomy** maps the original export to 13 layers. Select a layer in
  the tower or the size bar to jump to its JSON excerpt and charts. On
  phones, swipe through the layers. Each floor has a fixed base height
  plus extra height proportional to the square root of the compact JSON
  byte count. Dashed outlines mark missing layers.
  Point to a field or use arrow keys on a chart
  to inspect its data. The privacy lens highlights identifying details
  and activity patterns. It leaves values visible, so check the page
  before sharing screenshots. Filters affect activity charts. Layer sizes,
  excerpts and privacy findings always describe the full original file.
  When comparing uploads, choose which file to inspect within Anatomy.
- **Reports** groups ten core views and five optional views by subject.
  It follows the main date, assistant and session filters. When comparing two files, select either file or both.
  The sample includes both activity and human prompt timestamps.
- **Multitrack** opens on the busiest local day by record count. Use the
  calendar to jump to the latest or busiest day. The arrows skip inactive
  days. Play or
  scrub the day and adjust the idle gap to regroup records on each track.
  This control only affects the replay. The sum of track spans can exceed
  elapsed time. Overlap counts time covered by two or more spans once.
  Single records have zero span, even when Clockwork credits a minute.
- **Autonomy** counts other records after each human prompt on the same
  project and assistant, ending at the next prompt or idle break. The
  **Look, no hands** recap card uses the longest run by record count.
  Other records include tool results. The gaps cannot establish how long
  the assistant was working. For records tied to the second, human prompts
  come first. Both timestamp arrays require a raw Clockwork 0.4+ export.
- **Switches** follows consecutive prompts within the idle threshold on
  the same local day. **Tool network** connects projects to tools by calls.
  Pick either end of a ribbon to filter. Both diagrams show the strongest
  12 links and list every matching link below. Cross-assistant projects
  match by path. Anonymized exports keep the tracks separate.
- **Fingerprint** compares assistants or date ranges and saves a radar
  chart as PNG. **Then vs. now** compares the first and last 30 active
  days, shortening both groups equally for smaller histories. Custom dates
  use UTC. Night prompts use local time from 23:00 to 05:00.
- **Token anatomy** shows token mix, model share, cache reuse, tokens per
  prompt and Codex reasoning share. Uncheck cache reads to inspect smaller
  categories. Cache reuse and reasoning share open with a close-up scale.
  Choose **0–100%** for the full range. Gaps indicate missing measurements.
  **Project lifecycles** and **Skill evolution** expand to show
  leading tools, model changes, skill initiators and co-use by project-day.
  Daily usage cannot be attributed to individual sessions. Select All under
  Sessions for these details.
- **Prompt clock** plots prompts in local time as a vinyl record, daily
  spiral, assistant rings, constellation or weekday rings. Save PNG exports
  the chosen artwork without project names.
- **File edits**, **Context**, **Latency** and **Subagents** appear when the
  corresponding report is included. They open on **All projects** with a
  ranked comparison. Choose a project from the list or search the menu to
  narrow the report to a project or assistant. Inspect recorded UTC days
  with the pointer, touch or arrow keys. A single day gets a summary.
  File edits group changes by extension, including on anonymized exports.
  File lists require All time. Shell edits may be missing. Window utilization is
  available for Codex and subagent counts by type for Claude. These reports
  describe aggregate activity and do not contain individual turns or parent
  links between agents.
- **Tool retries** shows when Claude immediately called the same tool
  after a flagged error, including declined calls. Select a track or tool
  to see daily counts and the share of reported calls that were retries.
  A retry can follow an error from a previous day. Codex reports neither
  errors nor retries and is excluded from the share.
- Expand a project to sort days by edits, lines added or deleted, retries,
  context, compactions, response times or Claude subagent activity. A dash
  means the source did not report that measurement for the day.
- **Play recap** turns the filtered export into up to 35 illustrated cards.
  Clockwork 0.6 adds cards for recorded edits, context, response times,
  subagents and retries. They omit file paths and custom agent names.
  With Clockwork 0.5.0, **Behind the mixing desk** shows the four leading tools
  and peak call day. **Your signature skill** stamps the most-used skill’s first
  and last dates on a ticket. **Who hit play?** splits skill uses by initiator.
  Open the track counter to pick a chapter by name. Available chapters depend
  on the export detail and filters. The fastest hour uses a rolling 60-minute
  window. Last call looks for local session endings from 11 pm to 5 am.
  Daily summaries use UTC.
- **Overdub** counts time with at least two project or assistant tracks running
  at once. **Call and response** compares tool calls with prompts, with a peak
  day calculated across projects. **The medley** follows project switches on
  the day with the most distinct projects. **Gold record** finds the latest
  prompt milestone in the selected range.
- **Lineup change** finds the most recent switch in token leader between
  consecutive Monday-based weeks. **Who plays where** shows where each
  assistant has its largest share of project time. **New in the set** checks
  first use against the available export history and ranks skills by days used.
  **Remastered** compares the latest 30 days with the previous 30 when enough
  history is available. Assistant and session filters apply to both windows.
- **Hear your mix** plays up to 32 calendar days ending on the last day with
  logged time. Each day is a beat, with rests for days off and louder notes
  for longer days. The eight busiest projects per day get voices. Web Audio
  runs locally and starts only when you press the button.
- **Your cassette & persona** closes the recap. The label turns local prompt
  hours (or session starts) into seven ribbons, Monday through Sunday.
  Tap either side, swipe, use the arrow keys or jump to a progress segment.
  The final persona omits project names. Choose **Tracklist** to reveal the top
  five projects by time. **Save PNG** saves only the current side.
- Tempo measures prompts per logged hour. The longest session uses local
  clock times. A breakout compares the first and last thirds of the active
  date span in UTC. Each window needs at least two active days and an hour
  of work, and the winning project's share must rise by at least 20 percentage points.

- Activity defaults to the last 12 weeks. Use its timeframe selector to change
  streaks, active days, the calendar, hourly prompts and session rhythm together.
  The main date filter also sets Activity’s timeframe. Changing it inside
  Activity leaves the rest of the dashboard, recap and PNG export unchanged.
  Assistant and session filters still apply.
- Projects share one time scale and are sorted by time logged. **Export PNG**
  saves the visible project rows with the date, assistant and minimum session
  filters, including both sides of a comparison.
- **Tool calls** shows call share and flagged errors. Codex errors are unknown,
  so combined error counts cover Claude only. **Skill uses** separates your
  requests from Claude and estimated automatic Codex uses. Expand a skill for
  first and last use in UTC. Both views follow date and assistant filters and
  appear inside project rows. Set Sessions to All to see them, since Clockwork
  reports this data by day and omits it from individual sessions.
- **Token usage** shows a **Trend** line for each model or provider. Switch
  to **Share** for a donut chart of the same range or pinned period. The list
  ranks models or providers by the displayed token count. Select a name to
  highlight it. Use **Linear** to compare token counts or **Log** to compare ratios.
  Log uses a separate zero baseline so lines stay connected through idle periods.
- Drag across the chart to zoom, or pin a point and choose **Zoom to week**.
  Move or resize the window below the chart to explore other dates. **All**
  restores the dashboard’s selected range. Up to 31 days, each point represents
  one UTC day. Longer ranges use weeks starting on Monday. Arrow keys move the
  cursor or a focused range handle. Escape clears a pinned point, then resets zoom.
  Tokens without a model label appear as **Unattributed** when other labels exist.
- Open any project row with a mouse or keyboard to see its stats, daily chart,
  and hourly activity.
- The hourly prompt chart and session rhythm use local time. The calendar uses UTC. The hourly chart needs a `--detail raw`
  export, which is clockwork's default. Lighter exports show a short explanation.
- Load any `clockwork/v1`, `clockwork/v2`, or `clockwork/v3` file with the file picker or by dragging it onto the
  page. The file stays in your browser.

The orbit view uses an orthographic 3D projection on Canvas, including on devices
without WebGL. Charts use CSS, Canvas and inline SVG. Scrub the timeline with a
pointer or the arrow keys to read a UTC date and duration. Missing data can
hide optional views or show a note explaining what to export.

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
├─ index.html                # Vite entry
├─ vite.config.ts            # base: '/', build-time CSP injection
├─ tsconfig.json             # strict vanilla-ts
├─ package.json
├─ public/
│  ├─ privacy.html           # GDPR Art. 13 privacy notice
│  ├─ imprint.html           # § 18(1) MStV / § 5 DDG imprint
│  ├─ licenses.html          # self-hosted font licences
│  ├─ fonts/                 # self-hosted Space Grotesk + JetBrains Mono
│  └─ clockwork-data.json    # generated sample, written by prepare-data at build (git-ignored)
├─ src/
│  ├─ main.ts                # data loading, filters, and UI coordination
│  ├─ anatomy-view.ts        # file inspection, layer navigation and privacy lens
│  ├─ anatomy.ts             # compact JSON layer sizes
│  ├─ flight.ts              # flight path, collision checks and lot selection
│  ├─ flight-view.ts         # full-window controls and mini-map
│  ├─ flight-renderer.ts     # WebGL 2 mesh and shaders (flight.vert and flight.frag)
│  ├─ skyline-data.ts        # tower metrics, rank and plot layout
│  ├─ skyline-scene.ts       # orthographic projection and hit testing
│  ├─ skyline.ts             # city controls, inspector and camera
│  ├─ city.css               # skyline layout and dashboard navigation
│  ├─ explore.ts             # workflow view selection and availability
│  ├─ explore-data.ts        # track intervals, transitions and metrics
│  ├─ explore-events.ts      # day replay, prompt gaps and ribbon diagrams
│  ├─ explore-history.ts     # token, project and skill timelines
│  ├─ explore-reports.ts     # file, context, latency and agent reports
│  ├─ explore-controls.ts    # searchable menus and local replay calendar
│  ├─ explore-trend.ts       # interactive UTC charts and scale calculations
│  ├─ explore-art.ts         # prompt posters and period comparisons
│  ├─ charts.ts              # activity and per-day chart rendering
│  ├─ projects.ts            # project rows, drill-downs, and deep-links
│  ├─ display.ts             # number, date, duration, and scale helpers
│  ├─ export-png.ts          # canvas-based PNG export
│  ├─ stats.ts               # streaks, ranges, aggregation
│  ├─ styles.css             # dark-mode styling
│  └─ clockwork.ts           # ClockworkExport / ClockworkProject types
├─ scripts/prepare-data.mjs  # generates the synthetic sample into public/
└─ .github/workflows/deploy.yml
```
