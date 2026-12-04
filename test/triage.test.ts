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

describe("npm name aliases", () => {
  const npmRow = (name: string, version = "4.17.1") => ({
    ...row("checkout-api", version),
    package: name
  });
  const assessName = (
    name: string,
    rows = [npmRow("express")],
    unverifiedFields: string[] = [],
    ecosystem: "npm" | "PyPI" = "npm"
  ) =>
    assessExtraction(
      {
        extraction: {
          ecosystem,
          package: name,
          affectedRanges: ["<4.19.2"]
        },
        unverifiedFields
      },
      rows,
      NOW
    );

  it.each(["express.js", "expressjs", "Express.JS"])(
    "matches %j to the inventory package express",
    (name) => {
      expect(assessName(name)).toMatchObject({
        status: "assessed",
        resolvedAlias: "express",
        extraction: { package: name },
        findings: [{ service: "checkout-api", verdict: "affected" }]
      });
    }
  );

  it("prefers the literal name when the inventory has it", () => {
    const result = assessName("chart.js", [
      npmRow("chart.js", "9.0.0"),
      npmRow("chart", "1.0.0")
    ]);
    expect(result).toMatchObject({
      findings: [{ verdict: "not_affected" }]
    });
    expect(result).not.toHaveProperty("resolvedAlias");
  });

  it.each([
    ["the base name is not in the inventory", "koa.js"],
    ["there is no base name", ".js"],
    ["the suffix is not js", "express.ts"]
  ])("does not resolve when %s", (_why, name) => {
    expect(assessName(name).status).toBe("no_matching_services");
  });

  it("does not apply to PyPI", () => {
    const rows = [{ ...npmRow("express"), ecosystem: "PyPI" }];
    expect(assessName("express.js", rows, [], "PyPI").status).toBe(
      "no_matching_services"
    );
  });

  it("keeps the package check", () => {
    expect(assessName("express.js", undefined, ["package"]).status).toBe(
      "could_not_assess"
    );
  });

  it("keeps the unverified-ranges rule", () => {
    const result = assessName(
      "express.js",
      [npmRow("express", "5.0.0")],
      ["affectedRanges"]
    );
    expect(result).toMatchObject({
      resolvedAlias: "express",
      findings: [{ verdict: "unknown", unverified: true }]
    });
  });
});
