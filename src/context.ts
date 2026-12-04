// What the chat model is told and shown
import type { ModelMessage, UIMessage } from "ai";
import {
  MAX_CONTEXT_CHARS,
  MAX_CONTEXT_MESSAGES,
  MAX_MESSAGE_CHARS
} from "./limits";

// The part type of a workflow's triage result
export const TRIAGE_PART = "data-triage";

export const SYSTEM_PROMPT =
  "You help an engineer triage security advisories. Be precise and say when you don't know. " +
  'Never produce triage verdicts or triage summaries. If the user pastes an advisory, tell them to click "Triage this advisory".';
export const INVENTORY_PROMPT =
  "Use list_inventory for questions about what we run.";

export function messageText(message: UIMessage) {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");
}

// Triage results are left out so the model has nothing to imitate. The id check
// also covers summaries stored as plain text by earlier versions.
function isTriageResult({ id, role, parts }: UIMessage) {
  return (
    parts.some((part) => part.type === TRIAGE_PART) ||
    (role === "assistant" && id.startsWith("triage-"))
  );
}

// Text only, newest first until a limit is reached. Oversized user messages stay
// in the chat history but are never sent to the model.
export function recentMessages(messages: UIMessage[]): ModelMessage[] {
  const recent: { role: "user" | "assistant"; content: string }[] = [];
  let total = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const { role } = messages[i];
    const content = messageText(messages[i]);
    if (role === "system" || !content || isTriageResult(messages[i])) continue;
    if (role === "user" && content.length > MAX_MESSAGE_CHARS) continue;
    total += content.length;
    if (recent.length > 0 && total > MAX_CONTEXT_CHARS) break;
    recent.unshift({ role, content });
    if (recent.length === MAX_CONTEXT_MESSAGES) break;
  }

  return recent;
}
