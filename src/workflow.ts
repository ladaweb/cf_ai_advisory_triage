import { AgentWorkflow } from "agents/workflows";
import type { AgentWorkflowEvent, AgentWorkflowStep } from "agents/workflows";
import { extractAdvisory } from "./extract";
import type { TriageAgent } from "./server";
import { assessExtraction } from "./triage";

export type TriageParams = { caseId: string; advisory: string };

export class TriageWorkflow extends AgentWorkflow<TriageAgent, TriageParams> {
  async run(event: AgentWorkflowEvent<TriageParams>, step: AgentWorkflowStep) {
    const { caseId, advisory } = event.payload;

    const extracted = await step.do(
      "extract",
      { retries: { limit: 2, delay: "5 seconds", backoff: "exponential" } },
      async () => {
        const result = await extractAdvisory(this.env.AI, advisory);
        // Throw so the step is retried, then the workflow reports the error
        if ("error" in result) throw new Error(result.error);
        return result;
      }
    );
    await this.reportProgress({ step: "extract", percent: 0.25 });

    const inventory = await step.do("load inventory", async () =>
      this.agent.loadInventory()
    );
    await this.reportProgress({ step: "load inventory", percent: 0.5 });

    const assessment = await step.do("assess", async () =>
      assessExtraction(extracted, inventory)
    );
    await this.reportProgress({ step: "assess", percent: 0.75 });

    await step.do("save findings", async () => {
      await this.agent.saveTriage(caseId, assessment);
    });
    await this.reportProgress({ step: "save findings", percent: 1 });

    const result = { caseId, assessment };
    await step.reportComplete(result);
    return result;
  }
}
