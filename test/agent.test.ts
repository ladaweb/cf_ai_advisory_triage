// The agent and workflow classes run here on stand-ins for their Cloudflare
// base classes, with a real in-memory SQLite database.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FindingsPanel } from "../src/findings-panel";
import { TriageAgent } from "../src/server";
import { TriageWorkflow } from "../src/workflow";
import { MAX_MESSAGE_CHARS } from "../src/limits";
import { TRIAGE_REDIRECT } from "../src/advisory-intent";
import { instanceName } from "../src/instance";
import { decide } from "../src/remediation";

const callableMethods = vi.hoisted(() => [] as string[]);

vi.mock("agents", () => ({
  callable: () => (method: unknown, context: { name: string }) => {
    callableMethods.push(context.name);
    return method;
  },
  routeAgentRequest: async () => null
}));

vi.mock("agents/workflows", () => ({ AgentWorkflow: class {} }));

vi.mock("@cloudflare/ai-chat", () => ({
  AIChatAgent: class {
    messages: { id: string }[] = [];
    db = new DatabaseSync(":memory:");
    metadata: unknown;
    sql(strings: TemplateStringsArray, ...values: string[]) {
      return this.db.prepare(strings.join("?")).all(...values);
    }
    async persistMessages(messages: { id: string }[]) {
      this.messages = messages;
    }
    broadcast() {}
    async runWorkflow(_name: string, _params: unknown, options: object) {
      this.metadata = (options as { metadata: unknown }).metadata;
      return "wf-1";
    }
    getWorkflow() {
      return { metadata: this.metadata };
    }
  }
}));

type FakeAgent = TriageAgent & {
  db: DatabaseSync;
  runWorkflow: (...args: unknown[]) => Promise<string>;
};

function startAgent() {
  const agent = new (TriageAgent as unknown as new () => FakeAgent)();
  agent.onStart();
  return agent;
}

const ADVISORY = "npm lodash before 4.17.21 is vulnerable.";

const caseRows = (agent: FakeAgent) =>
  agent.db.prepare("SELECT id, status FROM cases").all();

const chat = (agent: FakeAgent) =>
  agent.messages.map((message) => {
    const { role, parts } = message as unknown as {
      role: string;
      parts: { type: string; text?: string; data?: { text: string } }[];
    };
    const [part] = parts;
    return [role, part.text ?? part.data?.text, part.type];
  });

// Runs a step the way Workflows does: once, plus up to `retries.limit` retries
const step = {
  do: async (_name: string, ...args: unknown[]) => {
    const run = args.at(-1) as () => Promise<unknown>;
    const config = args.length > 1 ? args[0] : undefined;
    const limit =
      (config as { retries?: { limit: number } })?.retries?.limit ?? 0;
    for (let attempt = 0; ; attempt++) {
      try {
        return await run();
      } catch (error) {
        if (attempt >= limit) throw error;
      }
    }
  }
};

describe("failed triage", () => {
  it("marks the case failed and says it was not assessed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const agent = startAgent();
    const caseId = await agent.startTriage(ADVISORY);

    const run = vi.fn(async () => ({ response: "not json" }));
    const workflow =
      new (TriageWorkflow as unknown as new () => TriageWorkflow)();
    Object.assign(workflow, { env: { AI: { run } } });
    const failure = await workflow
      .run({ payload: { caseId, advisory: ADVISORY } } as never, step as never)
      .catch((error: Error) => error.message);

    expect(run).toHaveBeenCalledTimes(3);
    expect(failure).toMatch(/not valid JSON/);

    // The agents library passes an uncaught workflow error to this callback
    await agent.onWorkflowError("TRIAGE_WORKFLOW", "wf-1", String(failure));
    await agent.onWorkflowError("TRIAGE_WORKFLOW", "wf-1", String(failure));

    expect(caseRows(agent)).toEqual([{ id: caseId, status: "failed" }]);
    expect(chat(agent)).toEqual([
      ["user", ADVISORY, "text"],
      ["assistant", expect.stringContaining("was not assessed"), "data-triage"]
    ]);
  });

  it("does the same if the workflow can't be started", async () => {
    const agent = startAgent();
    agent.runWorkflow = async () => {
      throw new Error("no binding");
    };
    await expect(agent.startTriage(ADVISORY)).rejects.toThrow("no binding");
    expect(caseRows(agent)).toMatchObject([{ status: "failed" }]);
    expect(chat(agent).at(-1)?.[1]).toContain("was not assessed");
  });
});

