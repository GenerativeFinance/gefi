import { z } from "zod";
import { DOMAIN_VERSION, Digest, canonical, Id, Scope, Timestamp, authorize, digest, immutable, tenantKey, type Admission } from "./common";

/** Reward decision records and receipts (#90). Reference semantics only: there is no rail, transfer, ledger or durable
 * owner operation here, and an approved record is not a payment. The value-evidence status is the single source of any
 * model-value statement on a receipt: callers cannot supply the claim, and only a measured status bound to an exact
 * evaluation result names a payoff, which is the declared evaluation game's payoff, never causal or economic value. */

/** A reviewed held-out evaluation whose result, manifest and report bytes are bound by digest. */
const Measured = z.object({
  status: z.literal("measured"), method: Id, methodVersion: Id, measures: z.literal("declared_evaluation_payoff"),
  payoffDefinition: z.string().min(1), unit: z.string().min(1),
  evaluation: z.object({ resultId: Id, manifestId: Digest, attemptId: Id, reportReceiptId: Id, reportSha256: Digest,
    reviewPolicyDigest: Digest, protocolDigest: Digest, evaluationSnapshotDigest: Digest,
    /** The dataset rights policy the held-out evaluation data was used under, and the permitted use relied on (#90/#85).
     * Bound into the record digest, so an approval cannot outlive a change to it. Only `evaluation` is a valid use here. */
    datasetRights: z.object({ policyDigest: Digest, use: z.literal("evaluation") }).strict() }).strict(),
}).strict();
/** The allocation was computed but no held-out evaluation was run for it (for example a declared sample-count share). */
const NotMeasured = z.object({
  status: z.literal("not_measured"), method: Id, methodVersion: Id.nullable(),
  reason: z.enum(["held_out_evaluation_not_run", "allocation_proxy_only", "method_unreviewed"]),
}).strict();
/** An evaluation could not be performed or relied on. */
const Unavailable = z.object({
  status: z.literal("unavailable"), method: Id.nullable(),
  reason: z.enum(["evaluation_data_not_permitted", "private_evaluation_unavailable", "evaluation_failed", "evaluation_evidence_withdrawn"]),
}).strict();
export const ValueEvidence = z.discriminatedUnion("status", [Measured, NotMeasured, Unavailable]);
export type ValueEvidence = z.infer<typeof ValueEvidence>;

/** Allocation methods known to be proxies: shares of unverified self-reported counts, or scores against a target derived
 * from the participants' own updates (see the Worker's `score-evidence.ts` and the contribution-evaluation experiment).
 * None is a held-out evaluation, so none may carry `measured` value evidence. This list names known proxies only; it does
 * not make any other method a reviewed one. */
export const PROXY_ALLOCATION_METHODS: readonly string[] = Object.freeze([
  "legacy-worker-declared-sample-count-share", "legacy-worker-tmc-shapley-consensus-alignment",
  "unidentified_legacy_method", "unverified-declared-sample-weight-share",
]);

const MinorUnits = z.string().regex(/^(0|[1-9][0-9]{0,30})$/);
export const RewardRecord = z.object({
  schemaVersion: z.literal(DOMAIN_VERSION), id: Id, scope: Scope, roundId: Id,
  policy: z.object({ id: Id, version: z.number().int().positive(), digest: Digest }).strict(),
  allocationMethod: Id, valueEvidence: ValueEvidence,
  currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(18),
  recipients: z.array(z.object({ participantId: Id, amountMinor: MinorUnits }).strict()).min(1).max(1000),
}).strict().superRefine((r, ctx) => {
  if (new Set(r.recipients.map((x) => x.participantId)).size !== r.recipients.length) ctx.addIssue({ code: "custom", message: "duplicate recipient" });
  if (r.valueEvidence.method !== null && r.valueEvidence.method !== r.allocationMethod) ctx.addIssue({ code: "custom", message: "value evidence must name the allocation method" });
  if (r.valueEvidence.status === "measured" && PROXY_ALLOCATION_METHODS.includes(r.allocationMethod)) ctx.addIssue({ code: "custom", message: "a proxy allocation method cannot carry measured value evidence" });
});
export type RewardRecord = z.infer<typeof RewardRecord>;

/** An approval may be time-bounded by `expiresAt`; after it, the approval is stale and the record is not dispatchable. */
export const DecisionInput = z.object({ recordDigest: Digest, outcome: z.enum(["approved", "rejected"]), reason: z.string().min(1).max(2000),
  decidedAt: Timestamp, expiresAt: Timestamp.optional() }).strict()
  .refine((d) => d.expiresAt === undefined || (d.outcome === "approved" && Date.parse(d.expiresAt) > Date.parse(d.decidedAt)),
    { message: "expiresAt must follow decidedAt on an approval" });
/** Holds stop dispatch. `evidence_withdrawn` records that the evaluation evidence the record relies on may no longer be used. */
export const HoldInput = z.object({ kind: z.enum(["dispute", "revocation", "evidence_withdrawn"]), reason: z.string().min(1).max(2000), at: Timestamp }).strict();
const HOLD_PERMISSION = { dispute: "rewards:dispute", revocation: "rewards:approve", evidence_withdrawn: "rewards:evaluate" } as const;
const HOLD_REASON = { dispute: "disputed", revocation: "revoked", evidence_withdrawn: "evidence_withdrawn" } as const;

/** Statement a receipt may make about model value; derived only from the value-evidence status. */
export function modelValueClaim(evidence: ValueEvidence) {
  switch (evidence.status) {
    case "measured": return { claim: "declared_evaluation_payoff" as const, causalModelValue: "not_established" as const,
      payoffDefinition: evidence.payoffDefinition, unit: evidence.unit, resultId: evidence.evaluation.resultId };
    case "not_measured": return { claim: "none" as const, causalModelValue: "not_established" as const, reason: evidence.reason };
    case "unavailable": return { claim: "none" as const, causalModelValue: "not_established" as const, reason: evidence.reason };
  }
}

