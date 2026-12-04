// What the findings panel shows, as loaded from the agent's database
export type CaseFinding = {
  service: string;
  /** Null for cases triaged before these were recorded */
  package: string | null;
  version: string | null;
  verdict: string;
  reason: string;
  note: string | null;
  remediatedAt: string | null;
};

export type CaseDetails = {
  package: string;
  /** The advisory's name, when it was resolved to `package` as an alias */
  resolvedFrom?: string;
  ecosystem: string;
  affectedRanges: string[];
  unverifiedFields: string[];
  outcome: "assessed" | "could_not_assess" | "no_matching_services";
  /** Why there are no findings, when there are none */
  message: string | null;
  /** Inventory version of each service at triage time */
  versions: Record<string, string>;
};

export type CaseView = {
  id: string;
  createdAt: string;
  status: string;
  excerpt: string;
  details: CaseDetails | null;
  findings: CaseFinding[];
};
