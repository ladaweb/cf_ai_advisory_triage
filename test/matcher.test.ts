import { describe, expect, it } from "vitest";
import type { InventoryRow } from "../src/db";
import { matchAdvisory, normalizeRange, type Advisory } from "../src/matcher";

const NOW = new Date("2026-06-30T00:00:00Z");
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * 86_400_000).toISOString();

const advisory: Advisory = {
  ecosystem: "npm",
  package: "lodash",
  affectedRanges: [">=4.0.0 <4.17.21"],
  fixedVersion: "4.17.21"
};

const row = (overrides: Partial<InventoryRow> = {}): InventoryRow => ({
  service: "checkout-api",
  ecosystem: "npm",
  package: "lodash",
  version: "4.17.20",
  last_seen: daysAgo(1),
  ...overrides
});

// Verdict for a single inventory row
function match(
  rowOverrides: Partial<InventoryRow> = {},
  advisoryOverrides: Partial<Advisory> = {}
) {
  const [result] = matchAdvisory(
    { ...advisory, ...advisoryOverrides },
    [row(rowOverrides)],
    NOW
  );
  return result;
}

describe("matchAdvisory", () => {
  it("marks a version in range as affected", () => {
    expect(match()).toEqual({
      service: "checkout-api",
      verdict: "affected",
      reason: expect.stringContaining("4.17.20")
    });
  });

  it("marks a version out of range as not affected", () => {
    expect(match({ version: "3.10.1" }).verdict).toBe("not_affected");
  });

  it("marks exactly the fixed version as not affected", () => {
    expect(match({ version: "4.17.21" }).verdict).toBe("not_affected");
  });

  it("matches any of several ranges", () => {
    const affectedRanges = ["<1.0.0", ">=4.0.0 <5.0.0"];
    expect(match({}, { affectedRanges }).verdict).toBe("affected");
  });

  it("includes prereleases in ranges", () => {
    expect(match({ version: "4.17.0-beta.1" }).verdict).toBe("affected");
  });

  it.each(["", "latest", "4.17", "^4.17.0"])(
    "returns unknown for the version %j",
    (version) => {
      const result = match({ version });
      expect(result.verdict).toBe("unknown");
      expect(result.reason).toMatch(/version/i);
    }
  );

  // semver would read these differently from Python's own version rules
  it.each(["2.0.0-post1", "2.0.0-rc1", "2.0.0+local"])(
    "returns unknown for the PyPI version %j",
    (version) => {
      const result = match(
        { ecosystem: "PyPI", version },
        { ecosystem: "PyPI", affectedRanges: ["<2.0.0"] }
      );
      expect(result.verdict).toBe("unknown");
    }
  );

  it.each(["3.10.1", "4.17.20"])(
    "returns unknown for stale last_seen (version %s)",
    (version) => {
      const result = match({ version, last_seen: daysAgo(31) });
      expect(result.verdict).toBe("unknown");
      expect(result.reason).toMatch(/30 days/);
    }
  );

  it("accepts last_seen exactly 30 days old", () => {
    expect(match({ last_seen: daysAgo(30) }).verdict).toBe("affected");
  });

  it.each(["", "not a date"])("returns unknown for last_seen %j", (value) => {
    const result = match({ last_seen: value });
    expect(result.verdict).toBe("unknown");
    expect(result.reason).toMatch(/last_seen/);
  });

  it.each([[[]], [[""]], [["   "]], [["all versions before the patch"]]])(
    "returns unknown when there is no usable range: %j",
    (affectedRanges) => {
      const result = match({}, { affectedRanges });
      expect(result.verdict).toBe("unknown");
      expect(result.reason).toMatch(/range/i);
    }
  );

  it("does not clear a service when one range is unreadable", () => {
    const affectedRanges = ["<1.0.0", "some other versions"];
    expect(match({}, { affectedRanges }).verdict).toBe("unknown");
  });

  it("still reports affected when one range is unreadable", () => {
    const affectedRanges = ["<5.0.0", "some other versions"];
    expect(match({}, { affectedRanges }).verdict).toBe("affected");
  });

  it("gives every reason that applies", () => {
    const result = match(
      { version: "", last_seen: daysAgo(45) },
      { affectedRanges: [] }
    );
    expect(result.reason).toMatch(/version/i);
    expect(result.reason).toMatch(/30 days/);
    expect(result.reason).toMatch(/range/i);
  });

  it("ignores case in package names", () => {
    expect(match({ package: "LoDash" }).verdict).toBe("affected");
  });

  it.each(["pypi", "PYPI", "PyPI"])(
    "treats the ecosystem %j as PyPI",
    (ecosystem) => {
      const result = match(
        { ecosystem: "PyPI" },
        { ecosystem, affectedRanges: [">=4.0.0,<4.17.21"] }
      );
      expect(result.verdict).toBe("affected");
    }
  );

  it("normalizes the inventory row's ecosystem too", () => {
    expect(match({ ecosystem: "NPM" }).verdict).toBe("affected");
  });

  it("skips the same package name in a different ecosystem", () => {
    expect(matchAdvisory(advisory, [row({ ecosystem: "PyPI" })], NOW)).toEqual(
      []
    );
  });

  it("skips other packages", () => {
    expect(matchAdvisory(advisory, [row({ package: "express" })], NOW)).toEqual(
      []
    );
  });

  it("returns one result for each matching row", () => {
    const rows = [
      row(),
      row({ service: "auth-service", version: "4.17.21" }),
      row({ service: "other", package: "express" })
    ];
    expect(
      matchAdvisory(advisory, rows, NOW).map((r) => [r.service, r.verdict])
    ).toEqual([
      ["checkout-api", "affected"],
      ["auth-service", "not_affected"]
    ]);
  });

  it("throws on an unknown advisory ecosystem", () => {
    expect(() => match({}, { ecosystem: "cargo-cult" })).toThrow(
      /unrecognized ecosystem/i
    );
  });

  const pypi = (
    version: string,
    affectedRanges: string[],
    packages: { row?: string; advisory?: string } = {}
  ) =>
    match(
      { ecosystem: "PyPI", package: packages.row ?? "lodash", version },
      {
        ecosystem: "PyPI",
        package: packages.advisory ?? "lodash",
        affectedRanges
      }
    );

  it.each([
    ["python_dateutil", "python-dateutil"],
    ["Python.Dateutil", "python-dateutil"],
    ["python-dateutil", "python__dateutil"],
    ["python-._dateutil", "python-dateutil"]
  ])("matches the PyPI names %j and %j", (rowName, advisoryName) => {
    const result = pypi("1.0.0", ["<2.0.0"], {
      row: rowName,
      advisory: advisoryName
    });
    expect(result.verdict).toBe("affected");
  });

  it("does not apply PyPI name rules to npm", () => {
    const rows = [row({ package: "socket_io" })];
    expect(
      matchAdvisory({ ...advisory, package: "socket.io" }, rows, NOW)
    ).toEqual([]);
  });

  it.each([
    ["4.2", "affected"],
    ["4", "affected"],
    ["5", "not_affected"],
    ["5.0", "not_affected"]
  ])("pads the plain PyPI version %j", (version, verdict) => {
    expect(pypi(version, [">=4.0.0,<5.0.0"]).verdict).toBe(verdict);
  });

  it.each(["4.2rc1", "4.2.post1", "4.2+local", "1!4.2", "4.2.1.1", "4.x"])(
    "returns unknown for the PyPI version %j",
    (version) => {
      expect(pypi(version, ["<5.0.0"]).verdict).toBe("unknown");
    }
  );

  it.each([
    [">=1.0,<2.0", "1.0", "affected"],
    [">=1.0,<2.0", "1.9.9", "affected"],
    [">=1.0,<2.0", "2.0", "not_affected"],
    [">= 1.0, < 2", "0.9", "not_affected"],
    ["==1.5", "1.5.0", "affected"],
    ["==1.5", "1.5.1", "not_affected"],
    // Partial bounds mean x.y.0, as in Python, not "any x.y" as in semver
    ["<=2.0", "2.0.1", "not_affected"],
    [">2.0", "2.0.1", "affected"],
    [">1,<=2.0", "1.0.1", "affected"]
  ])("reads the PyPI range %j for version %s", (range, version, verdict) => {
    expect(pypi(version, [range]).verdict).toBe(verdict);
  });

  it("quotes the range as the advisory wrote it", () => {
    expect(pypi("1.5", [">=1.0,<2.0"]).reason).toContain('">=1.0,<2.0"');
  });

  it.each([
    ">=1.0,<2.0rc1",
    "<2.0.post1",
    "<2.0+local",
    "<2.0.0+local",
    "<1!2.0",
    ">=1.0,!=1.5",
    "~=1.4,<2",
    "==1.*,<2",
    ">=1.0,",
    ">=1.0,,<2.0"
  ])("returns unknown for the PyPI range %j", (range) => {
    const result = pypi("9.0.0", [range]);
    expect(result.verdict).toBe("unknown");
    expect(result.reason).toMatch(/range/i);
  });

  it("does not read comma ranges or pad versions for npm", () => {
    expect(match({}, { affectedRanges: [">=1.0,<9.0"] }).verdict).toBe(
      "unknown"
    );
    expect(match({ version: "4.2" }).verdict).toBe("unknown");
  });

  it.each(["", "cargo-cult", "constructor"])(
    "returns unknown for a matching row with the ecosystem %j",
    (ecosystem) => {
      const result = match({ ecosystem });
      expect(result.verdict).toBe("unknown");
      expect(result.reason).toMatch(/unrecognized ecosystem/i);
    }
  );

  it("skips a row with an unknown ecosystem and another package", () => {
    const rows = [row({ ecosystem: "??", package: "express" }), row()];
    expect(matchAdvisory(advisory, rows, NOW).map((r) => r.verdict)).toEqual([
      "affected"
    ]);
  });

  it.each([
    [">=1.0", "affected"],
    ["<=9", "affected"],
    ["==9.0.0", "affected"],
    [">8", "affected"],
    ["<2", "not_affected"],
    ["=1.0", "not_affected"]
  ])("accepts the simple PyPI clause %j", (range, verdict) => {
    expect(pypi("9.0.0", [range]).verdict).toBe(verdict);
  });

  it.each([
    "^1.2",
    "~1.2",
    "1.x",
    "1.*",
    "*",
    "1.2",
    "1.2.3",
    "1.0 - 2.0",
    "<2.0.0-rc1",
    ">=1.0.0-beta,<2.0",
    ">=1.0 <2.0",
    "<1.0 || >=2.0",
    ">=x",
    ""
  ])("treats the PyPI range %j as unusable", (range) => {
    // 9.0.0 and 1.5.0 would fall on different sides of most of these
    for (const version of ["9.0.0", "1.5.0"]) {
      const result = pypi(version, [range]);
      expect(result.verdict).toBe("unknown");
      expect(result.reason).toMatch(/range/i);
    }
  });

  it.each([
    "^4.17.0",
    "~4.17.0",
    "4.x",
    "4.0.0 - 4.17.20",
    "<4.17.21-rc1",
    ">=4.0.0 <5.0.0",
    "<1.0.0 || >=4.0.0"
  ])("keeps full semver for the npm range %j", (range) => {
    expect(match({}, { affectedRanges: [range] }).verdict).toBe("affected");
  });
});

