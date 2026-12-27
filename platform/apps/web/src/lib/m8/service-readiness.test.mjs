// S8-G3: one answer of GET /health mapped to what /admin may say. The bodies follow apps/api/src/readiness.ts and
// apps/api/src/index.ts (/health); the relay errors follow apps/web/src/lib/control-proxy.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { READING_LIMIT, readinessView, readingTime } from "./service-readiness.ts";

const claim = "Ordinary private aggregation is unavailable.";
const ready = { ok: true, service: "gefi-api", mode: "demo", storage: "memory", proofVerification: "simulation", productionReady: false,
  dependencies: { postgres: "not_configured_demo", quant: "ready", verifier: "ready" }, privacyClaim: claim };
const notReady = { ...ready, ok: false, mode: "staging", storage: "postgres", proofVerification: "unavailable",
  dependencies: { postgres: "ready", quant: "unavailable", verifier: "ready", identity: "not_configured" } };

test("a 200 answer with every field is shown exactly as reported, including the privacy claim", () => {
  const view = readinessView(200, ready);
  assert.equal(view.state, "reported_ready");
  assert.equal(view.reported.privacyClaim, claim);
  assert.equal(view.reported.productionReady, false);
  assert.deepEqual(view.dependencies.map((row) => [row.name, row.reported, row.blocking]),
    [["postgres", "not_configured_demo", false], ["quant", "ready", false], ["verifier", "ready", false]]);
  assert.match(view.detail, /not production ready/);
  // A dependency the demo mode runs without did not answer, so the title must not say that every dependency answered.
  assert.equal(view.title, "The service reports nothing missing for this mode");
  const all = readinessView(200, { ...ready, storage: "postgres", proofVerification: "unavailable", dependencies: { postgres: "ready", quant: "ready", verifier: "ready" } });
  assert.equal(all.title, "The service reports that its dependencies answered");
});

test("a 503 with a valid body is the service reporting not ready, and names what is missing", () => {
  const view = readinessView(503, notReady);
  assert.equal(view.state, "reported_not_ready");
  assert.deepEqual(view.blocking, ["Calculation engine", "Identity check"]);
  assert.deepEqual(view.dependencies.map((row) => row.name), ["postgres", "quant", "verifier", "identity"]);
  assert.match(view.detail, /Calculation engine, Identity check/);
  // Staging without PostgreSQL storage is not ready although no dependency is marked.
  const storageOnly = readinessView(503, { ...notReady, storage: "memory", dependencies: { postgres: "ready", quant: "ready", verifier: "ready", identity: "ready" } });
  assert.equal(storageOnly.state, "reported_not_ready");
  assert.deepEqual(storageOnly.blocking, []);
});

test("the short body means dependencies were not reported, never ready", () => {
  const view = readinessView(200, { ok: true, service: "gefi-api", privacyClaim: claim });
  assert.equal(view.state, "dependencies_not_reported");
  assert.equal(view.privacyClaim, claim);
  assert.match(view.detail, /does not say the service is ready/);
  assert.equal("reported" in view, false);
});

test("relay errors are told apart from the service's own answer", () => {
  assert.equal(readinessView(503, { error: "runtime_not_configured" }).state, "relay_not_configured");
  assert.equal(readinessView(503, { error: "control_api_unavailable" }).state, "unreachable");
  assert.equal(readinessView(499, { error: "control_request_cancelled" }).state, "cancelled");
  assert.equal(readinessView(0, null).state, "unreachable");
  // The same words on another status, or another error, are not a known relay answer.
  assert.equal(readinessView(500, { error: "runtime_not_configured" }).state, "invalid");
  assert.equal(readinessView(503, { error: "something_else" }).state, "invalid");
});

test("unknown values, extra keys, missing keys and a status that contradicts the body are refused", () => {
  const refused = [
    [200, { ...ready, dependencies: { ...ready.dependencies, quant: "degraded" } }],
    [200, { ...ready, dependencies: { ...ready.dependencies, cache: "ready" } }],
    [200, { ...ready, uptime: "99.9%" }],
    [200, { ...ready, mode: "preview" }],
    [200, { ...ready, productionReady: true }],
    [200, { ...ready, service: "other" }],
    [200, { ...ready, privacyClaim: undefined }],
    [200, { ...ready, dependencies: { quant: "ready", verifier: "ready" } }],
    [200, notReady],
    [503, ready],
    [404, ready],
    [200, { ok: true, service: "gefi-api", privacyClaim: claim, extra: 1 }],
    [503, { ok: true, service: "gefi-api", privacyClaim: claim }],
    [200, null],
    [200, "ok"],
    [200, []],
  ];
  for (const [status, body] of refused) assert.equal(readinessView(status, body).state, "invalid", JSON.stringify(body));
  // The code of such an answer is for the closed details, not for the sentence.
  const unread = readinessView(500, null);
  assert.equal(unread.answer, "HTTP 500");
  assert.doesNotMatch(unread.detail, /500|HTTP/);
});

test("no view uses words the service did not report", () => {
  const views = [readinessView(200, ready), readinessView(503, notReady), readinessView(200, { ok: true, service: "gefi-api", privacyClaim: "x" }),
    readinessView(503, { error: "runtime_not_configured" }), readinessView(503, { error: "control_api_unavailable" }), readinessView(200, null)];
  for (const view of views) assert.doesNotMatch(`${view.title} ${view.detail} ${READING_LIMIT}`, /healthy|uptime|complian|certif|guarantee/i);
  assert.match(READING_LIMIT, /not a history, not an alert/);
  assert.match(READING_LIMIT, /The service operations report is not available on this page/);
  assert.doesNotMatch(READING_LIMIT, /#\d/);
});

test("the reading time is written in UTC", () => {
  assert.equal(readingTime(new Date("2026-12-25T10:44:02.900Z")), "25 Dec 2026, 10:44:02 UTC");
});

test("the reader is a server component that reads through the relay module and offers one control", () => {
  const source = readFileSync(new URL("../../components/m8/service-readiness-reader.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^"use client"/);
  assert.match(source, /forwardControlRequest\(/);
  assert.doesNotMatch(source, /["'`]\/api\/control/);
  assert.equal(source.match(/<button/g)?.length, 1);
  assert.match(source, /Read again/);
  assert.doesNotMatch(source, /<input(?![^>]*type="hidden")/);
});
