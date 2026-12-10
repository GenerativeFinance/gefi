import assert from "node:assert/strict";
import test from "node:test";
import { EnrollmentReference, RECOMMENDED, Refusal, type Options } from "./reference.mts";

// #63 acceptance matrix E1–E14 against the D1–D6 options proposed on the issue. Synthetic organizations, projects,
// participants and 64-hex key fingerprints only: no real participant, key material, signature or secret.
const ORG = "org-a", OTHER_ORG = "org-b";
const fp = (n: number) => n.toString(16).padStart(64, "0");
const people = ["p1", "p2", "p3", "p4"];
const admin = { userId: "admin", organizationId: ORG, grants: { alpha: ["participants:enroll", "models:write", "participants:read"], beta: ["participants:enroll", "models:write"] } };
const alphaOnlyReader = { userId: "reader", organizationId: ORG, grants: { alpha: ["participants:read"] } };
const betaEnroller = { userId: "beta-admin", organizationId: ORG, grants: { beta: ["participants:enroll"] } };
let clock = 0;
const at = () => new Date(Date.UTC(2026, 11, 10, 0, 0, clock++)).toISOString();

function fixture(options: Options = RECOMMENDED) {
  const ref = new EnrollmentReference(options);
  ref.seed({
    projects: [[ORG, "alpha"], [ORG, "beta"], [OTHER_ORG, "alpha"]],
    participants: [...people.map((id, i) => ({ id, organizationId: ORG, keyFingerprint: fp(i + 1) })), { id: "foreign", organizationId: OTHER_ORG, keyFingerprint: fp(99) }],
    models: [{ id: "model-alpha", organizationId: ORG, projectId: "alpha" }, { id: "model-beta", organizationId: ORG, projectId: "beta" },
      { id: "model-legacy", organizationId: ORG, projectId: null }],
  });
  return ref;
}
async function enrol(ref: EnrollmentReference, projectId: string, ids = people.slice(0, 3), actor = admin) {
  for (const participantId of ids) await ref.decide(actor, { projectId, participantId, decision: "enrolled", reason: "synthetic", decidedAt: at(), idempotencyKey: `enrol-${projectId}-${participantId}-${clock}` });
}
const revoke = (ref: EnrollmentReference, projectId: string, participantId: string) =>
  ref.decide(admin, { projectId, participantId, decision: "revoked", reason: "synthetic revocation", decidedAt: at(), idempotencyKey: `revoke-${projectId}-${participantId}-${clock}` });
function contribution(ref: EnrollmentReference, roundId: string, participantId: string, change: Record<string, unknown> = {}) {
  const round = ref.round(roundId); const member = round.policy.roster.find((m) => m.participantId === participantId);
  const base = { roundId, participantId, keyFingerprint: member?.keyFingerprint ?? fp(0), policyHash: round.policyHash, contentDigest: `digest-${participantId}`,
    ...(ref.options.binding === "contribution_v2" ? { projectId: round.projectId ?? undefined } : {}) };
  return { ...base, ...change };
}
const refusal = (code: string, status?: number) => (error: unknown) =>
  error instanceof Refusal && error.code === code && (status === undefined || error.status === status);
const variants = (key: keyof Options, values: unknown[]) => values.map((v) => ({ ...RECOMMENDED, [key]: v }) as Options);

test("E1: organization enrolment without a project decision cannot enter a project roster; nothing is written", async () => {
  const ref = fixture();
  assert.throws(() => ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) }), refusal("invalid_approved_roster", 403));
  assert.throws(() => ref.round("r1"), refusal("not_found"));
});

test("E2: enrolment in project-beta does not admit to a project-alpha roster", async () => {
  const ref = fixture(); await enrol(ref, "beta");
  assert.throws(() => ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) }), refusal("invalid_approved_roster"));
  assert.equal(ref.createRound(admin, { roundId: "r2", modelId: "model-beta", participantIds: people.slice(0, 3) }).projectId, "beta");
});