describe("ranges that say nothing about versions", () => {
  const REASON = /a version range could not be interpreted/;
  const matchAll = [
    "+4.19.2",
    "*",
    "x",
    "",
    ">=0",
    ">=0.0.0",
    ">=0.0.0-0",
    ">=*",
    "<1.0.0 || *",
    "<1.0.0 || >=0.0.0"
  ];

  it.each(matchAll)("does not use the match-all range %j", (range) => {
    expect(normalizeRange(range, "npm")).toBeUndefined();
    const result = match({}, { affectedRanges: [range] });
    expect(result.verdict).toBe("unknown");
    expect(result.reason).toMatch(REASON);
  });

  // Even though another range covers the version
  it.each(matchAll)("reports unknown for the advisory with %j", (range) => {
    const result = match({}, { affectedRanges: [range, "<5.0.0"] });
    expect(result.verdict).toBe("unknown");
    expect(result.reason).toMatch(REASON);
  });

  it.each(["+4.19.2", ">=0"])("applies to the PyPI range %j", (range) => {
    expect(normalizeRange(range, "PyPI")).toBeUndefined();
    const result = match(
      { ecosystem: "PyPI" },
      { ecosystem: "PyPI", affectedRanges: [range, "<5.0.0"] }
    );
    expect(result.verdict).toBe("unknown");
  });

  // semver reads "<x" as matching nothing, which would clear every service
  it("does not clear a service with a range that matches nothing", () => {
    const result = match({}, { affectedRanges: ["<x"] });
    expect(result.verdict).toBe("unknown");
    expect(result.reason).toMatch(REASON);
  });

  it.each(["<4.17.21", "4.17.20", "=4.17.20", ">=0.0.1", "^4.17.0"])(
    "still uses the range %j",
    (range) => {
      expect(normalizeRange(range, "npm")).toBe(range);
    }
  );
});
