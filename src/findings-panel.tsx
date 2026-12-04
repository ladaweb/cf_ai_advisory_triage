import { Badge, Button, Empty, Surface, Text } from "@cloudflare/kumo";
import { ApprovalControls } from "./approval-controls";
import type { CaseFinding, CaseView } from "./cases";
import { canRemediate } from "./remediation";

export const VERDICTS: Record<string, { label: string; color: string }> = {
  affected: { label: "affected", color: "bg-red-600! text-white!" },
  unknown: { label: "unknown", color: "bg-amber-400! text-black!" },
  not_affected: { label: "not affected", color: "bg-gray-400! text-black!" },
  remediated: {
    label: "marked remediated by reviewer (not re-verified)",
    color: "bg-green-600! text-white!"
  }
};

const when = (iso: string) => new Date(iso).toLocaleString();

type Approve = (
  caseId: string,
  service: string,
  note: string
) => Promise<unknown>;

function Finding({
  finding,
  onApprove
}: {
  finding: CaseFinding;
  onApprove: (service: string, note: string) => Promise<unknown>;
}) {
  const { service, verdict, reason, note, remediatedAt } = finding;
  const style = VERDICTS[verdict] ?? VERDICTS.unknown;
  return (
    <Surface className="space-y-2 rounded-xl p-3 ring ring-kumo-line">
      <Text size="sm" bold>
        {service}
      </Text>
      <div className="font-mono text-xs text-kumo-subtle">
        {finding.package ?? "package not recorded"}{" "}
        {finding.version === null
          ? "(version not recorded)"
          : finding.version || "(version unknown)"}
      </div>
      <Badge variant="secondary" className={style.color}>
        {style.label}
      </Badge>
      <div className="text-xs text-kumo-default">{reason}</div>
      {remediatedAt && (
        <div className="text-xs text-kumo-subtle">
          <div>Note: {note || "none"}</div>
          <div>Recorded: {when(remediatedAt)}</div>
        </div>
      )}
      {canRemediate(verdict) && (
        <ApprovalControls service={service} onApprove={onApprove} />
      )}
    </Surface>
  );
}

// A case without findings must never look like an all clear
function summaryLine({ status, details }: CaseView) {
  if (status === "running") return "Triage is running. No result yet.";
  if (status === "failed") return "Triage failed, so this was not assessed.";
  if (!details) return "Details were not recorded for this case.";
  if (details.outcome === "could_not_assess") {
    return `Could not assess this advisory. ${details.message}`;
  }
  if (details.outcome === "no_matching_services") {
    return `No matching services. ${details.message}`;
  }
  return null;
}

export function FindingsPanel({
  cases,
  selectedId,
  onSelect,
  onApprove
}: {
  cases: CaseView[];
  /** Null shows the latest case */
  selectedId: string | null;
  onSelect: (id: string) => void;
  onApprove: Approve;
}) {
  const current = cases.find(({ id }) => id === selectedId) ?? cases[0];
  if (!current) {
    return <Empty title="No cases yet" />;
  }
  const { details } = current;
  const line = summaryLine(current);

  return (
    <div className="space-y-3 p-4">
      <Text size="sm" bold>
        Findings
      </Text>
      <ul className="max-h-40 space-y-1 overflow-y-auto">
        {cases.map((item) => (
          <li key={item.id}>
            <Button
              type="button"
              size="sm"
              variant={item.id === current.id ? "primary" : "secondary"}
              aria-pressed={item.id === current.id}
              onClick={() => onSelect(item.id)}
              className="w-full justify-start! truncate"
            >
              {when(item.createdAt)} · {item.details?.package ?? item.excerpt}
            </Button>
          </li>
        ))}
      </ul>

      {details && (
        <div className="space-y-1 text-xs text-kumo-subtle">
          <div>
            {details.ecosystem} {details.package}, affected ranges:{" "}
            {details.affectedRanges.join(" ; ") || "none extracted"}
          </div>
          {details.resolvedFrom && (
            <div className="font-semibold">
              Package alias resolved: the advisory says {details.resolvedFrom}.
            </div>
          )}
          {details.unverifiedFields.length > 0 && (
            <div className="font-semibold">
              Could not be verified against the advisory text:{" "}
              {details.unverifiedFields.join(", ")}
            </div>
          )}
        </div>
      )}
      {line && <div className="text-sm text-kumo-default">{line}</div>}
      {current.findings.map((finding, i) => (
        <Finding
          key={`${current.id}-${finding.service}-${i}`}
          finding={finding}
          onApprove={(service, note) => onApprove(current.id, service, note)}
        />
      ))}
      <div className="text-xs text-kumo-subtle">
        Services missing from the inventory are not covered.
      </div>
    </div>
  );
}
