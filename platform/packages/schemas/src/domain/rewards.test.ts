import { describe, expect, it } from "vitest";
import { DOMAIN_VERSION, digest, type Admission } from "./common";
import { RewardDecisionRepository, RewardRecord, modelValueClaim, type ValueEvidence } from "./rewards";

// Synthetic identities and amounts only; nothing here is a payment, a real participant or a measured financial value.
const scope = { tenantId: "tenant-a", projectId: "project-a" };
const ctx = (subjectId: string, permissions: string[], change: Partial<Admission> = {}): Admission =>
  ({ subjectId, tenantId: scope.tenantId, projectIds: [scope.projectId], permissions, ...change });
const producer = ctx("scorer", ["rewards:evaluate", "rewards:read"]);
const reviewer = ctx("reviewer", ["rewards:approve", "rewards:read"]);
const participant = ctx("participant-1", ["rewards:dispute", "rewards:read"]);
const measured: ValueEvidence = { status: "measured", method: "exact-uniform-fixed-predictor-coalition-shapley", methodVersion: "v1",
  measures: "declared_evaluation_payoff", payoffDefinition: "zero-baseline MSE minus uniform coalition MSE", unit: "synthetic_target^2",
  evaluation: { resultId: "result-1", manifestId: "a".repeat(64), attemptId: "attempt-1", reportReceiptId: "receipt-1", reportSha256: "b".repeat(64),
    reviewPolicyDigest: "c".repeat(64), protocolDigest: "d".repeat(64), evaluationSnapshotDigest: "e".repeat(64) } };
const record = (change: Partial<RewardRecord> = {}): RewardRecord => ({ schemaVersion: DOMAIN_VERSION, id: "reward-1", scope, roundId: "round-1",
  policy: { id: "reward-policy", version: 1, digest: "f".repeat(64) }, allocationMethod: "exact-uniform-fixed-predictor-coalition-shapley",
  valueEvidence: measured, currency: "USD", minorDigits: 2,
  recipients: [{ participantId: "participant-1", amountMinor: "1250" }, { participantId: "participant-2", amountMinor: "0" }], ...change });
const decision = async (r: RewardRecord, change: object = {}) => ({ recordDigest: await digest("reward-record", r), outcome: "approved", reason: "Reviewed synthetic case", decidedAt: "2026-12-09T12:00:00Z", ...change });
const proxy = (status: "not_measured" | "unavailable") => record({ allocationMethod: "unverified-declared-sample-weight-share", valueEvidence: status === "not_measured"
  ? { status, method: "unverified-declared-sample-weight-share", methodVersion: "v1", reason: "allocation_proxy_only" }
  : { status, method: null, reason: "evaluation_data_not_permitted" } });

describe("receipt value semantics", () => {
  it("names the allocation method and derives the model-value claim from the evidence status only", async () => {
    const repo = new RewardDecisionRepository();
    const receipt = await repo.recordEvaluation(producer, record());
    expect(receipt.allocationMethod).toBe("exact-uniform-fixed-predictor-coalition-shapley");
    expect(receipt.modelValue).toEqual({ claim: "declared_evaluation_payoff", causalModelValue: "not_established",
      payoffDefinition: measured.payoffDefinition, unit: "synthetic_target^2", resultId: "result-1" });
    expect(receipt.payoutAuthorization).toEqual({ status: "not_authorized", reason: "independent_approval_required" });
    for (const status of ["not_measured", "unavailable"] as const) {
      const r = proxy(status);
      expect(modelValueClaim(r.valueEvidence)).toMatchObject({ claim: "none", causalModelValue: "not_established" });
      expect(JSON.stringify((await new RewardDecisionRepository().recordEvaluation(producer, r)).modelValue)).not.toMatch(/payoff|result/);
    }
  });
  it("refuses caller-supplied claims, a method mismatch, unbound measured evidence and invalid amounts", () => {
    const { evaluation: _e, ...unbound } = measured as Extract<ValueEvidence, { status: "measured" }>;
    for (const [name, value] of [
      ["caller claim", { ...record(), modelValue: { claim: "causal" } }],
      ["evidence names another method", record({ allocationMethod: "unverified-declared-sample-weight-share" })],
      ["measured without evaluation binding", record({ valueEvidence: unbound as never })],
      ["measured causal wording", record({ valueEvidence: { ...measured, measures: "causal_model_value" } as never })],
      ["unknown status", record({ valueEvidence: { status: "estimated", method: null, reason: "x" } as never })],
      ["negative amount", record({ recipients: [{ participantId: "p", amountMinor: "-1" }] })],
      ["fractional amount", record({ recipients: [{ participantId: "p", amountMinor: "1.5" }] })],
      ["duplicate recipient", record({ recipients: [{ participantId: "p", amountMinor: "1" }, { participantId: "p", amountMinor: "2" }] })],
    ] as const) expect(RewardRecord.safeParse(value).success, name).toBe(false);
  });
});

