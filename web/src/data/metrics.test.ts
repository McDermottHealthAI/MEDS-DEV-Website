import { describe, expect, it } from "vitest";
import { metricLabel, metricName, weightingLabel } from "./metrics";

describe("metric labels", () => {
  it("prints MEDS-DEV's metric keys as their usual short names", () => {
    expect(metricLabel("roc_auc_score")).toBe("AUROC");
    expect(metricLabel("average_precision_score")).toBe("AUPRC");
    expect(metricLabel("binary_accuracy")).toBe("Accuracy");
    expect(metricLabel("brier_score")).toBe("Brier score");
    expect(metricLabel("calibration_error")).toBe("Calibration error");
    expect(metricLabel("f1_score")).toBe("F1 score");
  });
  it("spells out the acronyms, for titles and tooltips", () => {
    expect(metricName("roc_auc_score")).toBe("Area under the receiver operating characteristic curve");
    expect(metricName("average_precision_score")).toMatch(/precision-recall/);
  });
  it("falls back to the key, made readable, for a metric it does not know", () => {
    expect(metricLabel("matthews_corrcoef")).toBe("Matthews corrcoef");
    expect(metricName("matthews_corrcoef")).toBe("Matthews corrcoef");
  });
  it("prints weightings as words", () => {
    expect(weightingLabel("subjects_equally_weighted")).toBe("Subjects equally weighted");
    expect(weightingLabel("samples_equally_weighted")).toBe("Samples equally weighted");
  });
});
