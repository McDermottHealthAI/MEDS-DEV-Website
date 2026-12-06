/**
 * Which `meds_summary_stats` file describes a MEDS-DEV dataset, where the automatic match can't tell. A dataset is
 * matched to the stats files published in the ETL repository its metadata links to (see data/datasetStats.ts);
 * datasets built with a shared ETL, such as OMOP_MEDS, need an entry here: MEDS-DEV dataset name -> the label of a
 * stats file in the MEDS website's snapshot (static/data/etl_summary_stats.yaml there).
 */
export const STATS_FOR_DATASET: Record<string, string> = {
  // The MEDS website's EHRSHOT and INSPECT files are "the same build as" these (MEDS-DEV#392, #394).
  "EHRShot-OMOP": "EHRSHOT",
  "INSPECT-OMOP": "INSPECT",
};

/**
 * The MEDS website's label for a MEDS-DEV dataset that has no stats file of its own there, for its other
 * information, such as where the dataset comes from (static/data/dataset_locations.yaml there). MEDS-DEV dataset
 * name -> label. Only for the same dataset under another ETL: its numbers are not used.
 */
export const MEDS_LABEL_FOR_DATASET: Record<string, string> = {
  // MEDS-DEV's meds_etl builds of the datasets that the MEDS website has from OMOP_MEDS.
  EHRShot: "EHRSHOT",
  INSPECT: "INSPECT",
};
