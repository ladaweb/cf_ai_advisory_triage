// Types and the decision rule shared by the agent and the card
export const MAX_NOTE_CHARS = 500;

export type CardFinding = {
  service: string;
  verdict: string;
  remediatedAt?: string;
};

export type Decision = "approve" | "reject";

// Only findings that may still need work can be marked remediated
export const canRemediate = (verdict: string) =>
  verdict === "affected" || verdict === "unknown";

// The one place a click turns into a change: only "approve" calls the agent.
// "reject" leaves everything as it was.
export async function decide(
  decision: Decision,
  markRemediated: () => Promise<unknown>
) {
  if (decision === "approve") await markRemediated();
}
