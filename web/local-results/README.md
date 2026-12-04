# Local results

JSON files in this folder are shown on the leaderboard as **local** results when you run the dev server
(`npm run dev`). Use it to preview an Ask-MEDS result before you submit it to MEDS-DEV.

- A file may hold one result blob, a list of them, or an `all_results.json`-style object keyed by issue number.
- `*.json` here is git-ignored: results stay on your machine.
- Saving a file here reloads the page.
- `examples/ask_meds_result.json` is a synthetic example; copy it here to try it out.

The deployed site has no access to this folder; there, drag and drop a JSON file onto the page instead.
