// Combines an extraction with the matcher. Triage must use this rather than
// calling matchAdvisory, so unverified evidence can never clear a service.
import type { InventoryRow } from "./db";
import type { Extraction } from "./extract";
import { matchAdvisory, type Finding } from "./matcher";

export type TriageFinding = Finding & {
  /** The verdict rests on ranges not verified against the advisory text */
  unverified: boolean;
};

// Only "assessed" has findings, so no other outcome can be shown as an empty
// (and apparently all clear) list. The extraction is always included so a person
// can compare it with the advisory: a wrong operator ("<" for "<=") can't be
// detected here.
export type Assessment = {
  extraction: Extraction;
  unverifiedFields: string[];
} & (
  | { status: "could_not_assess"; reason: string }
  | { status: "no_matching_services"; note: string }
  | { status: "assessed"; findings: TriageFinding[] }
);

export function assessExtraction(
  result: { extraction: Extraction; unverifiedFields: string[] },
  inventory: InventoryRow[],
  now: Date = new Date()
): Assessment {
  // Matching on a name the advisory doesn't contain would answer the wrong
  // question
  if (result.unverifiedFields.includes("package")) {
    return {
      ...result,
      status: "could_not_assess",
      reason: `The package name "${result.extraction.package}" could not be verified: it must be a valid package name that appears in the advisory text.`
    };
  }

  const matches = matchAdvisory(result.extraction, inventory, now);
  if (matches.length === 0) {
    return {
      ...result,
      status: "no_matching_services",
      note: "No service in the inventory lists this package. The inventory may be incomplete, so this does not show that no service is affected."
    };
  }

  const unverified = result.unverifiedFields.includes("affectedRanges");
  const findings = matches.map(
    (finding): TriageFinding =>
      unverified && finding.verdict === "not_affected"
        ? {
            service: finding.service,
            verdict: "unknown",
            reason:
              "version ranges could not be verified against the advisory text",
            unverified
          }
        : { ...finding, unverified }
  );

  return { ...result, status: "assessed", findings };
}
