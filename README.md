# MEDS-DEV Website

A leaderboard website for the [MEDS-DEV](https://github.com/Medical-Event-Data-Standard/MEDS-DEV) benchmark,
including results submitted from [Ask-MEDS](https://github.com/McDermottHealthAI/Ask-MEDS). It is a static
Vite + React + TypeScript site in [`web/`](web/), deployed to GitHub Pages. It reads MEDS-DEV's published data
in the browser, so new results appear without rebuilding the site.

## How results get here

````text
Ask-MEDS "Submit to the MEDS-DEV leaderboard"     anyone else
        │  (opens a prefilled issue)                  │
        ▼                                             ▼
  MEDS-DEV issue, label `result-submission`, title "[Result Submission] …", ```json``` block
        │                                             │
        │  upload_benchmark_result.yaml               └──► shown here as PENDING while the issue is open
        ▼                                                  (GitHub REST API, read in the browser)
  _results/<issue>/result.json  ──aggregate──►  _web/results/all_results.json
                                                       │
                                                       └──► shown here as ACCEPTED

  web/local-results/*.json (dev server) or files dropped on the page ──► shown here as LOCAL
````

| Source   | Where it is read from                                                                          | Badge     |
| -------- | ---------------------------------------------------------------------------------------------- | --------- |
| accepted | `raw.githubusercontent.com/Medical-Event-Data-Standard/MEDS-DEV/_web/results/all_results.json` | none      |
| pending  | `api.github.com/repos/Medical-Event-Data-Standard/MEDS-DEV/issues?labels=result-submission`    | `pending` |
| local    | `web/local-results/*.json` (dev server only), or JSON files dropped onto the page              | `local`   |

The entity registry (`_web/entities/{datasets,tasks,models}.json`) is loaded too, to flag names that MEDS-DEV
does not register. MEDS-DEV accepts such results, because it only checks names for results made with its
current release.

- **Ask-MEDS results** are recognized by `version: "unearth-ai-…"` or `model: "meds_tab/medsboost"` and get an
    `Ask-MEDS` badge.
- **Demo datasets** (`MIMIC-IV-demo`, …) get their own tab, so they are never ranked against the full dataset.
- **Pending and local results** get their own leaderboard rows (`model [pending]`), so they never mix with an
    accepted model's score.
- **Ranking:** each task is ranked separately, with ties sharing a rank. The leaderboard is ordered by mean
    rank. A task where a model has no result, or only `NaN`, counts as last place on that task.

## Quick start

You need Node.js 20.19+ or 22.12+.

```bash
cd web
npm install
npm run dev   # http://localhost:5173
npm test      # unit tests (vitest)
npm run build # typecheck + production build into web/dist
```

## Debugging

- **Status bar.** Each data source has a pill showing its state (✓ ok, ⚠ loaded with warnings, ✕ failed), its
    row count and its load time. A failing source never blocks the others.
- **Debug panel.** Press `d` or click *Debug*. It shows:
    - the exact URL each source was loaded from, plus any errors and warnings;
    - submission issues that could not be read, and why;
    - rows with validation problems, and names MEDS-DEV does not register;
    - the resolved configuration;
    - *Copy diagnostics*, which copies all of the above as JSON for a bug report.
- **Result drawer.** Click any heatmap cell or table row. It shows where the result came from (issue, file,
    `_results/<issue>/result.json`), all of its metrics, any problems, and the raw JSON.
- **Browser console.** `__MEDS_DEV__` holds the config, every loaded row (`__MEDS_DEV__.data.rows`), the
    current matrix and `reload()`. The pure helpers are under `__MEDS_DEV__.normalize` and
    `__MEDS_DEV__.leaderboard`. Source maps ship with the build.
- **URL parameters.** These point the page at other data. The view state (dataset, metric, weighting, sources)
    is also kept in the URL, so a link reproduces exactly what you see.

| Parameter            | Effect                                                                     |
| -------------------- | -------------------------------------------------------------------------- |
| `?data=fixtures`     | offline sample data from `web/src/fixtures/` (pending/local are synthetic) |
| `?ref=<branch>`      | read results and entities from another MEDS-DEV branch than `_web`         |
| `?repo=<owner/name>` | read from a fork of MEDS-DEV                                               |
| `?results=<url>`     | load `all_results.json` from any URL                                       |
| `?issues=<url>`      | load the pending-issue list from any URL                                   |
| `?pending=0`         | skip the GitHub API (unauthenticated limit: 60 requests/hour per IP)       |
| `?debug=1`           | open the debug panel on load                                               |

- **Preview an Ask-MEDS result before submitting it.** Put the result JSON shown by Ask-MEDS into
    `web/local-results/` while `npm run dev` runs; the page reloads when a file is saved there. On the deployed
    site, drag the file onto the page instead (it is kept in that browser's localStorage until cleared in the
    debug panel). See [`web/local-results/README.md`](web/local-results/README.md).

## Code layout

```text
web/
├── localResultsPlugin.ts   dev-server endpoint /__local-results.json for web/local-results/
├── vite.config.ts          BASE_PATH (GitHub Pages), build info (commit SHA) for the footer and debug panel
├── local-results/          your local result files (git-ignored) + examples/
└── src/
    ├── data/               pure, unit-tested data layer
    │   ├── config.ts       URLs + query-string overrides
    │   ├── normalize.ts    raw JSON → ResultRow (validation, Ask-MEDS/demo detection, lenient NaN parsing)
    │   ├── sources.ts      loading accepted / pending / local / entity registry
    │   ├── leaderboard.ts  model × task matrix, per-task ranks, mean rank
    │   ├── fixtures.ts     offline data for ?data=fixtures and tests
    │   └── data.test.ts
    ├── components/         Leaderboard (heatmap), ResultsTable, ResultDrawer, DebugPanel, StatusBar, DropZone
    └── App.tsx
```

The Python package in `src/` is the lab template's scaffold. It is kept for data tooling, such as checking a
result JSON with MEDS-DEV's own rules, and keeps the Python CI and pre-commit setup working.

## Deployment

[`.github/workflows/deploy-pages.yaml`](.github/workflows/deploy-pages.yaml) builds and tests `web/` on every
pull request. On `main` it also deploys `web/dist` to GitHub Pages. One-time setup: in *Settings → Pages*, set
*Source* to *GitHub Actions*.

## Notes on the live data

- `_web/results/all_results.json` contains bare `NaN` values in 19 of its 32 results. They were written before
    MEDS-DEV sanitized them, and the aggregator keeps existing entries as they are. That is not valid JSON, so the
    site parses the file leniently: `NaN` and `Infinity` become `null`, as MEDS-DEV does itself. The *Accepted
    results* pill shows a warning when this happens.
- Three accepted results use the task `readmission/general_hospital/30d`, which is no longer in MEDS-DEV's task
    registry. They are shown with an `unregistered task` badge.

## Contributing

See [`CONTRIBUTORS.md`](CONTRIBUTORS.md).
