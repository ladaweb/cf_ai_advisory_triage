// Deterministic advisory matching. No AI calls: this code alone decides whether
// a service is affected. Missing or stale evidence is "unknown", never
// "not_affected".
import semver from "semver";
import type { InventoryRow } from "./db";

export type Advisory = {
  ecosystem: string;
  package: string;
  /** semver ranges, e.g. ">=4.0.0 <4.17.21". A version in any one is affected. */
  affectedRanges: string[];
  /** Only quoted in reasons. The ranges decide the verdict. */
  fixedVersion?: string;
};

export type Verdict = "affected" | "not_affected" | "unknown";

export type Finding = {
  service: string;
  verdict: Verdict;
  reason: string;
};

const MAX_AGE_DAYS = 30;
const MAX_AGE_MS = MAX_AGE_DAYS * 86_400_000;

// OSV's canonical names, keyed by lower case
const ECOSYSTEMS: Record<string, "npm" | "PyPI"> = {
  npm: "npm",
  pypi: "PyPI"
};

function findEcosystem(ecosystem: string) {
  const key = ecosystem.toLowerCase();
  return Object.hasOwn(ECOSYSTEMS, key) ? ECOSYSTEMS[key] : undefined;
}

export function normalizeName(name: string, ecosystem: "npm" | "PyPI") {
  const lower = name.toLowerCase();
  // PEP 503: PyPI treats runs of "-", "_" and "." as the same separator
  return ecosystem === "PyPI" ? lower.replace(/[-_.]+/g, "-") : lower;
}

// Only plain release numbers are converted. Anything with a suffix or an epoch
// is left alone, so it fails semver parsing and ends up "unknown".
const PLAIN_VERSION = /^\d+(\.\d+){0,2}$/;
const CLAUSE = /^(>=|<=|==|>|<|=)\s*(\d+(?:\.\d+){0,2})$/;

// "4.2" becomes "4.2.0"
function padVersion(version: string) {
  if (!PLAIN_VERSION.test(version)) return version;
  const parts = version.split(".");
  while (parts.length < 3) parts.push("0");
  return parts.join(".");
}

// PyPI ranges may only be comma-separated simple clauses: ">=1.0,<2" becomes
// ">=1.0.0 <2.0.0". Anything else is unusable, including semver syntax such as
// "^1.2" or "1.x" that Python doesn't have.
function pypiRange(range: string) {
  const clauses = range.split(",").map((clause) => {
    const match = CLAUSE.exec(clause.trim());
    if (!match) return;
    const operator = match[1] === "==" ? "=" : match[1];
    return operator + padVersion(match[2]);
  });
  return clauses.includes(undefined) ? undefined : clauses.join(" ");
}

function npmRange(range: string) {
  // An empty string is a valid semver range meaning "everything"
  return range.trim() === "" ? undefined : range;
}

// Whether semver reads the text as a range that doesn't depend on any version:
// match-all ("+4.19.2" is only build metadata, so it means "*") or match-none
// ("<x"). Such a range says nothing, so it must not decide a verdict.
function isMeaningless(range: string) {
  return [false, true].some((includePrerelease) => {
    if (semver.validRange(range, { includePrerelease }) === null) return false;
    const { set } = new semver.Range(range, { includePrerelease });
    return (
      set.some((all) => all.every(({ value }) => value === "")) ||
      set.every((all) => all.some(({ value }) => value === "<0.0.0-0"))
    );
  });
}

// The semver form of an advisory range, or undefined if it can't be used
export function normalizeRange(range: string, ecosystem: "npm" | "PyPI") {
  const converted = ecosystem === "PyPI" ? pypiRange(range) : npmRange(range);
  return converted !== undefined &&
    semver.validRange(converted) !== null &&
    !isMeaningless(converted)
    ? converted
    : undefined;
}

