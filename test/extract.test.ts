import { describe, expect, it, vi } from "vitest";
import { extractAdvisory } from "../src/extract";
import { matchAdvisory } from "../src/matcher";

const ADVISORY = `CVE-2021-23337: npm package lodash versions before 4.17.21 are
vulnerable to command injection via the template function. Upgrade to 4.17.21.`;

// Names no ecosystem
const ADVISORY_BARE = "CVE-2021-23337: lodash before 4.17.21.";

const PYPI_ADVISORY = `The PyPI package python_dateutil 2.0 up to, but not including, 2.8.2 is
affected. Fixed in 2.8.2.`;

const correct = {
  cveId: "CVE-2021-23337",
  ecosystem: "npm",
  package: "lodash",
  affectedRanges: ["<4.17.21"],
  fixedVersion: "4.17.21"
};

// An AI binding whose model answers with `response`
function mockAi(response: unknown) {
  const run = vi.fn(async (..._args: unknown[]) => ({ response }));
  return { ai: { run } as unknown as Ai, run };
}

const extract = (response: unknown, advisory = ADVISORY) =>
  extractAdvisory(mockAi(response).ai, advisory);

describe("extractAdvisory", () => {
  it("returns a correct answer with nothing unverified", async () => {
    expect(await extract(correct)).toEqual({
      extraction: correct,
      unverifiedFields: []
    });
  });

  it("accepts the answer as a JSON string", async () => {
    expect(await extract(JSON.stringify(correct))).toEqual({
      extraction: correct,
      unverifiedFields: []
    });
  });

  it("asks for JSON schema output, without tools or streaming", async () => {
    const { ai, run } = mockAi(correct);
    await extractAdvisory(ai, ADVISORY);
    const [model, inputs] = run.mock.calls[0];
    expect(model).toBe("@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    expect(inputs).toMatchObject({
      response_format: { type: "json_schema" }
    });
    expect(inputs).not.toHaveProperty("tools");
    expect(inputs).not.toHaveProperty("stream");
  });

  it.each(["left-pad", "lodas", "dash"])(
    "flags the made-up package name %j",
    async (name) => {
      const result = await extract({ ...correct, package: name });
      expect(result).toMatchObject({ unverifiedFields: ["package"] });
    }
  );

  it("does not verify a name found only inside a longer one", async () => {
    const result = await extract(correct, "npm: lodash-es before 4.17.21");
    expect(result).toMatchObject({ unverifiedFields: ["cveId", "package"] });
  });

  it("flags a CVE id that is not in the text", async () => {
    const result = await extract({ ...correct, cveId: "CVE-2021-2333" });
    expect(result).toMatchObject({ unverifiedFields: ["cveId"] });
  });

  it("treats an empty or null optional field as absent", async () => {
    const result = await extract({
      ...correct,
      cveId: "",
      fixedVersion: null
    });
    expect(result).toMatchObject({ unverifiedFields: [] });
    expect(result).not.toHaveProperty("extraction.cveId", "");
  });

  it.each([[[]], [["all versions"]], [["<4.17.21", ""]], [["+4.17.21"]]])(
    "flags unusable ranges: %j",
    async (affectedRanges) => {
      const result = await extract({ ...correct, affectedRanges });
      expect(result).toMatchObject({ unverifiedFields: ["affectedRanges"] });
    }
  );

  it("handles a PyPI advisory with comma-separated ranges", async () => {
    const response = {
      ecosystem: "PyPI",
      package: "Python-Dateutil",
      affectedRanges: [">=2.0,<2.8.2"],
      fixedVersion: "2.8.2"
    };
    const result = await extract(response, PYPI_ADVISORY);
    expect(result).toEqual({ extraction: response, unverifiedFields: [] });

    // The extraction can go straight into the matcher
    if ("error" in result) throw new Error(result.error);
    const now = new Date("2026-06-30T00:00:00Z");
    const row = {
      service: "report-worker",
      ecosystem: "PyPI",
      package: "python.dateutil",
      version: "2.8",
      last_seen: now.toISOString()
    };
    expect(matchAdvisory(result.extraction, [row], now)[0].verdict).toBe(
      "affected"
    );
  });

  it("flags a space-separated PyPI range, as the matcher would", async () => {
    const result = await extract(
      {
        ecosystem: "PyPI",
        package: "python_dateutil",
        affectedRanges: [">=2.0 <2.8.2"]
      },
      PYPI_ADVISORY
    );
    expect(result).toMatchObject({ unverifiedFields: ["affectedRanges"] });
  });

  it("returns an error for broken JSON", async () => {
    const broken = '{"ecosystem": "npm", "package": "lod';
    expect(await extract(broken)).toEqual({
      error: "Model output is not valid JSON",
      rawOutput: broken
    });
  });

  it.each([
    undefined,
    null,
    42,
    "[]",
    { ...correct, ecosystem: "Maven" },
    { ...correct, package: "  " },
    { ...correct, affectedRanges: "<4.17.21" }
  ])("returns an error for the output %j", async (response) => {
    const result = await extract(response);
    expect(result).toHaveProperty("error");
    expect(result).not.toHaveProperty("extraction");
  });

  it("returns an error when the model call fails", async () => {
    const ai = {
      run: async () => {
        throw new Error("JSON Mode couldn't be met");
      }
    } as unknown as Ai;
    expect(await extractAdvisory(ai, ADVISORY)).toEqual({
      error: expect.stringContaining("JSON Mode couldn't be met")
    });
  });

  const unverified = async (overrides: object, advisory: string = ADVISORY) => {
    const result = await extract({ ...correct, ...overrides }, advisory);
    if ("error" in result) throw new Error(result.error);
    return result.unverifiedFields;
  };

  it("flags an invented range number and keeps the ranges", async () => {
    const result = await extract({ ...correct, affectedRanges: ["<4.17.1"] });
    expect(result).toMatchObject({
      unverifiedFields: ["affectedRanges"],
      extraction: { affectedRanges: ["<4.17.1"] }
    });
  });

  it("flags ranges if any one number is missing", async () => {
    const affectedRanges = ["<4.17.21", ">=3.0.0 <4.17.21"];
    expect(await unverified({ affectedRanges })).toEqual(["affectedRanges"]);
  });

  it("flags a fixedVersion that is not in the text", async () => {
    expect(await unverified({ fixedVersion: "4.17.22" })).toEqual([
      "fixedVersion"
    ]);
    expect(await unverified({ fixedVersion: "latest" })).toEqual([
      "fixedVersion"
    ]);
  });

  it.each([
    ["2.3", ">=2.3.0"],
    ["2.3.0", ">=2.3"],
    ["v2.3.0.", ">=2.3.0"],
    ["2.0-2.3", ">=2.0.0 <=2.3.0"],
    ["<=2.3,", "<=2.3.0"]
  ])("matches %j in the text with the range %j", async (written, range) => {
    const text = `npm lodash ${written} is affected`;
    const overrides = {
      cveId: undefined,
      fixedVersion: undefined,
      affectedRanges: [range]
    };
    expect(await unverified(overrides, text)).toEqual([]);
  });

  it.each([
    ["12.3.0", "inside a longer number"],
    ["2.3.0.1", "with a fourth part"],
    ["2.3.0-rc1", "only as a prerelease"],
    ["CVE-2024-2", "only in a CVE id"],
    ["log4j2.3", "only inside a name"],
    ["2024-02-03", "only in a date"]
  ])("does not find 2.3.0 or 2 in %j (%s)", async (written) => {
    const text = `npm lodash ${written}`;
    const overrides = {
      cveId: undefined,
      fixedVersion: undefined,
      affectedRanges: [written.startsWith("CVE") ? "<2" : "<2.3.0"]
    };
    expect(await unverified(overrides, text)).toEqual(["affectedRanges"]);
  });

  it.each([
    ["npm", "an npm package"],
    ["npm", "affects Node.js apps"],
    ["PyPI", "on PyPI"],
    ["PyPI", "pip install it"],
    ["PyPI", "a Python library"]
  ])("verifies the ecosystem %s from %j", async (ecosystem, hint) => {
    const fields = await unverified({ ecosystem }, `${ADVISORY_BARE} ${hint}`);
    expect(fields).not.toContain("ecosystem");
  });

  it.each([
    ["npm", "a Python pipeline"],
    ["PyPI", "an npm pipeline"],
    ["npm", "a nodes list"]
  ])("flags the ecosystem %s given %j", async (ecosystem, hint) => {
    const fields = await unverified({ ecosystem }, `${ADVISORY_BARE} ${hint}`);
    expect(fields).toContain("ecosystem");
  });

  it.each([
    ["npm", "JavaScript library"],
    ["npm", "Lodash"],
    ["npm", "lodash template"],
    ["npm", "@scope"],
    ["npm", ".hidden"],
    ["npm", "lodash()"],
    ["PyPI", "Python library"],
    ["PyPI", "-requests"],
    ["PyPI", "requests."],
    ["PyPI", "@scope/name"]
  ])("does not verify the invalid %s name %j", async (ecosystem, name) => {
    // The name is in the text, so only its format is wrong
    const fields = await unverified(
      { ecosystem, package: name },
      `${ADVISORY} Affects ${name} here`
    );
    expect(fields).toContain("package");
  });

  it.each([
    ["npm", "lodash"],
    ["npm", "@babel/core"],
    ["npm", "socket.io"],
    ["npm", "lodash_es-2"],
    ["PyPI", "Django"],
    ["PyPI", "zope.interface"],
    ["PyPI", "python_dateutil"]
  ])("verifies the valid %s name %j", async (ecosystem, name) => {
    const fields = await unverified(
      { ecosystem, package: name },
      `${ADVISORY} Affects ${name} here`
    );
    expect(fields).not.toContain("package");
  });

  it.each(["a JavaScript library", "for TypeScript users", "a Node.js module"])(
    "accepts %j as an npm hint",
    async (hint) => {
      expect(await unverified({}, `${ADVISORY_BARE} ${hint}`)).not.toContain(
        "ecosystem"
      );
    }
  );
});
