import { describe, expect, it } from "vitest";
import { summarize } from "../src/summary";
import type { Assessment, TriageFinding } from "../src/triage";

const base = {
  extraction: {
    cveId: "CVE-2021-23337",
    ecosystem: "npm" as const,
    package: "lodash",
    affectedRanges: ["<4.17.21"],
    fixedVersion: "4.17.21"
  },
  unverifiedFields: [] as string[]
};

const finding = (
  service: string,
  verdict: TriageFinding["verdict"],
  reason = "because"
): TriageFinding => ({ service, verdict, reason, unverified: false });

const assessed = (
  findings: TriageFinding[],
  unverifiedFields: string[] = []
): Assessment => ({
  ...base,
  unverifiedFields,
  status: "assessed",
  findings
});

const outcomes: Assessment[] = [
  assessed([finding("a", "not_affected")]),
  { ...base, status: "could_not_assess", reason: "No package." },
  {
    ...base,
    status: "no_matching_services",
    note: "The inventory may be incomplete."
  }
];

describe("summarize", () => {
  it.each(outcomes)(
    "shows the extraction and its limits when $status",
    (assessment) => {
      const text = summarize(assessment);
      expect(text).toContain("`lodash`");
      expect(text).toContain("`npm`");
      expect(text).toContain("`<4.17.21`");
      expect(text).toContain(
        "Services missing from the inventory are not covered."
      );
      expect(text).not.toMatch(/\bcorrect\b|nothing is affected|all clear/i);
    }
  );

  it("counts verdicts and gives every unknown reason", () => {
    const text = summarize(
      assessed([
        finding("a", "affected"),
        finding("b", "not_affected"),
        finding("c", "unknown", "version is empty"),
        finding("d", "unknown", "last seen too long ago")
      ])
    );
    expect(text).toContain("Affected: 1 · Not affected: 1 · Unknown: 2");
    expect(text).toContain("- `c`: version is empty");
    expect(text).toContain("- `d`: last seen too long ago");
    expect(text).toContain(
      "No invented version numbers found, but check the operators against the advisory."
    );
  });

  it("puts unverified fields first", () => {
    const text = summarize(assessed([], ["affectedRanges", "ecosystem"]));
    const warning = text.indexOf(
      "affected ranges, ecosystem could not be verified against the advisory text"
    );
    expect(warning).toBeGreaterThan(-1);
    expect(warning).toBeLessThan(text.indexOf("Package:"));
    expect(text).not.toContain("No invented version numbers");
  });

  it("does not vouch for numbers if the fixed version is unverified", () => {
    const text = summarize(assessed([], ["fixedVersion"]));
    expect(text).not.toContain("No invented version numbers");
  });

  it("says plainly when it could not assess or found no match", () => {
    expect(summarize(outcomes[1])).toContain(
      "Could not assess this advisory.** No package. No services were checked."
    );
    expect(summarize(outcomes[2])).toContain(
      "No matching services.** The inventory may be incomplete."
    );
  });

  it("shows untrusted text literally", () => {
    const text = summarize({
      ...base,
      extraction: { ...base.extraction, package: "a`\n# b" },
      status: "could_not_assess",
      reason: "<img src=x> [link](y)"
    });
    expect(text).toContain("`a' # b`");
    expect(text).toContain("\\<img src=x\\> \\[link\\](y)");
  });
});

describe("summarize with a resolved alias", () => {
  it("says which inventory package was matched", () => {
    const text = summarize({
      ...assessed([finding("a", "affected")]),
      resolvedAlias: "express"
    });
    expect(text).toContain("Package alias resolved");
    expect(text).toContain("`express`");
    expect(summarize(assessed([]))).not.toContain("alias");
  });
});
