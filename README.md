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
the sample and its filters. Open your own export to enable **Play recap**.

You can still view your own export in the browser. See
[Load your own export](#load-your-own-export). The browser reads the file locally
and never uploads it. The deployed site has no way to publish personal data.

> **Never commit `data/clockwork-data.json`.** It is git-ignored, and CI fails the
> deploy if it is ever checked in, so personal data cannot reach GitHub Pages.

## Features

- **Play recap** turns the filtered export into up to 29 illustrated cards.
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
- **Token usage** plots a line per model or provider. Select a name to highlight
  its line. Use **Linear** to compare token counts or **Log** to compare ratios.
  Zero counts appear as gaps on the log scale.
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

The charts use CSS and inline SVG. Scrub the timeline with a pointer or the
arrow keys to read a date and duration. The cassette uses a locally bundled,
lazy-loaded Three.js scene on WebGL 2 devices and a flat canvas preview elsewhere. If an export omits a field, meter hides the affected view and
explains what data it needs.

## Load your own export

You do not need to deploy anything to view your data. On either the local or
public site:

- Click **Open export** in the header and pick a file.
- Or drag a `.json` file anywhere onto the page.

The browser reads the file with the File API and does not upload it to a server
or GitHub. It replaces the current data for that tab. Select **Sample data** to
return to the built-in sample. If the file does not use a supported clockwork
schema, meter explains the problem instead of trying to render it.

Generate a full export with Clockwork 0.5.0 or later.

```bash
clockwork both export --tokens --tools --skills > clockwork-data.json
```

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
back to `prompts` for older exports (`src/normalize.ts`).

Clockwork 0.5.0 adds optional `tools` and `skills` blocks to projects, days,
provider totals and grand totals. Tool errors can be null. Skill rows use
epoch seconds for `first` and `last`. Each flag works independently.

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
│  ├─ licenses.html          # Three.js and font licences
│  ├─ fonts/                 # self-hosted Space Grotesk + JetBrains Mono
│  └─ clockwork-data.json    # generated sample, written by prepare-data at build (git-ignored)
├─ src/
│  ├─ main.ts                # data loading, filters, and UI coordination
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
