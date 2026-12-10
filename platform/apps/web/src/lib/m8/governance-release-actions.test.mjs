import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attemptKey,
  authorizationOutcome,
  executable,
  executionOutcome,
  releaseRequest,
} from "./governance-release-actions.ts";

const reviewId = "11111111-1111-4111-8111-111111111111";
const authId = "33333333-3333-4333-8333-333333333333";
const otherId = "44444444-4444-4444-8444-444444444444";

test("release requests carry the owner fields; retire and rollback need a target", () => {
  const ok = releaseRequest({ reviewId, action: "promote", environment: "research", targetId: null, reason: " Go " });
  assert.deepEqual(ok.body, { reviewId, action: "promote", environment: "research", targetId: null, reason: "Go" });
  assert.equal(ok.path, "/api/control/v1/governance/releases");
  assert.match(releaseRequest({ reviewId, action: "retire", environment: "research", targetId: null, reason: "x" }).error, /must name/);
  assert.match(releaseRequest({ reviewId, action: "promote", environment: "paper", targetId: "nope", reason: "x" }).error, /Choose a target/);
  assert.match(releaseRequest({ reviewId, action: "promote", environment: "research", targetId: null, reason: " " }).error, /Enter a reason/);
});

test("one key per attempt: the same details reuse it, changed details get a new one", () => {
  const store = new Map();
  let n = 0;
  const mint = () => "k" + ++n;
  const a = releaseRequest({ reviewId, action: "promote", environment: "research", targetId: null, reason: "a" }).identity;
  const b = releaseRequest({ reviewId, action: "promote", environment: "research", targetId: null, reason: "b" }).identity;
  assert.equal(attemptKey(store, a, mint), "release-k1");
  assert.equal(attemptKey(store, a, mint), "release-k1");
  assert.equal(attemptKey(store, b, mint), "release-k2");
});

test("authorization outcomes: only a current 202 is authorized; blocked, stale replay and refusals are named", () => {
  const authorization = (status, reason = "Go") => ({ id: authId, status, reason, action: "promote", environment: "research" });
  const ok = authorizationOutcome(202, { authorization: authorization("authorized"), currentlyEffective: true });
  assert.equal(ok.tone, "recorded");
  assert.match(ok.message, /awaiting execution.*Nothing has been deployed/);
  const blocked = authorizationOutcome(503, { authorization: authorization("blocked", "release_gate:approved:paper:target_invalid"), currentlyEffective: false });
  assert.equal(blocked.tone, "refused");
  assert.match(blocked.title, /blocked request was recorded/);
  assert.match(blocked.message, /environment paper; the target authorization does not fit/);
  assert.match(authorizationOutcome(409, { authorization: authorization("authorized"), currentlyEffective: false }).title, /no longer current/);
  assert.match(authorizationOutcome(403, { error: "independent_release_authorizer_required" }).message, /cannot authorize/);
  assert.match(authorizationOutcome(409, { error: "idempotency_conflict" }).message, /new attempt/);
  assert.match(authorizationOutcome(403, { error: "permission_denied" }).message, /role does not permit release authorization.*owner or admin/);
  for (const [status, body] of [[null, null], [503, { error: "control_api_unavailable" }], [202, {}], [502, null]]) {
    const result = authorizationOutcome(status, body);
    assert.equal(result.tone, "unknown");
    assert.equal(result.definitive, false, "an unconfirmed reply keeps the attempt's key");
  }
});

test("execution outcomes: deployed only on a recorded completion with a reference", () => {
  const body = (executionState, execution, extra = {}) => ({ authorization: { id: authId }, executionState, execution, ...extra });
  const done = executionOutcome(authId, 201, body("completed", { id: otherId, kind: "completed", deploymentRef: "deploy/1", detailCode: "ok" }));
  assert.equal(done.tone, "recorded");
  assert.match(done.message, /deploy\/1.*Monitoring confirmation is separate/);
  assert.equal(executionOutcome(authId, 201, body("completed", { id: otherId, kind: "completed", deploymentRef: null, detailCode: "ok" })).tone, "unknown");
  assert.match(executionOutcome(authId, 201, body("failed", { id: otherId, kind: "failed", deploymentRef: null, detailCode: "quota" })).message, /quota/);
  assert.match(executionOutcome(authId, 502, body("identity_mismatch", { id: otherId, kind: "identity_mismatch", deploymentRef: null, detailCode: "adapter_identity_mismatch" })).title, /identity mismatch/);
  // The API compares six identity fields (apps/api/src/governance.ts); the message names every one a reader can check.
  const mismatch = executionOutcome(authId, 502, body("identity_mismatch", { id: otherId, kind: "identity_mismatch", deploymentRef: null, detailCode: "adapter_identity_mismatch" })).message;
  for (const field of ["execution", "action", "environment", "artifact", "monitoring policy", "target"]) assert.match(mismatch, new RegExp(field));
  const lost = executionOutcome(authId, 503, body("outcome_unknown", { id: otherId, kind: "dispatched", deploymentRef: null, detailCode: "dispatched" }, { error: "deployment_outcome_unknown" }));
  assert.equal(lost.tone, "unknown");
  assert.match(lost.message, new RegExp(otherId + ".*same execution identity"));
  assert.match(executionOutcome(authId, 503, body("not_executed", null, { error: "deployment_adapter_unavailable" })).message, /Nothing was dispatched/);
  assert.match(executionOutcome(authId, 409, body("not_executed", null, { error: "release_authorization_not_current" })).message, /no longer current/);
  assert.equal(executionOutcome(otherId, 201, body("completed", { id: otherId, kind: "completed", deploymentRef: "d", detailCode: "ok" })).tone, "unknown", "a response for another authorization is not accepted");
  assert.equal(executionOutcome(authId, null, null).tone, "unknown");
});

test("execution is offered for a current unexecuted authorization or to continue an unknown outcome", () => {
  const release = (over) => ({ id: authId, action: "promote", environment: "research", status: "authorized", currentlyEffective: true, executionState: "not_executed", ...over });
  assert.equal(executable(release({})), "start");
  assert.equal(executable(release({ currentlyEffective: false })), null);
  assert.equal(executable(release({ executionState: "outcome_unknown", currentlyEffective: false })), "continue");
  assert.equal(executable(release({ executionState: "completed" })), null);
  assert.equal(executable(release({ status: "blocked" })), null);
});
