import { describe, expect, it, vi } from "vitest";
import type { Extraction } from "../src/extract";
import * as matcher from "../src/matcher";
import { assessExtraction } from "../src/triage";

const NOW = new Date("2026-06-30T00:00:00Z");

const extraction: Extraction = {
  ecosystem: "npm",
  package: "lodash",
  affectedRanges: ["<4.17.1"]
};

const row = (service: string, version: string) => ({
  service,
  ecosystem: "npm",
  package: "lodash",
  version,
  last_seen: NOW.toISOString()
});

const inventory = [
  row("old", "4.17.0"),
  row("newer", "4.17.20"),
  row("no-version", "")
];

// An assessment that is expected to have findings
function assess(unverifiedFields: string[]) {
  const result = assessExtraction(
    { extraction, unverifiedFields },
    inventory,
    NOW
  );
  if (result.status !== "assessed") throw new Error(result.status);
  return result;
}

describe("assessExtraction", () => {
  it("downgrades not_affected to unknown when ranges are unverified", () => {
    const { findings } = assess(["affectedRanges"]);
    expect(findings[1]).toEqual({
      service: "newer",
      verdict: "unknown",
      reason: "version ranges could not be verified against the advisory text",
      unverified: true
    });
    expect(findings.map((f) => f.verdict)).not.toContain("not_affected");
  });

  it("keeps affected results but flags them", () => {
    const { findings } = assess(["affectedRanges"]);
    expect(findings[0]).toMatchObject({
      verdict: "affected",
      unverified: true
    });
  });

  it("keeps the matcher's reason on results already unknown", () => {
    const { findings } = assess(["affectedRanges"]);
    expect(findings[2].reason).toMatch(/version is empty/);
  });

  it.each([[[]], [["ecosystem"]], [["fixedVersion", "cveId"]]])(
    "leaves verdicts alone when the unverified fields are %j",
    (fields) => {
      const { findings } = assess(fields);
      expect(findings.map((f) => f.verdict)).toEqual([
        "affected",
        "not_affected",
        "unknown"
      ]);
      expect(findings.some((f) => f.unverified)).toBe(false);
    }
  );

  it("returns the ranges and unverified fields for the summary", () => {
    expect(assess(["affectedRanges"])).toMatchObject({
      extraction: { affectedRanges: ["<4.17.1"] },
      unverifiedFields: ["affectedRanges"]
    });
  });

  it.each([[["package"]], [["affectedRanges", "package"]]])(
    "could not assess when the unverified fields are %j",
    (unverifiedFields) => {
      const spy = vi.spyOn(matcher, "matchAdvisory");
      const result = assessExtraction(
        { extraction, unverifiedFields },
        inventory,
        NOW
      );
      expect(result).toEqual({
        status: "could_not_assess",
        reason: expect.stringContaining('"lodash"'),
        extraction,
        unverifiedFields
      });
      expect(result).not.toHaveProperty("findings");
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  );

  it.each([
    ["no inventory", []],
    ["only other packages", [{ ...row("web", "1.0.0"), package: "express" }]]
  ])("reports no matching services with %s", (_name, rows) => {
    const result = assessExtraction(
      { extraction, unverifiedFields: [] },
      rows,
      NOW
    );
    expect(result).toEqual({
      status: "no_matching_services",
      note: expect.stringMatching(/inventory may be incomplete/),
      extraction,
      unverifiedFields: []
    });
    expect(result).not.toHaveProperty("findings");
  });
});
