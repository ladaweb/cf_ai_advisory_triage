import { createWorkersAI } from "workers-ai-provider";
import { callable, routeAgentRequest } from "agents";
import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import { stepCountIs, streamText, tool, type UIMessage } from "ai";
import { z } from "zod";
import {
  createCase,
  getCaseStatus,
  listFindings,
  loadCases,
  saveCaseDetails,
  recordRemediation,
  initDatabase,
  inventoryNames,
  listInventory,
  saveFindings,
  setCaseStatus
} from "./db";
import { summarize } from "./summary";
import { normalizeName } from "./matcher";
import { needsTriage, TRIAGE_REDIRECT } from "./advisory-intent";
import { canRemediate, MAX_NOTE_CHARS, type CardFinding } from "./remediation";
import {
  INVENTORY_PROMPT,
  messageText,
  recentMessages,
  SYSTEM_PROMPT,
  TRIAGE_PART
} from "./context";
import type { Assessment } from "./triage";
import { isInventoryQuestion } from "./inventory-intent";
import { MAX_MESSAGE_CHARS, MESSAGE_TOO_LONG } from "./limits";
import { withDedupedStream } from "./dedupe-stream";

export { TriageWorkflow } from "./workflow";

export class TriageAgent extends AIChatAgent<Env> {
  maxPersistedMessages = 100;
  chatRecovery = true;

  onStart() {
    initDatabase(this.sql.bind(this));
  }

  // Called by the UI button, never by the model
  @callable()
  async startTriage(advisory: string) {
    const text = typeof advisory === "string" ? advisory.trim() : "";
    if (!text) throw new Error("Paste an advisory first.");
    if (text.length > MAX_MESSAGE_CHARS) throw new Error(MESSAGE_TOO_LONG);

    const caseId = crypto.randomUUID();
    createCase(this.sql.bind(this), caseId, text);
    this.casesChanged();
    // Shown next to the summary so the two can be compared. This only stores
    // the message: it doesn't start a chat reply.
    await this.postMessage(`triage-advisory-${caseId}`, "user", {
      type: "text",
      text
    });
    try {
      await this.runWorkflow(
        "TRIAGE_WORKFLOW",
        { caseId, advisory: text },
        { metadata: { caseId } }
      );
    } catch (error) {
      await this.failCase(caseId);
      throw error;
    }
    return caseId;
  }

  // Read-only, for the findings panel
  @callable()
  async getCases() {
    return loadCases(this.sql.bind(this));
  }

  // Only the Approve button calls this: it is not a model tool. The case and
  // finding are looked up in this instance's own database.
  @callable()
  async markRemediated(caseId: string, service: string, note = "") {
    if ([caseId, service, note].some((value) => typeof value !== "string")) {
      throw new Error("Invalid request.");
    }
    if (note.length > MAX_NOTE_CHARS) {
      throw new Error(`Keep the note under ${MAX_NOTE_CHARS} characters.`);
    }
    const sql = this.sql.bind(this);
    if (getCaseStatus(sql, caseId) === undefined) {
      throw new Error("Unknown case.");
    }
    const matches = listFindings(sql, caseId).filter(
      (finding) => finding.service === service
    );
    if (matches.length === 0) {
      throw new Error("This case has no finding for that service.");
    }
    if (!matches.some((finding) => canRemediate(finding.verdict))) {
      throw new Error("Only affected or unknown findings can be remediated.");
    }

    const remediatedAt = new Date().toISOString();
    recordRemediation(sql, caseId, service, note, remediatedAt);
    await this.refreshCard(caseId);
    this.casesChanged();
    return { remediatedAt };
  }

  // The next two are RPC methods for TriageWorkflow (not callable by clients)
  loadInventory() {
    return listInventory(this.sql.bind(this));
  }

  saveTriage(caseId: string, assessment: Assessment) {
    this.saveDetails(caseId, assessment);
    const findings =
      assessment.status === "assessed" ? assessment.findings : [];
    saveFindings(
      this.sql.bind(this),
      caseId,
      findings.map((finding) => ({
        ...finding,
        reason: finding.unverified
          ? `${finding.reason} (version ranges not verified)`
          : finding.reason
      }))
    );
  }

  private saveDetails(caseId: string, assessment: Assessment) {
    const sql = this.sql.bind(this);
    const { extraction, unverifiedFields, status } = assessment;
    const name = (value: string) => normalizeName(value, extraction.ecosystem);
    const { resolvedAlias } = assessment;
    const matched = resolvedAlias ?? extraction.package;
    const versions: Record<string, string> = {};
    for (const row of listInventory(sql)) {
      if (name(row.package) !== name(matched)) continue;
      const version = row.version || "(version unknown)";
      versions[row.service] = versions[row.service]
        ? `${versions[row.service]}, ${version}`
        : version;
    }
    saveCaseDetails(sql, caseId, {
      package: matched,
      ...(resolvedAlias && { resolvedFrom: extraction.package }),
      ecosystem: extraction.ecosystem,
      affectedRanges: extraction.affectedRanges,
      unverifiedFields,
      outcome: status,
      message:
        assessment.status === "could_not_assess"
          ? assessment.reason
          : assessment.status === "no_matching_services"
            ? assessment.note
            : null,
      versions
    });
  }

