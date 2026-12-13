import assert from "node:assert/strict";
import test from "node:test";
import { failureKind, retryAfterSeconds, serviceRecovery } from "./service-recovery.ts";
import { recoveryCopy } from "./route-recovery.ts";

test("each owner status maps to its own state; others stay with the route", () => {
  assert.deepEqual([401, 403, 409, 429, 503, 502, 504].map(s => failureKind(s)), ["sign_in", "denied", "conflict", "rate_limited", "unavailable", "unavailable", "unavailable"]);
  assert.equal(failureKind(null, false), "offline");
  assert.equal(failureKind(0, true), "unavailable");
  for (const status of [200, 400, 404, 422]) assert.equal(failureKind(status), null, String(status));
  assert.equal(serviceRecovery({ status: 404, operation: "read" }), null, "404 stays with the not-found states (#999)");
});

test("Retry-After is read as seconds or a date, capped, and ignored when unreadable", () => {
  assert.equal(retryAfterSeconds("7"), 7);
  assert.equal(retryAfterSeconds("100000"), 300);
  const now = Date.parse("2026-12-09T12:00:00Z");
  assert.equal(retryAfterSeconds("Wed, 09 Dec 2026 12:00:20 GMT", now), 20);
  assert.equal(retryAfterSeconds("Wed, 09 Dec 2026 11:00:00 GMT", now), 0);
  assert.equal(retryAfterSeconds("soon"), null);
  assert.equal(retryAfterSeconds(null), null);
  assert.equal(retryAfterSeconds("-3"), null);
});

test("429 and 503 wait as asked, with defaults when no Retry-After is given", () => {
  assert.equal(serviceRecovery({ status: 429, operation: "read", retryAfter: "4" }).retry.waitSeconds, 4);
  assert.equal(serviceRecovery({ status: 429, operation: "read" }).retry.waitSeconds, 30);
  assert.equal(serviceRecovery({ status: 503, operation: "read", retryAfter: "2" }).retry.waitSeconds, 2);
  assert.equal(serviceRecovery({ status: 503, operation: "read" }).retry.waitSeconds, 10);
});

test("a refusal offers no blind retry and is never presented as empty data", () => {
  const denied = serviceRecovery({ status: 403, operation: "read" });
  assert.equal(denied.retry, null);
  assert.match(denied.outcome, /refusal, not an empty result/);
  assert.deepEqual(denied.links.map(l => l.href), ["/workspace/access"]);
});

test("writes keep entries; a 503 write is resubmitted only with an idempotency key", () => {
  for (const status of [401, 403, 409, 429, 503]) {
    assert.match(serviceRecovery({ status, operation: "write", idempotent: true }).outcome, /entries are kept/, String(status));
  }
  assert.equal(serviceRecovery({ status: 503, operation: "write", idempotent: true }).retry.label, "Submit again");
  const unknown = serviceRecovery({ status: 503, operation: "write", idempotent: false });
  assert.equal(unknown.retry.label, "Check whether it was recorded");
  assert.match(unknown.outcome, /unknown/);
  assert.equal(serviceRecovery({ status: 409, operation: "write" }).retry.label, "Load the latest version");
  assert.match(serviceRecovery({ status: 409, operation: "write" }).outcome, /Nothing was overwritten/);
});

test("response states are worded apart from the route error boundary", () => {
  const boundary = new Set(["offline", "stale_bundle", "render_failure"].map(k => recoveryCopy(k).heading));
  for (const status of [401, 403, 409, 429, 503]) {
    for (const operation of ["read", "write"]) assert.ok(!boundary.has(serviceRecovery({ status, operation }).heading), `${status} ${operation}`);
  }
  const headings = [401, 403, 409, 429, 503].map(status => serviceRecovery({ status, operation: "write" }).heading);
  assert.equal(new Set(headings).size, 5);
});
