// The chat summary of a triage run, built by code (no AI). It must never read as
// an all clear.
import type { Assessment, TriageFinding } from "./triage";

const FIELD_NAMES: Record<string, string> = {
  cveId: "CVE id",
  package: "package",
  ecosystem: "ecosystem",
  affectedRanges: "affected ranges",
  fixedVersion: "fixed version"
};

const NOT_COVERED = "Services missing from the inventory are not covered.";

// Model and inventory text is untrusted: show it literally, not as markdown or
// HTML ("<4.17.21" would otherwise look like a tag).
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const code = (text: string) => `\`${oneLine(text).replaceAll("`", "'")}\``;
const plain = (text: string) =>
  oneLine(text).replace(/[\\`*_[\]<>#|~]/g, "\\$&");

const flag = (finding: TriageFinding) =>
  finding.unverified ? " (based on unverified ranges)" : "";

function outcome(assessment: Assessment) {
  switch (assessment.status) {
    case "could_not_assess":
      return [
        `**Could not assess this advisory.** ${plain(assessment.reason)} No services were checked.`
      ];
    case "no_matching_services":
      return [`**No matching services.** ${plain(assessment.note)}`];
    case "assessed": {
      const { findings } = assessment;
      const of = (verdict: TriageFinding["verdict"]) =>
        findings.filter((finding) => finding.verdict === verdict);
      const affected = of("affected");
      const unknown = of("unknown");

      const blocks = [
        `**Affected: ${affected.length} · Not affected: ${of("not_affected").length} · Unknown: ${unknown.length}**`
      ];
      if (affected.length > 0) {
        blocks.push(
          `Affected:\n\n${affected.map((f) => `- ${code(f.service)}${flag(f)}`).join("\n")}`
        );
      }
      if (unknown.length > 0) {
        blocks.push(
          `Unknown:\n\n${unknown.map((f) => `- ${code(f.service)}: ${plain(f.reason)}`).join("\n")}`
        );
      }
      return blocks;
    }
  }
}

export function summarize(assessment: Assessment) {
  const { extraction, unverifiedFields } = assessment;
  const blocks = ["### Triage summary"];

  if (unverifiedFields.length > 0) {
    const names = unverifiedFields.map((field) => FIELD_NAMES[field] ?? field);
    blocks.push(
      `**Warning:** ${names.join(", ")} could not be verified against the advisory text.`
    );
  }

  const ranges = extraction.affectedRanges.map(code).join(", ");
  const extracted = [
    `- Package: ${code(extraction.package)}`,
    `- Ecosystem: ${code(extraction.ecosystem)}`,
    `- Affected ranges: ${ranges || "none extracted"}`,
    extraction.fixedVersion &&
      `- Fixed version: ${code(extraction.fixedVersion)}`,
    extraction.cveId && `- CVE: ${code(extraction.cveId)}`
  ].filter(Boolean);
  blocks.push(`Extracted from the advisory:\n\n${extracted.join("\n")}`);

  if (assessment.resolvedAlias) {
    blocks.push(
      `**Package alias resolved:** ${code(extraction.package)} was matched to the inventory package ${code(assessment.resolvedAlias)}. Check that the advisory means that package.`
    );
  }

  const numbersFound = !unverifiedFields.some(
    (field) => field === "affectedRanges" || field === "fixedVersion"
  );
  blocks.push(
    numbersFound
      ? "No invented version numbers found, but check the operators against the advisory."
      : "Compare the ranges above with the advisory."
  );

  blocks.push(...outcome(assessment), NOT_COVERED);
  return blocks.join("\n\n");
}
