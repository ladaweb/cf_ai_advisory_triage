// The agent and workflow classes run here on stand-ins for their Cloudflare
// base classes, with a real in-memory SQLite database.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { TriageAgent } from "../src/server";
import { TriageWorkflow } from "../src/workflow";
import { MAX_MESSAGE_CHARS } from "../src/limits";
import { TRIAGE_REDIRECT } from "../src/advisory-intent";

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

  it("is the only method clients can call", () => {
    expect(callableMethods).toEqual(["startTriage"]);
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
