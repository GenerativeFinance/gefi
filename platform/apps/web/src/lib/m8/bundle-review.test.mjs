import assert from "node:assert/strict";
import { test } from "node:test";
import { digest } from "@gefi/schemas/domain/common";
import { EVIDENCE_ITEMS } from "@gefi/schemas/domain/evidence-bundle";
import {
  DECISION_REFUSALS, decideReview, decisionBody, exportGate, printedRefusal, printedReviewState, readSubjectReviews, REVIEW_STATES,
  UNSUPPORTED_REVIEW_STATES,
} from "./bundle-review.ts";

const hex = (char) => char.repeat(64);
const id = (n) => `aa000000-0000-4000-8000-00000000000${n}`;
const subject = { kind: "valuation_run", id: "run-1" };
const project = "project-1";

/** A synthetic bundle whose digests recompute. */
async function bundleOf(changes = {}) {
  const base = { version: "gefi.evidence-bundle.v1", complete: false, replays: [],
    subject: { kind: "valuation_run", scope: { tenantId: "tenant-1", projectId: project }, modelDefinitionId: "model-1", modelVersionId: "model-1-v1",
      manifestId: hex("1"), runId: "run-1", attemptId: "attempt-1", resultId: "result-1", status: "passed", ...changes },
    items: Object.fromEntries(EVIDENCE_ITEMS.map((name) => [name, { absent: { reason: "logs_not_recorded" } }])) };
  const { review, ...reviewed } = base.items;
  const subjectDigest = await digest("evidence-subject.v1", { version: base.version, subject: base.subject, items: reviewed });
  return { ...base, subjectDigest, bundleDigest: await digest("evidence-bundle.v1", { subjectDigest, review, replays: [], complete: false }) };
}
const reviewOf = (subjectDigest, changes = {}) => ({ reviewId: id(1), projectId: project, subject, scope: "numerical_validation", state: "approved", subjectDigest,
  requestedBy: id(2), reviewerIds: [id(3)], reason: "Check the result", createdAt: "2026-12-23T10:00:00.000Z",
  decisions: [{ decisionId: id(4), reviewerId: id(3), role: "reviewer", permissions: ["results:review"], decision: "approve", reason: "Figures match",
    createdAt: "2026-12-23T11:00:00.000Z", counted: true }], ...changes });
async function viewOf(changes = {}) {
  const bundle = await bundleOf();
  return { subject, subjectDigest: bundle.subjectDigest, bundle, reviews: [reviewOf(bundle.subjectDigest)], unscopedReviews: [], limitations: ["One use only."],
    viewer: { userId: id(3), role: "reviewer", permissions: ["results:review"] }, eligibleReviewers: null,
    states: { numerical_validation: "approved", scientific_evaluation: "none", research_use: "none", paper_use: "none" }, ...changes };
}
const answering = (body, status = 200) => async () => Response.json(body, { status });

test("each #1264 refusal of a decision prints its own state", () => {
  const codes = Object.keys(DECISION_REFUSALS);
  for (const code of ["reviewer_is_requester", "reviewer_is_run_creator", "reviewer_not_a_person", "reviewer_not_authorized", "reviewer_not_assigned"])
    assert.ok(codes.includes(code), code);
  const printed = codes.map((code) => printedRefusal(403, code));
  for (const field of ["id", "title", "meaning"]) assert.equal(new Set(printed.map((row) => row[field])).size, codes.length, field);
  assert.ok(printed.every((row) => row.exportAllowed === false));
  for (const code of ["permission_denied", "toString"]) {
    const unknown = printedRefusal(403, code);
    assert.equal(unknown.id, "refused-unrecognised");
    assert.ok(unknown.meaning.includes(code));
  }
});

test("a lost or failed answer never says that no decision was recorded", () => {
  for (const [status, code] of [[0, "control_api_unavailable"], [499, "control_request_cancelled"], [502, "unexpected_response"], [503, "reviewer_is_requester"]]) {
    const printed = printedRefusal(status, code);
    assert.equal(printed.id, "decision-unconfirmed", String(status));
    assert.match(printed.meaning, /may have been recorded/);
    assert.ok(printed.meaning.includes(code));
  }
});

test("every derived state prints text; an unknown state is never mapped to a known one", () => {
  assert.equal(new Set(REVIEW_STATES.map((state) => printedReviewState(state).title)).size, REVIEW_STATES.length);
  assert.equal(printedReviewState("changes_requested").id, "review-unrecognised");
  assert.deepEqual(REVIEW_STATES.filter((state) => printedReviewState(state).exportAllowed), ["approved"]);
});

