import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRuns } from "./model-workspace.ts";
import { checkDecision, earlierDecisions, reviewFindings } from "./review-packet.ts";

const [baseline, downside] = initialRuns();

test("the downside run carries a critical liquidity finding citing its first negative month", () => {
  const findings = reviewFindings(downside);
  const f1 = findings.find((f) => f.id === "F-1");
  assert.equal(f1.severity, "critical");
  assert.match(f1.statement, /^Closing cash first goes below zero in Aug 2028 \(USD -/);
  assert.deepEqual(f1.citation, { label: "RUN-2292/D-05/20", view: "builder", anchor: "period-20" });
  const override = findings.find((f) => f.id === "F-A-03");
  assert.match(override.statement, /A-03 Revenue growth is 2% per month from “Downside fixture override”, not 6% per month from “Board plan Nov 2026”/);
  assert.ok(findings.every((f) => f.origin === "Deterministic template"));
});

test("the baseline has no shortfall finding and its percentages read as percentages", () => {
  const findings = reviewFindings(baseline);
  assert.equal(findings.some((f) => f.id === "F-1"), false);
  assert.equal(findings.find((f) => f.id === "F-2").severity, "note");
  assert.equal(findings.some((f) => f.id.startsWith("F-A-")), false);
  assert.doesNotMatch(JSON.stringify(findings), /0\.06|0\.72|0\.01/);
});

test("a conditional approval is blocked until each critical finding is named", () => {
  const findings = reviewFindings(downside);
  assert.deepEqual(checkDecision("changes_requested", "  ", findings), {
    ok: false, field: "reason", message: "Add a reason and any remaining conditions.", findingIds: [],
  });
  const blocked = checkDecision("approved_with_conditions", "Looks fine", findings);
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.findingIds, ["F-1"]);
  assert.match(blocked.message, /^Conditional approval blocked: F-1 is critical and open/);
  assert.deepEqual(checkDecision("approved_with_conditions", "Approve only once F-1 is funded by July 2028", findings), { ok: true });
  assert.deepEqual(checkDecision("changes_requested", "Fund the gap", findings), { ok: true });
  // F-10 does not count as naming F-1.
  assert.equal(checkDecision("approved_with_conditions", "see F-10", findings).ok, false);
});

test("a decision on another run of the model is kept and reported, not reused", () => {
  const decisions = { "RUN-2291": { choice: "changes_requested", reason: "Check A-05" } };
  assert.deepEqual(earlierDecisions("RUN-2292", decisions, [baseline, downside]), [
    { runId: "RUN-2291", choice: "changes_requested", reason: "Check A-05" },
  ]);
  assert.deepEqual(earlierDecisions("RUN-2291", decisions, [baseline, downside]), []);
});
