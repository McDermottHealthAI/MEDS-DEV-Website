/** Display names for MEDS-DEV's metric and weighting keys (as in its results' JSON). */

const METRICS: Record<string, [label: string, name: string]> = {
  roc_auc_score: ["AUROC", "Area under the receiver operating characteristic curve"],
  average_precision_score: ["AUPRC", "Average precision: the area under the precision-recall curve"],
  binary_accuracy: ["Accuracy", "Binary accuracy"],
  brier_score: ["Brier score", "Brier score: mean squared error of the predicted probabilities"],
  calibration_error: ["Calibration error", "Calibration error of the predicted probabilities"],
  f1_score: ["F1 score", "F1 score: the harmonic mean of precision and recall"],
};

/** A key such as `matthews_corrcoef`, as words: "Matthews corrcoef". */
const words = (key: string) => {
  const s = key.replace(/_/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** A metric's usual short name, e.g. AUROC for `roc_auc_score`. */
export const metricLabel = (metric: string) => METRICS[metric]?.[0] ?? words(metric);

/** A metric's name spelled out, for titles and tooltips. */
export const metricName = (metric: string) => METRICS[metric]?.[1] ?? words(metric);

/** A weighting as words, e.g. "Subjects equally weighted". */
export const weightingLabel = (weighting: string) => words(weighting);