type Event = { kind: "evaluation_recorded" | "approved" | "rejected" | z.infer<typeof HoldInput>["kind"]; subjectId: string; reason: string | null; at: string | null };
type Entry = { record: RewardRecord; recordDigest: string; producerSubjectId: string; decision: z.infer<typeof DecisionInput> & { subjectId: string } | null; events: Event[] };

/** In-memory reference for the two permissioned states: the score producer records an evaluation; a different subject
 * with `rewards:approve` decides on the exact record digest. Approval needs measured value evidence. Disputes and
 * revocations are appended and stop the record from being dispatchable without rewriting earlier events. */
export class RewardDecisionRepository {
  private readonly entries = new Map<string, Entry>();

  async recordEvaluation(context: Admission, input: unknown) {
    const record = RewardRecord.parse(input); authorize(context, record.scope, "rewards:evaluate");
    const recordDigest = await digest("reward-record", record); const key = tenantKey(record.scope.tenantId, record.id);
    const existing = this.entries.get(key);
    if (existing) {
      // Identical retry returns the original; the same identity with other content is a conflict, never an update.
      if (existing.recordDigest !== recordDigest || existing.record.scope.projectId !== record.scope.projectId) throw new Error("reward_record_conflict");
      return this.receipt(context, record.id);
    }
    this.entries.set(key, { record: immutable(record), recordDigest, producerSubjectId: context.subjectId, decision: null,
      events: [{ kind: "evaluation_recorded", subjectId: context.subjectId, reason: null, at: null }] });
    return this.receipt(context, record.id);
  }

  async decide(context: Admission, id: string, input: unknown) {
    const decision = DecisionInput.parse(input); const entry = this.entry(context, id, "rewards:approve");
    if (decision.recordDigest !== entry.recordDigest) throw new Error("reward_record_digest_mismatch");
    if (context.subjectId === entry.producerSubjectId) throw new Error("reward_approver_must_differ_from_producer");
    if (entry.decision) {
      const { subjectId, ...previous } = entry.decision;
      if (subjectId === context.subjectId && canonical(previous) === canonical(decision)) return this.receipt(context, id, decision.decidedAt);
      throw new Error("reward_decision_exists");
    }
    if (this.held(entry)) throw new Error("reward_record_on_hold");
    if (decision.outcome === "approved" && entry.record.valueEvidence.status !== "measured") throw new Error("reward_measured_value_evidence_required");
    entry.decision = immutable({ ...decision, subjectId: context.subjectId });
    entry.events.push({ kind: decision.outcome, subjectId: context.subjectId, reason: decision.reason, at: decision.decidedAt });
    return this.receipt(context, id, decision.decidedAt);
  }

  /** A dispute needs `rewards:dispute`, revocation `rewards:approve`, and withdrawing evaluation evidence `rewards:evaluate`.
   * Holds are appended, never removed: a held record stays blocked and needs a new record identity and review. */
  hold(context: Admission, id: string, input: unknown) {
    const hold = HoldInput.parse(input);
    const entry = this.entry(context, id, HOLD_PERMISSION[hold.kind]);
    entry.events.push({ kind: hold.kind, subjectId: context.subjectId, reason: hold.reason, at: hold.at });
    return this.receipt(context, id, hold.at);
  }

  /** Reads never change the record or decision. Dispatchability of a time-bounded approval is judged at `asOf`; read
   * without one, it fails closed rather than assuming the approval is still current. */
  receipt(context: Admission, id: string, asOf?: string) {
    const entry = this.entry(context, id, "rewards:read"); const { record } = entry;
    if (asOf !== undefined) Timestamp.parse(asOf);
    const held = this.held(entry); const expiresAt = entry.decision?.expiresAt;
    const authorization = held ? { status: "not_dispatchable" as const, reason: HOLD_REASON[held.kind as keyof typeof HOLD_REASON] }
      : entry.decision?.outcome === "approved" && expiresAt !== undefined && asOf === undefined
        ? { status: "not_dispatchable" as const, reason: "approval_validity_unchecked" as const }
      : entry.decision?.outcome === "approved" && expiresAt !== undefined && Date.parse(asOf!) >= Date.parse(expiresAt)
        ? { status: "not_dispatchable" as const, reason: "approval_expired" as const }
      : entry.decision?.outcome === "approved" ? { status: "approved_not_dispatched" as const, reason: "no_payment_operation_in_reference" as const }
      : entry.decision ? { status: "rejected" as const, reason: "reviewer_rejected" as const }
      : { status: "not_authorized" as const, reason: "independent_approval_required" as const };
    return immutable({
      recordId: record.id, recordDigest: entry.recordDigest, scope: record.scope, roundId: record.roundId, policy: record.policy,
      allocationMethod: record.allocationMethod, valueEvidence: record.valueEvidence, modelValue: modelValueClaim(record.valueEvidence),
      currency: record.currency, minorDigits: record.minorDigits, recipients: record.recipients,
      producerSubjectId: entry.producerSubjectId, decision: entry.decision, events: entry.events, payoutAuthorization: authorization,
    });
  }

  private held(entry: Entry) { return entry.events.find((e) => e.kind in HOLD_REASON); }

  private entry(context: Admission, id: string, permission: string): Entry {
    const entry = this.entries.get(tenantKey(context.tenantId, id)); if (!entry) throw new Error("not_found");
    authorize(context, entry.record.scope, permission); return entry;
  }
}