describe("startTriage", () => {
  it("posts nothing for an advisory over the limit", async () => {
    const agent = startAgent();
    await expect(
      agent.startTriage("x".repeat(MAX_MESSAGE_CHARS + 1))
    ).rejects.toThrow(/too long/);
    expect(agent.messages).toEqual([]);
    expect(caseRows(agent)).toEqual([]);
  });

  it("shares client access only with getCases and markRemediated", () => {
    expect(callableMethods).toEqual([
      "startTriage",
      "getCases",
      "markRemediated"
    ]);
  });
});

describe("onChatMessage", () => {
  it("answers an advisory question without calling the model", async () => {
    const agent = startAgent();
    const run = vi.fn();
    Object.assign(agent, {
      env: { AI: { run } },
      messages: [
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Which services are affected?" }]
        }
      ]
    });
    const response = await agent.onChatMessage(undefined);
    expect(await response?.text()).toBe(TRIAGE_REDIRECT);
    expect(run).not.toHaveBeenCalled();
  });
});

// An agent whose case has been triaged by the workflow's callbacks
async function triagedAgent() {
  const agent = startAgent();
  const caseId = await agent.startTriage(ADVISORY);
  const finding = (service: string, verdict: "affected" | "not_affected") => ({
    service,
    verdict,
    reason: "r",
    unverified: false
  });
  const assessment = {
    status: "assessed" as const,
    extraction: {
      ecosystem: "npm" as const,
      package: "lodash",
      affectedRanges: ["<4.17.21"]
    },
    unverifiedFields: [],
    findings: [
      finding("checkout-api", "affected"),
      finding("auth-service", "not_affected")
    ]
  };
  const complete = async () => {
    agent.saveTriage(caseId, assessment);
    await agent.onWorkflowComplete("TRIAGE_WORKFLOW", "wf-1", {
      caseId,
      assessment
    });
  };
  await complete();
  return { agent, caseId, complete };
}

// Everything a remediation could change
const snapshot = (agent: FakeAgent) =>
  JSON.stringify([
    agent.db.prepare("SELECT * FROM findings ORDER BY service").all(),
    agent.db.prepare("SELECT * FROM remediations").all(),
    agent.messages
  ]);

const card = (agent: FakeAgent) =>
  (agent.messages.at(-1) as unknown as { parts: { data: object }[] }).parts[0]
    .data;

