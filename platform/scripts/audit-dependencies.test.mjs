import assert from "node:assert/strict";
import { test } from "node:test";
import { applyDispositions, evaluateAudit } from "./audit-dependencies.mjs";

function audit(severity) {
  const vulnerabilities = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 };
  const advisories = {};
  if (severity) {
    vulnerabilities[severity] = 1;
    advisories[1] = {
      id: 1, severity, module_name: "example", url: "https://github.com/advisories/example",
      findings: [{ version: "1.0.0", paths: ["api>example"] }],
    };
  }
  return { advisories, metadata: { vulnerabilities } };
}

test("clean inventory passes; moderate findings remain visible", () => {
  assert.equal(evaluateAudit(audit(), 0).releaseBlocked, false);
  const result = evaluateAudit(audit("moderate"), 1);
  assert.equal(result.releaseBlocked, false);
  assert.equal(result.findings[0].package, "example");
});

test("every high or critical advisory blocks release", () => {
  for (const severity of ["high", "critical"]) {
    assert.equal(evaluateAudit(audit(severity), 1).releaseBlocked, true);
  }
});

test("registry errors, missing counts, and process failures fail closed", () => {
  for (const response of [{}, { error: "registry unavailable" }, null,
    { advisories: {}, metadata: { vulnerabilities: {} } }]) {
    assert.throws(() => evaluateAudit(response, 0));
  }
  for (const status of [null, 1, 2, 127]) {
    assert.throws(() => evaluateAudit(audit(), status));
  }
});

test("a partial or contradictory inventory cannot pass", () => {
  const missing = audit("critical");
  missing.advisories = {};
  assert.throws(() => evaluateAudit(missing, 1));
  const contradictory = audit("critical");
  contradictory.metadata.vulnerabilities.critical = 0;
  assert.throws(() => evaluateAudit(contradictory, 0));
  const partial = audit("moderate");
  partial.metadata.vulnerabilities.high = 1;
  assert.throws(() => evaluateAudit(partial, 1));
});

test("expired active dispositions block, resolved ones do not, and high severity cannot be waived", () => {
  const disposition = {
    advisory: "1", package: "example", owner: "maintainer",
    evidence: "build-only use", releaseConsequence: "block after expiry",
    expires: "2026-12-15T00:00:00Z",
  };
  const before = Date.parse("2026-12-01T00:00:00Z");
  const expired = Date.parse(disposition.expires);
  const moderate = evaluateAudit(audit("moderate"), 1);
  assert.equal(applyDispositions(moderate, [disposition], before).releaseBlocked, false);
  assert.equal(applyDispositions(moderate, [disposition], expired).releaseBlocked, true);
  assert.equal(applyDispositions(evaluateAudit(audit(), 0), [disposition], expired).releaseBlocked, false);
  assert.equal(applyDispositions(evaluateAudit(audit("high"), 1), [disposition], before).releaseBlocked, true);
});
