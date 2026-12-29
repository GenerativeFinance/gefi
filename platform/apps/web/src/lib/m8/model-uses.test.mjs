import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { attention, byAttention, causeText, findingText, listUses, nextSteps, openCase, openUse, present, reasonText, REASONS, takeStep, wasRecorded } from "./model-uses.ts";

const id = n => `15430000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [USE, OTHER, OWNER, DEVELOPER, VALIDATOR, RISK, MONITOR, SECOND] = [1, 2, 11, 12, 13, 14, 15, 16].map(id);
const signal = new AbortController().signal, NOW = Date.parse("2027-01-10T00:00:00Z"), at = hour => new Date(NOW + hour * 3_600_000).toISOString();
const answering = (status, body) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const summary = (change = {}) => ({ useId: USE, versionId: "scorecard-1", modelClass: "predictive_evaluation", claim: "predictive", status: "active", outOfScopeFlags: 0, evidenceExpiresAt: at(24 * 90), ...change });
let entry = 100;
const event = (sequence, kind, body = {}, { actorId = RISK, caseId = null, observationId = null } = {}) => ({ eventId: kind === "suspended" ? id(500) : id(entry++), sequence, kind, caseId: kind === "suspended" ? id(500) : caseId, actorId, observationId, body, createdAt: at(sequence) });
const seen = (n, hour, outcome = "within_thresholds") => ({ observationId: id(n), outcome, recordedBy: MONITOR, createdAt: at(hour), findings: [], observation: { window: { from: at(hour - 2), to: at(hour) }, sampleSize: 500, labelCount: 200 } });
const made = (change = {}, detail = {}) => ({ ...summary(change), detail: {
  record: { approvedUses: ["Rank loans"], materiality: { level: "high", rationale: "r" }, restrictions: [], decisionOwner: OWNER, developer: DEVELOPER, validator: VALIDATOR, exceptions: [], dependencies: { upstreamUseIds: [], downstream: [] }, fallbackUseId: null },
  registeredBy: DEVELOPER, registeredAt: at(0), validatedBy: VALIDATOR, validatedAt: at(1), nextReviewAt: at(24 * 80), reviewOverdue: false, thresholds: { setVersion: 1, recordDigest: "a", registeredAt: at(0) },
  observations: [seen(200, 0)], history: [event(1, "validated", {}, { actorId: VALIDATOR, observationId: id(200) })], releases: [], ...detail } });
const manual = { triggers: [{ kind: "manual", detail: { reason: "Checking" } }], relation: "origin", originUseId: USE, originCaseId: id(500) };
const caseOf = (more = [], observations = [seen(200, 0)]) => made({ status: "suspended" }, { observations, history: [event(1, "validated", {}, { actorId: VALIDATOR, observationId: id(200) }), event(2, "suspended", manual), ...more] });
const provenance = { useId: USE, projectId: "p1", versionId: "scorecard-1", validatedAt: at(1), evidenceExpiresAt: at(99), releasedAt: at(2), receiptId: "r", artifactSha256: "b", dissentCount: 0 };
const shown = { claim: "2.1%", valueKind: "estimated", provenance };

test("the most urgent use comes first", () => {
  const rows = [["fine", {}], ["waiting", { status: "pending_validation", evidenceExpiresAt: null }], ["near", { evidenceExpiresAt: at(24 * 14) }], ["upstream", { status: "upstream_unavailable" }], ["over", { evidenceExpiresAt: at(0) }],
    ["suspended", { status: "suspended", evidenceExpiresAt: at(-1) }], ["later", { evidenceExpiresAt: at(24 * 14 + 1) }]].map(([versionId, change]) => summary({ versionId, ...change }));
  assert.deepEqual(byAttention(rows, NOW).map(row => [row.use.versionId, row.rank]), [["suspended", 0], ["upstream", 1], ["over", 2], ["near", 3], ["waiting", 4], ["later", 5], ["fine", 5]]);
  assert.equal(attention(rows[5], NOW).note, "Its evidence has expired.");
  assert.equal(attention(rows[2], NOW).note, "Its evidence expires on 2027-01-24 00:00 UTC.");
});

test("a result is shown only when it is the one asked for, and never when it is withheld", async () => {
  const ask = (body, of = summary()) => present("p1", of, "Rank loans", signal, answering(200, body));
  assert.equal((await ask({ status: "current", ...shown })).kind, "ok");
  assert.equal((await ask({ status: "withheld", reason: "suspended" })).data.reason, "suspended");
  assert.equal((await ask({ status: "out_of_scope", flagId: id(9) })).kind, "ok");
  const fallback = { status: "fallback", reason: "suspended", replacedUseId: USE, ...shown, provenance: { ...provenance, useId: OTHER } };
  assert.equal((await ask(fallback)).data.replacedUseId, USE);
  for (const [name, body] of Object.entries({
    "withheld with its result": { status: "withheld", reason: "suspended", ...shown }, "out of scope with a result": { status: "out_of_scope", flagId: id(9), claim: "2.1%" },
    "another use as current": { status: "current", ...shown, provenance: { ...provenance, useId: OTHER } }, "a fallback for another use": { ...fallback, replacedUseId: OTHER }, "a fallback from the use itself": { ...fallback, provenance },
    "another project": { status: "current", ...shown, provenance: { ...provenance, projectId: "p2" } }, "an estimate called calculated": { status: "current", ...shown, valueKind: "calculated" }, "an observation": { status: "current", ...shown, valueKind: "observed" },
  })) assert.deepEqual(await ask(body), { kind: "malformed" }, name);
});

test("a refusal keeps its reason, and other failures keep their own meaning", async () => {
  const asked = (status, body) => takeStep("p1", USE, "validate", {}, signal, answering(status, body));
  assert.deepEqual(await asked(409, { error: "model_use_rejected", reason: "separate_validator_required" }), { kind: "refused", code: "separate_validator_required", text: "You took part in this use, so someone else has to reinstate it." });
  assert.equal((await asked(400, { error: "invalid_model_use_request" })).code, "invalid_model_use_request");
  assert.match(reasonText("something_new"), /something_new/);
  for (const [status, body, kind] of [[401, {}, "signed_out"], [403, {}, "denied"], [404, { error: "not_found" }, "not_found"], [503, { error: "model_uses_unavailable" }, "unavailable"], [502, "<html>", "unavailable"], [201, {}, "malformed"], [201, made({ useId: OTHER }), "malformed"]])
    assert.deepEqual(await asked(status, body), { kind });
  assert.deepEqual(await openUse("p1", USE, signal, answering(200, made({ useId: OTHER }))), { kind: "malformed" });
  assert.deepEqual(await listUses("p1", signal, async () => { throw new TypeError("offline"); }), { kind: "unavailable" });
});

test("every reason the register can give for a step on this screen has its own sentence", () => {
  const read = name => readFileSync(new URL(`../../../../api/src/${name}`, import.meta.url), "utf8");
  // Registering uses, recording observations and scheduling releases stay with the API.
  const apiOnly = ["thresholds_not_registered", "claim_not_supported", "person_not_a_member", "validator_not_independent", "fallback_not_eligible", "thresholds_registered_after_observation", "observation_window_open", "use_not_active", "receipt_of_another_version", "release_not_due"];
  const reasons = [...read("model-use.ts").matchAll(/refuse\("([a-z_]+)"\)/g)].map(match => match[1]);
  const outcomes = /export type Outcome = (.+);/.exec(read("model-use-thresholds.ts"))[1].matchAll(/"([a-z_]+)"/g);
  for (const [, outcome] of outcomes) if (outcome !== "within_thresholds") reasons.push(`evidence_${outcome}`);
  assert.ok(reasons.length > 30);
  assert.deepEqual([...new Set(reasons)].filter(code => !REASONS[code] && !apiOnly.includes(code)), []);
});

test("a step goes to its own route with the project escaped", async () => {
  const seenCalls = [];
  for (const step of ["validate", "suspend", "remediate", "reinstate", "object"]) await takeStep("a/b", USE, step, { x: 1 }, signal, async (url, init) => { seenCalls.push([url, init.method, init.body]); return new Response("{}"); });
  assert.deepEqual(seenCalls, ["validations", "suspensions", "remediations", "reinstatements", "dissents"].map(path => [`/api/control/v1/projects/a%2Fb/model-uses/${USE}/${path}`, "POST", '{"x":1}']));
});

test("each person is offered only the steps that can work now", () => {
  const offered = (of, who, role = "analyst") => nextSteps(of, who, [role]).steps;
  assert.deepEqual(offered({ ...summary(), detail: null }, RISK), []);
  assert.deepEqual(offered(made(), RISK), ["suspend", "object"]);
  assert.deepEqual(offered(made(), VALIDATOR), ["suspend", "object"], "the evidence already supported a decision");
  assert.deepEqual(offered(made(), RISK, "viewer"), ["object"]);
  assert.deepEqual(offered(made(), RISK, "support"), []);
  const pending = made({ status: "pending_validation" }, { history: [], validatedAt: null, validatedBy: null });
  assert.deepEqual(offered(pending, VALIDATOR), ["validate", "object"]);
  assert.deepEqual(offered(pending, SECOND), ["object"]);
  assert.deepEqual(offered({ ...pending, detail: { ...pending.detail, observations: [seen(200, 0), seen(201, 3, "deteriorated")] } }, VALIDATOR), ["object"]);
  const fix = event(3, "remediated", { statement: "Fixed" }, { caseId: id(500) }), proof = [seen(200, 0), seen(201, 4)];
  assert.deepEqual(offered(caseOf(), SECOND), ["remediate", "object"]);
  assert.deepEqual(offered(caseOf([fix]), SECOND), ["remediate", "object"], "old evidence");
  assert.deepEqual(offered(caseOf([fix], proof), SECOND), ["remediate", "reinstate", "object"]);
  assert.deepEqual(offered(caseOf([fix], proof), SECOND, "reviewer"), ["reinstate", "object"]);
  for (const person of [OWNER, DEVELOPER, VALIDATOR, MONITOR, RISK]) assert.ok(!offered(caseOf([fix], proof), person).includes("reinstate"), "took part");
  assert.ok(!offered(caseOf([fix, event(5, "trigger_added", manual, { caseId: id(500) })], proof), SECOND).includes("reinstate"), "a later fault");
});

test("an open case keeps every cause and closes only when it is reinstated", () => {
  const second = event(3, "trigger_added", { ...manual, triggers: [{ kind: "review_missed", detail: { dueAt: at(1) } }] }, { caseId: id(500) });
  assert.equal(openCase(caseOf([second]).detail).faults.length, 2);
  assert.equal(openCase(caseOf([second, event(4, "reinstated", {}, { caseId: id(500) })]).detail), null);
  assert.equal(causeText({ kind: "review_missed", detail: { dueAt: at(1) } }), "The review due on 2027-01-10 01:00 UTC was missed.");
  const breach = { metricId: "loss", observed: "12", unit: "usd", limit: "10", operator: "at_most", interval: ["11", "13"] };
  assert.equal(causeText({ kind: "loss_limit_breached", detail: breach }), "A loss limit was breached: loss was 12 usd (11 to 13); the limit is at most 10.");
  assert.equal(causeText({ kind: "something_new", detail: {} }), "Something new.");
  assert.equal(findingText({ outcome: "inconclusive", reason: "metric_missing", metricId: "drift", limit: "1", operator: "at_most", unit: "ratio" }), "drift: not measured");
  assert.equal(findingText({ outcome: "stale_inputs", reason: "source_older_than_threshold", sourceId: "feed" }), "Source feed was too old");
});

test("a lost answer counts as recorded only when this person's own step is in the new history", () => {
  const sent = { of: "p1/x", step: "suspend", text: "Checking", after: 1 };
  assert.equal(wasRecorded(sent, caseOf(), RISK), true);
  assert.equal(wasRecorded(sent, caseOf(), SECOND), false);
  assert.equal(wasRecorded({ ...sent, after: 2 }, caseOf(), RISK), false);
  assert.equal(wasRecorded({ ...sent, text: "Another reason" }, caseOf(), RISK), false);
  assert.equal(wasRecorded({ ...sent, step: "object" }, caseOf([event(3, "dissent", { statement: "Checking" })]), RISK), true);
  assert.equal(wasRecorded(sent, made(), RISK), false);
});
