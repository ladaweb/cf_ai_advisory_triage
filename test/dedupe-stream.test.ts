import { readFileSync } from "node:fs";
import { streamText, tool } from "ai";
import { z } from "zod";
import { createWorkersAI } from "workers-ai-provider";
import { describe, expect, it } from "vitest";
import { withDedupedStream } from "../src/dedupe-stream";

// Captured from @cf/meta/llama-3.3-70b-instruct-fp8-fast, with ids removed.
const captured = readFileSync(
  new URL("./fixtures/llama-3.3.sse", import.meta.url),
  "utf8"
);

const sse = (...events: object[]) =>
  [...events.map((e) => JSON.stringify(e)), "[DONE]"]
    .map((data) => `data: ${data}\n\n`)
    .join("");

const both = (token: string) => ({
  choices: [{ index: 0, delta: { content: token } }],
  response: token
});

// Runs the stream through the wrapper and the real provider. A small chunk size
// splits events across reads, as a network can.
function run(body: string, chunkSize = body.length) {
  const bytes = new TextEncoder().encode(body);
  const ai = {
    run: async () =>
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < bytes.length; i += chunkSize) {
            controller.enqueue(bytes.slice(i, i + chunkSize));
          }
          controller.close();
        }
      })
  } as unknown as Ai;

  const workersai = createWorkersAI({ binding: withDedupedStream(ai) });
  return streamText({
    model: workersai("@cf/meta/llama-3.3-70b-instruct-fp8-fast"),
    prompt: "test",
    tools: {
      list_inventory: tool({
        inputSchema: z.object({ service: z.string() })
      })
    }
  });
}

const toolCalls = async (body: string) => await run(body).toolCalls;

async function textDeltas(body: string, chunkSize?: number) {
  const result = run(body, chunkSize);
  const deltas: string[] = [];
  for await (const delta of result.textStream) deltas.push(delta);
  return deltas;
}

describe("withDedupedStream", () => {
  const tokens = ["Hello", ", I am", " here to help", "."];

  it("yields each token once when both fields are present", async () => {
    expect(await textDeltas(captured)).toEqual(tokens);
  });

  it("handles events split across chunks", async () => {
    expect(await textDeltas(captured, 7)).toEqual(tokens);
  });

  it("keeps text from an event with only response", async () => {
    expect(await textDeltas(sse({ response: "Only native" }))).toEqual([
      "Only native"
    ]);
  });

  it("does not double tool call arguments", async () => {
    const fragments = [
      { id: "call-1", index: 0, function: { name: "list_inventory" } },
      { index: 0, function: { arguments: '{"service": "' } },
      { index: 0, function: { arguments: 'auth-service"}' } }
    ];
    const body = sse(
      ...fragments.map((call) => ({
        choices: [{ index: 0, delta: { tool_calls: [call] } }],
        tool_calls: [call]
      }))
    );
    const [call] = await toolCalls(body);
    expect(call.input).toEqual({ service: "auth-service" });
  });

  it("keeps a word the model really repeats", async () => {
    expect(await textDeltas(sse(both("no"), both(" no")))).toEqual([
      "no",
      " no"
    ]);
  });
});