describe("remediation approval", () => {
  it("approve marks the finding, records when and updates the card", async () => {
    const { agent, caseId, complete } = await triagedAgent();
    const { remediatedAt } = await agent.markRemediated(
      caseId,
      "checkout-api",
      "upgraded"
    );

    expect(agent.db.prepare("SELECT * FROM remediations").all()).toEqual([
      {
        case_id: caseId,
        service: "checkout-api",
        note: "upgraded",
        remediated_at: remediatedAt
      }
    ]);
    const expected = {
      findings: [
        { service: "auth-service", verdict: "not_affected" },
        { service: "checkout-api", verdict: "remediated", remediatedAt }
      ]
    };
    expect(card(agent)).toMatchObject(expected);

    // A retried step or repeated callback must not undo it
    await complete();
    expect(card(agent)).toMatchObject(expected);
  });

  it("reject changes nothing", async () => {
    const { agent, caseId } = await triagedAgent();
    const before = snapshot(agent);
    const mark = vi.fn(() => agent.markRemediated(caseId, "checkout-api"));
    await decide("reject", mark);
    expect(mark).not.toHaveBeenCalled();
    expect(snapshot(agent)).toBe(before);

    await decide("approve", mark);
    expect(mark).toHaveBeenCalledOnce();
  });

  it.each([
    ["an invalid caseId", "no-such-case", "checkout-api", /unknown case/i],
    ["an SQL-like caseId", "' OR 1=1 --", "checkout-api", /unknown case/i],
    ["a service not in the case", null, "image-resizer", /no finding/i],
    ["a not_affected finding", null, "auth-service", /only affected/i]
  ])("refuses %s", async (_name, badCase, service, message) => {
    const { agent, caseId } = await triagedAgent();
    const before = snapshot(agent);
    await expect(
      agent.markRemediated(badCase ?? caseId, service)
    ).rejects.toThrow(message);
    expect(snapshot(agent)).toBe(before);
  });

  it("refuses another instance's case", async () => {
    const { caseId } = await triagedAgent();
    const other = startAgent();
    await expect(other.markRemediated(caseId, "checkout-api")).rejects.toThrow(
      /unknown case/i
    );
  });

  it("refuses to remediate twice or take a very long note", async () => {
    const { agent, caseId } = await triagedAgent();
    await expect(
      agent.markRemediated(caseId, "checkout-api", "x".repeat(501))
    ).rejects.toThrow(/under 500/);
    await agent.markRemediated(caseId, "checkout-api");
    await expect(agent.markRemediated(caseId, "checkout-api")).rejects.toThrow(
      /only affected/i
    );
  });
});