// Why the row's version can't be compared, if it can't
function versionProblem(version: string, ecosystem: string) {
  if (version === "") return "version is empty";
  const parsed = semver.parse(
    ecosystem === "PyPI" ? padVersion(version) : version
  );
  if (!parsed) return `version "${version}" is not valid semver`;
  // PyPI follows PEP 440, where suffixes order differently from semver
  if (
    ecosystem === "PyPI" &&
    (parsed.prerelease.length > 0 || parsed.build.length > 0)
  ) {
    return `version "${version}" has a suffix that semver can't compare for PyPI`;
  }
}

function lastSeenProblem(lastSeen: string, now: Date) {
  const seen = Date.parse(lastSeen);
  if (Number.isNaN(seen)) return "last_seen is missing or not a date";
  if (now.getTime() - seen > MAX_AGE_MS) {
    return `last_seen is older than ${MAX_AGE_DAYS} days (${lastSeen})`;
  }
}

export function matchAdvisory(
  advisory: Advisory,
  inventory: InventoryRow[],
  now: Date = new Date()
): Finding[] {
  const ecosystem = findEcosystem(advisory.ecosystem);
  if (!ecosystem) {
    throw new Error(`Unrecognized ecosystem: "${advisory.ecosystem}"`);
  }
  const name = normalizeName(advisory.package, ecosystem);
  const isPyPI = ecosystem === "PyPI";

  // `text` is what the advisory wrote, `range` what semver compares against
  const ranges = advisory.affectedRanges.flatMap((text) => {
    const range = normalizeRange(text, ecosystem);
    return range === undefined ? [] : [{ text, range }];
  });
  const allUsable =
    ranges.length > 0 && ranges.length === advisory.affectedRanges.length;

  // Such a range shows the ranges were misread, so even a hit in another one
  // can't be trusted. A PyPI range is checked as written too.
  const misread = advisory.affectedRanges.some(isMeaningless);

  const fixed = advisory.fixedVersion
    ? ` Fixed in ${advisory.fixedVersion}.`
    : "";

  const judge = (row: InventoryRow): Omit<Finding, "service"> => {
    // Its version scheme is unknown, so nothing else about it can be judged
    if (findEcosystem(row.ecosystem) === undefined) {
      return {
        verdict: "unknown",
        reason: `Can't decide: unrecognized ecosystem "${row.ecosystem}" in the inventory.`
      };
    }

    const version = isPyPI ? padVersion(row.version) : row.version;
    const evidenceProblems = [
      versionProblem(row.version, ecosystem),
      lastSeenProblem(row.last_seen, now)
    ].filter((problem) => problem !== undefined);

    const hit =
      evidenceProblems.length === 0 && !misread
        ? ranges.find(({ range }) =>
            semver.satisfies(version, range, { includePrerelease: true })
          )
        : undefined;
    if (hit) {
      return {
        verdict: "affected",
        reason: `Version ${row.version} is in the affected range "${hit.text}".${fixed}`
      };
    }

    // An unreadable range could cover this version, so it can't be cleared
    const problems = [...evidenceProblems];
    if (advisory.affectedRanges.length === 0) {
      problems.push("the advisory has no usable range");
    } else if (!allUsable) {
      problems.push("a version range could not be interpreted");
    }
    if (problems.length > 0) {
      return {
        verdict: "unknown",
        reason: `Can't decide: ${problems.join("; ")}.`
      };
    }

    return {
      verdict: "not_affected",
      reason: `Version ${row.version} is outside every affected range.${fixed}`
    };
  };

  // A row with an unrecognized ecosystem is kept if its name matches: it can't
  // be ruled out, so it is reported as unknown.
  return inventory
    .filter((row) => {
      const rowEcosystem = findEcosystem(row.ecosystem);
      return (
        (rowEcosystem === undefined || rowEcosystem === ecosystem) &&
        normalizeName(row.package, ecosystem) === name
      );
    })
    .map((row) => ({ service: row.service, ...judge(row) }));
}
