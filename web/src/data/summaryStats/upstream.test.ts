// The files in this folder are the MEDS website's own code, mirrored unchanged (see upstream.json and
// scripts/sync-meds-website.mjs), so that both sites read `meds_summary_stats` files the same way. This test fails if
// a mirrored file is edited here: change it in the MEDS website and sync it instead.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import upstream from "./upstream.json";

describe("the mirror of the MEDS website's stats code", () => {
  for (const [file, { from, sha256 }] of Object.entries(upstream.files)) {
    it(`${file} is ${from} at ${upstream.commit.slice(0, 7)}, unchanged`, () => {
      const text = readFileSync(resolve(import.meta.dirname, file));
      expect(createHash("sha256").update(text).digest("hex")).toBe(sha256);
    });
  }
});