for (const options of variants("binding", ["policy_v2", "contribution_v2"])) {
  test(`E3 (D1=${options.binding}): the roster binds each enrolment decision and the project is signed`, async () => {
    const ref = fixture(options); await enrol(ref, "alpha");
    const round = ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
    const decisions = round.policy.roster.map((m) => m.enrollmentDecisionId);
    assert.ok(decisions.every((id) => typeof id === "string"));
    assert.deepEqual(round.policy.roster.map((m) => m.participantId), ["p1", "p2", "p3"]);
    if (options.binding === "policy_v2") {
      // The project rides in the signed policy hash; the contribution keeps today's v1 fields.
      assert.equal(round.policy.schemaVersion, "gefi.round-policy.v2"); assert.equal(round.policy.projectId, "alpha");
      assert.equal(ref.submit(contribution(ref, "r1", "p1")).status, 201);
      assert.throws(() => ref.submit({ ...contribution(ref, "r1", "p2"), projectId: "alpha" } as never), refusal("invalid_contribution"));
    } else {
      // Every signer must add projectId to the contribution instead.
      assert.equal(round.policy.projectId, null);
      assert.equal(ref.submit(contribution(ref, "r1", "p1")).status, 201);
      assert.throws(() => ref.submit(contribution(ref, "r1", "p2", { projectId: "beta" })), refusal("invalid_contribution"));
      assert.throws(() => ref.submit(contribution(ref, "r1", "p3", { projectId: undefined })), refusal("invalid_contribution"));
    }
  });
}

test("E4 (D4): revocation after freeze refuses new contributions; roster, quorum, denominator and receipts stay", async () => {
  const ref = fixture(); await enrol(ref, "alpha");
  const round = ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
  const accepted = ref.submit(contribution(ref, "r1", "p1"));
  await revoke(ref, "alpha", "p1"); await revoke(ref, "alpha", "p2");
  assert.throws(() => ref.submit(contribution(ref, "r1", "p2")), refusal("enrollment_revoked", 403));
  assert.equal(ref.submit(contribution(ref, "r1", "p3")).status, 201);
  assert.deepEqual(ref.round("r1"), round); // frozen roster, quorum 3 and denominator 3 unchanged
  assert.throws(() => ref.aggregate("r1"), refusal("quorum_not_met", 409));
  assert.deepEqual(ref.receipts("r1")[0], accepted.receipt); // the historical receipt is still there
  // An identical replay of the receipt accepted before revocation is refused, not re-accepted.
  assert.throws(() => ref.submit(contribution(ref, "r1", "p1")), refusal("enrollment_revoked"));
});

for (const options of variants("reenrollment", ["new_rounds_only", "readmit_frozen"])) {
  test(`E5 (D5=${options.reenrollment}): revoke then re-enrol`, async () => {
    const ref = fixture(options); await enrol(ref, "alpha");
    ref.createRound(admin, { roundId: "old", modelId: "model-alpha", participantIds: people.slice(0, 3) });
    await revoke(ref, "alpha", "p1");
    // Under either option, a revoked participant is refused until a new decision exists.
    assert.throws(() => ref.submit(contribution(ref, "old", "p1")), refusal("enrollment_revoked"));
    await enrol(ref, "alpha", ["p1"]);
    const fresh = ref.createRound(admin, { roundId: "new", modelId: "model-alpha", participantIds: people.slice(0, 3) });
    assert.equal(ref.submit(contribution(ref, "new", "p1")).status, 201);
    assert.notEqual(fresh.policy.roster[0]!.enrollmentDecisionId, ref.round("old").policy.roster[0]!.enrollmentDecisionId);
    if (options.reenrollment === "new_rounds_only") assert.throws(() => ref.submit(contribution(ref, "old", "p1")), refusal("enrollment_revoked"));
    else assert.equal(ref.submit(contribution(ref, "old", "p1")).status, 201);
  });
}

