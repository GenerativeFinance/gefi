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
    reviewPolicyDigest: "c".repeat(64), protocolDigest: "d".repeat(64), evaluationSnapshotDigest: "e".repeat(64),
    datasetRights: { policyDigest: "9".repeat(64), use: "evaluation" } } };
const record = (change: Partial<RewardRecord> = {}): RewardRecord => ({ schemaVersion: DOMAIN_VERSION, id: "reward-1", scope, roundId: "round-1",
  policy: { id: "reward-policy", version: 1, digest: "f".repeat(64) }, allocationMethod: "exact-uniform-fixed-predictor-coalition-shapley",
  valueEvidence: measured, currency: "USD", minorDigits: 2,
  recipients: [{ participantId: "participant-1", amountMinor: "1250" }, { participantId: "participant-2", amountMinor: "0" }], ...change });
const decision = async (r: RewardRecord, change: object = {}) => ({ recordDigest: await digest("reward-record", r), outcome: "approved", reason: "Reviewed synthetic case", decidedAt: "2026-12-09T12:00:00Z", ...change });
const proxy = (status: "not_measured" | "unavailable") => record({ allocationMethod: "unverified-declared-sample-weight-share", valueEvidence: status === "not_measured"
  ? { status, method: "unverified-declared-sample-weight-share", methodVersion: "v1", reason: "allocation_proxy_only" }
  : { status, method: null, reason: "evaluation_data_not_permitted" } });

