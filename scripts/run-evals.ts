// Runs real extraction (Workers AI) and triage on the advisories in evals/, and
// writes evals/RESULTS.md. It reports what happens; it doesn't pass or fail.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import { initDatabase, listInventory } from "../src/db";
import { extractAdvisory } from "../src/extract";
import { normalizeName, normalizeRange } from "../src/matcher";
import { assessExtraction, type Assessment } from "../src/triage";

type Ecosystem = "npm" | "PyPI";
type Event = { introduced?: string; fixed?: string; last_affected?: string };
type EvalCase = {
  osv: {
    id: string;
    summary: string;
    details: string;
    ecosystem: Ecosystem;
    package: string;
    ranges: Event[][];
  };
  expected: {
    status: Assessment["status"];
    findings: Record<string, string>;
  };
};

// An OSV range's events as a range string in the matcher's syntax
function osvRange(events: Event[], ecosystem: Ecosystem) {
  const clauses = events.flatMap((event) => {
    if (event.introduced !== undefined) {
      return event.introduced === "0" ? [] : [`>=${event.introduced}`];
    }
    if (event.fixed !== undefined) return [`<${event.fixed}`];
    return [`<=${event.last_affected}`];
  });
  return clauses.join(ecosystem === "PyPI" ? "," : " ");
}

// Ranges as a comparable string: same bounds in any order or spelling
function canonical(ranges: string[], ecosystem: Ecosystem) {
  return ranges
    .map((range) => {
      const normalized = normalizeRange(range, ecosystem);
      if (normalized === undefined) return `unusable(${range})`;
      return normalized
        .split(/\s+/)
        .map((clause) =>
          clause.replace(
            /^([<>=]*)(\d+(?:\.\d+)*)/,
            (_match, operator: string, version: string) => {
              const parts = version.split(".");
              while (parts.length < 3) parts.push("0");
              return operator + parts.join(".");
            }
          )
        )
        .filter((clause) => clause !== ">=0.0.0")
        .sort()
        .join(" ");
    })
    .sort()
    .join(" | ");
}

const root = new URL("../evals/", import.meta.url);
const files = readdirSync(root).filter((file) => /GHSA.*\.json$/.test(file));

const database = new DatabaseSync(":memory:");
const sql = ((strings: TemplateStringsArray, ...values: string[]) =>
  database.prepare(strings.join("?")).all(...values)) as unknown as Parameters<
  typeof initDatabase
>[0];
initDatabase(sql);
const inventory = listInventory(sql);

const proxy = await getPlatformProxy<{ AI: Ai }>({
  configPath: fileURLToPath(new URL("wrangler.jsonc", root))
});

const score = {
  package: 0,
  ecosystem: 0,
  ranges: 0,
  verdicts: 0,
  verdictTotal: 0,
  unknown: 0,
  unknownTotal: 0
};
const rows: string[] = [];
const details: string[] = [];
const wronglyCleared: string[] = [];

for (const file of files) {
  const { osv, expected }: EvalCase = JSON.parse(
    readFileSync(new URL(file, root), "utf8")
  );
  const advisory = `${osv.summary}\n\n${osv.details}`.trim();
  const result = await extractAdvisory(proxy.env.AI, advisory);
  const expectedRanges = osv.ranges.map((r) => osvRange(r, osv.ecosystem));

  let packageOk = false;
  let rangesOk = false;
  let assessment: Assessment | undefined;
  if (!("error" in result)) {
    const { extraction } = result;
    packageOk =
      normalizeName(extraction.package, osv.ecosystem) ===
      normalizeName(osv.package, osv.ecosystem);
    if (extraction.ecosystem === osv.ecosystem) score.ecosystem++;
    rangesOk =
      canonical(extraction.affectedRanges, osv.ecosystem) ===
      canonical(expectedRanges, osv.ecosystem);
    assessment = assessExtraction(result, inventory);
  }
  if (packageOk) score.package++;
  if (rangesOk) score.ranges++;

  const status = assessment?.status ?? "extraction_error";
  const actual: Record<string, string> =
    assessment?.status === "assessed"
      ? Object.fromEntries(
          assessment.findings.map((f) => [f.service, f.verdict])
        )
      : {};

  // One check per expected finding, or one for a case that expects none
  const wanted = Object.entries(expected.findings);
  const checks: [string, string, string][] = wanted.length
    ? wanted.map(([service, verdict]) => [
        service,
        verdict,
        actual[service] ?? status
      ])
    : [["(case)", expected.status, status]];

  for (const [service, want, got] of checks) {
    score.verdictTotal++;
    if (want === got) score.verdicts++;
    if (want === "unknown") {
      score.unknownTotal++;
      if (got === "unknown") score.unknown++;
    }
    rows.push(
      `| ${osv.package} (${osv.id}) | ${packageOk ? "yes" : "NO"} | ${rangesOk ? "yes" : "NO"} | ${service} | ${want} | ${got} | ${want === got ? "pass" : "MISS"} |`
    );
  }
  for (const [service, got] of Object.entries(actual)) {
    if (got === "not_affected" && expected.findings[service] !== got) {
      wronglyCleared.push(`${osv.package}: ${service}`);
    }
  }

  const reasons =
    assessment?.status === "assessed"
      ? assessment.findings.map((f) => `${f.service}: ${f.reason}`)
      : assessment?.status === "could_not_assess"
        ? [assessment.reason]
        : assessment?.status === "no_matching_services"
          ? [assessment.note]
          : [];
  details.push(
    [
      `### ${osv.package} (${osv.id})`,
      "",
      `- Expected ranges (from OSV): \`${expectedRanges.join("` ; `")}\``,
      "error" in result
        ? `- Extraction error: ${result.error}`
        : [
            `- Extracted: \`${result.extraction.ecosystem}\` \`${result.extraction.package}\`, ranges \`${result.extraction.affectedRanges.join("` ; `") || "(none)"}\``,
            `- Unverified fields: ${result.unverifiedFields.join(", ") || "none"}`
          ].join("\n"),
      ...reasons.map((reason) => `- ${reason}`)
    ].join("\n")
  );
}
await proxy.dispose();

const total = files.length;
const report = `# Eval results

Run ${new Date().toISOString().slice(0, 10)}, model \`@cf/meta/llama-3.3-70b-instruct-fp8-fast\`, one run per advisory. Advisory text and ranges are from OSV. Written by \`npm run evals\`.

| Measure | Result |
| --- | --- |
| Package extracted correctly | ${score.package}/${total} |
| Ecosystem extracted correctly | ${score.ecosystem}/${total} |
| Affected ranges extracted exactly | ${score.ranges}/${total} |
| Verdicts correct | ${score.verdicts}/${score.verdictTotal} |
| Expected "unknown" reported as unknown | ${score.unknown}/${score.unknownTotal} |
| Services wrongly cleared as not affected | ${wronglyCleared.length}${wronglyCleared.length ? ` (${wronglyCleared.join(", ")})` : ""} |

| Advisory | Package | Ranges | Service | Expected | Got | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join("\n")}

## Detail

${details.join("\n\n")}
`;
writeFileSync(new URL("RESULTS.md", root), report);
console.log(report);