test("E6 (D6): key rotation by a new decision; the frozen round keeps the frozen key, a new round the new key", async () => {
  const ref = fixture(); await enrol(ref, "alpha");
  ref.createRound(admin, { roundId: "old", modelId: "model-alpha", participantIds: people.slice(0, 3) });
  const rotated = await ref.decide(admin, { projectId: "alpha", participantId: "p1", decision: "enrolled", keyFingerprint: fp(41), reason: "rotation", decidedAt: at(), idempotencyKey: "rotate-p1" });
  assert.equal(rotated.supersedes, ref.history(admin, "alpha", "p1")[0]!.id);
  // Rotation is not a revocation, so the frozen round still admits p1, but only with the frozen key.
  assert.equal(ref.submit(contribution(ref, "old", "p1")).status, 201);
  assert.throws(() => ref.submit(contribution(ref, "old", "p2", { keyFingerprint: fp(41) })), refusal("invalid_contribution"));
  // A new round uses the decision's key; the participant record's old key no longer matches it.
  assert.throws(() => ref.createRound(admin, { roundId: "new", modelId: "model-alpha", participantIds: people.slice(0, 3) }), refusal("invalid_enrollment_key"));
  // Two members registered with one copied fingerprint are still refused by the duplicate check.
  ref.seed({ projects: [], models: [], participants: [{ id: "p5", organizationId: ORG, keyFingerprint: fp(2) }] });
  await enrol(ref, "alpha", ["p5"]);
  assert.throws(() => ref.createRound(admin, { roundId: "dup", modelId: "model-alpha", participantIds: ["p2", "p3", "p5"] }), refusal("invalid_enrollment_key"));
});

test("E7 (D3): enrol and revoke need the enrol permission on that project", async () => {
  const ref = fixture();
  const input = { projectId: "alpha", participantId: "p1", decision: "enrolled" as const, reason: "x", decidedAt: at(), idempotencyKey: "k" };
  await assert.rejects(ref.decide(alphaOnlyReader, input), refusal("not_found", 404));
  await assert.rejects(ref.decide(betaEnroller, input), refusal("not_found", 404));
  assert.deepEqual(ref.history(admin, "alpha", "p1"), []);
  const custom = fixture({ ...RECOMMENDED, enrollPermission: "participants:admin" });
  await assert.rejects(custom.decide(admin, input), refusal("not_found"));
});

test("E8: decisions are immutable and the history is the ordered chain", async () => {
  const ref = fixture(); await enrol(ref, "alpha", ["p1"]); await revoke(ref, "alpha", "p1"); await enrol(ref, "alpha", ["p1"]);
  const history = ref.history(alphaOnlyReader, "alpha", "p1");
  assert.deepEqual(history.map((d) => d.decision), ["enrolled", "revoked", "enrolled"]);
  assert.deepEqual(history.map((d) => d.supersedes), [null, history[0]!.id, history[1]!.id]);
  assert.throws(() => { (history[0] as { decision: string }).decision = "revoked"; }, TypeError);
  const returned = await revoke(ref, "alpha", "p1");
  assert.throws(() => { (returned as { decision: string }).decision = "enrolled"; }, TypeError);
  assert.equal(ref.history(admin, "alpha", "p1").at(-1)!.decision, "revoked");
  assert.equal(ref.history(admin, "alpha", "p1")[0]!.decision, "enrolled");
  await assert.rejects(revoke(ref, "alpha", "p2"), refusal("not_enrolled", 409));
  assert.throws(() => ref.history({ ...alphaOnlyReader, grants: {} }, "alpha", "p1"), refusal("not_found"));
});