describe("receipt value semantics", () => {
  it("binds measured evidence to the dataset rights policy and the evaluation use it relied on", async () => {
    const m = measured as Extract<ValueEvidence, { status: "measured" }>;
    const { datasetRights: _d, ...unbound } = m.evaluation;
    expect(RewardRecord.safeParse(record({ valueEvidence: { ...m, evaluation: unbound } as never })).success).toBe(false);
    for (const use of ["training", "derived_artifact", "marketplace_redistribution"])
      expect(RewardRecord.safeParse(record({ valueEvidence: { ...m, evaluation: { ...m.evaluation, datasetRights: { policyDigest: "9".repeat(64), use } } } as never })).success).toBe(false);
    expect(RewardRecord.safeParse(record({ valueEvidence: { ...m, evaluation: { ...m.evaluation, datasetRights: { policyDigest: "not-a-digest", use: "evaluation" } } } as never })).success).toBe(false);
    // A different rights policy is a different record: its digest changes, so a decision on the old digest does not carry over.
    const other = record({ valueEvidence: { ...m, evaluation: { ...m.evaluation, datasetRights: { policyDigest: "8".repeat(64), use: "evaluation" } } } });
    expect(await digest("reward-record", other)).not.toBe(await digest("reward-record", record()));
  });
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

describe("handoff case 5 completion: withdrawn evidence, stale approval and repeat reads", () => {
  const evaluator = ctx("scorer", ["rewards:evaluate", "rewards:read"]);
  const reader = ctx("auditor", ["rewards:read"]);
  const at = "2026-12-09T13:00:00Z";
  async function approved(change: object = {}) {
    const repo = new RewardDecisionRepository(); const r = record(); await repo.recordEvaluation(producer, r);
    const receipt = await repo.decide(reviewer, r.id, await decision(r, change));
    return { repo, r, receipt };
  }

  it("case 5: evidence withdrawn after approval blocks dispatch and keeps the decision", async () => {
    const { repo, r } = await approved();
    expect(() => repo.hold(participant, r.id, { kind: "evidence_withdrawn", reason: "x", at })).toThrow("not_found");
    const held = repo.hold(evaluator, r.id, { kind: "evidence_withdrawn", reason: "Synthetic evaluation evidence withdrawn", at });
    expect(held.payoutAuthorization).toEqual({ status: "not_dispatchable", reason: "evidence_withdrawn" });
    expect(held.decision?.outcome).toBe("approved");
    expect(held.events.map((e) => e.kind)).toEqual(["evaluation_recorded", "approved", "evidence_withdrawn"]);
  });

  it("a blocked result stays blocked: approval retries, later holds and reads cannot restore dispatch", async () => {
    for (const [kind, holder] of [["dispute", participant], ["revocation", reviewer], ["evidence_withdrawn", evaluator]] as const) {
      const { repo, r } = await approved();
      const blocked = repo.hold(holder, r.id, { kind, reason: "Synthetic hold", at });
      // Identical approval retry returns the record, still blocked, without a second approval event.
      const retried = await repo.decide(reviewer, r.id, await decision(r));
      expect(retried.payoutAuthorization).toEqual(blocked.payoutAuthorization);
      expect(retried.events).toEqual(blocked.events);
      // No new decision under the same identity, from the same or another reviewer.
      await expect(repo.decide(reviewer, r.id, await decision(r, { reason: "Re-approve after hold" }))).rejects.toThrow("reward_decision_exists");
      await expect(repo.decide(ctx("reviewer-2", ["rewards:approve", "rewards:read"]), r.id, await decision(r))).rejects.toThrow("reward_decision_exists");
      // A later hold is appended; the first hold still names the blocked state.
      const second = repo.hold(participant, r.id, { kind: "dispute", reason: "Second synthetic hold", at: "2026-12-09T14:00:00Z" });
      expect(second.payoutAuthorization).toEqual(blocked.payoutAuthorization);
      expect(second.events).toHaveLength(4);
      for (const asOf of [undefined, "2026-12-09T12:30:00Z", "2030-01-01T00:00:00Z"])
        expect(repo.receipt(reader, r.id, asOf).payoutAuthorization.status).toBe("not_dispatchable");
    }
  });

  it("stale approval: dispatch is refused at or after expiresAt and judged fail-closed without a time", async () => {
    const expiresAt = "2026-12-10T12:00:00Z";
    const { repo, r, receipt } = await approved({ expiresAt });
    expect(receipt.payoutAuthorization).toEqual({ status: "approved_not_dispatched", reason: "no_payment_operation_in_reference" });
    expect(repo.receipt(reader, r.id, "2026-12-10T11:59:59Z").payoutAuthorization.status).toBe("approved_not_dispatched");
    for (const asOf of [expiresAt, "2026-12-11T00:00:00Z"]) {
      const stale = repo.receipt(reader, r.id, asOf);
      expect(stale.payoutAuthorization).toEqual({ status: "not_dispatchable", reason: "approval_expired" });
      // The expired decision is preserved, not erased or downgraded.
      expect(stale.decision).toMatchObject({ outcome: "approved", subjectId: "reviewer", expiresAt });
    }
    expect(repo.receipt(reader, r.id).payoutAuthorization).toEqual({ status: "not_dispatchable", reason: "approval_validity_unchecked" });
    expect(() => repo.receipt(reader, r.id, "not-a-time")).toThrow();
    // A stale approval is not renewed under the same identity; the identical retry returns the same decision.
    await expect(repo.decide(reviewer, r.id, await decision(r, { expiresAt: "2027-01-01T00:00:00Z" }))).rejects.toThrow("reward_decision_exists");
    expect((await repo.decide(reviewer, r.id, await decision(r, { expiresAt }))).decision).toEqual(receipt.decision);
    // Expiry belongs to approvals and must follow the decision time.
    for (const bad of [{ expiresAt: "2026-12-09T12:00:00Z" }, { expiresAt: "2026-12-09T11:00:00Z" }, { outcome: "rejected", expiresAt }]) {
      const fresh = new RewardDecisionRepository(); await fresh.recordEvaluation(producer, r);
      await expect(fresh.decide(reviewer, r.id, await decision(r, bad))).rejects.toThrow();
      expect(fresh.receipt(reader, r.id).decision).toBeNull();
    }
  });

  it("repeat reads are identical, append nothing and cannot change an approved decision", async () => {
    const input = record();
    const repo = new RewardDecisionRepository(); await repo.recordEvaluation(producer, input);
    const approval = await repo.decide(reviewer, input.id, await decision(input));
    const reads = Array.from({ length: 5 }, () => repo.receipt(reader, input.id));
    for (const read of reads) expect(read).toEqual(approval);
    expect(repo.receipt(reader, input.id).events).toHaveLength(2);
    // Returned receipts are frozen copies; the caller's input object is not retained.
    expect(() => { (reads[0] as { payoutAuthorization: unknown }).payoutAuthorization = { status: "dispatched" }; }).toThrow(TypeError);
    expect(() => { (reads[0]!.decision as { outcome: string }).outcome = "rejected"; }).toThrow(TypeError);
    input.recipients[0]!.amountMinor = "999999";
    const after = repo.receipt(reader, input.id);
    expect(after).toEqual(approval);
    expect(after.recipients[0]?.amountMinor).toBe("1250");
    // A reader without approval permission cannot decide, and reading changes nothing for later decisions.
    await expect(repo.decide(reader, input.id, await decision(record()))).rejects.toThrow("not_found");
  });

  it("evaluation and approval stay distinct: approving leaves the evaluated record untouched", async () => {
    const repo = new RewardDecisionRepository(); const r = record();
    const evaluated = await repo.recordEvaluation(producer, r);
    const { decision: _d, events: _e, payoutAuthorization: _p, ...evaluation } = evaluated;
    const approvedReceipt = await repo.decide(reviewer, r.id, await decision(r));
    expect(approvedReceipt).toMatchObject(evaluation);
    expect(approvedReceipt.producerSubjectId).toBe("scorer");
    expect(approvedReceipt.decision?.subjectId).toBe("reviewer");
    expect(approvedReceipt.events).toEqual([evaluated.events[0], { kind: "approved", subjectId: "reviewer", reason: "Reviewed synthetic case", at: "2026-12-09T12:00:00Z" }]);
  });
});
