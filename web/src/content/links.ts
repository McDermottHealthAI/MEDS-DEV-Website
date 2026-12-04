/**
 * Links to Ask-MEDS, in one place. Ask-MEDS is not public yet, so every link is a PLACEHOLDER:
 * while a value is `null` the site shows the link as "coming soon" (not clickable). Fill in a URL here
 * and every page that uses it becomes a real link.
 *
 * The per-task and per-dataset links get the MEDS-DEV name; return null to keep the placeholder.
 */
export const ASK_MEDS = {
  /** The Ask-MEDS app or landing page. */
  home: null as string | null,
  /** Documentation: how Ask-MEDS works. */
  docs: null as string | null,
  /** Documentation: submitting an Ask-MEDS result to MEDS-DEV (docs/meds-dev.md in Ask-MEDS). */
  submitGuide: null as string | null,
  /** Run a MEDS-DEV task in Ask-MEDS ("Bring an ACES config" with the task preselected). */
  runTask: (_task: string): string | null => null,
  /** Open a dataset in Ask-MEDS (one Ask-MEDS knows through `meds_dev:` in its datasets.yaml). */
  openDataset: (_dataset: string): string | null => null,
};
