import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cashReviewStanding, exportMismatch, formatMinor, recoveryFor, sha256Hex, reviewResponse, recordedCashContext } from "./authorized-cash.ts";
import { NO_ANSWER, SIGNED_OUT } from "./service-state-copy.ts";

test("retained result context survives loss of current execution availability and uses recorded units", () => {
  const listed = { runId: crypto.randomUUID(), modelId: crypto.randomUUID(), scenarioId: crypto.randomUUID(), status: "passed" };
  const record = { runId: listed.runId, input: { ...listed, projectId: "portfolio", modelVersion: 1 },
    manifest: { body: { scope: { projectId: "portfolio" }, modelVersionId: "recorded-v1" } }, receipt: { modelVersionId: "recorded-v1" } };
  const result = { currency: "JPY", minorDigits: 0 };
  const historical = recordedCashContext("portfolio", listed, record, result, []);
  assert.equal(historical.registryVersionId, "recorded-v1");
  assert.equal(historical.modelVersion, 1);
  assert.equal(historical.modelName, `Model ${listed.modelId}`);
  const current = { ...historical, registryVersionId: "current-v2", modelVersion: 2, currency: "USD", minorDigits: 2, modelName: "Current display name" };
  const reopened = recordedCashContext("portfolio", listed, record, result, [current]);
  assert.equal(reopened.currency, "JPY");
  assert.equal(reopened.minorDigits, 0);
  assert.equal(formatMinor("1000", reopened.minorDigits, reopened.currency), "1,000 JPY");
  assert.equal(reopened.modelVersion, 1);
  assert.equal(reopened.registryVersionId, "recorded-v1");
});

test("historical run selection rejects crossed project/model/scenario/version bindings", () => {
  const listed = { runId: crypto.randomUUID(), modelId: crypto.randomUUID(), scenarioId: crypto.randomUUID(), status: "passed" };
  const record = { runId: listed.runId, input: { ...listed, projectId: "portfolio", modelVersion: 1 },
    manifest: { body: { scope: { projectId: "portfolio" }, modelVersionId: "v1" } }, receipt: { modelVersionId: "v1" } };
  const check = candidate => recordedCashContext("portfolio", listed, candidate, { currency: "USD", minorDigits: 2 }, []);
  for (const patch of [{ projectId: "other" }, { modelId: crypto.randomUUID() }, { scenarioId: crypto.randomUUID() }])
    assert.throws(() => check({ ...record, input: { ...record.input, ...patch } }), /identity/);
  assert.throws(() => check({ ...record, input: undefined }), /identity/);
  assert.throws(() => check({ ...record, runId: crypto.randomUUID() }), /identity/);
  assert.throws(() => check({ ...record, receipt: { modelVersionId: "v2" } }), /identity/);
  assert.throws(() => check({ ...record, revision: { used: { modelVersion: 2 } } }), /identity/);
});

test("exact minor units keep sign, grouping and currency without floating point", () => {
  assert.equal(formatMinor("17749925", 2, "USD"), "177,499.25 USD");
  assert.equal(formatMinor("-4000300", 2, "USD"), "-40,003.00 USD");
  assert.equal(formatMinor("-5", 2, "USD"), "-0.05 USD");
  assert.equal(formatMinor("0", 2, "USD"), "0.00 USD");
  assert.equal(formatMinor("9007199254740993", 2, "USD"), "90,071,992,547,409.93 USD");
  assert.equal(formatMinor("1234", 0, "JPY"), "1,234 JPY");
});

test("browser digest matches node and every recorded identity must agree", async () => {
  const bytes = new TextEncoder().encode('{"exact":"bytes"}\n');
  const expected = createHash("sha256").update(bytes).digest("hex");
  assert.equal(await sha256Hex(bytes.buffer), expected);
  assert.equal(exportMismatch(expected, { header: expected, review: expected, receipt: expected }), null);
  assert.equal(exportMismatch(expected, { header: "0".repeat(64), review: expected, receipt: expected }), "response header");
  assert.equal(exportMismatch(expected, { header: expected, review: null, receipt: expected }), "approved review");
  assert.equal(exportMismatch(expected, { header: expected, review: expected, receipt: undefined }), "run receipt");
});

test("owner refusals map to actionable recovery states", () => {
  assert.equal(recoveryFor(403, "cash_review_not_approved").kind, "pending_approval");
  const revoked = recoveryFor(403, "cash_project_permission_required", "portfolio");
  assert.equal(revoked.kind, "access_revoked");
  assert.match(revoked.detail, /project portfolio/);
  assert.equal(recoveryFor(401, "unauthorized").kind, "sign_in");
  assert.equal(recoveryFor(409, "cash_review_stale").kind, "stale_review");
  assert.equal(recoveryFor(403, "assigned_independent_reviewer_required").kind, "invalid");
  assert.equal(recoveryFor(403, "independent_current_reviewers_required").kind, "invalid");
  assert.equal(recoveryFor(503, "cash_artifact_integrity_failed").kind, "unavailable");
});

