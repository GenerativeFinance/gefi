// What the terms allow for one accepted file, now, and what stops the rest (#1537). It asks the same decision as the calculation, the report copy,
// the funder's file and the dated view, so this answer and an attempt agree. It is about the data only: the model, a review or a role can still stop
// somebody. It changes nothing, contains no value from the file, and is not legal advice.
import type { MemoryStore } from "@gefi/db";
import type { Scope } from "@gefi/schemas/domain/common";
import type { DataPolicy } from "@gefi/schemas/domain/datasets";
import type { DataSourceEntry } from "@gefi/schemas/domain/data-sources";
import { currentDatasetUse } from "./dataset-rights.js";
import { INFERENCE_APPROVALS } from "./generative/inference-gate.js";

type Pair = readonly [DataPolicy["permittedUses"][number], DataPolicy["permittedOutputs"][number]];
const CALCULATE: Pair = ["derived_artifact", "derived_artifact"];
/** Each purpose with every decision that its own path asks for. Figures that go to somebody outside the project first have to be calculated. */
const PURPOSES = { calculate: [CALCULATE], test_models: [["evaluation", "aggregate_metrics"]], send_outside: [CALCULATE, ["marketplace_redistribution", "aggregate_metrics"]] } as const satisfies Record<string, readonly Pair[]>;

export type UseReason = "terms_missing" | "terms_ended" | "terms_expired" | "terms_not_started" | "not_in_terms" | "source_forbids" | "file_withdrawn" | "file_not_accepted" | "refused" | "no_term_for_ai" | "no_ai_service_approved";

/** Why a decision was refused. The decision itself is never made here. */
function reasonsFor(policy: DataPolicy | null, source: DataSourceEntry | null, [use, output]: Pair, code: string, now: Date): UseReason[] {
  if (!policy) return ["terms_missing"];
  if (code === "source_file_withdrawn") return ["file_withdrawn"];
  if (code === "quality_not_accepted") return ["file_not_accepted"];
  const at = now.getTime(), reasons: UseReason[] = [];
  if (policy.revoked) reasons.push("terms_ended");
  else if (at >= Math.min(Date.parse(policy.expiresAt), Date.parse(policy.retentionUntil))) reasons.push("terms_expired");
  else if (at < Date.parse(policy.validFrom)) reasons.push("terms_not_started");
  if (!policy.permittedUses.includes(use) || !policy.permittedOutputs.includes(output)) {
    // New terms cannot help where the source itself excludes the use.
    const excluded = source && (!source.permittedUses.includes(use) || !source.permittedOutputs.includes(output) || use === "marketplace_redistribution" && !source.redistribution);
    reasons.push(excluded ? "source_forbids" : "not_in_terms");
  }
  return reasons.length ? reasons : ["refused"];
}

export function usesOf(state: MemoryStore, scope: Scope, snapshotId: string, policy: DataPolicy | null, source: DataSourceEntry | null, now: Date) {
  const uses: { purpose: keyof typeof PURPOSES | "ai_service"; allowed: boolean; reasons: UseReason[] }[] = (Object.keys(PURPOSES) as (keyof typeof PURPOSES)[]).map(purpose => {
    const reasons = (PURPOSES[purpose] as readonly Pair[]).flatMap(pair => {
      const decision = currentDatasetUse(state, scope, snapshotId, pair[0], pair[1], now);
      return decision.status === "permitted" ? [] : reasonsFor(policy, source, pair, decision.reason, now);
    });
    return { purpose, allowed: reasons.length === 0, reasons: [...new Set(reasons)] };
  });
  // No term names a use by an AI service, so nothing can allow it, whatever service is approved later.
  return [...uses, { purpose: "ai_service" as const, allowed: false, reasons: ["no_term_for_ai" as const, ...(INFERENCE_APPROVALS.length ? [] : ["no_ai_service_approved" as const])] }];
}