describe("instanceName", () => {
  it("keeps one random name per browser", () => {
    const browser = () => {
      const items = new Map<string, string>();
      return {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value)
      } as Storage;
    };
    const first = browser();
    const name = instanceName(first);
    expect(instanceName(first)).toBe(name);
    expect(instanceName(browser())).not.toBe(name);
    expect(name).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("findings panel data", () => {
  const extraction = {
    ecosystem: "npm" as const,
    package: "lodash",
    affectedRanges: ["<4.17.21"]
  };

  it("loads findings with package, version, reason and remediation", async () => {
    const { agent, caseId } = await triagedAgent();
    const { remediatedAt } = await agent.markRemediated(
      caseId,
      "checkout-api",
      "upgraded"
    );
    // Clearing the chat must not matter
    agent.messages = [];

    const [loaded] = await agent.getCases();
    expect(loaded).toMatchObject({
      id: caseId,
      status: "triaged",
      details: { package: "lodash", outcome: "assessed", message: null }
    });
    expect(loaded.findings).toEqual([
      {
        service: "auth-service",
        package: "lodash",
        version: null,
        verdict: "not_affected",
        reason: "r",
        note: null,
        remediatedAt: null
      },
      {
        service: "checkout-api",
        package: "lodash",
        version: "4.17.20",
        verdict: "remediated",
        reason: "r",
        note: "upgraded",
        remediatedAt
      }
    ]);
  });

  it("lists the latest case first, whatever its outcome", async () => {
    const { agent, caseId: first } = await triagedAgent();
    const unassessed = await agent.startTriage(ADVISORY);
    agent.saveTriage(unassessed, {
      status: "could_not_assess",
      reason: "Bad package name.",
      extraction,
      unverifiedFields: ["package"]
    });
    const running = await agent.startTriage(ADVISORY);

    const cases = await agent.getCases();
    expect(cases.map(({ id }) => id)).toEqual([running, unassessed, first]);
    expect(cases[0]).toMatchObject({
      status: "running",
      details: null,
      findings: [],
      excerpt: ADVISORY
    });
    expect(cases[1].details).toMatchObject({
      outcome: "could_not_assess",
      message: "Bad package name.",
      unverifiedFields: ["package"]
    });
  });

  it("keeps the version seen at triage time", async () => {
    const { agent } = await triagedAgent();
    agent.db.exec("UPDATE inventory SET version = '9.9.9'");
    const finding = (await agent.getCases())[0].findings[1];
    expect(finding.version).toBe("4.17.20");
  });

  it("only remediates the rows of a service that need it", async () => {
    const agent = startAgent();
    const caseId = await agent.startTriage(ADVISORY);
    agent.saveTriage(caseId, {
      status: "assessed",
      extraction,
      unverifiedFields: [],
      findings: (["affected", "not_affected"] as const).map((verdict) => ({
        service: "checkout-api",
        verdict,
        reason: verdict,
        unverified: false
      }))
    });
    await agent.markRemediated(caseId, "checkout-api", "n");
    expect(
      (await agent.getCases())[0].findings.map((f) => [f.verdict, f.note])
    ).toEqual([
      ["remediated", "n"],
      ["not_affected", null]
    ]);
  });

  it("is empty for another instance", async () => {
    await triagedAgent();
    expect(await startAgent().getCases()).toEqual([]);
  });

  it("renders labels, colors and buttons", async () => {
    const { agent, caseId } = await triagedAgent();
    const render = async () =>
      renderToStaticMarkup(
        createElement(FindingsPanel, {
          cases: await agent.getCases(),
          selectedId: null,
          onSelect: () => {},
          onApprove: async () => {}
        })
      );

    const before = await render();
    expect(before).toContain("bg-red-600");
    expect(before).toContain("bg-gray-400");
    expect(before.match(/>Approve</g)).toHaveLength(1);

    await agent.markRemediated(caseId, "checkout-api", "upgraded");
    const after = await render();
    expect(after).toContain("marked remediated by reviewer (not re-verified)");
    expect(after).toContain("bg-green-600");
    expect(after).toContain("upgraded");
    expect(after).not.toContain(">Approve<");
  });

  it("switches to an earlier case, and shows unknown in amber", async () => {
    const { agent, caseId: earlier } = await triagedAgent();
    const latest = await agent.startTriage(ADVISORY);
    agent.saveTriage(latest, {
      status: "assessed",
      extraction,
      unverifiedFields: [],
      findings: [
        {
          service: "billing",
          verdict: "unknown",
          reason: "version is empty",
          unverified: false
        }
      ]
    });
    const cases = await agent.getCases();
    const render = (selectedId: string | null) =>
      renderToStaticMarkup(
        createElement(FindingsPanel, {
          cases,
          selectedId,
          onSelect: () => {},
          onApprove: async () => {}
        })
      );

    expect(render(null)).toContain("billing");
    expect(render(null)).toContain("bg-amber-400");
    expect(render(null)).not.toContain("checkout-api");
    expect(render(earlier)).toContain("checkout-api");
    expect(render(earlier)).not.toContain("billing");
  });

  it("never shows a case without findings as an all clear", async () => {
    const agent = startAgent();
    const caseId = await agent.startTriage(ADVISORY);
    agent.saveTriage(caseId, {
      status: "no_matching_services",
      note: "The inventory may be incomplete.",
      extraction,
      unverifiedFields: []
    });
    const html = renderToStaticMarkup(
      createElement(FindingsPanel, {
        cases: await agent.getCases(),
        selectedId: null,
        onSelect: () => {},
        onApprove: async () => {}
      })
    );
    expect(html).toContain("No matching services.");
    expect(html).toContain("The inventory may be incomplete.");
    expect(html).toContain("not covered");
  });
});

describe("a resolved alias in the panel", () => {
  it("records the inventory package, its version and the advisory's name", async () => {
    const agent = startAgent();
    const caseId = await agent.startTriage(ADVISORY);
    agent.saveTriage(caseId, {
      status: "assessed",
      resolvedAlias: "express",
      extraction: {
        ecosystem: "npm",
        package: "express.js",
        affectedRanges: ["<4.19.2"]
      },
      unverifiedFields: [],
      findings: [
        {
          service: "checkout-api",
          verdict: "affected",
          reason: "r",
          unverified: false
        }
      ]
    });
    const cases = await agent.getCases();
    expect(cases[0].details).toMatchObject({
      package: "express",
      resolvedFrom: "express.js"
    });
    expect(cases[0].findings[0].version).toBe("4.17.1");
    const html = renderToStaticMarkup(
      createElement(FindingsPanel, {
        cases,
        selectedId: null,
        onSelect: () => {},
        onApprove: async () => {}
      })
    );
    expect(html).toContain("Package alias resolved");
  });
});
