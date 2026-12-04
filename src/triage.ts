// Combines an extraction with the matcher. Triage must use this rather than
// calling matchAdvisory, so unverified evidence can never clear a service.
import type { InventoryRow } from "./db";
import type { Extraction } from "./extract";
import { matchAdvisory, normalizeName, type Finding } from "./matcher";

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
  /** Inventory package matched in place of the extracted npm name */
  resolvedAlias?: string;
} & (
  | { status: "could_not_assess"; reason: string }
  | { status: "no_matching_services"; note: string }
  | { status: "assessed"; findings: TriageFinding[] }
);

// "express.js" or "expressjs" means express, if the inventory has express and not
// the literal name. The base could be a different package, so the summary says so.
function resolveAlias(
  { ecosystem, package: name }: Extraction,
  inventory: InventoryRow[]
) {
  if (ecosystem !== "npm") return undefined;
  const full = normalizeName(name, "npm");
  const base = full.replace(/\.?js$/, "");
  const listed = (wanted: string) =>
    inventory.some((row) => normalizeName(row.package, "npm") === wanted);
  return base && base !== full && !listed(full) && listed(base)
    ? base
    : undefined;
}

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

  const resolvedAlias = resolveAlias(result.extraction, inventory);
  const matches = matchAdvisory(
    resolvedAlias
      ? { ...result.extraction, package: resolvedAlias }
      : result.extraction,
    inventory,
    now
  );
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

  return {
    ...result,
    ...(resolvedAlias && { resolvedAlias }),
    status: "assessed",
    findings
  };
}