  private casesChanged() {
    this.broadcast(JSON.stringify({ type: "cases-changed" }));
  }

  async onWorkflowProgress(
    _workflowName: string,
    _instanceId: string,
    progress: unknown
  ) {
    const { step } = progress as { step?: string };
    this.broadcast(JSON.stringify({ type: "triage-progress", step }));
  }

  async onWorkflowComplete(
    _workflowName: string,
    _instanceId: string,
    result?: unknown
  ) {
    const { caseId, assessment } = result as {
      caseId: string;
      assessment: Assessment;
    };
    // A repeated callback must not repost over a card with later approvals
    if (this.messages.some(({ id }) => id === `triage-${caseId}`)) {
      await this.refreshCard(caseId);
      return;
    }
    await this.postTriageMessage(caseId, summarize(assessment));
  }

  async onWorkflowError(
    _workflowName: string,
    instanceId: string,
    error: string
  ) {
    console.error("Triage workflow failed:", error);
    const caseId = String(
      this.getWorkflow(instanceId)?.metadata?.caseId ?? instanceId
    );
    await this.failCase(caseId);
  }

  private async failCase(caseId: string) {
    setCaseStatus(this.sql.bind(this), caseId, "failed");
    await this.postTriageMessage(
      caseId,
      "**Triage failed, so this advisory was not assessed.** No conclusion can be drawn about any service. Please try again."
    );
  }

  // The id comes from the case, so a repeated callback updates the same message
  private async postTriageMessage(caseId: string, text: string) {
    // A data part, which the chat model's replies can't contain, so only this
    // code can produce a triage card
    await this.postMessage(`triage-${caseId}`, "assistant", {
      type: TRIAGE_PART,
      data: { text, caseId, findings: this.cardFindings(caseId) }
    });
    this.broadcast(JSON.stringify({ type: "triage-done" }));
    this.casesChanged();
  }

  // Verdicts shown on the card always come from the database
  private cardFindings(caseId: string): CardFinding[] {
    return listFindings(this.sql.bind(this), caseId).map((finding) => ({
      service: finding.service,
      verdict: finding.verdict,
      remediatedAt: finding.remediated_at ?? undefined
    }));
  }

  private async refreshCard(caseId: string) {
    const card = this.messages.find(({ id }) => id === `triage-${caseId}`);
    const part = card?.parts[0];
    if (part?.type !== TRIAGE_PART) return;
    const { data } = part as { data: { text: string } };
    await this.postMessage(`triage-${caseId}`, "assistant", {
      type: TRIAGE_PART,
      data: { ...data, findings: this.cardFindings(caseId) }
    });
  }

  private async postMessage(
    id: string,
    role: "user" | "assistant",
    part: UIMessage["parts"][number]
  ) {
    const message: UIMessage = { id, role, parts: [part] };
    // Replace in place if it is already there
    const exists = this.messages.some((m) => m.id === id);
    await this.persistMessages(
      exists
        ? this.messages.map((m) => (m.id === id ? message : m))
        : [...this.messages, message]
    );
  }

  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const latest = [...this.messages]
      .reverse()
      .find((message) => message.role === "user");
    if (latest && messageText(latest).length > MAX_MESSAGE_CHARS) {
      return new Response(MESSAGE_TOO_LONG);
    }

    const question = latest ? messageText(latest) : "";
    const names = inventoryNames(this.sql.bind(this));
    // Decided in code, so the model never gets to give a verdict
    if (needsTriage(question, names)) return new Response(TRIAGE_REDIRECT);

    const workersai = createWorkersAI({
      binding: withDedupedStream(this.env.AI)
    });

    const useInventory = isInventoryQuestion(question, names);

    const result = streamText({
      model: workersai("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        sessionAffinity: this.sessionAffinity
      }),
      system: useInventory
        ? `${SYSTEM_PROMPT} ${INVENTORY_PROMPT}`
        : SYSTEM_PROMPT,
      messages: recentMessages(this.messages),
      tools: useInventory
        ? {
            list_inventory: tool({
              description:
                "List the services we run, with each package, version and when it was last seen. Read-only. An empty version means the version is unknown.",
              // Keep a parameter: with none, Llama 3.3 refuses instead of calling
              inputSchema: z.object({
                service: z
                  .string()
                  .optional()
                  .describe("Only this service. Omit for all services.")
              }),
              execute: async ({ service }) =>
                listInventory(this.sql.bind(this), service)
            })
          }
        : undefined,
      // One step to call the tool, one to answer from its result. Tools are off
      // in the second because Llama 3.3 tends to keep calling them.
      stopWhen: stepCountIs(2),
      prepareStep: ({ stepNumber }) =>
        stepNumber > 0 ? { activeTools: [] } : undefined,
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