test("a refused decision asks for current authority without asserting that read access was revoked", () => {
  const decision = recoveryFor(403, "cash_project_permission_required", "portfolio", "decision");
  assert.equal(decision.kind, "decision_not_authorized");
  assert.equal(decision.title, "Review decision was refused");
  assert.match(decision.detail, /project portfolio/);
  assert.match(decision.detail, /results:review/);
  assert.match(decision.detail, /values were cleared/);
  assert.equal(decision.action, "Recheck project access");
  assert.equal(recoveryFor(403, "cash_project_permission_required", "portfolio", "read").kind, "access_revoked");
  assert.equal(recoveryFor(401, "unauthorized", "portfolio", "decision").kind, "sign_in");
  assert.equal(recoveryFor(403, "assigned_independent_reviewer_required", "portfolio", "decision").kind, "invalid");
  assert.equal(recoveryFor(403, "cash_review_not_approved", "portfolio", "decision").kind, "pending_approval");
});

test("a missing answer is worded without its code, and a lost decision claims nothing about what was recorded", () => {
  for (const [status, error] of [[0, "control_api_unavailable"], [503, "control_api_unavailable"], [503, "runtime_not_configured"]]) {
    const read = recoveryFor(status, error);
    assert.equal(read.kind, "unavailable");
    assert.deepEqual([read.title, read.detail, read.action], [NO_ANSWER.title, NO_ANSWER.readText, "Try again"]);
    const decision = recoveryFor(status, error, "portfolio", "decision");
    assert.equal(decision.kind, "unavailable");
    assert.match(decision.detail, /may or may not have been recorded/);
    assert.doesNotMatch(decision.detail, /nothing was changed|did not answer|no usable answer/i);
  }
  const answered = recoveryFor(503, "cash_artifact_integrity_failed");
  assert.match(answered.detail, /service answered.*cash_artifact_integrity_failed.*Nothing was downloaded/);
  const signedOut = recoveryFor(401, "unauthorized");
  assert.equal(signedOut.title, SIGNED_OUT.title);
  assert.equal(signedOut.detail, `${SIGNED_OUT.text} Nothing was downloaded.`);
  assert.equal(recoveryFor(401, "unauthorized", "portfolio", "decision").detail, `${SIGNED_OUT.text} No decision was recorded.`);
});

test("review projection rejects an unknown status", () => {
  const sha = "a".repeat(64);
  const base = { reviewId: crypto.randomUUID(), runId: crypto.randomUUID(), projectId: "p", bindingDigest: sha,
    binding: { artifact: { sha256: sha } }, reviewerIds: [crypto.randomUUID()], reason: "r", decisions: [], export: null };
  assert.ok(reviewResponse.safeParse({ ...base, effectiveStatus: "pending" }).success);
  assert.ok(!reviewResponse.safeParse({ ...base, effectiveStatus: "approved_maybe" }).success);
});

test("RFC 6901 pointers resolve escapes, arrays and misses", async () => {
  const { resolvePointer } = await import("./authorized-cash.ts");
  const doc = { a: [{ "b/c": 1, "d~e": 2 }], "": 3 };
  assert.equal(resolvePointer(doc, "/a/0/b~1c"), 1);
  assert.equal(resolvePointer(doc, "/a/0/d~0e"), 2);
  assert.equal(resolvePointer(doc, "/"), 3);
  assert.equal(resolvePointer(doc, "/a/1"), undefined);
  assert.equal(resolvePointer(doc, "/a/01"), undefined);
  assert.equal(resolvePointer(doc, "/a/0/missing"), undefined);
  assert.equal(resolvePointer(doc, "a"), undefined);
  assert.equal(resolvePointer({ toString: 1 }, "/hasOwnProperty"), undefined);
});

test("first-shortfall citations are checked against the verified bytes, field by field", async () => {
  const { readFileSync } = await import("node:fs");
  const { checkCitations, explanationResponse } = await import("./authorized-cash.ts");
  const example = JSON.parse(readFileSync(new URL("../../../../../docs/financial/examples/cash-journey-explanation-after-edit.json", import.meta.url), "utf8"));
  const parsed = explanationResponse.parse(example);
  assert.equal(parsed.revision.status, "current");
  assert.equal(parsed.explanation.status, "observed");
  // Bytes holding exactly the cited values, plus fields the citation does not name.
  const artifact = {
    input: { thresholdMinor: "250000" },
    result: {
      thresholdCrossing: { status: "observed", date: "2026-05-31", pointIndex: 8 },
      points: [
        ...Array(7).fill(null),
        { date: "2026-05-30", kind: "posting", closingMinor: "333889" },
        { date: "2026-05-31", kind: "posting", closingMinor: "83889" },
      ],
      periods: [null, null, null, null, { startDate: "2026-05-01", endExclusive: "2026-06-01", openingMinor: "333889", closingMinor: "83889" }],
    },
  };
  const checks = checkCitations(parsed.explanation.citations, artifact);
  assert.equal(checks.length, 5);
  assert.ok(checks.every((check) => check.ok), JSON.stringify(checks.filter((c) => !c.ok)));
  // One changed byte value fails only that citation.
  artifact.result.points[8].closingMinor = "83890";
  const tampered = checkCitations(parsed.explanation.citations, artifact);
  assert.deepEqual(tampered.filter((check) => !check.ok).map((check) => check.claim), ["first_shortfall_point"]);
  // A pointer that does not resolve fails.
  assert.equal(checkCitations([{ claim: "threshold", pointer: "/input/missing", value: "250000" }], artifact)[0].ok, false);
});

