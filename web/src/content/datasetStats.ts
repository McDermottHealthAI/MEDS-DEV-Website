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
