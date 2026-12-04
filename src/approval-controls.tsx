import { Button } from "@cloudflare/kumo";
import { useState } from "react";
import { decide, MAX_NOTE_CHARS, type Decision } from "./remediation";

// Approve / Reject for one finding, used by the triage card and the panel
export function ApprovalControls({
  service,
  onApprove
}: {
  service: string;
  onApprove: (service: string, note: string) => Promise<unknown>;
}) {
  const [note, setNote] = useState("");
  const [rejected, setRejected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const choose = async (decision: Decision) => {
    setError("");
    setRejected(decision === "reject");
    setBusy(true);
    try {
      await decide(decision, () => onApprove(service, note));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={MAX_NOTE_CHARS}
          placeholder="Remediation note (optional)"
          aria-label={`Remediation note for ${service}`}
          className="min-w-0 flex-1 rounded-lg border border-kumo-line bg-kumo-base px-2 py-1 text-sm"
        />
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={() => choose("approve")}
        >
          Approve
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => choose("reject")}
        >
          Reject
        </Button>
      </div>
      {rejected && (
        <output className="block text-xs text-kumo-subtle">
          Not approved. Nothing was changed.
        </output>
      )}
      {error && (
        <p role="alert" className="text-xs text-kumo-danger">
          {error}
        </p>
      )}
    </div>
  );
}