test("E9: concurrent and repeated decisions yield one chain entry or an idempotent replay", async () => {
  const ref = fixture();
  const input = { projectId: "alpha", participantId: "p1", decision: "enrolled" as const, reason: "x", decidedAt: "2026-12-10T01:00:00.000Z" };
  const [a, b] = await Promise.allSettled([ref.decide(admin, { ...input, idempotencyKey: "k1" }), ref.decide(admin, { ...input, idempotencyKey: "k2" })]);
  assert.deepEqual([a.status, b.status].sort(), ["fulfilled", "rejected"]);
  assert.ok(refusal("concurrent_decision", 409)((b.status === "rejected" ? b : a as PromiseRejectedResult).reason));
  assert.equal(ref.history(admin, "alpha", "p1").length, 1);
  const key = a.status === "fulfilled" ? "k1" : "k2", committed = (a.status === "fulfilled" ? a : b as PromiseFulfilledResult<unknown>).value;
  assert.deepEqual(await ref.decide(admin, { ...input, idempotencyKey: key }), committed);
  await assert.rejects(ref.decide(admin, { ...input, reason: "changed", idempotencyKey: key }), refusal("idempotency_conflict", 409));
  await assert.rejects(ref.decide(admin, { ...input, idempotencyKey: "k3" }), refusal("already_enrolled", 409));
  assert.equal(ref.history(admin, "alpha", "p1").length, 1);
});

test("E9b: an identical contribution retry replays the receipt; changed content conflicts", async () => {
  const ref = fixture(); await enrol(ref, "alpha");
  ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
  const first = ref.submit(contribution(ref, "r1", "p1"));
  assert.deepEqual(ref.submit(contribution(ref, "r1", "p1")), { status: 200, receipt: first.receipt });
  assert.throws(() => ref.submit(contribution(ref, "r1", "p1", { contentDigest: "other" })), refusal("contribution_conflict", 409));
  assert.equal(ref.receipts("r1").length, 1);
});

test("E10: a participant of another organization cannot be enrolled", async () => {
  const ref = fixture();
  await assert.rejects(ref.decide(admin, { projectId: "alpha", participantId: "foreign", decision: "enrolled", reason: "x", decidedAt: at(), idempotencyKey: "f" }),
    refusal("participant_not_in_organization"));
});

for (const options of variants("legacyModels", ["refuse", "labelled_organization_path"])) {
  test(`E11 (D2=${options.legacyModels}): authenticated round on an organization-level model`, async () => {
    const ref = fixture(options);
    if (options.legacyModels === "refuse") {
      assert.throws(() => ref.createRound(admin, { roundId: "r1", modelId: "model-legacy", participantIds: people.slice(0, 3) }), refusal("project_required", 409));
    } else {
      const round = ref.createRound(admin, { roundId: "r1", modelId: "model-legacy", participantIds: people.slice(0, 3) });
      assert.equal(round.policy.enrollmentScope, "organization_legacy_unscoped");
      assert.ok(round.policy.roster.every((m) => m.enrollmentDecisionId === null));
    }
  });
}

test("E12 (D1): a contribution bound to another round's policy hash is refused", async () => {
  const ref = fixture(); await enrol(ref, "alpha"); await enrol(ref, "beta");
  ref.createRound(admin, { roundId: "ra", modelId: "model-alpha", participantIds: people.slice(0, 3) });
  ref.createRound(admin, { roundId: "rb", modelId: "model-beta", participantIds: people.slice(0, 3) });
  assert.throws(() => ref.submit(contribution(ref, "rb", "p1", { policyHash: ref.round("ra").policyHash })), refusal("invalid_contribution"));
});