test("not-reached explanations and current revisions parse; recorded values are shown as stored", async () => {
  const { readFileSync } = await import("node:fs");
  const { explanationResponse, recordedValue, revisionSchema } = await import("./authorized-cash.ts");
  const example = JSON.parse(readFileSync(new URL("../../../../../docs/financial/examples/cash-journey-explanation-before-edit.json", import.meta.url), "utf8"));
  const parsed = explanationResponse.parse(example);
  assert.equal(parsed.explanation.status, "not_reached");
  assert.equal(parsed.explanation.period, null);
  assert.equal(parsed.revision.status, "current");
  assert.deepEqual(parsed.revision.changedAssumptions, []);
  const staleRun = JSON.parse(readFileSync(new URL("../../../../../docs/financial/examples/cash-journey-stale-run.json", import.meta.url), "utf8"));
  const stale = revisionSchema.parse(staleRun.revision);
  assert.equal(stale.status, "stale");
  assert.equal(stale.changedAssumptions[0].key, "monthly_payments");
  assert.equal(recordedValue(stale.changedAssumptions[0].before), "150000 currency · source: Board plan v1");
  assert.equal(recordedValue(stale.changedAssumptions[0].after), "250000 currency · source: Board plan v2");
  assert.equal(recordedValue(null), "not present");
  // Unknown change (snapshot unreadable) stays distinguishable from "no change".
  assert.equal(revisionSchema.parse({ ...stale, changedAssumptions: null }).changedAssumptions, null);
});

import { checkSupportingEvidence, evidenceRecord, privacyAnswers, receiptRecord, runResponse } from "./authorized-cash.ts";
import { cashAmountMinor, cashSnapshotResponse, currentCashInput } from "./authorized-cash.ts";

test("currency entry converts decimal text exactly within the recorded-assumption contract", () => {
  assert.equal(cashAmountMinor("3000.00", 2), 300000);
  assert.equal(cashAmountMinor("0.01", 2), 1);
  assert.equal(cashAmountMinor("0", 2), 0);
  assert.equal(cashAmountMinor(" 2.5 ", 2), 250);
  assert.equal(cashAmountMinor("90071992547409.91", 2), Number.MAX_SAFE_INTEGER);
  for (const text of ["", "abc", "-1", "NaN", "1e3", "1,000", "1.001", "90071992547409.92"])
    assert.throws(() => cashAmountMinor(text, 2));
});

test("recalculation uses current scenario bindings and preserves the verified historical input", () => {
  const modelId = "33333333-3333-4333-8333-333333333333", scenarioId = "44444444-4444-4444-8444-444444444444";
  const input = { currency: "USD", minorDigits: 2, startDate: "2026-01-01", horizonMonths: 6,
    openingCashMinor: "1000000", thresholdMinor: "400000", monthlyReceiptsMinor: "100000", monthlyPaymentsMinor: "250000",
    growthPpm: 0, collectionDelayDays: 0, events: [] };
  const assumption = { scenarioId, key: "monthly_payments", value: 300000, unit: "currency", source: "Board plan v2" };
  const snapshot = cashSnapshotResponse.parse({ model: { id: modelId, version: 2 }, assumptions: [assumption,
    { ...assumption, scenarioId: modelId, value: 900000 }] });
  const before = structuredClone({ input, snapshot });
  assert.equal(currentCashInput(input, snapshot, scenarioId).monthlyPaymentsMinor, "300000");
  assert.deepEqual({ input, snapshot }, before);
  for (const value of ["300000", 1.5, Number.MAX_SAFE_INTEGER + 1, -1])
    assert.throws(() => currentCashInput(input, { ...snapshot, assumptions: [{ ...assumption, value }] }, scenarioId));
  assert.throws(() => currentCashInput(input, { ...snapshot, assumptions: [assumption, assumption] }, scenarioId), /Ambiguous/);
  assert.throws(() => currentCashInput(input, { ...snapshot, assumptions: [{ ...assumption, unit: "ratio" }] }, scenarioId), /usable/);
});

