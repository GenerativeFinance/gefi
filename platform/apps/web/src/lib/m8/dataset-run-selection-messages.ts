// Plain wording for every state /workspace/datasets can meet: local checks, owner reads and the owner's named refusals.
// The four execution reasons are the registry page's own sentences, reused so the two pages cannot disagree.
import { EXECUTION_REASONS } from "./project-model-registry.ts";
import type { SnapshotTiming } from "./dataset-run-selection.ts";
import { NO_ANSWER, SIGNED_OUT } from "./service-state-copy.ts";

export const DATASET_RUN_MESSAGES: Record<string, string> = {
  ...EXECUTION_REASONS,
  signed_out: SIGNED_OUT.text,
  denied: "Current workspace access was denied.",
  not_found: "The requested item is unavailable in this project.",
  // Also shown when the answer to a submission is lost, so it does not say that nothing was changed.
  unavailable: `${NO_ANSWER.text} Check access again, or send the unchanged submission again.`,
  malformed: "The owner response could not be verified. Recheck the saved run history before submitting again.",
  rights_expired_revoked_or_incompatible: "Current rights are expired, revoked, or incompatible with derived-artifact use.",
  dataset_use_denied: "The owner service refused this snapshot for the run. It gives one code for several causes: there is no current policy or it does not permit the use now, the quality checks are not accepted, the records stay with the participant, or the snapshot’s as-of time is later than the service’s clock. Check the selected snapshot again.",
  dataset_binding_changed: "Current policy or snapshot binding changed. Check the updated selection before submitting again.",
  participant_local: "Records stay in the participant environment. This valuation route accepts tenant snapshots only.",
  raw_data_stays_local: "Records stay in the participant environment, so the raw records are not given out.",
  single_record_required: "This valuation route requires a snapshot with exactly one committed input record.",
  quality_not_accepted: "The owner has not accepted the source quality checks.",
  policy_missing: "A current use policy is unavailable.",
  dataset_after_valuation_date: "Choose a snapshot available on or before the input’s UTC valuation date.",
  dataset_input_mismatch: "The submitted input does not match this snapshot’s commitment.",
  invalid_committed_input: "Enter the provider-authorized input as a JSON object with a valid valuationDate.",
  invalid_valuation_request: "The owner refused the dataset-bound request. Check the input and confirm snapshot-bound execution is deployed.",
  valuation_model_revision_changed: "The workspace model changed. Reopen the current workspace revision before running.",
  input_too_large: "The committed input exceeds the valuation request size limit.",
  control_api_unavailable: "The owner response was interrupted. Retry the unchanged request to reuse its key.",
  provenance_unavailable: "This run has no downloadable provenance.",
  idempotency_conflict: "The owner service already holds a different request under this submission’s key, so it recorded nothing new. Sending the same text again will not help. Use “Recheck selected snapshot”, then enter the input again to start a new submission.",
  valuation_integrity_unavailable: "The owner service could not verify its stored records, so it did not answer. Retrying will not repair this; ask the service’s operator. Check the saved run history before submitting again.",
  valuation_request_too_large: "The owner service refused the request because it is larger than 512 KB. Retrying the same input will not help; shorten the input.",
};

export function datasetRunMessage(code: string) {
  return DATASET_RUN_MESSAGES[code] ?? `The owner service refused this request (${code}).`;
}

/** A failed read of the question. Nothing about runs: the question submits nothing. */
export function askFailureWords(kind: string) {
  const words: Record<string, string> = {
    signed_out: SIGNED_OUT.text,
    denied: "Current workspace access was denied.",
    not_found: "The owner service no longer finds this dataset or snapshot in this project.",
    unavailable: `${NO_ANSWER.text} You can ask again.`,
    malformed: "The owner service’s answer did not match the question, the snapshot or its own policy, so it is not shown.",
  };
  return (words[kind] ?? `The owner service refused the question (${kind}).`) + " No answer was read.";
}

/** How the owner service's answer to "may this use produce this output?" reads. The first word is the answer. */
export function answerWords(decision: { status: "permitted" } | { status: "blocked"; reason: string }) {
  if (decision.status === "permitted") {
    return "Yes. The owner service permits this use and output under the recorded policy as it stands now. This is its decision only: nothing was sent, shared, granted or licensed.";
  }
  const reasons: Record<string, string> = {
    rights_expired_revoked_or_incompatible: "No. The recorded policy does not permit this use and output now. The service gives one reason for all of these: the policy has not started, has expired, is past its retention date, is revoked, or does not list this use or this output. Compare the policy facts shown above.",
    policy_missing: "No. There is no current policy for this dataset, so no use is permitted.",
    quality_not_accepted: "No. The owner has not accepted the source quality checks for this snapshot.",
    raw_data_stays_local: "No. The records stay in the participant environment, so the raw records are not given out.",
  };
  return reasons[decision.reason] ?? `No. The owner service blocked this use and output (${decision.reason}).`;
}

/** One snapshot's timing in words. `asOf` is printed as returned; no other date is shown. */
export function snapshotTimingWords(timing: SnapshotTiming, valuationDate: string | null) {
  if (timing === "after_device_clock") return "As-of is later than this device’s clock. The owner service decides with its own clock and refuses a snapshot dated after it.";
  if (valuationDate === null) return "No valuation date entered, so the date rule is not checked.";
  return timing === "available" ? `Available by ${valuationDate}: its as-of is on or before that UTC day.`
    : `Not yet available on ${valuationDate}: its as-of is after that UTC day.`;
}
