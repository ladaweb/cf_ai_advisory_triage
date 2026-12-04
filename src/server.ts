import { createWorkersAI } from "workers-ai-provider";
import { routeAgentRequest } from "agents";
import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import { streamText, type ModelMessage, type UIMessage } from "ai";
import {
  MAX_CONTEXT_CHARS,
  MAX_CONTEXT_MESSAGES,
  MAX_MESSAGE_CHARS,
  MESSAGE_TOO_LONG
} from "./limits";
import { withDedupedStream } from "./dedupe-stream";

function messageText(message: UIMessage) {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");
}

// Text only, newest first until a limit is reached. Oversized user messages stay
// in the chat history but are never sent to the model.
function recentMessages(messages: UIMessage[]): ModelMessage[] {
  const recent: { role: "user" | "assistant"; content: string }[] = [];
  let total = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const { role } = messages[i];
    const content = messageText(messages[i]);
    if (role === "system" || !content) continue;
    if (role === "user" && content.length > MAX_MESSAGE_CHARS) continue;
    total += content.length;
    if (recent.length > 0 && total > MAX_CONTEXT_CHARS) break;
    recent.unshift({ role, content });
    if (recent.length === MAX_CONTEXT_MESSAGES) break;
  }

  return recent;
}

export class TriageAgent extends AIChatAgent<Env> {
  maxPersistedMessages = 100;
  chatRecovery = true;

  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const latest = [...this.messages]
      .reverse()
      .find((message) => message.role === "user");
    if (latest && messageText(latest).length > MAX_MESSAGE_CHARS) {
      return new Response(MESSAGE_TOO_LONG);
    }

    const workersai = createWorkersAI({
      binding: withDedupedStream(this.env.AI)
    });

    const result = streamText({
      model: workersai("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        sessionAffinity: this.sessionAffinity
      }),
      system:
        "You help an engineer triage security advisories. Be precise and say when you don't know.",
      messages: recentMessages(this.messages),
      maxOutputTokens: 1024,
      abortSignal: options?.abortSignal
    });

    return result.toUIMessageStreamResponse();
  }
}

export default {
  async fetch(request: Request, env: Env) {
    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;