test("zero and signed periodic bindings remain distinct and respect the current cash ranges", () => {
  const modelId = "33333333-3333-4333-8333-333333333333", scenarioId = "44444444-4444-4444-8444-444444444444";
  const input = { currency: "USD", minorDigits: 2, startDate: "2026-01-01", horizonMonths: 24,
    openingCashMinor: "1000000", thresholdMinor: "0", monthlyReceiptsMinor: "100000", monthlyPaymentsMinor: "250000",
    growthPpm: 0, collectionDelayDays: 0, events: [] };
  const row = (key, value, unit) => ({ scenarioId, key, value, unit, source: null });
  const snapshot = { model: { id: modelId, version: 2 }, assumptions: [row("monthly_payments", 0, "currency"), row("receipts_growth_ppm", -1000000, "ppm"), row("collection_delay_days", 3660, "days")] };
  const result = currentCashInput(input, snapshot, scenarioId);
  assert.equal(result.monthlyPaymentsMinor, "0");
  assert.equal(result.growthPpm, -1000000);
  assert.equal(result.collectionDelayDays, 3660);
  for (const assumption of [row("receipts_growth_ppm", -1000001, "ppm"), row("collection_delay_days", 3661, "days")])
    assert.throws(() => currentCashInput(input, { ...snapshot, assumptions: [assumption] }, scenarioId));
});
const H = (c) => c.repeat(64);
const privacyRun = (overrides = {}) => runResponse.parse({
  runId: "ce38f814-2c1c-490c-9c80-69b87e230643",
  manifest: { manifestId: H("a"), body: { scope: { tenantId: "t", projectId: "portfolio" }, modelVersionId: "m-v1", environmentDigest: H("e"),
    datasets: [{ datasetId: "fixture-data", snapshotId: "snapshot-1", snapshotDigest: H("5"), policyDigest: H("6") }] } },
  attempt: { id: "attempt-1" },
  receipt: { id: "r1", modelVersionId: "m-v1", artifact: { id: "a1", sha256: H("b"), bytes: 10, mediaType: "application/json" } },
  wire: { status: "passed" }, evidenceId: "ev1", artifact: { mediaType: "application/json", bytes: 10 },
  assurance: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, ...overrides,
});
const document = { runId: "x", scope: { tenantId: "t", projectId: "portfolio" }, input: { openingCashMinor: "1", thresholdMinor: "0" },
  result: { periods: [{}, {}], points: [{}, {}, {}] }, futureField: 1 };
const text = JSON.stringify(document);
const review = reviewResponse.parse({ reviewId: "91359d3f-48f4-42d4-9e95-e9a15b316a69", runId: "ce38f814-2c1c-490c-9c80-69b87e230643",
  projectId: "portfolio", bindingDigest: H("c"), binding: { artifact: { sha256: H("b") } }, requestedBy: "22222222-2222-4222-8222-222222222222",
  reviewerIds: ["a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1"], reason: "Board pack check", effectiveStatus: "pending", decisions: [], export: null });