describe("evaluation and approval are separate permissioned states", () => {
  it("case 4: producer cannot approve its own score and approval requires rewards:approve", async () => {
    const repo = new RewardDecisionRepository(); const r = record(); await repo.recordEvaluation(producer, r);
    await expect(repo.decide(ctx("scorer", ["rewards:evaluate", "rewards:approve", "rewards:read"]), r.id, await decision(r))).rejects.toThrow("reward_approver_must_differ_from_producer");
    await expect(repo.decide(ctx("other", ["rewards:read", "rewards:evaluate"]), r.id, await decision(r))).rejects.toThrow("not_found");
    await expect(repo.recordEvaluation(reviewer, record({ id: "reward-2" }))).rejects.toThrow("not_found");
    expect((await repo.decide(reviewer, r.id, await decision(r))).payoutAuthorization).toEqual({ status: "approved_not_dispatched", reason: "no_payment_operation_in_reference" });
  });
  it("criterion 2: unmeasured or unavailable value can be rejected but never approved", async () => {
    for (const status of ["not_measured", "unavailable"] as const) {
      const repo = new RewardDecisionRepository(); const r = proxy(status); await repo.recordEvaluation(producer, r);
      await expect(repo.decide(reviewer, r.id, await decision(r))).rejects.toThrow("reward_measured_value_evidence_required");
      expect((await repo.decide(reviewer, r.id, await decision(r, { outcome: "rejected" }))).payoutAuthorization.status).toBe("rejected");
    }
  });
  it("case 3: foreign scope, substituted record, amount or recipient are denied at the digest binding", async () => {
    const repo = new RewardDecisionRepository(); const r = record(); await repo.recordEvaluation(producer, r);
    await expect(repo.decide({ ...reviewer, tenantId: "tenant-b" }, r.id, await decision(r))).rejects.toThrow("not_found");
    await expect(repo.decide({ ...reviewer, projectIds: ["project-b"] }, r.id, await decision(r))).rejects.toThrow("not_found");
    for (const substituted of [record({ recipients: [{ participantId: "participant-1", amountMinor: "125000" }, { participantId: "participant-2", amountMinor: "0" }] }),
      record({ recipients: [{ participantId: "participant-9", amountMinor: "1250" }, { participantId: "participant-2", amountMinor: "0" }] }),
      record({ valueEvidence: { ...measured, evaluation: { ...(measured as Extract<ValueEvidence, { status: "measured" }>).evaluation, reportSha256: "9".repeat(64) } } }),
      record({ roundId: "round-2" })])
      await expect(repo.decide(reviewer, r.id, await decision(substituted))).rejects.toThrow("reward_record_digest_mismatch");
    expect(repo.receipt(reviewer, r.id).decision).toBeNull();
  });
  it("case 5: dispute or revocation keeps history and stops dispatch under the old decision", async () => {
    for (const [kind, holder, reason] of [["dispute", participant, "disputed"], ["revocation", reviewer, "revoked"]] as const) {
      const repo = new RewardDecisionRepository(); const r = record(); await repo.recordEvaluation(producer, r);
      await repo.decide(reviewer, r.id, await decision(r));
      const held = repo.hold(holder, r.id, { kind, reason: "Synthetic challenge", at: "2026-12-09T13:00:00Z" });
      expect(held.payoutAuthorization).toEqual({ status: "not_dispatchable", reason });
      expect(held.decision?.outcome).toBe("approved");
      expect(held.events.map((e) => e.kind)).toEqual(["evaluation_recorded", "approved", kind]);
    }
    const repo = new RewardDecisionRepository(); const r = record(); await repo.recordEvaluation(producer, r);
    expect(() => repo.hold(participant, r.id, { kind: "revocation", reason: "x", at: "2026-12-09T13:00:00Z" })).toThrow("not_found");
    repo.hold(participant, r.id, { kind: "dispute", reason: "Synthetic challenge", at: "2026-12-09T13:00:00Z" });
    await expect(repo.decide(reviewer, r.id, await decision(r))).rejects.toThrow("reward_record_on_hold");
  });
  it("case 6: identical retries return the original record and decision", async () => {
    const repo = new RewardDecisionRepository(); const r = record();
    const first = await repo.recordEvaluation(producer, r); expect(await repo.recordEvaluation(producer, r)).toEqual(first);
    const approved = await repo.decide(reviewer, r.id, await decision(r));
    expect(await repo.decide(reviewer, r.id, await decision(r))).toEqual(approved);
    expect(approved.events.filter((e) => e.kind === "approved")).toHaveLength(1);
  });
  it("case 7: changed content under the same identity, or a second decision, is a conflict", async () => {
    const repo = new RewardDecisionRepository(); const r = record(); await repo.recordEvaluation(producer, r);
    await expect(repo.recordEvaluation(producer, record({ recipients: [{ participantId: "participant-1", amountMinor: "1251" }] }))).rejects.toThrow("reward_record_conflict");
    await repo.decide(reviewer, r.id, await decision(r));
    await expect(repo.decide(reviewer, r.id, await decision(r, { outcome: "rejected" }))).rejects.toThrow("reward_decision_exists");
    await expect(repo.decide(ctx("reviewer-2", ["rewards:approve", "rewards:read"]), r.id, await decision(r))).rejects.toThrow("reward_decision_exists");
    expect(repo.receipt(reviewer, r.id).recipients[0]?.amountMinor).toBe("1250");
  });
  it("keeps identical identifiers in another tenant separate", async () => {
    const repo = new RewardDecisionRepository(); await repo.recordEvaluation(producer, record());
    const other = { ...scope, tenantId: "tenant-b" };
    const otherProducer = { ...producer, tenantId: "tenant-b" };
    const receipt = await repo.recordEvaluation(otherProducer, record({ scope: other, recipients: [{ participantId: "participant-1", amountMinor: "7" }] }));
    expect(receipt.recordDigest).not.toBe(repo.receipt(reviewer, "reward-1").recordDigest);
    expect(repo.receipt(reviewer, "reward-1").recipients[0]?.amountMinor).toBe("1250");
  });
});