test("E13: backup and restore keep the decision chain, roster references and receipts; broken snapshots are refused", async () => {
  const ref = fixture(); await enrol(ref, "alpha");
  ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
  ref.submit(contribution(ref, "r1", "p1")); await revoke(ref, "alpha", "p2");
  const snapshot = ref.backup();
  const restored = EnrollmentReference.restore(snapshot);
  assert.equal(restored.backup(), snapshot);
  assert.deepEqual(restored.round("r1"), ref.round("r1"));
  assert.deepEqual(restored.history(admin, "alpha", "p2"), ref.history(admin, "alpha", "p2"));
  assert.throws(() => restored.submit(contribution(restored, "r1", "p2")), refusal("enrollment_revoked"));
  assert.deepEqual(restored.submit(contribution(restored, "r1", "p1")).receipt, ref.receipts("r1")[0]);
  const state = JSON.parse(snapshot);
  for (const tamper of [
    (s: any) => { s.state.decisions = s.state.decisions.filter((d: any) => d.id !== s.state.rounds[0].policy.roster[0].enrollmentDecisionId); },
    (s: any) => { s.state.rounds[0].policy.quorum = 2; },
    (s: any) => { s.state.decisions.push({ ...s.state.decisions[0], id: "decision-x" }); },
  ]) { const copy = structuredClone(state); tamper(copy); assert.throws(() => EnrollmentReference.restore(JSON.stringify(copy)), refusal("restore_integrity")); }
});

test("E14: each roster or admission check is load-bearing (negative controls)", async () => {
  const run = async (mutation: "skip_project_check" | "skip_fingerprint_check" | "skip_revocation_check") => {
    const ref = fixture({ ...RECOMMENDED, mutations: new Set([mutation]) });
    if (mutation === "skip_project_check") { // E2 no longer refuses
      await enrol(ref, "beta"); ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
    } else if (mutation === "skip_fingerprint_check") { // E6 no longer refuses a foreign key on the frozen round
      await enrol(ref, "alpha"); ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
      ref.submit(contribution(ref, "r1", "p2", { keyFingerprint: fp(41) }));
    } else { // E4 no longer refuses after revocation
      await enrol(ref, "alpha"); ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
      await revoke(ref, "alpha", "p2"); ref.submit(contribution(ref, "r1", "p2"));
    }
  };
  for (const mutation of ["skip_project_check", "skip_fingerprint_check", "skip_revocation_check"] as const)
    await assert.doesNotReject(run(mutation), `${mutation} should let the guarded case through`);
});

// E15–E17 extend the matrix for frozen-roster history, repeated revocation and point-in-time restore. Reference-only.
test("E15: a participant enrolled after a round froze is not admitted to it; the frozen policy is unchanged; a new round admits it", async () => {
  const ref = fixture(); await enrol(ref, "alpha");
  const frozen = ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
  await enrol(ref, "alpha", ["p4"]);
  const late = { roundId: "r1", participantId: "p4", keyFingerprint: fp(4), policyHash: frozen.policyHash, contentDigest: "digest-p4" };
  assert.throws(() => ref.submit(late), refusal("invalid_contribution", 403));
  assert.deepEqual(ref.round("r1"), frozen);
  assert.equal(ref.round("r1").policy.denominator, 3);
  ref.createRound(admin, { roundId: "r2", modelId: "model-alpha", participantIds: ["p1", "p2", "p4"] });
  assert.equal(ref.submit(contribution(ref, "r2", "p4")).status, 201);
  assert.equal(ref.receipts("r1").length, 0);
});

test("E16: a repeated revocation under the same key replays; a second revocation with a new key is refused; the chain grows once", async () => {
  const ref = fixture(); await enrol(ref, "alpha");
  const input = { projectId: "alpha", participantId: "p2", decision: "revoked" as const, reason: "synthetic revocation", decidedAt: at(), idempotencyKey: "revoke-once" };
  const first = await ref.decide(admin, input);
  assert.deepEqual(await ref.decide(admin, input), first);
  await assert.rejects(ref.decide(admin, { ...input, idempotencyKey: "revoke-again", decidedAt: at() }), refusal("not_enrolled", 409));
  await assert.rejects(ref.decide(admin, { ...input, reason: "changed" }), refusal("idempotency_conflict", 409));
  assert.deepEqual(ref.history(admin, "alpha", "p2").map((d) => d.decision), ["enrolled", "revoked"]);
});