test("privacy answers: recorded facts, browser checks and explicit unknowns", () => {
  const answers = Object.fromEntries(privacyAnswers({ projectId: "portfolio", run: privacyRun(), receiptSha: H("b"), text, document, review })
    .map((answer) => [answer.id, answer]));
  assert.deepEqual(Object.keys(answers), ["applies", "recipients", "contents", "input-use", "protections", "location"]);
  assert.equal(answers.applies.state, "recorded");
  assert.equal(answers.applies.summary, "Project portfolio · run ce38f814-2c1c-490c-9c80-69b87e230643");
  assert.equal(answers.recipients.state, "unknown");
  assert.match(answers.recipients.details[1], /requested by 22222222-.* from a1a1a1a1-.*not a list of recipients/);
  assert.equal(answers.contents.state, "checked");
  assert.ok(answers.contents.details.includes("scope: your organization (tenant) ID and the project ID"));
  assert.ok(answers.contents.details.includes("result: the calculated result: 2 monthly periods, 3 dated balance points, threshold and zero-cash crossings, static runway"));
  assert.ok(answers.contents.details.includes("futureField: not described by this page"));
  assert.match(answers.contents.details.at(-1), /contain none of the review's reason, reviewer IDs or requester ID/);
  assert.equal(answers["input-use"].state, "unknown");
  assert.match(answers["input-use"].details[0], /dataset fixture-data, snapshot snapshot-1 .* policy digest 666666666666…/);
  assert.equal(answers.protections.summary, "Recorded privacy assurance: not run · proof: not run.");
  assert.equal(answers.location.state, "unknown");
});

test("privacy answers: a mismatched project, a leaked review value, no datasets and missing owner fields", () => {
  const other = privacyAnswers({ projectId: "limited", run: privacyRun(), receiptSha: H("b"), text, document, review: null });
  assert.equal(other[0].state, "mismatch");
  assert.match(other[1].details[1], /No review has been requested/);
  const leaked = privacyAnswers({ projectId: "portfolio", run: privacyRun(), receiptSha: H("b"), text: text + "Board pack check", document, review });
  assert.equal(leaked.find((a) => a.id === "contents").state, "mismatch");
  const none = privacyRun();
  none.manifest.body.datasets = [];
  assert.equal(privacyAnswers({ projectId: "portfolio", run: none, receiptSha: H("b"), text, document, review }).find((a) => a.id === "input-use").state, "recorded");
  const bare = runResponse.parse({ runId: "ce38f814-2c1c-490c-9c80-69b87e230643", manifest: { manifestId: H("a") }, receipt: null, wire: { status: "passed" } });
  const unknown = privacyAnswers({ projectId: "portfolio", run: bare, receiptSha: H("b"), text, document, review: null });
  assert.deepEqual(unknown.filter((a) => a.state === "unknown").map((a) => a.id), ["recipients", "input-use", "protections", "location"]);
});

function supportingFixture() {
  const run = privacyRun();
  const { scope, modelVersionId } = run.manifest.body;
  const { runId, receipt: expected } = run;
  const manifestId = run.manifest.manifestId;
  const attemptId = run.attempt.id;
  const receipt = receiptRecord.parse({ id: expected.id, scope, runId, attemptId, manifestId, modelVersionId, artifact: expected.artifact });
  const evidence = evidenceRecord.parse({ id: "ev1", manifestId, scope, dataVersions: ["snapshot-1"], attemptId,
    wire: { runId, status: "passed" }, states: run.assurance, artifacts: [{ role: "cash_result", receiptId: "r1" }] });
  return { run, projectId: scope.projectId, receiptSha: H("b"), bytes: 10, document: { scope, runId, attemptId, manifestId }, receipt, evidence };
}

test("supporting evidence binds the verified bytes, run, manifest, outcome and dataset snapshots", () => {
  const input = supportingFixture();
  assert.equal(checkSupportingEvidence(input).state, "matched");
  const wrong = checkSupportingEvidence({ ...input, receiptSha: H("9"), evidence: { ...input.evidence, dataVersions: ["snapshot-2"] } });
  assert.deepEqual(wrong.checks.filter((c) => !c.ok).map((c) => c.id), ["receipt-bytes", "evidence-data"]);
  assert.equal(wrong.state, "mismatch");
  assert.equal("states" in wrong, false);
});

const evidenceSubstitutions = [
  ["receipt ID", (i) => { i.receipt.id = "other"; }],
  ["receipt model version", (i) => { i.receipt.modelVersionId = "other"; }],
  ["artifact ID", (i) => { i.receipt.artifact.id = "other"; }],
  ["artifact size", (i) => { i.receipt.artifact.bytes = 11; }],
  ["artifact format", (i) => { i.receipt.artifact.mediaType = "text/plain"; }],
  ["verified artifact attempt", (i) => { i.document.attemptId = "other"; }],
  ["receipt tenant", (i) => { i.receipt.scope.tenantId = "other"; }],
  ["selected project", (i) => { i.projectId = "other"; }],
  ["evidence project", (i) => { i.evidence.scope.projectId = "other"; }],
  ["evidence ID", (i) => { i.evidence.id = "other"; }],
  ["evidence run", (i) => { i.evidence.wire.runId = "other"; }],
  ["evidence attempt", (i) => { i.evidence.attemptId = "other"; }],
  ["evidence role", (i) => { i.evidence.artifacts[0].role = "diagnostic"; }],
  ["duplicate cash result", (i) => { i.evidence.artifacts.push({ ...i.evidence.artifacts[0] }); }],
  ["evidence outcome", (i) => { i.evidence.wire.status = "failed"; }],
  ["private producer claim", (i) => { i.evidence.states.privacy = "passed"; }],
  ["proof acceptance producer claim", (i) => { i.evidence.states.proof = "passed"; }],
];
for (const [label, change] of evidenceSubstitutions) {
  test(`selected cash evidence rejects substituted ${label} and withholds outcomes`, () => {
    const input = supportingFixture();
    change(input);
    const result = checkSupportingEvidence(input);
    assert.equal(result.state, "mismatch");
    assert.equal("states" in result, false);
  });
}

test("missing or malformed receipt and evidence fields cannot produce outcomes", () => {
  const { receipt, evidence } = supportingFixture();
  for (const value of [null, {}, { ...receipt, scope: { projectId: "portfolio" } }, { ...receipt, artifact: { ...receipt.artifact, bytes: -1 } }])
    assert.equal(receiptRecord.safeParse(value).success, false);
  for (const value of [null, {}, { ...evidence, wire: undefined }, { ...evidence, states: { ...evidence.states, proof: "verified" } }])
    assert.equal(evidenceRecord.safeParse(value).success, false);
});

test("matched stale or undated evidence retains its revision status and simulation supplies no formal outcome", () => {
  const input = supportingFixture();
  const undated = checkSupportingEvidence(input);
  assert.equal(undated.state, "matched");
  assert.equal(undated.revision, "unknown");
  const reference = { modelVersion: 1, snapshotDigest: H("3"), snapshotArtifactId: "snapshot", inputDigest: H("4") };
  input.run.revision = { status: "stale", used: reference, current: null, changedAssumptions: null, recalculation: null };
  const historical = checkSupportingEvidence(input);
  assert.equal(historical.state, "matched");
  assert.equal(historical.revision, "stale");
  assert.equal(historical.states.computation, "passed");
  input.run.manifest.body.requestedAssurance = "simulation";
  const simulated = checkSupportingEvidence(input);
  assert.equal(simulated.state, "simulated");
  assert.equal("states" in simulated, false);
  const privacy = privacyAnswers({ ...input, text: "", review: null }).find(({ id }) => id === "protections");
  assert.match(privacy.summary, /Simulation requested/);
});

import { compareCashAmount, currentCashAmount, runEntryFor } from "./authorized-cash.ts";

test("a run outside the listed history is identified from its own record, and only for the selected project", () => {
  const input = { projectId: "portfolio", modelId: crypto.randomUUID(), scenarioId: crypto.randomUUID(), modelVersion: 1 };
  const record = { runId: crypto.randomUUID(), input, manifest: { body: { scope: { projectId: "portfolio" } } }, wire: { status: "passed" } };
  assert.deepEqual(runEntryFor(record, "portfolio"), { state: "found",
    entry: { runId: record.runId, modelId: input.modelId, scenarioId: input.scenarioId, status: "passed" } });
  assert.equal(runEntryFor(record, "other").state, "other_project");
  assert.equal(runEntryFor({ ...record, input: { ...input, projectId: "other" } }, "portfolio").state, "other_project");
  assert.equal(runEntryFor({ ...record, manifest: { body: { scope: { projectId: "other" } } } }, "portfolio").state, "other_project");
  assert.equal(runEntryFor({ ...record, manifest: {} }, "portfolio").state, "unconfirmed");
  assert.equal(runEntryFor({ ...record, input: undefined }, "portfolio").state, "unconfirmed");
});

test("the current amount says whether the model version records it, and unusable records give no amount", () => {
  const modelId = "33333333-3333-4333-8333-333333333333", scenarioId = "44444444-4444-4444-8444-444444444444";
  const input = { currency: "USD", minorDigits: 2, startDate: "2026-01-01", horizonMonths: 6, openingCashMinor: "1000000", thresholdMinor: "0",
    monthlyReceiptsMinor: "100000", monthlyPaymentsMinor: "250000", growthPpm: 0, collectionDelayDays: 0, events: [] };
  const payments = { scenarioId, key: "monthly_payments", value: 300000, unit: "currency", source: "Plan" };
  const amount = (assumptions, key) => currentCashAmount(input, { model: { id: modelId, version: 2 }, assumptions }, scenarioId, key);
  assert.deepEqual(amount([payments], "monthly_payments"), { state: "recorded", minor: "300000" });
  assert.deepEqual(amount([payments], "monthly_receipts"), { state: "carried", minor: "100000" });
  assert.deepEqual(amount([{ ...payments, scenarioId: modelId }], "monthly_payments"), { state: "carried", minor: "250000" });
  assert.deepEqual(amount([payments, payments], "monthly_payments"), { state: "unavailable" });
  assert.deepEqual(amount([payments, payments], "monthly_receipts"), { state: "unavailable" });
  assert.deepEqual(currentCashAmount(null, { model: { id: modelId, version: 2 }, assumptions: [] }, scenarioId, "monthly_payments"), { state: "unavailable" });
});

test("equivalent decimal text is the same amount; unreadable text says why", () => {
  for (const text of ["2500", "2500.0", " 2500.00 "]) assert.deepEqual(compareCashAmount(text, 2, "250000"), { state: "same" });
  assert.deepEqual(compareCashAmount("2500.01", 2, "250000"), { state: "different" });
  assert.deepEqual(compareCashAmount("1000", 0, "1000"), { state: "same" });
  assert.deepEqual(compareCashAmount("  ", 2, "250000"), { state: "blank" });
  assert.match(compareCashAmount("2,500", 2, "250000").message, /without commas/);
});

test("privacy answers do not say that no review was requested when reviews are listed but none is open", () => {
  const run = { runId: "r", manifest: { manifestId: "m" }, receipt: null };
  const details = (reviewsListed) => privacyAnswers({ projectId: "p", run, receiptSha: "0".repeat(64), text: "{}", document: {}, review: null, reviewsListed })
    .find((answer) => answer.id === "recipients").details.join(" ");
  assert.match(details(2), /none is open/);
  assert.doesNotMatch(details(2), /No review has been requested/);
  assert.match(details(0), /No review has been requested/);
});

import { cashAmountText, cashChangeRecord, cashChangeResponse, recordedTime } from "./authorized-cash.ts";

test("#1559 an input change reads with its reason and dates, and an older record reads as not reported", () => {
  const modelId = "11111111-1111-4111-8111-111111111111", scenarioId = "22222222-2222-4222-8222-222222222222";
  const older = { id: "33333333-3333-4333-8333-333333333333", tool: "add_assumption", modelId, args: { modelId, scenarioId, key: "monthly_payments", value: 300000, unit: "currency" },
    state: "approved", expectedVersion: 1, proposedBy: "user-a", reviewedBy: "user-b", source: "Board pack" };
  const full = cashChangeResponse.parse({ ...older, reason: "Checked against the contract", createdAt: "2026-12-05T10:30:34.000Z", updatedAt: "2026-12-06T08:00:00.000Z", inputHash: "x" });
  assert.deepEqual([full.reason, full.createdAt, full.updatedAt], ["Checked against the contract", "2026-12-05T10:30:34.000Z", "2026-12-06T08:00:00.000Z"]);
  assert.equal(cashChangeResponse.parse({ ...older, reason: null }).reason, null);
  const read = cashChangeResponse.parse(older);
  assert.ok(!("reason" in read) && !("createdAt" in read));
  const record = cashChangeRecord(read, { input: null, snapshot: null, scenarioId });
  assert.deepEqual([record.proposedOn, record.updatedOn, record.review.text], ["not reported", "not reported", "not reported"]);
  assert.equal(recordedTime("2026-12-05T10:30:34.000Z"), "2026-12-05 10:30 UTC");
  for (const bad of [undefined, "", "yesterday", "2026-13-45T99:99:00Z"]) assert.equal(recordedTime(bad), "not reported");
});

test("#1559 before, after and the exact difference; the original is withheld when the version differs", () => {
  const modelId = "11111111-1111-4111-8111-111111111111", scenarioId = "22222222-2222-4222-8222-222222222222";
  const input = { currency: "USD", minorDigits: 2, startDate: "2026-01-01", horizonMonths: 3, openingCashMinor: "1000000", thresholdMinor: "0",
    monthlyReceiptsMinor: "200000", monthlyPaymentsMinor: "250000", growthPpm: 0, collectionDelayDays: 0, events: [] };
  const snapshot = (version, assumptions = []) => ({ model: { id: modelId, version }, assumptions });
  const change = (extra = {}) => ({ id: "33333333-3333-4333-8333-333333333333", tool: "add_assumption", modelId,
    args: { modelId, scenarioId, key: "monthly_payments", value: 300000, unit: "currency" }, state: "proposed", expectedVersion: 1,
    proposedBy: "user-a", reviewedBy: null, source: "Board pack", reason: null, ...extra });
  const carried = cashChangeRecord(change(), { input, snapshot: snapshot(1), scenarioId });
  assert.deepEqual(carried.original, { state: "shown", minor: "250000", basis: "carried" });
  assert.deepEqual([carried.proposedMinor, carried.differenceMinor, carried.outOfDate, carried.canCopy], ["300000", "50000", false, false]);
  const recorded = cashChangeRecord(change({ args: { modelId, scenarioId, key: "monthly_payments", value: 100000, unit: "currency" } }),
    { input, snapshot: snapshot(1, [{ scenarioId, key: "monthly_payments", value: 275000, unit: "currency", source: null }]), scenarioId });
  assert.deepEqual([recorded.original, recorded.differenceMinor], [{ state: "shown", minor: "275000", basis: "recorded" }, "-175000"]);
  // The model moved on: no original, no difference, and the change is out of date while it is still open.
  for (const state of ["proposed", "approved"]) {
    const stale = cashChangeRecord(change({ state, reviewedBy: state === "approved" ? "user-b" : null }), { input, snapshot: snapshot(2), scenarioId });
    assert.equal(stale.original.state, "withheld");
    assert.match(stale.original.reason, /written for version 1\. The verified inputs are version 2/);
    assert.deepEqual([stale.differenceMinor, stale.outOfDate, stale.writtenFor, stale.currentVersion, stale.canCopy], [null, true, 1, 2, true]);
  }
  // A change written for a later version than the page verified: the page is behind, the change is not out of date.
  const ahead = cashChangeRecord(change({ state: "approved", reviewedBy: "user-b", expectedVersion: 3 }), { input, snapshot: snapshot(2), scenarioId });
  assert.deepEqual([ahead.outOfDate, ahead.pageBehind, ahead.canCopy, ahead.original.state, ahead.differenceMinor], [false, true, false, "withheld", null]);
  assert.equal(cashChangeRecord(change({ state: "approved", reviewedBy: "user-b" }), { input, snapshot: snapshot(2), scenarioId }).pageBehind, false);
  assert.equal(cashChangeRecord(change({ state: "applied", reviewedBy: "user-b", expectedVersion: 3 }), { input, snapshot: snapshot(2), scenarioId }).pageBehind, false);
  const applied = cashChangeRecord(change({ state: "applied", reviewedBy: "user-b", reason: "Agreed" }), { input, snapshot: snapshot(2), scenarioId });
  assert.deepEqual([applied.outOfDate, applied.canCopy, applied.original.state, applied.review.label, applied.review.text], [false, false, "withheld", "Reason recorded at approval", "Agreed"]);
  // Nothing is verified yet: nothing is called out of date, and no amount is shown.
  const unread = cashChangeRecord(change({ state: "approved", reviewedBy: "user-b" }), { input, snapshot: null, scenarioId });
  assert.deepEqual([unread.outOfDate, unread.original.state, unread.currentVersion], [false, "withheld", null]);
  // An ambiguous record gives no amount.
  const twice = [1, 2].map(() => ({ scenarioId, key: "monthly_payments", value: 1, unit: "currency", source: null }));
  assert.equal(cashChangeRecord(change(), { input, snapshot: snapshot(1, twice), scenarioId }).original.state, "withheld");
  // A value the form cannot hold is neither compared nor copied.
  for (const args of [{ key: "receipts_growth_ppm", value: 5, unit: "ppm" }, { key: "monthly_payments", value: "300000", unit: "currency" }, { key: "monthly_payments", value: -1, unit: "currency" }]) {
    const other = cashChangeRecord(change({ state: "cancelled", args: { modelId, scenarioId, ...args } }), { input, snapshot: snapshot(1), scenarioId });
    assert.deepEqual([other.editable, other.proposedMinor, other.differenceMinor, other.canCopy], [false, null, null, false]);
  }
});

test("#1559 a cancelled change does not claim to know whether it was rejected", () => {
  const modelId = "11111111-1111-4111-8111-111111111111", scenarioId = "22222222-2222-4222-8222-222222222222";
  const base = { id: "33333333-3333-4333-8333-333333333333", tool: "add_assumption", modelId, args: { modelId, scenarioId, key: "monthly_payments", value: 300000, unit: "currency" },
    expectedVersion: 1, proposedBy: "user-a", source: null };
  const context = { input: null, snapshot: null, scenarioId };
  const reviewed = cashChangeRecord({ ...base, state: "cancelled", reviewedBy: "user-b", reason: "Looked fine" }, context).review;
  assert.deepEqual([reviewed.label, reviewed.text], ["Reason recorded at review", "Looked fine"]);
  assert.match(reviewed.note, /does not say whether that review rejected the change, or approved it before a later cancellation/);
  const unreviewed = cashChangeRecord({ ...base, state: "cancelled", reviewedBy: null, reason: null }, context).review;
  assert.match(unreviewed.text, /No review was recorded, so this change was cancelled before any review/);
  assert.match(unreviewed.note, /audit log/);
  assert.equal(cashChangeRecord({ ...base, state: "proposed", reviewedBy: null, reason: null }, context).review.text, "No review has been recorded.");
  assert.equal(cashChangeRecord({ ...base, state: "cancelled", reviewedBy: null, reason: null }, context).canCopy, true);
});

test("#1559 an amount copied into the form is the exact entry text", async () => {
  const { cashAmountMinor } = await import("./authorized-cash.ts");
  for (const [minor, digits, text] of [["300000", 2, "3000.00"], ["5", 2, "0.05"], ["0", 2, "0.00"], ["1234", 0, "1234"], ["9007199254740991", 3, "9007199254740.991"]]) {
    assert.equal(cashAmountText(minor, digits), text);
    assert.equal(String(cashAmountMinor(text, digits)), minor);
  }
  for (const bad of ["-1", "1.5", "01", ""]) assert.throws(() => cashAmountText(bad, 2));
  assert.throws(() => cashAmountText("1", 7));
});

test("#1551 a decision the owner does not count explains why a pending review is short", () => {
  const [one, two, three] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const decision = (reviewerId, value, counted) => ({ reviewerId, decision: value, reason: "r", counted });
  const standing = (reviewerIds, decisions, effectiveStatus = "pending") => cashReviewStanding({ effectiveStatus, reviewerIds, decisions });
  assert.equal(standing([one, two], []), null);
  assert.equal(standing([one, two], [decision(one, "approve", true)]), null, "an ordinary wait");
  assert.equal(standing([one], [decision(one, "reject", true)], "rejected"), null);

  const approval = standing([one, two], [decision(one, "approve", false), decision(two, "approve", true)]);
  assert.equal(approval.open, false);
  assert.equal(approval.headline, "Pending · every assigned reviewer has decided, but an approval is recorded and not counted now");
  assert.ok(approval.detail[0].includes(one) && !approval.detail[0].includes(two), "only the uncounted reviewer is named");
  assert.match(approval.detail.join(" "), /counts again, or request a new review/);

  const rejection = standing([one], [decision(one, "reject", false)]);
  assert.match(rejection.headline, /a rejection is recorded and not counted now/);
  assert.match(rejection.detail.join(" "), /stays recorded\. If it counts again, the review becomes rejected/);

  const partial = standing([one, two, three], [decision(one, "approve", false)]);
  assert.equal(partial.open, true, "undecided reviewers keep the decision form");
  assert.match(partial.headline, /2 assigned reviewers have not decided/);
  assert.match(partial.detail.join(" "), /Approval cannot complete while a recorded decision is not counted/);
});

test("the review projection keeps the decision time when the owner sends it", () => {
  const sha = "a".repeat(64), reviewerId = crypto.randomUUID();
  const base = { reviewId: crypto.randomUUID(), runId: crypto.randomUUID(), projectId: "p", bindingDigest: sha, binding: { artifact: { sha256: sha } },
    reviewerIds: [reviewerId], reason: "r", export: null, effectiveStatus: "pending" };
  const read = (extra) => reviewResponse.parse({ ...base, decisions: [{ reviewerId, decision: "approve", reason: "r", counted: false, ...extra }] }).decisions[0].createdAt;
  assert.equal(read({ createdAt: "2026-12-20T10:00:00.000Z" }), "2026-12-20T10:00:00.000Z");
  assert.equal(read({}), undefined);
});
