# MEDS-DEV Website

A leaderboard website for the [MEDS-DEV](https://github.com/Medical-Event-Data-Standard/MEDS-DEV) benchmark,
including results submitted from [Ask-MEDS](https://github.com/McDermottHealthAI/Ask-MEDS). It is a static
Vite + React + TypeScript site in [`web/`](web/), deployed to GitHub Pages. It reads MEDS-DEV's published data
in the browser, so new results appear without rebuilding the site.

It looks like the [MEDS website](https://medical-event-data-standard.github.io): it uses the same CSS framework
(Infima, which Docusaurus is built on), the same colors and the MEDS logo. Its pages (`?view=`):

- **Overview** (the landing page): counts of datasets, tasks, models and results; an interactive UpSet plot of
    which combinations of datasets, models, tasks or task categories share results (dropdowns choose the sets,
    what is counted, the result sources, a task category, demo datasets, exactly/at-least combinations, sort
    order and how many rows and columns to show; all kept in `u_*` query parameters); and a grid of every task
    against every dataset showing which models have results there.
- **Leaderboard** (`?view=leaderboard`): an overall ranking of every model, head to head over every dataset and
    task with results (`lb=overall`, the default), or over a chosen set of tasks from a fold-out list (`lbtasks=`),
    with each model's rank change from the ranking over all tasks; and tasks × models for one dataset (`lb=dataset`), across datasets
    (`lb=across`) or with each dataset's tasks pooled (`lb=pooled`). Metric, spread and decimals (`decimals=1..4`,
    default 2; hovering shows one more) are selectable.
    - **Performance vs cost** (`lb=cost`): each model's performance against what its results cost to compute, from
        the optional `compute` block of results (the job scheduler's accounting of the `run` job, and of the `shared`
        per-dataset job such as pretraining, when there is one). A Pareto plot (one point per model, the frontier of
        models nothing cheaper beats joined by a dashed line, a tooltip per point) and a sortable per-model table
        (median metric, run and shared wall time, run and shared peak memory, GPUs, results and how many carry compute). Over the
        chosen datasets and tasks (`datasets=`, `lbtasks=`); cost `cost_axis=wall|memory`, basis
        `cost_basis=run|amortized|total` (run job only, default; run + the shared job's wall time divided by the model's
        results on that dataset, with or without a metric; run + the whole shared job; for memory, both shared bases
        plot the larger of the two jobs' peaks), `cost_agg=median|mean` and `cost_log=0` for a linear axis. Only
        results with compute count; the view says how many were left out, and says so when none has compute yet.
        Logic in [`web/src/data/cost.ts`](web/src/data/cost.ts).
- **Datasets**, **Tasks**, **Models** (`?view=datasets|tasks|models`): searchable cards built from MEDS-DEV's
    entity manifests: descriptions, supported tasks or datasets, results, papers and links, READMEs, the MEDS-DEV source
    (ACES config for tasks), and Ask-MEDS links. The Tasks page also has filters, shown as tags with counts:
    category (then sub-category), supported datasets (a task must support every one chosen), results, and source
    (a benchmark suite, or a paper, dataset or code repository the task comes from, from the
    [literature reader](#benchmarks--papers-tab)). They are kept in the URL (`t_cat`, `t_sub`, `t_ds`, `t_res`,
    `t_src`), e.g. `?view=tasks&t_cat=mortality&t_ds=MIMIC-IV,eICU`; logic in
    [`web/src/data/taskFilters.ts`](web/src/data/taskFilters.ts).
- **Benchmarks & papers** (`?view=papers`): see [below](#benchmarks--papers-tab).
- **Docs** (`?view=docs&page=<repository path>`, default `README.md`): MEDS-DEV's own Markdown pages (README,
    CONTRIBUTORS, `templates/*.md`, and the READMEs of `src/MEDS_DEV/evaluation`, `results` and `web`), with a
    sidebar and a link to view or edit each page on GitHub. See [MEDS-DEV's Markdown](#meds-devs-markdown).
- **API** (`?view=api&module=<dotted path>`): MEDS-DEV's Python API reference, one module per page: each member's
    signature, docstring (parameter, return and raises tables, examples), class members, a link to its source lines
    on GitHub, and an anchor (`#MEDS_DEV.utils.temp_env`). The sidebar's box filters modules and members by name.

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

Other files from MEDS-DEV's `_web` branch (same base URL, `raw.githubusercontent.com/<repo>/<ref>/`):

| File                                    | Used by                                                    | Loaded                    |
| --------------------------------------- | ---------------------------------------------------------- | ------------------------- |
| `entities/{datasets,tasks,models}.json` | registry, entity pages, their READMEs                      | on page load              |
| `entities/docs.json`                    | Docs view; links between READMEs and docs pages            | when Markdown first shows |
| `entities/api.json`                     | API view                                                   | when the API view opens   |
| `task_figures/<task>/*`                 | task pages (Taskviz figure, windows and predicates tables) | when a task page opens    |
| `results/all_results.json`              | accepted results (above)                                   | on page load              |

A missing `docs.json` or `api.json` (HTTP 404, until MEDS-DEV publishes it) only puts a one-line note in its own
view; the rest of the site is unaffected.

The entity registry (`_web/entities/{datasets,tasks,models}.json`) is loaded too, to flag names that MEDS-DEV
does not register (and for each entity's description and README). MEDS-DEV accepts such results, because it only checks names for results made with its
current release.

- **Ask-MEDS results** are recognized by `version: "unearth-ai-…"` or `model: "meds_tab/medsboost"` and get an
    `Ask-MEDS` badge.
- **Demo datasets** (`MIMIC-IV-demo`, …) get their own tab, so they are never ranked against the full dataset.
- **Pending and local results** get their own leaderboard rows (`model [pending]`), so they never mix with an
    accepted model's score.
- **Newest result:** of several results for the same dataset, task and model, every view uses the newest by
    `timestamp`; on a tie (a resubmission of the same run, e.g. to add its `compute` block) the later submission wins:
    the higher issue number, then the higher batch entry ([`web/src/data/recency.ts`](web/src/data/recency.ts)).
- **Ranking:** each task is ranked separately, with ties sharing a rank. The leaderboard is ordered by mean
    rank. A task where a model has no result, or only `NaN`, counts as last place on that task.
- **Head to head where values are pooled:** a row that averages several datasets (or tasks), and the overall
    ranking, rank models by pairwise comparisons, not by the mean: each pair is compared only on the units both
    have, and the pair goes to whoever wins more of them. Models rank by pairs won minus pairs lost (Copeland), ties
    broken by the mean share of shared units won. A high score on one easy dataset only counts against models
    evaluated there too, so it cannot win the ★ on its own.

## Quick start

You need Node.js 20.19+ or 22.12+.

```bash
cd web
npm install
npm run dev   # http://localhost:5173
npm test      # unit tests (vitest)
npm run build # typecheck + production build into web/dist
```

## Ask-MEDS links (placeholders)

Ask-MEDS is not public yet, so every Ask-MEDS link on the site is a placeholder: in the navbar, the landing page,
and per dataset (*Open in Ask-MEDS*) and per task (*Run in Ask-MEDS*). Placeholders are hidden by default (the footer
says *Coming soon*); the style panel's *Ask-MEDS placeholders* option shows them, marked *soon*. They are all set in
one file, [`web/src/content/links.ts`](web/src/content/links.ts): replace a `null` with a URL (or make `runTask` /
`openDataset` return one) and the placeholder becomes a link everywhere.

## The Datasets tab and dataset pages

These show everything the [MEDS website's Datasets page](https://medical-event-data-standard.github.io/datasets)
shows, read at runtime from the same published files (nothing is copied into this repository):

- **Datasets tab** (`?view=datasets`): the MEDS-DEV datasets' size table and cards (each card also says where the
    dataset comes from), and a card comparing *all* MEDS datasets with summary statistics, those in MEDS-DEV in color
    and linked to their pages. Its views (`&compare=<view>`): size (log bars of events, codes and subjects), depth vs.
    breadth (bubble chart), per-subject distributions (events, unique codes, record span, events per day, follow-up,
    age), record coverage and vocabulary mapping (shaded tables), the tail of codes (curves), a health check, where
    the datasets come from (world map and the institutions with their sources) and the stats files (with name and
    version, extraction date, schema and tool version, problems, and the ETL repositories without a file). A
    checkbox adds the demo datasets.

- **Dataset pages** (`?view=dataset&dataset=<name>`, opened from the Datasets tab, the Overview's dataset list and
    task pages): next to MEDS-DEV's own information (tasks, results, references, README), where the dataset comes
    from (institution, place, source, and a map), its size (ranked), per-subject distributions, depth vs. breadth and
    the tail of codes (each among all MEDS datasets), record coverage, code concentration, vocabulary mapping, the
    health check (with the MEDS and ETL versions) and where the numbers come from (and its demo's, if it has one).

- **Where the numbers come from.** The MEDS website keeps a snapshot of the stats files its ETLs publish
    (`static/data/etl_summary_stats.snapshot.json` in its repository). This site loads that snapshot, then the current
    version of each ETL-hosted file from its repository (`raw.githubusercontent.com`, `HEAD`); a file that fails keeps
    the snapshot's version. `?stats=<url>` loads another snapshot; `?statslive=0` skips the per-file refresh.
    All of it is aggregate, and `meds_summary_stats` has already withheld cells with too few subjects.

- **Where the datasets come from.** The MEDS website's `static/data/dataset_locations.yaml` (institution, city,
    country, coordinates and the documentation naming them) and its map's land outline
    (`src/lib/worldMap/worldOutline.ts`, Natural Earth), both read from its `main` branch when needed
    ([`web/src/data/datasetPlaces.ts`](web/src/data/datasetPlaces.ts)). `?locations=<url>` loads another locations
    file. If either fails, the pages leave out what needs it.

- **Which file belongs to which dataset.** The file published in the ETL repository a dataset's metadata links to.
    Datasets built with a shared ETL (OMOP_MEDS) are mapped by hand in
    [`web/src/content/datasetStats.ts`](web/src/content/datasetStats.ts), which also names the MEDS website's label for
    MEDS-DEV datasets without a stats file there (EHRShot, INSPECT), for their locations. A dataset without a file says
    so and how to add one.

- **Reading the files: shared with the MEDS website.** `web/src/data/summaryStats/{types,normalize}.ts` are the MEDS
    website's own `src/lib/etlSummaryStats/{types,normalize}.ts`, mirrored unchanged at the commit that
    `upstream.json` there records. A test fails if they are edited here; `npm run sync:meds-website` updates them
    (`-- --check` only reports whether the MEDS website has changed them). What the MEDS website's page works out
    for its charts (order, demos, tail of codes, health check, vocabulary columns) is in its `charts.ts`, together
    with its Plotly figures, so [`web/src/data/datasetCompare.ts`](web/src/data/datasetCompare.ts) mirrors those
    functions; it names each. Both go once the MEDS website publishes this code as a package that both sites
    install.

## MEDS-DEV's Markdown

READMEs (dataset pages, task pages, model cards) and the Docs and API views render MEDS-DEV's Markdown as GitHub
does: GitHub-flavored Markdown with tables and alerts (`> [!NOTE]`), parsed by [marked](https://marked.js.org) with
[marked-alert](https://github.com/bent10/marked-extensions/tree/main/packages/alert) and sanitized by
[DOMPurify](https://github.com/cure53/DOMPurify), since the text comes from another repository. The renderer is its
own chunk, downloaded when the first Markdown shows. Code blocks are not highlighted.

Links are written relative to their file, so each relative link is resolved against the file's path in MEDS-DEV and
then sent to the page that shows it ([`web/src/data/mdLinks.ts`](web/src/data/mdLinks.ts)):

| Link target (after resolving)                            | Goes to                                                   |
| -------------------------------------------------------- | --------------------------------------------------------- |
| a dataset's README or folder                             | its dataset page (`?view=dataset&dataset=…`, anchor kept) |
| a task's `.yaml`                                         | its task page                                             |
| a task folder's README or folder                         | the Tasks view, its top-level category open               |
| a model's (or model folder's) README or folder           | the Models view, scrolled to its card                     |
| `src/MEDS_DEV/{datasets,tasks,models}/` itself           | the Datasets, Tasks or Models view                        |
| a page in `docs.json` (or a folder whose README is one)  | the Docs view (anchor kept)                               |
| anything else                                            | the file on GitHub (`blob/main/…`, `tree/main/…`)         |
| a relative image                                         | `raw.githubusercontent.com/<repo>/main/…`                 |
| an absolute link, `mailto:`, or an in-page anchor (`#…`) | unchanged                                                 |

Headings get GitHub's anchors, so `#access-requirements` and `README.md#access-requirements` work. Links to this
site open without reloading it, and the back button returns.

## Style panel

The *Aa* button at the bottom right opens live style options, with presets (MEDS, Editorial, Night, Dense,
Bold) above them:

- **Color scheme:** light as on the MEDS website, warm paper, dark, or following the system. Dark also sets
    Infima's `data-theme="dark"`, reverses the heatmap ramp so worse results recede into the page, and uses the
    model colors' dark steps (`MODEL_SLOTS_DARK`).
- **Accent color** (MEDS navy, teal, plum, forest, rose) for buttons, the brand and links; every link color
    clears 5.9:1 on its page.
- **Chart color** (blue, teal, violet): the heatmap, UpSet plot, distributions and meters. The teal and violet
    ramps keep the blue ramp's lightness steps.
- **Font** (system, serif headings, serif throughout, IBM Plex), **text size**, **spacing**, **corners** and
    the **top bar** (plain or in the accent color).
- The **landing animation**: dataset, task and model names drifting left to right behind the banner
    ([`HeroDrift.tsx`](web/src/components/HeroDrift.tsx), lanes from [`drift.ts`](web/src/data/drift.ts)). Nearer
    lanes are larger and faster and follow the pointer a little; names near the pointer move out of its way, and
    names fade behind the title. It stays still when the system asks for reduced motion, and pauses off screen.
- How **model labels** look (tinted, dot and name, or solid), the size of the **headline numbers**, and
    whether **Ask-MEDS placeholders** show.

The choice is kept in the browser (`localStorage`). Each option is a `data-*` attribute on `<html>` that
`styles.css` reads; chart colors are CSS variables (`--ramp-*`, `--seq-*`, `--chart-*`, `--surface`, `--page`),
so new styles should use them rather than fixed colors. To remove the panel, set `STYLE_PANEL_ENABLED` to
`false` in [`web/src/styleOptions.ts`](web/src/styleOptions.ts); the site then uses `DEFAULT_STYLE`. The
optional fonts are self-hosted (`@fontsource`) and only downloaded when chosen.

The type scale is five sizes (`--fs-xs` to `--fs-xl` in `styles.css`) and two weights; use those rather than new
sizes.

## Debugging

- **Loading screen.** Until the first load finishes, the page lists every source with its state, elapsed time
    and URL. A source that does not answer gives up after 20 s, and the page opens with what did load. If the
    loader itself fails, its error is shown with a *Try again* button.

- **Data status.** The dot in the navbar is green when every source loaded, amber with warnings and red when a
    source failed; hover it for a per-source summary. A failing source never blocks the others.

- **Debug panel.** Press `d`, click the data status, or use the link in the footer. It has *Reload data* and
    shows:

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

- **GitHub API rate limit.** Pending submissions come from the unauthenticated GitHub API (60 requests/hour
    per IP). Responses are cached for 5 minutes in sessionStorage; the debug panel then says *cached*. *Reload data*
    refetches. A rate-limit error names the time it resets.

- **URL parameters.** These point the page at other data. The view state (dataset, metric, weighting, sources)
    is also kept in the URL, so a link reproduces exactly what you see.

| Parameter            | Effect                                                                     |
| -------------------- | -------------------------------------------------------------------------- |
| `?data=fixtures`     | offline sample data from `web/src/fixtures/` (pending/local are synthetic) |
| `?ref=<branch>`      | read results and entities from another MEDS-DEV branch than `_web`         |
| `?repo=<owner/name>` | read from a fork of MEDS-DEV                                               |
| `?docs=<url>`        | load `docs.json` from any URL (e.g. one generated locally; needs CORS)     |
| `?api=<url>`         | load `api.json` from any URL                                               |
| `?results=<url>`     | load `all_results.json` from any URL                                       |
| `?issues=<url>`      | load the pending-issue list from any URL                                   |
| `?stats=<url>`       | load another MEDS-website stats snapshot (`?statslive=0`: no ETL refresh)  |
| `?locations=<url>`   | load another `dataset_locations.yaml` (where the datasets come from)       |
| `?view=leaderboard`  | open the Leaderboard page (`?view=papers`: Benchmarks & papers)            |
| `?pending=0`         | skip the GitHub API (unauthenticated limit: 60 requests/hour per IP)       |
| `?lit=0`             | no title lookups for cited papers (DataCite, Crossref, NCBI, Europe PMC)   |
| `?debug=1`           | open the debug panel on load                                               |

- **Preview an Ask-MEDS result before submitting it.** Put the result JSON shown by Ask-MEDS into
    `web/local-results/` while `npm run dev` runs; the page reloads when a file is saved there. On the deployed
    site, drag the file onto the page instead (it is kept in that browser's localStorage until cleared in the
    debug panel). See [`web/local-results/README.md`](web/local-results/README.md).

## Benchmarks & papers tab

The Benchmarks & papers page (`?view=papers`) shows which published benchmarks MEDS-DEV covers and where its tasks, models
and datasets come from. Its sections start folded (each benchmark's task table, the task categories, each work's
details); the search box filters all of them at once and opens what matches:

- **Benchmark suites** (EHRSHOT, INSPECT, FoMoH): each paper's tasks, with their definitions from the paper
    and how each maps to MEDS-DEV. A mapping is *equivalent* or *related* to a released task, *in development*
    (on MEDS-DEV's `dev` branch or in an open PR), or *missing*. Hand-curated in
    [`web/src/content/benchmarks.yaml`](web/src/content/benchmarks.yaml); the file's header documents its
    format. Entries show *mapping unverified* until a maintainer sets `verified: true`. Which MEDS-DEV tasks
    belong to a suite comes from MEDS-DEV itself: a task lists the ids of the suites whose task it implements in
    its `metadata.benchmarks` (e.g. `[ehrshot]`), and each benchmark card lists the tasks tagged with its `id`.
    While MEDS-DEV's published entities carry no tags yet, the card lists the tasks `benchmarks.yaml` marks
    *equivalent* instead, and says so.
- **Tasks by paper**: a grid of the works MEDS-DEV's tasks come from (one column per paper, dataset or code
    repository, most tasks first) against the task categories, which unfold to their tasks. A task cited by two or
    more works is where works overlap; *Shared by 2+ works* keeps only those, and **Works that share tasks** lists
    the pairs with the tasks they share.
- **Literature and resources**: every work MEDS-DEV cites, with the tasks defined from it grouped by the place in
    it (page, section, table, or code file and lines), and the datasets and models citing it. Filter by kind
    (papers and preprints, datasets, code and other) and sort by tasks, year or title.

All references are read one way, in [`web/src/data/literature.ts`](web/src/data/literature.ts), from each task's,
dataset's and model's `metadata.links` and `refs.bib`, and from `benchmarks.yaml` (`task_sources`, and each
suite's paper and code). Each link is turned into a work: an arXiv id, a DOI (publisher pages such as
nature.com included), a PubMed Central or PubMed id, a PhysioNet project, a PMLR or NeurIPS paper, a GitHub
repository, a PyPI package, or else the page. Different links to one work count once, and a suite's code repository
counts toward its paper. Titles, authors, years and venues come from `refs.bib` and `benchmarks.yaml`, and are
looked up in the visitor's browser from DataCite (arXiv and PhysioNet DOIs), Crossref (other DOIs), NCBI and then
Europe PMC (PubMed Central and PubMed). Only the public identifiers are sent; answers are cached in the browser for
two weeks; the lookups start only when a page shows references; works that cannot be looked up show their link.
Works that turn out to be the same (a PMC article and its DOI, a DOI and its PhysioNet page, a `refs.bib` entry
and the DOI with the same title) are merged. The references on task, dataset and model pages use the same reader.
`?lit=0` turns the lookups off.

Every MEDS-DEV name in `benchmarks.yaml` is checked against the published registry. The debug panel lists
unknown names, and flags *in development* tasks once they are released, so their status can be updated. Once
MEDS-DEV publishes `metadata.benchmarks` tags, it also lists where they and the file disagree: a tag naming a
benchmark the file does not describe, a tagged task that no paper task lists as *equivalent*, and a released task
listed as *equivalent* but not tagged.
`npm test` fails if the shipped file has problems.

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
    │   ├── leaderboard.ts  model × task matrix, per-task ranks, mean rank, head-to-head (Copeland) ranking
    │   ├── overview.ts     landing page: task × dataset coverage, model colors
    │   ├── upset.ts        landing page: UpSet plot sets and intersections
    │   ├── datasetStats.ts dataset pages: meds_summary_stats loading and matching (summaryStats/: the MEDS website's reader, mirrored)
    │   ├── datasetCompare.ts  comparing datasets as the MEDS website does: order, tail of codes, health check, vocabularies
    │   ├── datasetPlaces.ts   where the datasets come from: the MEDS website's dataset_locations.yaml and map outline
    │   ├── papers.ts       BibTeX reader, entity papers, benchmarks.yaml parsing and checks
    │   ├── literature.ts   every cited work: link identification, grouping, metadata lookups, overlaps
    │   ├── mdLinks.ts      where links in MEDS-DEV's Markdown go on this site
    │   ├── docs.ts         docs.json: pages, sidebar groups, loading once per page load
    │   ├── api.ts          api.json: modules, members, section tables, source links
    │   ├── fixtures.ts     offline data for ?data=fixtures and tests
    │   └── data.test.ts
    ├── content/            benchmarks.yaml (curated benchmark → MEDS-DEV task mapping)
    ├── components/         Layout (navbar, footer), HomePage, UpsetPlot, Leaderboard, ModelRanking, PapersView, ResultsTable, ResultDrawer, DebugPanel, DropZone, StylePanel,
    │                       Markdown (+ markdownRender, the lazily loaded renderer), DocsView, ApiView
    ├── styleOptions.ts     the style panel's options (STYLE_PANEL_ENABLED turns the panel off)
    └── App.tsx
```

The Python package in `src/` is the lab template's scaffold. It is kept for data tooling, such as checking a
result JSON with MEDS-DEV's own rules, and keeps the Python CI and pre-commit setup working.

## Deployment

[`.github/workflows/deploy-pages.yaml`](.github/workflows/deploy-pages.yaml) builds and tests `web/` on every
pull request. On `main` it also deploys `web/dist` to GitHub Pages. One-time setup: in *Settings → Pages*, set
*Source* to *GitHub Actions*.

## Notes on the live data

- Until 2026-12-04, `_web/results/all_results.json` held bare `NaN` values (not valid JSON) in 19 of its 32
    results, written before MEDS-DEV sanitized them. Re-running MEDS-DEV's *Aggregate Benchmark Results*
    workflow rebuilt it as strict JSON. The site still parses leniently (`NaN`/`Infinity` → `null`, as MEDS-DEV
    does) and shows a warning (amber data status, details in the debug panel) if bad values ever come back.
- Three accepted results use the task `readmission/general_hospital/30d`, which is no longer in MEDS-DEV's task
    registry. They are shown with an `unregistered task` badge.

## Contributing

See [`CONTRIBUTORS.md`](CONTRIBUTORS.md).