test("E17: restore is point-in-time; replaying later decisions and contributions under their keys converges to the same state", async () => {
  const ref = fixture(); await enrol(ref, "alpha");
  ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
  ref.submit(contribution(ref, "r1", "p1"));
  const snapshot = ref.backup();
  // After the backup: a revocation and a receipt that the snapshot does not hold.
  const later = { projectId: "alpha", participantId: "p2", decision: "revoked" as const, reason: "synthetic revocation", decidedAt: at(), idempotencyKey: "revoke-after-backup" };
  const revoked = await ref.decide(admin, later);
  const accepted = ref.submit(contribution(ref, "r1", "p3"));
  const restored = EnrollmentReference.restore(snapshot);
  // Finding for the owner: until the later revocation is replayed, the restored state would admit p2 again.
  assert.equal(restored.history(admin, "alpha", "p2").at(-1)!.decision, "enrolled");
  // Replaying the same decision and contribution yields identical identifiers, so the restored chain converges.
  assert.deepEqual(await restored.decide(admin, later), revoked);
  assert.deepEqual(restored.submit(contribution(restored, "r1", "p3")), accepted);
  assert.throws(() => restored.submit(contribution(restored, "r1", "p2")), refusal("enrollment_revoked", 403));
  assert.equal(restored.backup(), ref.backup());
});

// E18–E21 complete the queue's #63 reference cases (05-021, 05-023, 05-025, 05-026). Reference-only.
test("E18: never enrolled, pending, enrolled and enrolled-then-revoked are distinguishable from the history alone", async () => {
  const ref = fixture(); await enrol(ref, "alpha", ["p1", "p2", "p3"]); await revoke(ref, "alpha", "p2");
  await ref.decide(admin, { projectId: "alpha", participantId: "p4", decision: "pending", reason: "synthetic request", decidedAt: at(), idempotencyKey: "pending-p4" });
  assert.equal(ref.status(admin, "alpha", "p1"), "enrolled");
  assert.equal(ref.status(admin, "alpha", "p2"), "revoked");
  assert.equal(ref.status(admin, "alpha", "p4"), "pending");
  assert.equal(ref.status(admin, "beta", "p1"), "never_enrolled");
  assert.deepEqual(ref.history(admin, "beta", "p1"), []);
  assert.deepEqual(ref.history(admin, "alpha", "p2").map((d) => d.decision), ["enrolled", "revoked"]);
  // Revoking someone who never enrolled, or who is only pending, is refused rather than recorded.
  await assert.rejects(ref.decide(admin, { projectId: "beta", participantId: "p1", decision: "revoked", reason: "x", decidedAt: at(), idempotencyKey: "r-never" }), refusal("not_enrolled", 409));
  await assert.rejects(ref.decide(admin, { projectId: "alpha", participantId: "p4", decision: "revoked", reason: "x", decidedAt: at(), idempotencyKey: "r-pending" }), refusal("not_enrolled", 409));
});

test("E19: a pending enrolment never enters an approved roster; approval appends a decision and then it can", async () => {
  const ref = fixture(); await enrol(ref, "alpha", ["p1", "p2", "p3"]);
  await ref.decide(admin, { projectId: "alpha", participantId: "p4", decision: "pending", reason: "synthetic request", decidedAt: at(), idempotencyKey: "pending-p4" });
  assert.throws(() => ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: ["p1", "p2", "p4"] }), refusal("invalid_approved_roster", 403));
  assert.throws(() => ref.round("r1"), refusal("not_found"));
  await enrol(ref, "alpha", ["p4"]);
  assert.deepEqual(ref.history(admin, "alpha", "p4").map((d) => d.decision), ["pending", "enrolled"]);
  ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: ["p1", "p2", "p4"] });
  assert.equal(ref.submit(contribution(ref, "r1", "p4")).status, 201);
});

