"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { cashCall } from "@/lib/m8/authorized-cash";
import { readBoundCashPolicy, type CashPolicyReading, type ExpectedCashPolicy } from "@/lib/m8/cash-policy";

type Reading = { state: "idle" | "loading" } | CashPolicyReading;

/** Re-read current access on demand. Matching metadata never grants an export or proves deletion/training. */
export function CashPolicyTerms({ expected }: { expected: ExpectedCashPolicy }) {
  const [reading, setReading] = useState<Reading>({ state: "idle" });
  const epoch = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const pending = useRef(false);
  useEffect(() => () => { epoch.current++; controller.current?.abort(); }, []);
  async function read() {
    if (pending.current) return;
    pending.current = true;
    const generation = ++epoch.current;
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    setReading({ state: "loading" });
    const path = `/v1/projects/${encodeURIComponent(expected.scope.projectId)}/datasets/${encodeURIComponent(expected.datasetId)}?snapshotId=${encodeURIComponent(expected.snapshotId)}`;
    const response = await cashCall(path, z.unknown(), { signal: active.signal });
    if (generation !== epoch.current || active.signal.aborted) return;
    let result: CashPolicyReading;
    if (!response.ok) result = { state: "unavailable", reason: [401, 403, 404].includes(response.status)
      ? "The owner did not return this policy under your current access. Sign in or ask the project operator to restore the required dataset access, then retry. Earlier terms are cleared."
      : "The policy service is unavailable or returned an invalid response. Retry; no terms have been substituted." };
    else {
      try { result = await readBoundCashPolicy(response.data, expected, new Date().toISOString()); }
      catch { result = { state: "unavailable", reason: "The policy consistency check could not complete. Retry; terms remain unknown." }; }
    }
    if (generation === epoch.current && !active.signal.aborted) { pending.current = false; setReading(result); }
  }
  const policy = "policy" in reading ? reading.policy : undefined;
  return (
    <div className="col" aria-busy={reading.state === "loading"} style={{ gap: 6 }}>
      <p className="xs">Dataset {expected.datasetId} · snapshot {expected.snapshotId} · recorded policy {expected.policyDigest.slice(0, 12)}…</p>
      <div role="status" aria-live="polite">
        {reading.state === "idle" ? "Terms unknown until you read the owner's policy with your current access."
          : reading.state === "loading" ? "Reading the policy and checking this result's scope…"
          : "reason" in reading ? reading.reason
          : reading.state === "matched" ? "Recorded terms match this run's policy digest."
          : reading.state === "revoked" ? "The matching recorded policy is revoked. These terms do not authorize a new use or export."
          : reading.state === "not_yet_valid" ? "The matching policy is not yet valid at this browser's observation time."
          : "The matching policy is expired or past its recorded retention limit at this browser's observation time."}
      </div>
      {policy && <>
        <dl className="kvs xs">
          <dt>Reported dataset storage boundary</dt>
          <dd>{"storageBoundary" in reading && reading.storageBoundary === "participant_local" ? "Participant-local" : "Tenant"}</dd>
          <dt>Provider / policy version</dt><dd>{policy.providerId} · {policy.id} v{policy.version}</dd>
          <dt>Recorded permitted uses</dt><dd>{policy.permittedUses.join(", ") || "None recorded"}</dd>
          <dt>Recorded training term</dt><dd>{policy.permittedUses.includes("training") ? "Listed as permitted" : "Not listed as permitted"}. This records permission, not whether training occurred.</dd>
          <dt>Recorded output types</dt><dd>{policy.permittedOutputs.join(", ") || "None recorded"}</dd>
          <dt>Validity</dt><dd>{policy.validFrom} to {policy.expiresAt} (exclusive)</dd>
          <dt>Retention limit</dt><dd>{policy.retentionUntil}</dd>
          <dt>After expiry or revocation</dt><dd>{policy.existingArtifactAction.replaceAll("_", " ")} · recorded policy action, not evidence that deletion or quarantine occurred</dd>
          <dt>Read in this browser</dt><dd>{"observedAt" in reading ? reading.observedAt : "Unavailable"}</dd>
        </dl>
        <p className="xs mu">This metadata check does not authorize processing, sharing or export. The owner rechecks access and policy at those actions. Recipient/audience and processing region are not supplied by this policy.</p>
      </>}
      <button type="button" className="btn s" onClick={() => void read()} aria-disabled={reading.state === "loading"}>
        {reading.state === "loading" ? "Reading policy…" : "Read current policy access and terms"}
      </button>
    </div>
  );
}