test("a decision needs the reviewer's reason and the digest they read", () => {
  assert.throws(() => decisionBody("approve", "   ", hex("a")), /decision_reason_required/);
  assert.throws(() => decisionBody("reject", "x".repeat(2049), hex("a")), /decision_reason_too_long/);
  assert.equal(decisionBody("reject", "x".repeat(2048), hex("a")).reason.length, 2048);
  assert.throws(() => decisionBody("approve", "Checked", "nope"), /subject_digest_invalid/);
  assert.deepEqual(decisionBody("reject", " Exit multiple unsupported ", hex("a")), { decision: "reject", reason: "Exit multiple unsupported", subjectDigest: hex("a") });
});

test("a result's reviews are read from the #1264 route and checked against what was asked for", async () => {
  const view = await viewOf();
  const paths = [];
  const read = await readSubjectReviews(project, subject, async (path) => { paths.push(path); return Response.json(view); });
  assert.deepEqual(paths, ["/v1/projects/project-1/evidence-reviews?kind=valuation_run&id=run-1"]);
  assert.equal(read.ok, true);
  assert.deepEqual(read.data.bundle, view.bundle);

  const other = await bundleOf({ kind: "cash_run" });
  const elsewhere = await bundleOf({ scope: { tenantId: "tenant-1", projectId: "project-2" } });
  for (const [name, change] of Object.entries({
    "another result": { subject: { ...subject, id: "run-2" } },
    "another kind of bundle": { bundle: other, subjectDigest: other.subjectDigest },
    "another project's bundle": { bundle: elsewhere, subjectDigest: elsewhere.subjectDigest },
    "a digest that is not the bundle's": { subjectDigest: hex("f") },
    "an edited bundle": { bundle: { ...view.bundle, subject: { ...view.bundle.subject, status: "failed" } } },
    "another project's review": { reviews: [reviewOf(view.subjectDigest, { projectId: "project-2" })] },
    "another result's review": { reviews: [reviewOf(view.subjectDigest, { subject: { ...subject, id: "run-2" } })] },
    "a missing use": { states: { numerical_validation: "approved" } },
    "an unknown state": { states: { ...view.states, paper_use: "changes_requested" } },
  })) assert.deepEqual(await readSubjectReviews(project, subject, answering({ ...view, ...change })), { ok: false, status: 502, error: "unexpected_response" }, name);

  assert.deepEqual(await readSubjectReviews(project, subject, answering({ error: "not_found" }, 404)), { ok: false, status: 404, error: "not_found" });
  assert.deepEqual(await readSubjectReviews(project, subject, async () => new Response("<html>", { status: 502 })), { ok: false, status: 502, error: "unknown" });
  assert.deepEqual(await readSubjectReviews(project, subject, async () => { throw new TypeError("network"); }), { ok: false, status: 0, error: "control_api_unavailable" });
});

test("a decision names the digest the reviewer read and accepts only an answer about that review", async () => {
  const pending = reviewOf(hex("a"), { state: "pending", decisions: [] });
  const sent = [];
  const stored = reviewOf(hex("a"));
  const decided = await decideReview(pending, "approve", " Figures match ", async (path, init) => { sent.push([path, init.method, JSON.parse(init.body)]); return Response.json(stored); });
  assert.deepEqual(sent, [[`/v1/projects/project-1/evidence-reviews/${id(1)}/decisions`, "POST", { decision: "approve", reason: "Figures match", subjectDigest: hex("a") }]]);
  assert.deepEqual(decided, { ok: true, data: stored });
  for (const change of [{ reviewId: id(9) }, { subjectDigest: hex("b") }]) {
    const answer = await decideReview(pending, "approve", "Figures match", answering({ ...stored, ...change }));
    assert.equal(printedRefusal(answer.status, answer.error).id, "decision-unconfirmed");
  }
});

test("export follows the current approval for the same use and evidence", async () => {
  const view = await viewOf();
  assert.deepEqual([exportGate(view, "numerical_validation").allowed, exportGate(view, "paper_use").state.id], [true, "review-none"]);
  for (const state of ["none", "pending", "rejected", "stale"]) {
    const gate = exportGate({ ...view, states: { ...view.states, numerical_validation: state } }, "numerical_validation");
    assert.deepEqual([gate.allowed, gate.state.id], [false, `review-${state}`]);
  }
  for (const change of [{ scope: "research_use" }, { state: "pending" }, { subjectDigest: hex("b") }]) {
    const gate = exportGate({ ...view, reviews: [reviewOf(view.subjectDigest, change)] }, "numerical_validation");
    assert.deepEqual([gate.allowed, gate.state.id], [false, "review-inconsistent"], JSON.stringify(change));
  }
});

test("states the API cannot return are listed, not faked", () => {
  assert.deepEqual(UNSUPPORTED_REVIEW_STATES.map((row) => row.id), ["changes-requested", "changed-item", "ai-suggestion", "reviewer-assignment-edit"]);
});
