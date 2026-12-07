import { describe, expect, it } from "vitest";
import { viewSearch } from "./queryState";

describe("viewSearch", () => {
  it("drops the previous view's parameters and keeps the data parameters", () => {
    const from = "?view=leaderboard&lb=across&datasets=MIMIC-IV%2CeICU&metric=brier&data=fixtures&ref=dev";
    expect(viewSearch(from, { view: "task", task: "mortality/in_icu/first_24h" })).toBe(
      "?data=fixtures&ref=dev&view=task&task=mortality%2Fin_icu%2Ffirst_24h",
    );
  });

  it("leaves out empty values, and gives an empty string when nothing is left", () => {
    expect(viewSearch("?view=models&grid=x", { view: "", dataset: undefined })).toBe("");
  });
});