test("E20: repeat reads return the same frozen roster, cutoff and history, even after later decisions", async () => {
  const ref = fixture(); await enrol(ref, "alpha");
  ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3) });
  const first = ref.round("r1"), cutoff = first.policy.roster.map((m) => m.enrollmentDecisionId);
  const history = ref.history(admin, "alpha", "p1");
  for (let i = 0; i < 3; i++) assert.deepEqual(ref.round("r1"), first);
  await revoke(ref, "alpha", "p1"); await enrol(ref, "alpha", ["p1"]); await enrol(ref, "alpha", ["p4"]);
  const later = ref.round("r1");
  assert.deepEqual(later, first);
  assert.deepEqual(later.policy.roster.map((m) => m.enrollmentDecisionId), cutoff);
  assert.equal(later.policyHash, first.policyHash);
  // The history is append-only: the earlier read is a prefix of the current one.
  assert.deepEqual(ref.history(admin, "alpha", "p1").slice(0, history.length), history);
});

test("E21: the quorum subset is distinct from the participating roster and the denominator", async () => {
  const ref = fixture(); await enrol(ref, "alpha", people);
  assert.throws(() => ref.createRound(admin, { roundId: "bad", modelId: "model-alpha", participantIds: people, quorum: 5 }), refusal("invalid_quorum", 400));
  assert.throws(() => ref.createRound(admin, { roundId: "bad", modelId: "model-alpha", participantIds: people, quorum: 0 }), refusal("invalid_quorum", 400));
  ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people, quorum: 3 });
  ref.submit(contribution(ref, "r1", "p1")); ref.submit(contribution(ref, "r1", "p3"));
  assert.throws(() => ref.aggregate("r1"), refusal("quorum_not_met", 409));
  ref.submit(contribution(ref, "r1", "p4"));
  assert.deepEqual(ref.aggregate("r1"), { accepted: 3, quorum: 3, denominator: 4, participating: ["p1", "p3", "p4"], roster: ["p1", "p2", "p3", "p4"] });
  // A revocation after freeze changes neither the quorum nor the denominator of the frozen round.
  await revoke(ref, "alpha", "p2");
  assert.deepEqual(ref.aggregate("r1").denominator, 4);
});

test("E22: a round's quorum and roster are fixed once opened; an identical request replays, any change is a conflict", async () => {
  const opened = async (options: Options) => {
    const ref = fixture(options); await enrol(ref, "alpha", people);
    const round = ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people, quorum: 3 });
    ref.submit(contribution(ref, "r1", "p1")); ref.submit(contribution(ref, "r1", "p3"));
    return { ref, round };
  };
  const { ref, round } = await opened(RECOMMENDED);
  assert.deepEqual(ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people, quorum: 3 }), round);
  assert.throws(() => ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people, quorum: 2 }), refusal("round_exists", 409));
  assert.throws(() => ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people.slice(0, 3), quorum: 2 }), refusal("round_exists", 409));
  assert.deepEqual(ref.round("r1"), round);
  assert.throws(() => ref.aggregate("r1"), refusal("quorum_not_met", 409));
  // Contributions bound to the opened policy keep being admitted; receipts are unchanged by the refused requests.
  assert.equal(ref.receipts("r1").length, 2);
  ref.submit(contribution(ref, "r1", "p4"));
  assert.deepEqual(ref.aggregate("r1"), { accepted: 3, quorum: 3, denominator: 4, participating: ["p1", "p3", "p4"], roster: people });
  // Negative control: if an open round could be redefined, lowering the quorum would release the aggregate early.
  const mutant = await opened({ ...RECOMMENDED, mutations: new Set(["redefine_open_round"]) });
  mutant.ref.createRound(admin, { roundId: "r1", modelId: "model-alpha", participantIds: people, quorum: 2 });
  assert.equal(mutant.ref.aggregate("r1").quorum, 2);
});
